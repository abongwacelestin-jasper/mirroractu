/**
 * The "For you" timeline over HTTP (contract: src/live/timelineApi.ts).
 *
 *   GET /api/v1/timeline?country=RW&before=<cursor>&limit=20   public, cached ~30 s
 *
 * Also registers the reader polls (server/src/polls/routes.ts).
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { pollsRoutes } from '../polls/routes'
import { countryFromHeaders } from '../trends'
import { TIMELINE_DEFAULT, TIMELINE_MAX, decodeCursor, timeline } from './service'

const query = z.object({
  country: z.string().trim().max(3).regex(/^[A-Za-z]{2,3}$/).optional().or(z.literal('')),
  before: z.string().max(80).optional().or(z.literal('')),
  limit: z.coerce.number().int().min(1).max(TIMELINE_MAX).optional(),
})

export async function timelineRoutes(app: FastifyInstance) {
  app.get('/timeline', async (req, reply) => {
    const p = query.safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const before = p.data.before ? decodeCursor(p.data.before) : null
    if (p.data.before && !before) return reply.code(400).send({ error: 'Bad request.' })
    const country = p.data.country || countryFromHeaders(req.headers)
    reply.header('Cache-Control', 'public, max-age=20')
    if (!p.data.country) reply.header('Vary', 'CF-IPCountry, X-Country-Code')
    return timeline(country, before, p.data.limit ?? TIMELINE_DEFAULT)
  })

  await app.register(pollsRoutes)
}
