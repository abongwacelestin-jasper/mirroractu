/**
 * The "For you" timeline over HTTP (contract: src/live/timelineApi.ts).
 *
 *   GET /api/v1/timeline?country=RW&before=<cursor>&limit=20&cat=world   public, cached ~30 s
 *   GET /api/v1/timeline/most-reported?country=RW                         public, cached ~2 min
 *
 * `cat`: one desk's own feed (any of DESKS; an unknown one is a 400). `country` is then ignored.
 *
 * Also registers the reader polls (server/src/polls/routes.ts).
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { pollsRoutes } from '../polls/routes'
import { DESKS } from '../headlines/lists'
import { countryFromHeaders } from '../trends'
import { TIMELINE_DEFAULT, TIMELINE_MAX, decodeCursor, mostReported, timeline } from './service'

const query = z.object({
  country: z.string().trim().max(3).regex(/^[A-Za-z]{2,3}$/).optional().or(z.literal('')),
  before: z.string().max(80).optional().or(z.literal('')),
  limit: z.coerce.number().int().min(1).max(TIMELINE_MAX).optional(),
  /** One desk's own feed instead of the whole edition's. */
  cat: z.string().trim().max(24).regex(/^[a-z-]+$/).optional().or(z.literal('')),
})

export async function timelineRoutes(app: FastifyInstance) {
  app.get('/timeline', async (req, reply) => {
    const p = query.safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const before = p.data.before ? decodeCursor(p.data.before) : null
    if (p.data.before && !before) return reply.code(400).send({ error: 'Bad request.' })
    if (p.data.cat && !DESKS.includes(p.data.cat)) return reply.code(400).send({ error: 'Bad request.' })
    const desk = p.data.cat || null
    // A desk's feed is the same in every country: the answer varies by country only without `cat`.
    const country = desk ? null : p.data.country || countryFromHeaders(req.headers)
    reply.header('Cache-Control', 'public, max-age=20')
    if (!desk && !p.data.country) reply.header('Vary', 'CF-IPCountry, X-Country-Code')
    return timeline(country, before, p.data.limit ?? TIMELINE_DEFAULT, desk)
  })

  /** The events of the last hours that the most separate outlets carry, for the reader's edition. */
  app.get('/timeline/most-reported', async (req, reply) => {
    const p = query.pick({ country: true }).safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    reply.header('Cache-Control', 'public, max-age=60')
    if (!p.data.country) reply.header('Vary', 'CF-IPCountry, X-Country-Code')
    return mostReported(p.data.country || countryFromHeaders(req.headers))
  })

  await app.register(pollsRoutes)
}
