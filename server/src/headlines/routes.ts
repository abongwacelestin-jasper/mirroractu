/**
 * Headlines from around the web over HTTP.
 *
 *   GET /api/v1/headlines?country=RW&cat=business&limit=10   public: one list, cached a minute
 *   GET /api/v1/headlines/desks                     public: each desk's newest headlines, and the ids and
 *                                                   times of its ten newest (`recent`: [id, seconds, outlet])
 *   GET /api/v1/headlines/item/:id                  public: one headline's own page (/news/:id)
 *   GET /api/v1/headlines/search?q=…                public: headlines kept in the last week
 *   GET /api/v1/headlines/item/:id/details          public: the publisher's metadata, Wikipedia
 *                                                   background, matching trends, reaction counts
 *   GET /api/v1/headlines/reactions?ids=a,b         public: like/dislike counts (cached 15 s)
 *   GET /api/v1/headlines/item/:id/reaction         private: the caller's own reaction (X-Device-Id)
 *   POST /api/v1/headlines/item/:id/reaction        from the site: { value: 1 | -1 | 0, device }
 *   GET /api/v1/headlines/most-liked?limit=5        public: most liked this week
 *   POST /api/v1/headlines/item/:id/report          from the site: { reason, note?, device? }
 *   GET /api/v1/admin/headlines                     staff: the engine's budget and health
 *   GET /api/v1/admin/headlines/reports?status=     staff: readers' reports about headline pages
 *   PATCH /api/v1/admin/headlines/reports/:id       staff: { status: open | done | dismissed }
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

import { audit, requireUser, sameOrigin, throughAdminGateway, userOf } from '../auth'
import { bump, cached } from '../cache'
import { q } from '../db'
import { currentReader } from '../readers/session'
import { countryFromHeaders } from '../trends'
import { REPORT_REASONS, headlineDetails, mostLiked, myReaction, reactionCounts, reactionCountsMany, reactionOrigin, reportItem, setReaction, voterId } from './details'
import { detailsUsage } from './publisher'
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
    // An answer that carries an outlet's whole article is kept nowhere but our own database: not by
    // a proxy and not by the browser, so taking an outlet off the list takes its text away. The
    // service worker (public/sw.js) must leave no-store answers out of its offline copies too.
    reply.header('Cache-Control', found.item.body ? 'private, no-store' : 'public, max-age=60')
    // Not our reporting: keep these answers out of search results too.
    reply.header('X-Robots-Tag', 'noindex')
    return found
  })

  /* ---------- The rest of a headline's page ---------- */

  const itemParam = (req: { params: unknown }) => {
    const id = String((req.params as { id?: string }).id ?? '')
    return /^[a-f0-9]{16}$/.test(id) ? id : null
  }
  const device = (req: { headers: Record<string, unknown> }, body?: unknown) => {
    const d = (body as { device?: unknown })?.device ?? req.headers['x-device-id']
    return typeof d === 'string' ? d : null
  }
  const notSite = { error: 'Request did not come from the MirrorActu site.' }

  app.get('/headlines/item/:id/details', async (req, reply) => {
    const id = itemParam(req)
    if (!id) return reply.code(404).send({ error: 'Not found.' })
    const found = await headlineDetails(id)
    if (!found) return reply.code(404).send({ error: 'Not found.' })
    reply.header('Cache-Control', 'public, max-age=30')
    reply.header('X-Robots-Tag', 'noindex')
    return found
  })

  app.get('/headlines/reactions', async (req, reply) => {
    const p = z.object({ ids: z.string().max(400) }).safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const ids = [...new Set(p.data.ids.split(',').filter((x) => /^[a-f0-9]{16}$/.test(x)))].sort().slice(0, 20)
    reply.header('Cache-Control', 'public, max-age=15')
    // One query for the whole set, cached by the sorted ids. A new vote bumps the 'reactions'
    // group, so every cached set is dropped at once and the voter sees their vote counted.
    const counts = await cached('reactions', `counts:${ids.join(',')}`, 15, () => reactionCountsMany(ids))
    return { counts }
  })

  /** The caller's own reaction: never shared, never cached. */
  app.get('/headlines/item/:id/reaction', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const id = itemParam(req)
    if (!id) return reply.code(404).send({ error: 'Not found.' })
    const reader = await currentReader(req)
    const voter = voterId(reader ? Number(reader.id) : null, device(req))
    return { ...(await reactionCounts(id)), mine: await myReaction(id, voter) }
  })

  app.post('/headlines/item/:id/reaction', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    const id = itemParam(req)
    if (!id) return reply.code(404).send({ error: 'Not found.' })
    const p = z.object({ value: z.union([z.literal(1), z.literal(-1), z.literal(0)]), device: z.string().max(64).optional() }).safeParse(req.body ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const reader = await currentReader(req)
    const voter = voterId(reader ? Number(reader.id) : null, device(req, p.data))
    if (!voter) return reply.code(400).send({ error: 'This browser could not be recognised. Allow site storage and try again.' })
    const known = await q('SELECT 1 FROM headline_items WHERE id = $1', [id])
    if (!known.length) return reply.code(404).send({ error: 'Not found.' })
    // Not signed in: the device id is the browser's own word, so the vote counts once per origin (details.ts).
    const answer = await setReaction(id, voter, p.data.value, reader ? null : reactionOrigin(req.ip))
    await bump('reactions')
    return answer
  })

  app.get('/headlines/most-liked', async (req, reply) => {
    const p = z.object({ limit: z.coerce.number().int().min(1).max(10).optional() }).safeParse(req.query ?? {})
    reply.header('Cache-Control', 'public, max-age=60')
    return mostLiked(p.success ? (p.data.limit ?? 5) : 5)
  })

  app.post('/headlines/item/:id/report', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    const id = itemParam(req)
    if (!id) return reply.code(404).send({ error: 'Not found.' })
    const p = z.object({ reason: z.enum(REPORT_REASONS), note: z.string().trim().max(500).optional(), device: z.string().max(64).optional() }).safeParse(req.body ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Choose what is wrong.' })
    const reader = await currentReader(req)
    // One report per reason per signed-in reader, or per network address and day otherwise: a device
    // id is whatever the caller sends, so it cannot tell one person from many.
    const reporter = reader ? `r:${reader.id}` : `v:${reactionOrigin(req.ip)}`
    const ok = await reportItem(id, p.data.reason, p.data.note || null, reporter)
    if (!ok) return reply.code(404).send({ error: 'Not found.' })
    return { ok: true }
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
    admin.get('/admin/headlines', async () => ({ ...(await headlinesStatus()), details: await detailsUsage() }))
    admin.get('/admin/headlines/reports', async (req) => {
      const p = z.object({ status: z.enum(['open', 'done', 'dismissed', 'all']).default('open') }).parse(req.query ?? {})
      const rows = await q(
        `SELECT r.id, r.item_id, r.title, r.url, r.outlet, r.reason, r.note, r.status, r.created_at, r.handled_at, u.name AS handled_by_name,
           (SELECT count(*)::int FROM headline_reports x WHERE x.item_id = r.item_id AND x.status = 'open') AS open_for_item
         FROM headline_reports r LEFT JOIN users u ON u.id = r.handled_by
         WHERE ($1 = 'all' OR r.status = $1) ORDER BY r.created_at DESC LIMIT 200`,
        [p.status]
      )
      const counts = await q<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM headline_reports GROUP BY status')
      return { reports: rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) }
    })
    admin.patch('/admin/headlines/reports/:id', async (req, reply) => {
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params)
      const { status } = z.object({ status: z.enum(['open', 'done', 'dismissed']) }).parse(req.body ?? {})
      const user = userOf(req)
      const r = await q('UPDATE headline_reports SET status = $2, handled_by = $3, handled_at = CASE WHEN $2 = \'open\' THEN NULL ELSE now() END WHERE id = $1 RETURNING id, item_id', [id, status, user.id])
      if (!r.length) return reply.code(404).send({ error: 'Not found.' })
      await audit(user, 'headline_report.' + status, String(id), { item: r[0].item_id })
      return { ok: true }
    })
  })
}
