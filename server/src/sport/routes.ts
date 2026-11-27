/**
 * Live sport over HTTP.
 *
 *   GET  /api/v1/sport                 the scoreboard, public, from stored data only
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

export async function sportRoutes(app: FastifyInstance) {
  app.get('/sport', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=30')
    return sportBoard()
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
