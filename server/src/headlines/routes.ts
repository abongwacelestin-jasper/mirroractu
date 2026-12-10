/**
 * Headlines from around the web over HTTP.
 *
 *   GET /api/v1/headlines?country=RW&cat=business   public: one list, cached a minute
 *   GET /api/v1/admin/headlines                     staff: the engine's budget and health
 *
 * The public answer: { configured, list, name, fetchedAt, stale, credit: { name, url }, items:
 * [{ title, url, source: { name, url }, publishedAt, lang }] }. With `cat` set to a desk that has
 * a list (world, africa, business, tech, climate, health, culture, sport) the desk's list; otherwise the edition's
 * (from `country`, or the country a proxy in front of the site supplies, or International).
 * `configured: false` or no items: the site shows nothing.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { requireUser, throughAdminGateway } from '../auth'
import { countryFromHeaders } from '../trends'
import { headlines, headlinesStatus } from './engine'

const query = z.object({
  country: z.string().trim().max(3).regex(/^[A-Za-z]{2,3}$/).optional().or(z.literal('')),
  cat: z.string().trim().max(20).regex(/^[a-z]+$/).optional().or(z.literal('')),
})

export async function headlinesRoutes(app: FastifyInstance) {
  app.get('/headlines', async (req, reply) => {
    const p = query.safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const country = p.data.country || countryFromHeaders(req.headers)
    reply.header('Cache-Control', 'public, max-age=60')
    if (!p.data.country && !p.data.cat) reply.header('Vary', 'CF-IPCountry, X-Country-Code')
    return headlines(country, p.data.cat || null)
  })

  await app.register(async (admin) => {
    admin.addHook('onRequest', async (req, reply) => {
      if (!throughAdminGateway(req)) return reply.code(404).send({ error: 'Not found.' })
    })
    admin.addHook('preHandler', requireUser())
    admin.addHook('onSend', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store')
    })
    admin.get('/admin/headlines', async () => headlinesStatus())
  })
}
