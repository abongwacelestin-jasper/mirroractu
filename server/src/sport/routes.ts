/**
 * Live sport over HTTP.
 *
 *   GET  /api/v1/sport                 the scoreboard, public, from stored data only
 *   GET  /api/v1/sport/analytics?comp= form, splits, position history, projection, scorers, head-to-head (public, stored data only)
 *   GET  /api/v1/sport/match?comp=&id= the match centre: score, detail, head-to-head, form (public, stored data only)
 *   GET  /api/v1/sport/club?comp=&team= one club: every game, fixtures, splits, squad, scorers, head-to-head (public, stored data only)
 *   GET  /api/v1/admin/sport           the engine's state and today's usage (staff)
 *   POST /api/v1/admin/sport/refresh   queue tables and fixtures for fetching (staff)
 *
 * The staff routes sit behind the same guard as the rest of the dashboard: the admin gateway key
 * (see throughAdminGateway in auth.ts), then a signed-in member of staff.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { audit, requireUser, throughAdminGateway, userOf } from '../auth'
import { sportBoard } from './board'
import { refreshSport, sportStatus } from './engine'
import { PROVIDERS } from './providers'
import { clubPage, matchCentre, sportAnalytics } from './stats'

const compParam = z.string().regex(/^[a-z-]{3,30}:[A-Za-z0-9]{1,10}$/)

export async function sportRoutes(app: FastifyInstance) {
  app.get('/sport', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=30')
    return sportBoard()
  })

  app.get('/sport/analytics', async (req, reply) => {
    const comp = compParam.safeParse((req.query as any)?.comp)
    if (!comp.success) return reply.code(400).send({ error: 'Unknown competition.' })
    const a = await sportAnalytics(comp.data)
    if (!a) return reply.code(404).send({ error: 'Unknown competition.' })
    reply.header('Cache-Control', 'public, max-age=60')
    return a
  })

  app.get('/sport/match', async (req, reply) => {
    const comp = compParam.safeParse((req.query as any)?.comp)
    const id = z.string().regex(/^[\w-]{1,40}$/).safeParse((req.query as any)?.id)
    if (!comp.success || !id.success) return reply.code(400).send({ error: 'Unknown match.' })
    const m = await matchCentre(comp.data, id.data)
    if (!m) return reply.code(404).send({ error: 'Unknown match.' })
    reply.header('Cache-Control', 'public, max-age=15')
    return m
  })

  app.get('/sport/club', async (req, reply) => {
    const comp = compParam.safeParse((req.query as any)?.comp)
    // A team is named as the table names it ("Man City", "Brighton Hove", "Philadelphia 76ers").
    const team = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f<>]+$/).safeParse((req.query as any)?.team)
    if (!comp.success || !team.success) return reply.code(400).send({ error: 'Unknown club.' })
    const c = await clubPage(comp.data, team.data)
    if (!c) return reply.code(404).send({ error: 'Unknown club.' })
    reply.header('Cache-Control', 'public, max-age=60')
    return c
  })

  await app.register(async (admin) => {
    admin.addHook('onRequest', async (req, reply) => {
      if (!throughAdminGateway(req)) return reply.code(404).send({ error: 'Not found.' })
    })
    admin.addHook('preHandler', requireUser())

    admin.get('/admin/sport', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store')
      return sportStatus()
    })

    admin.post('/admin/sport/refresh', { config: { rateLimit: { max: 6, timeWindow: '10 minutes' } } }, async (req, reply) => {
      const body = z.object({ provider: z.enum(Object.keys(PROVIDERS) as [string, ...string[]]).nullish() }).safeParse(req.body ?? {})
      if (!body.success) return reply.code(400).send({ error: 'Unknown provider.' })
      const result = await refreshSport(body.data.provider ?? null)
      await audit(userOf(req), 'sport.refresh', body.data.provider ?? undefined, result)
      return result
    })
  })
}
