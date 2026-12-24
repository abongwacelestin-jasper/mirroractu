/**
 * Readers' reviews and ratings of MirrorActu, over HTTP (contract: src/live/reviewsApi.ts).
 *
 *   GET    /api/v1/reviews/summary               public, cached: count, average, distribution, aspects
 *   GET    /api/v1/reviews?sort=&before=&limit=  public: published reviews only, those with words first
 *   GET    /api/v1/reviews/mine                  signed-in reader: their own review, with its status
 *   PUT    /api/v1/reviews/mine                  signed-in reader, from the site: write or change it
 *   DELETE /api/v1/reviews/mine                  signed-in reader, from the site
 *   POST   /api/v1/reviews/:id/helpful           signed-in reader, from the site: toggles
 *   POST   /api/v1/reviews/:id/report            from the site, signed in or not: { reason }
 *
 *   GET    /api/v1/admin/reviews?status=         staff: pending | reported | published | hidden
 *   POST   /api/v1/admin/reviews/:id/status      staff: { status: 'published' | 'hidden', note? }
 *   PUT    /api/v1/admin/reviews/:id/reply       staff: { text } (empty takes the reply away)
 *
 * Writing follows comments (routes/readers.ts): the request must come from the site (Origin
 * check) and, except a report, from a signed-in reader who is not banned or muted.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'

import { audit, sameOrigin, userOf, visitorHash } from '../auth'
import { tidy } from '../comments/service'
import { type Reader, currentReader, isMuted } from '../readers/session'
import { countryFromHeaders } from '../trends'
import { PAGE_DEFAULT, PAGE_MAX, QUEUES, REPLY_MAX, SORTS, cachedPage, cleanInput, decodeCursor, deleteReview, helpfulMarks, myReview, reportReview, reviewQueue, saveReview, setReply, setStatus, summary, toggleHelpful } from './service'

const notSite = { error: 'Request did not come from the MirrorActu site.' }
const priv = (reply: FastifyReply) => reply.header('Cache-Control', 'private, no-store')
const idOf = (req: FastifyRequest) => {
  const p = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) }).safeParse(req.params)
  return p.success ? p.data.id : null
}
const listQuery = z.object({
  sort: z.enum(SORTS as [string, ...string[]]).optional().or(z.literal('')),
  before: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_MAX).optional(),
})

export async function reviewsRoutes(app: FastifyInstance) {
  /** Guard for reader-only routes: from the site, and signed in. The same as for comments. */
  const signedIn = async (req: FastifyRequest, reply: FastifyReply) => {
    priv(reply)
    if (req.method !== 'GET' && !sameOrigin(req)) return reply.code(403).send(notSite)
    const reader = await currentReader(req)
    if (!reader) return reply.code(401).send({ error: 'Sign in to continue.', code: 'signin_required' })
  }
  const readerOf = (req: FastifyRequest) => (req as any).reader as Reader

  app.get('/reviews/summary', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=30')
    return summary()
  })

  app.get('/reviews', async (req, reply) => {
    const p = listQuery.safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const before = p.data.before ?? ''
    if (before && !decodeCursor(before)) return reply.code(400).send({ error: 'Bad request.' })
    // Published reviews only, so the cached page is the same for everyone.
    const page = await cachedPage((p.data.sort || 'helpful') as (typeof SORTS)[number], before, p.data.limit ?? PAGE_DEFAULT)
    reply.header('Vary', 'Cookie')
    const reader = await currentReader(req)
    if (!reader) {
      reply.header('Cache-Control', 'public, max-age=10')
      return page
    }
    // Which of them this reader marked helpful: theirs alone, never cached by anyone else.
    priv(reply)
    const marks = await helpfulMarks(reader.id, page.reviews.map((r) => r.id))
    return { ...page, reviews: page.reviews.map((r) => ({ ...r, mine: marks.has(r.id) })) }
  })

  app.get('/reviews/mine', { preHandler: signedIn }, async (req) => ({ review: await myReview(readerOf(req).id) }))

  app.put('/reviews/mine', { preHandler: signedIn, bodyLimit: 16 * 1024, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const reader = readerOf(req)
    if (reader.status === 'banned') return reply.code(403).send({ error: 'Your account can no longer post reviews.' })
    if (isMuted(reader)) return reply.code(403).send({ error: reader.mutedUntil ? `You can post again from ${new Date(reader.mutedUntil).toUTCString().slice(0, 22)} UTC.` : 'Your account cannot post reviews at the moment.' })
    const input = cleanInput(req.body)
    if (!input.ok) return reply.code(400).send({ error: input.error })
    // The edition the reader is using, when the site says so; otherwise where the request came from.
    const sent = String((req.body as { country?: unknown } | null)?.country ?? '').trim().toUpperCase()
    const country = /^[A-Z]{2}$/.test(sent) ? sent : countryFromHeaders(req.headers)
    const r = await saveReview(reader, input.value, country)
    if ('error' in r) return reply.code(r.status).send({ error: r.error, code: r.code })
    return r
  })

  app.delete('/reviews/mine', { preHandler: signedIn, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    await deleteReview(readerOf(req).id)
    return { ok: true }
  })

  app.post('/reviews/:id/helpful', { preHandler: signedIn, config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const id = idOf(req)
    if (!id) return reply.code(404).send({ error: 'That review is not there any more.' })
    const reader = readerOf(req)
    if (reader.status === 'banned') return reply.code(403).send({ error: 'Your account can no longer take part in reviews.' })
    const r = await toggleHelpful(id, reader.id)
    if ('error' in r) return reply.code(r.error === 'own' ? 400 : 404).send({ error: r.error === 'own' ? 'You cannot mark your own review as helpful.' : 'That review is not there any more.' })
    return r
  })

  /** Anyone may report a review, signed in or not; one report per person per review. */
  app.post('/reviews/:id/report', { bodyLimit: 8 * 1024, config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req, reply) => {
    priv(reply)
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    const id = idOf(req)
    if (!id) return reply.code(404).send({ error: 'That review is not there any more.' })
    const body = z.object({ reason: z.string().max(2000).transform(tidy).pipe(z.string().min(1).max(500)) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Say what is wrong with this review, in up to 500 characters.' })
    const reader = await currentReader(req)
    if (reader) {
      const own = await myReview(reader.id)
      if (own && own.id === String(id)) return reply.code(400).send({ error: 'You cannot report your own review. You can delete it instead.' })
    }
    const r = await reportReview(id, reader ? `r:${reader.id}` : `v:${visitorHash(req)}`, body.data.reason)
    if (r === 'gone') return reply.code(404).send({ error: 'That review is not there any more.' })
    return { ok: true }
  })
}

/** For staff. Registered inside the dashboard API (routes/admin.ts): behind the admin gateway and a staff sign-in. */
export async function reviewsAdminRoutes(admin: FastifyInstance) {
  admin.get('/reviews', async (req) => {
    const p = z.object({ status: z.enum(QUEUES).default('pending'), limit: z.coerce.number().int().min(1).max(200).default(100) }).parse(req.query)
    return reviewQueue(p)
  })

  admin.post('/reviews/:id/status', { config: { rateLimit: { max: 120, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const id = idOf(req)
    const body = z.object({ status: z.enum(['published', 'hidden']), note: z.string().trim().max(500).optional() }).safeParse(req.body)
    if (!id || !body.success) return reply.code(400).send({ error: 'Choose publish or hide.' })
    const changed = await setStatus(id, body.data.status, userOf(req).id)
    if (!changed) return reply.code(404).send({ error: `No such review, or it is already ${body.data.status}.` })
    await audit(userOf(req), `review.${body.data.status}`, String(id), { note: body.data.note })
    return { ok: true }
  })

  admin.put('/reviews/:id/reply', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const id = idOf(req)
    const body = z.object({ text: z.string().max(4000).transform(tidy).pipe(z.string().max(REPLY_MAX)) }).safeParse(req.body)
    if (!id || !body.success) return reply.code(400).send({ error: `Write the reply in up to ${REPLY_MAX.toLocaleString('en-GB')} characters.` })
    if (!(await setReply(id, body.data.text))) return reply.code(404).send({ error: 'No such review.' })
    await audit(userOf(req), body.data.text ? 'review.reply' : 'review.reply_removed', String(id))
    return { ok: true }
  })
}
