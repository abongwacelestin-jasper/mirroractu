/**
 * Headlines from around the web over HTTP.
 *
 *   GET /api/v1/headlines?country=RW&cat=business&limit=10   public: one list, cached a minute
 *   GET /api/v1/headlines/desks                     public: each desk's newest headlines
 *   GET /api/v1/headlines/item/:id                  public: one headline's own page (/news/:id)
 *   GET /api/v1/headlines/search?q=…                public: headlines kept in the last week
 *   GET /api/v1/admin/headlines                     staff: the engine's budget and health
 *
 * The public answer: { configured, list, name, fetchedAt, stale, images, credit: { name, url },
 * items: [{ id, title, url, source: { name, url }, publishedAt, lang, description, image,
 * country }] }. `description` is the outlet's own short summary; never the article's text.
 * `image` is null unless HEADLINES_IMAGES is on. None of these routes ever asks GNews anything. With `cat` set to a desk that has
 * a list (world, africa, business, tech, climate, health, culture, sport) the desk's list; otherwise the edition's
 * (from `country`, or the country a proxy in front of the site supplies, or International).
 * `configured: false` or no items: the site shows nothing.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { requireUser, throughAdminGateway } from '../auth'
import { countryFromHeaders } from '../trends'
import { ANSWER_MAX, deskTops, headlineItem, headlines, headlinesStatus, searchHeadlines } from './engine'

const query = z.object({
  country: z.string().trim().max(3).regex(/^[A-Za-z]{2,3}$/).optional().or(z.literal('')),
  cat: z.string().trim().max(20).regex(/^[a-z]+$/).optional().or(z.literal('')),
  limit: z.coerce.number().int().min(1).max(ANSWER_MAX).optional(),
})

export async function headlinesRoutes(app: FastifyInstance) {
  app.get('/headlines', async (req, reply) => {
    const p = query.safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const country = p.data.country || countryFromHeaders(req.headers)
    reply.header('Cache-Control', 'public, max-age=60')
    if (!p.data.country && !p.data.cat) reply.header('Vary', 'CF-IPCountry, X-Country-Code')
    return headlines(country, p.data.cat || null, p.data.limit ?? 10)
  })

  app.get('/headlines/desks', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=60')
    return deskTops(3)
  })

  app.get('/headlines/item/:id', async (req, reply) => {
    const id = String((req.params as { id?: string }).id ?? '')
    if (!/^[a-f0-9]{16}$/.test(id)) return reply.code(404).send({ error: 'Not found.' })
    const found = await headlineItem(id)
    if (!found) return reply.code(404).send({ error: 'Not found.' })
    reply.header('Cache-Control', 'public, max-age=60')
    // Not our reporting: keep these answers out of search results too.
    reply.header('X-Robots-Tag', 'noindex')
    return found
  })

  app.get('/headlines/search', async (req, reply) => {
    const p = z.object({ q: z.string().trim().min(2).max(100) }).safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    reply.header('Cache-Control', 'public, max-age=60')
    return searchHeadlines(p.data.q, 12)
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
