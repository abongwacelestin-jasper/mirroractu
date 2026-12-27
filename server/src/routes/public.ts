/**
 * The public API: everything the website reads, and the three forms readers can send.
 * Read endpoints need no sign-in. Form endpoints are rate limited and must come from the site.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { sameOrigin, visitorHash } from '../auth'
import { one, q } from '../db'
import { cached } from '../cache'
import { countryFromHeaders, trendLevels } from '../trends'
import { placeFromHeaders } from '../place'
import { onWire, recentWire } from '../wire'
import { newsroomAddresses, sendLater, siteUrl, deskUrl } from '../mail/send'
import { confirmSubscription, offerFacts, ref, requestSubscription, subscriptionStatus, unsubscribe } from '../mail/service'
import * as T from '../mail/templates'
import { rates } from '../rates'
import { trendDetail } from '../webtrends/detail'
import { searchWebTrends, webTrends } from '../webtrends/engine'
import { publish } from '../bus'
import { bodyHtml, feed, headHtml, newsSitemap, robotsTxt, sitemap } from '../seo'
import { resendWebhook } from '../mail/webhook'
import { config } from '../config'
import { popularSearches, recordSearch, search as siteSearchRun } from '../headlines/search'
import { reactionOrigin } from '../headlines/details'

const email = z.string().trim().toLowerCase().email().max(254)
const strict = { config: { rateLimit: { max: 8, timeWindow: '10 minutes' } } }

/** Everything about one story the site needs, with its slug, version and when it last changed. */
const storyOut = (r: any) => ({ ...r.data, id: r.id, slug: r.slug, version: r.version, updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at })

/**
 * The content keys that make up the edition, and the only ones readers are sent. Anything else
 * in the table (dashboard settings, keys added later) stays private unless it is listed here.
 */
export const EDITION_KEYS = ['categories', 'tiers', 'viz', 'agenda', 'keyFigures', 'epl', 'nba', 'searchTopics', 'trendTopics', 'brief', 'frontPage'] as const

export async function content() {
  const rows = await q<{ key: string; data: unknown }>('SELECT key, data FROM content WHERE key = ANY($1)', [EDITION_KEYS as unknown as string[]])
  return Object.fromEntries(rows.map((r) => [r.key, r.data]))
}

/** Live wire streams that are open now, so a shutdown can end them instead of waiting on them. */
const openWireStreams = new Set<import('node:http').ServerResponse>()
export function closeWireStreams() {
  for (const res of openWireStreams) res.end()
  openWireStreams.clear()
}

export async function publicRoutes(app: FastifyInstance) {
  app.get('/health', async () => ({ ok: true, at: new Date().toISOString() }))

  /** Where the reader is, when a proxy or CDN in front of the site says so. Null otherwise. */
  app.get('/geo', async (req, reply) => {
    reply.header('Cache-Control', 'private, max-age=300')
    return { country: countryFromHeaders(req.headers) }
  })

  /**
   * The reader's town, when a proxy or CDN in front of the site names it (server/src/place.ts).
   * Null otherwise: no lookup is made and no town is guessed. Answered from the request's own
   * headers and kept nowhere.
   */
  app.get('/place', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    return { place: placeFromHeaders(req.headers) }
  })

  /** One request that gives the site its whole edition. */
  app.get('/bootstrap', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=5')
    // Cached for half a minute, and dropped at once when an editor changes anything.
    return cached('content', 'bootstrap', 30, async () => {
      const stories = (await q('SELECT id, slug, data, version, updated_at FROM stories WHERE published ORDER BY story_date DESC, id')).map(storyOut)
      return { generatedAt: new Date().toISOString(), stories, ...(await content()) }
    })
  })

  // Both cached under 'content', which every story write in the dashboard bumps, so a published
  // or edited story shows at once; browsers and the CDN may keep an answer for 15 seconds.
  app.get('/stories', async (req, reply) => {
    const p = z.object({ desk: z.string().max(20).optional(), q: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query)
    const desk = p.desk ?? null
    const text = p.q?.trim() || null
    reply.header('Cache-Control', 'public, max-age=15')
    return cached('content', `stories:${p.limit}:${desk ?? ''}:${text ?? ''}`, 30, async () => {
      // `data::text ILIKE` is served by the stories_data_trgm index (migration 023) when pg_trgm is there.
      const rows = await q(
        `SELECT id, slug, data, version, updated_at FROM stories
         WHERE published AND ($1::text IS NULL OR $1 = ANY(cats)) AND ($2::text IS NULL OR data::text ILIKE '%' || $2 || '%')
         ORDER BY story_date DESC, id LIMIT $3`,
        [desk, text, p.limit]
      )
      return { stories: rows.map(storyOut) }
    })
  })

  app.get('/stories/:key', async (req, reply) => {
    const { key } = z.object({ key: z.string().max(200) }).parse(req.params)
    // Null (no such story) is cached too, briefly, so a flood of bad addresses stays cheap.
    const story = await cached('content', `story:${key}`, 30, async () => {
      const row = await one('SELECT id, slug, data, version, updated_at FROM stories WHERE published AND (slug = $1 OR id = $1)', [key])
      return row ? storyOut(row) : null
    })
    if (!story) return reply.code(404).send({ error: 'No story at this address.' })
    reply.header('Cache-Control', 'public, max-age=15')
    return story
  })

  /**
   * Today's trends. With ?country=RW (or a country supplied by the proxy) the answer has three
   * levels: the country, its region, and global. `trends` is always the global list.
   */
  app.get('/trends', async (req, reply) => {
    const { country } = z.object({ country: z.string().max(3).optional() }).parse(req.query)
    const result = await trendLevels(country ?? countryFromHeaders(req.headers) ?? undefined)
    reply.header('Cache-Control', 'public, max-age=20').header('Vary', 'CF-IPCountry, X-Country-Code')
    return { generatedAt: new Date().toISOString(), country: result.country, levels: result.levels, trends: result.levels[result.levels.length - 1].trends }
  })

  /**
   * "Trending on the web": what Google searches, the world's news outlets and Wikipedia readers
   * show is trending, for a country, its region and worldwide. Kept apart from /trends, which
   * is the newsroom's own ranking. Every list names its source.
   */
  app.get('/web-trends', async (req, reply) => {
    const { country } = z.object({ country: z.string().max(3).optional() }).parse(req.query)
    reply.header('Cache-Control', 'public, max-age=60')
    return webTrends(country ?? countryFromHeaders(req.headers) ?? undefined)
  })

  /**
   * More on one trend, when a reader opens it: the places it is trending with each place's own
   * figure, the articles its source lists for it, other outlets' headlines kept here about it and,
   * for a Wikipedia reading, Wikipedia's summary and the article's daily views (webtrends/detail.ts).
   */
  app.get('/web-trends/detail', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const p = z.object({ source: z.enum(['google', 'gdelt', 'wikimedia']), title: z.string().trim().min(1).max(300) }).safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const found = await trendDetail(p.data.source, p.data.title)
    if (!found) return reply.code(404).send({ error: 'Not found.' })
    reply.header('Cache-Control', 'public, max-age=300')
    return found
  })

  /**
   * Search across what is live: stories as they stand in the database this second (so one
   * published a minute ago is found), the wire of the last two weeks, and the outside trend
   * lists. The words are sent in the body, not the address, so they are never written to the
   * server's request log; nothing about the search is stored here.
   */
  app.post('/search', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = z.object({ q: z.string().trim().min(2).max(80), country: z.string().max(3).optional() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Search for at least two letters.' })
    const terms = body.data.q.toLowerCase().split(/[^\p{L}\p{N}$%.]+/u).filter((t) => t.length > 0).slice(0, 8)
    if (!terms.length) return { stories: [], wire: [], web: [] }
    const like = terms.map((t) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    const country = body.data.country && /^[A-Za-z]{2}$/.test(body.data.country) ? body.data.country.toUpperCase() : countryFromHeaders(req.headers)
    const [stories, wire, web] = await Promise.all([
      q(
        `SELECT id, slug, data->>'h' AS h, data->>'st' AS st, data->'cats'->>0 AS cat, to_char(story_date, 'YYYY-MM-DD') AS d FROM stories
         WHERE published AND (data->>'h') || ' ' || (data->>'st') || ' ' || (data->>'what') || ' ' || coalesce(data->>'tags', '') || ' ' || coalesce(data->>'sub', '') ILIKE ALL($1)
         ORDER BY (data->>'h') ILIKE ALL($1) DESC, story_date DESC LIMIT 12`,
        [like]
      ),
      q("SELECT id, at, desk, cat, text, story_id, kind FROM wire_items WHERE at > now() - interval '14 days' AND text || ' ' || desk ILIKE ALL($1) ORDER BY at DESC LIMIT 6", [like]),
      searchWebTrends(terms, country),
    ])
    reply.header('Cache-Control', 'no-store')
    return { stories, wire: wire.map((w) => ({ id: Number(w.id), at: w.at, desk: w.desk, cat: w.cat, text: w.text, storyId: w.story_id ?? undefined, kind: w.kind })), web }
  })

  /**
   * Site search over our database: published stories and every headline from other outlets we
   * have kept (server/src/headlines/search.ts). `log=1` (sent by the site once a search settles)
   * counts it, privately, for "Searched on MirrorActu now"; the words are never logged with who
   * asked.
   */
  const siteSearch = z.object({
    q: z.string().trim().min(2).max(100),
    desk: z.enum(['world', 'africa', 'business', 'tech', 'climate', 'health', 'culture', 'sport', 'travel', 'hotels', 'lifestyle', 'fashion', 'beauty']).optional().or(z.literal('').transform(() => undefined)),
    country: z.string().trim().regex(/^[A-Za-z]{2}$/).transform((s) => s.toUpperCase()).optional().or(z.literal('').transform(() => undefined)),
    outlet: z.string().trim().max(120).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined)),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined)),
    sort: z.enum(['relevance', 'newest']).optional(),
    cursor: z.string().regex(/^\d{1,4}$/).optional(),
    log: z.literal('1').optional(),
  })
  app.get('/search', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (req, reply) => {
    const p = siteSearch.safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Search for at least two letters.' })
    // One network address is one searcher, and has a daily allowance of paid top-ups (headlines/engine.ts).
    const origin = reactionOrigin(req.ip)
    const answer = await siteSearchRun({ ...p.data, origin })
    if (p.data.log && !p.data.cursor && (answer.items.length || answer.stories.length)) {
      await recordSearch(p.data.q, origin).catch((e) => req.log.warn({ err: e?.message }, 'search count failed'))
    }
    reply.header('Cache-Control', 'no-store')
    return answer
  })
  app.get('/search/popular', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=60')
    return { items: await popularSearches(10) }
  })

  app.get('/wire', async (req) => {
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(100).default(40) }).parse(req.query)
    return { items: await recentWire(limit) }
  })

  /** The live wire as a stream: the last items first, then each new one the moment it is filed. */
  // Open streams, in all and per address: each holds a connection for as long as the reader stays.
  const streams = { all: 0, by: new Map<string, number>() }
  app.get('/wire/stream', async (req, reply) => {
    const ip = req.ip
    if (streams.all >= 5000 || (streams.by.get(ip) ?? 0) >= 20) return reply.code(429).send({ error: 'Too many open live streams.' })
    const backfill = await recentWire(40)
    streams.all++
    streams.by.set(ip, (streams.by.get(ip) ?? 0) + 1)
    reply.hijack()
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    const send = (event: string, data: unknown) => reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    send('backfill', backfill)
    openWireStreams.add(reply.raw)
    const off = onWire((item) => send('item', item))
    const beat = setInterval(() => reply.raw.write(': keep-alive\n\n'), 25000)
    req.raw.on('close', () => {
      clearInterval(beat)
      off()
      openWireStreams.delete(reply.raw)
      streams.all--
      const n = (streams.by.get(ip) ?? 1) - 1
      if (n > 0) streams.by.set(ip, n)
      else streams.by.delete(ip)
    })
  })

  /* ---------- Search engines and link previews (see ../seo.ts) ---------- */
  // The web server calls these for every page it serves, so they are not rate limited.
  const open = { config: { rateLimit: false as const } }
  // Only whether there is a query is passed on, and whether it is a comment's permalink (?c=<id>, never indexed).
  const pathOf = (req: { params: unknown; url: string }) => `/${String((req.params as any)['*'] ?? '')}${/[?&]c=\d/.test(req.url) ? '?c' : req.url.includes('?') ? '?' : ''}`
  app.get('/seo/head/*', open, async (req, reply) => reply.type('text/html; charset=utf-8').send(await headHtml(pathOf(req))))
  app.get('/seo/body/*', open, async (req, reply) => reply.type('text/html; charset=utf-8').send(await bodyHtml(pathOf(req))))
  app.get('/seo/robots.txt', open, async (_req, reply) => reply.type('text/plain; charset=utf-8').header('Cache-Control', 'public, max-age=3600').send(robotsTxt()))
  app.get('/seo/sitemap.xml', open, async (_req, reply) => reply.type('application/xml; charset=utf-8').header('Cache-Control', 'public, max-age=600').send(await sitemap()))
  app.get('/seo/news-sitemap.xml', open, async (_req, reply) => reply.type('application/xml; charset=utf-8').header('Cache-Control', 'public, max-age=600').send(await newsSitemap()))
  // IndexNow proves the site is ours with a file named after the key, holding the key.
  app.get('/seo/:file', open, async (req, reply) => {
    const key = config.seo.indexNowKey
    if (!key || (req.params as { file: string }).file !== `${key}.txt`) return reply.code(404).type('text/plain').send('Not found')
    return reply.type('text/plain; charset=utf-8').header('Cache-Control', 'public, max-age=86400').send(key)
  })
  app.get('/seo/feed.xml', open, async (_req, reply) => reply.type('application/rss+xml; charset=utf-8').header('Cache-Control', 'public, max-age=600').send(await feed()))

  /* ---------- Forms ---------- */

  app.post('/subscribe', strict, async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    const body = z.object({ email, source: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(), country: z.string().max(3).optional(), lang: z.string().max(8).optional() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Enter an email address such as name@example.com.' })
    const country = countryFromHeaders(req.headers) ?? (body.data.country && /^[A-Za-z]{2}$/.test(body.data.country) ? body.data.country.toUpperCase() : null)
    // The same answer whether or not the address was already there, so the form cannot be used to test who subscribes.
    await requestSubscription(body.data.email, { source: body.data.source, country, lang: body.data.lang })
    publish('subscribers')
    return { ok: true }
  })

  /* The links in the confirmation email and in every edition open a page on the site, and the
     page calls these. The token in the link is the reader's proof: no sign-in is involved. */
  const token = z.object({ token: z.string().min(16).max(120) })
  const gone = { error: 'This link is not valid any more. Sign up again from the site to get a new one.' }

  app.get('/subscription', strict, async (req, reply) => {
    const p = token.safeParse(req.query)
    const found = p.success ? await subscriptionStatus(p.data.token) : null
    return found ?? reply.code(404).send(gone)
  })

  app.post('/subscribe/confirm', strict, async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    const p = token.safeParse(req.body)
    const done = p.success ? await confirmSubscription(p.data.token) : null
    if (done) publish('subscribers')
    return done ?? reply.code(404).send(gone)
  })

  app.post('/unsubscribe', strict, async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    const p = token.safeParse(req.body)
    const done = p.success ? await unsubscribe(p.data.token) : null
    if (done) publish('subscribers')
    return done ?? reply.code(404).send(gone)
  })

  /* One-click unsubscribe (RFC 8058). The reader's mail program posts here when they press its
     own Unsubscribe button, so there is no page and no Origin header: the token decides. */
  app.register(async (hook) => {
    hook.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => done(null, body))
    hook.post('/unsubscribe/one-click', strict, async (req, reply) => {
      const p = z.object({ t: z.string().min(16).max(120) }).safeParse(req.query)
      if (p.success) await unsubscribe(p.data.t)
      return reply.code(200).send({ ok: true })
    })
  })

  /* Resend tells us here when an address bounces or a reader marks an email as spam. */
  app.register(resendWebhook)

  /** Exchange rates against the US dollar, refreshed twice a day. */
  app.get('/rates', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=3600')
    return rates()
  })

  app.post('/corrections', strict, async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    const body = z.object({ message: z.string().trim().min(5).max(4000), storyTitle: z.string().trim().max(300).optional(), email: email.optional().or(z.literal('')) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Describe what we should check, in at least a few words.' })
    const row = await one<{ id: string }>('INSERT INTO corrections (story_title, message, email) VALUES ($1, $2, $3) RETURNING id', [body.data.storyTitle || null, body.data.message, body.data.email || null])
    const reference = ref('C', row!.id)
    publish('inbox')
    // The reader's receipt names the story only if it is one of ours, and never repeats what was
    // typed: otherwise the form could be used to send anyone a message of the sender's choosing.
    const known = body.data.storyTitle ? await one("SELECT 1 FROM stories WHERE published AND data->>'h' = $1", [body.data.storyTitle]) : null
    // At most one receipt an hour to an address: the form takes any address, so it must not be a way to fill a stranger's inbox.
    const receipted = body.data.email ? await one("SELECT 1 FROM emails WHERE kind = 'correction.received' AND recipient = $1 AND at > now() - interval '1 hour'", [body.data.email]) : null
    if (body.data.email && !receipted) sendLater({ to: body.data.email, kind: 'correction.received', mail: T.correctionReceived({ site: siteUrl() }, { ref: reference, storyTitle: known ? body.data.storyTitle : undefined }) })
    const staffMail = T.staffNewCorrection({ site: siteUrl() }, deskUrl(), { ref: reference, storyTitle: body.data.storyTitle || undefined, message: body.data.message, email: body.data.email || undefined })
    for (const to of await newsroomAddresses()) sendLater({ to, kind: 'staff.correction', mail: staffMail, replyTo: body.data.email || undefined })
    return { ok: true, ref: reference }
  })

  app.post('/enquiries', strict, async (req, reply) => {
    // Advertiser offers are off until there are real advertisers (OFFERS_ENABLED).
    if (!config.offersEnabled) return reply.code(404).send({ error: 'Not found.' })
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    const body = z.object({ email, advertiserId: z.string().max(80), offerId: z.string().max(80) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Enter an email address such as name@example.com.' })
    const offer = offerFacts(body.data.advertiserId, body.data.offerId)
    if (!offer) return reply.code(400).send({ error: 'That offer is no longer listed.' })
    const row = await one<{ id: string }>('INSERT INTO enquiries (advertiser_id, offer_id, email) VALUES ($1, $2, $3) RETURNING id', [body.data.advertiserId, body.data.offerId, body.data.email])
    const reference = ref('E', row!.id)
    publish('inbox')
    sendLater({ to: body.data.email, kind: 'enquiry.received', mail: T.enquiryReceived({ site: siteUrl() }, { ref: reference, offer }) })
    const staffMail = T.staffNewEnquiry({ site: siteUrl() }, deskUrl(), { ref: reference, offer, email: body.data.email })
    for (const to of await newsroomAddresses()) sendLater({ to, kind: 'staff.enquiry', mail: staffMail, replyTo: body.data.email })
    return { ok: true, ref: reference }
  })

  /**
   * Readership. The site only calls this for readers who allowed measurement. It records the
   * page and story, never the IP address: the visitor id is a daily hash that cannot be reversed.
   */
  app.post('/events', { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    // Respect "do not track" style signals even if the page called us.
    if (req.headers['sec-gpc'] === '1') return reply.code(204).send()
    const body = z
      .object({
        type: z.enum(['view', 'page', 'click', 'search', 'time']),
        storyId: z.string().max(80).optional(),
        path: z.string().max(300),
        country: z.string().max(3).optional(),
        lang: z.string().max(8).optional(),
        /** What was clicked, or the words searched for */
        label: z.string().trim().max(80).optional(),
        /** The site the reader came from: a host name only, never a full address */
        ref: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]{1,80}$/).optional(),
        value: z.number().int().min(0).max(100000).optional(),
        /** Broad categories only, chosen from fixed lists */
        device: z.enum(['phone', 'tablet', 'desktop']).optional(),
        os: z.enum(['Android', 'iOS', 'Windows', 'macOS', 'Linux', 'ChromeOS', 'Other']).optional(),
        browser: z.enum(['Chrome', 'Safari', 'Firefox', 'Edge', 'Opera', 'Samsung Internet', 'Other']).optional(),
        /** A random code for this one visit, made by the reader's browser */
        visit: z.string().regex(/^[a-z0-9]{10,24}$/).optional(),
      })
      .safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Bad event.' })
    const b = body.data
    // Only the page's path is kept: anything after "?" could carry something personal.
    const path = b.path.split(/[?#]/)[0]
    await q('INSERT INTO events (type, story_id, path, country, lang, visitor, label, ref, value, device, os, browser, visit) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)', [b.type, b.storyId ?? null, path, countryFromHeaders(req.headers) ?? (b.country && /^[A-Za-z]{2}$/.test(b.country) ? b.country.toUpperCase() : null), b.lang ?? null, visitorHash(req), b.label || null, b.ref || null, b.type === 'time' ? Math.min(b.value ?? 0, 3600) : (b.value ?? null), b.device ?? null, b.os ?? null, b.browser ?? null, b.visit ?? null])
    // The dashboard sees it as it happens. No reader code is included. (Time on a page is a
    // measurement, not a request, so it is not announced.)
    if (b.type !== 'time') publish('event', { at: new Date().toISOString(), type: b.type, path, label: b.label || null, ref: b.ref || null, value: b.value ?? null, country: countryFromHeaders(req.headers) ?? (b.country && /^[A-Za-z]{2}$/.test(b.country) ? b.country.toUpperCase() : null), lang: b.lang ?? null, device: b.device ?? null, os: b.os ?? null, browser: b.browser ?? null, visit: b.visit ?? null })
    return reply.code(204).send()
  })
}
