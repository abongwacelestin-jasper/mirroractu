/**
 * Reader accounts and comments, on the public site.
 *
 *   /api/v1/account/…              sign in by emailed link, the account, export, deletion
 *   /api/v1/stories/:key/comments          a story's conversation, and posting to it
 *   /api/v1/headlines/item/:id/comments    the same for a headline from another outlet (/news/:id)
 *   /api/v1/comments/…                     counts, a comment in context, active discussions,
 *                                          editing, deleting, liking, reporting, appealing
 *
 * Kept out of /auth and /admin on purpose: those paths do not exist on the public site.
 * Everything that changes data must come from the site (Origin check) and, except reports,
 * needs a signed-in reader. Answers about a reader are never cached by anyone else.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'

import { MAX_CHARS, cleanDoc, isKind } from '../../../src/lib/readerState'

import { sameOrigin, visitorHash } from '../auth'
import { publish } from '../bus'
import { bump, cached } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { checkComment } from '../comments/filter'
import { EDIT_MINUTES, commentContext, commentsChanged, counts, discussions, ensureHeadlineThread, headlineTarget, holdReasons, ipHash, liveKeyOf, mine, ownOut, postingLimit, report, setLike, storyTarget, targetColumns, thread, tidy } from '../comments/service'
import { SIGNIN_SECONDS, cleanName, deleteAccount, exportAccount, nameProblem, peekSignIn, requestSignIn, signInMark, verifySignIn, verifySignInCode } from '../readers/service'
import { joinState, readState } from '../readers/state'
import { type Reader, currentReader, endReaderSession, isMuted, newSecret, renewReaderSession, startReaderSession } from '../readers/session'

const email = z.string().trim().toLowerCase().email().max(254)
const notSite = { error: 'Request did not come from the MirrorActu site.' }
const commentBody = z.string().max(4000).transform(tidy).pipe(z.string().min(2, 'Write at least two characters.').max(2000, 'Keep it under 2,000 characters.'))
const id = z.object({ id: z.coerce.number().int().positive() })

/** The browser that asked for a sign-in link, for as long as the link lasts (readers/service.ts, signInMark). */
const SIGNIN_COOKIE = 'ma_signin'
const signInCookie = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: config.production, maxAge: SIGNIN_SECONDS }

/** Private answers: never stored by a browser cache, proxy or CDN. */
const priv = (reply: FastifyReply) => reply.header('Cache-Control', 'private, no-store')

/** What the site may know about its own reader. */
const me = (r: Reader) => ({
  id: Number(r.id),
  email: r.email,
  displayName: r.displayName,
  status: isMuted(r) ? 'muted' : r.status === 'banned' ? 'banned' : 'active',
  mutedUntil: isMuted(r) ? r.mutedUntil : null,
  trusted: r.trust === 'trusted',
  isSubscriber: r.isSubscriber,
  termsVersion: r.termsVersion,
  createdAt: r.createdAt,
})

export async function readerRoutes(app: FastifyInstance) {
  /** Guard for reader-only changes: from the site, and signed in. */
  const signedIn = async (req: FastifyRequest, reply: FastifyReply) => {
    priv(reply)
    if (req.method !== 'GET' && !sameOrigin(req)) return reply.code(403).send(notSite)
    const reader = await currentReader(req)
    if (!reader) return reply.code(401).send({ error: 'Sign in to continue.', code: 'signin_required' })
  }
  const readerOf = (req: FastifyRequest) => (req as any).reader as Reader

  /* ---------- Signing in ---------- */

  app.post('/account/signin', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    priv(reply)
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    const body = z
      .object({ email, next: z.string().max(200).optional(), subscribe: z.boolean().default(false), acceptTerms: z.literal(true), over18: z.literal(true), lang: z.string().max(8).optional() })
      .safeParse(req.body)
    if (!body.success) {
      const field = body.error.issues[0]?.path[0]
      return reply.code(400).send({ error: field === 'over18' ? 'You must be 18 or over to have a reader account.' : field === 'acceptTerms' ? 'Accept the terms and community guidelines to continue.' : 'Enter an email address such as name@example.com.' })
    }
    // The same answer whether or not the address has an account, or was sent a link a moment ago.
    const token = await requestSignIn(body.data.email, body.data)
    // Mark this browser as the one that asked (readers/service.ts, signInMark). A cookie is set
    // every time, new link or not, so the answer still says nothing about the address.
    const kept = req.cookies[SIGNIN_COOKIE]
    reply.setCookie(SIGNIN_COOKIE, token ? signInMark(token) : kept && /^[a-f0-9]{64}$/.test(kept) ? kept : signInMark(newSecret()), signInCookie)
    return { ok: true }
  })

  /** The page the emailed link opens sends the token here. A link opened only by a mail scanner does nothing. */
  app.post('/account/verify', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
    priv(reply)
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    const p = z.object({ token: z.string().min(20).max(100), confirm: z.boolean().optional() }).safeParse(req.body)
    const expired = { error: 'This sign-in link has expired or was already used. Ask for a new one.' }
    // Opened somewhere other than the browser that asked for it (or sent by somebody else): the
    // page asks "Sign in as …?" first, and only sends the token again, confirmed, on a yes.
    if (p.success && !p.data.confirm && req.cookies[SIGNIN_COOKIE] !== signInMark(p.data.token)) {
      const whose = await peekSignIn(p.data.token)
      return whose ? { ok: false, confirm: true, email: whose.email } : reply.code(404).send(expired)
    }
    const done = p.success ? await verifySignIn(p.data.token) : null
    if (!done) return reply.code(404).send(expired)
    reply.clearCookie(SIGNIN_COOKIE, { path: '/' })
    await startReaderSession(reply, done.readerId, req.headers['user-agent'])
    return { ok: true, next: done.next }
  })

  /** The 6-digit code from the sign-in email, typed where the reader asked for it. */
  app.post('/account/verify-code', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    priv(reply)
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    const p = z.object({ email, code: z.string().trim().regex(/^\d{6}$/) }).safeParse(req.body)
    const done = p.success ? await verifySignInCode(p.data.email, p.data.code) : null
    if (!done) return reply.code(400).send({ error: 'That code is not right, or it has expired. Check the newest email, or ask for a new one.' })
    reply.clearCookie(SIGNIN_COOKIE, { path: '/' })
    await startReaderSession(reply, done.readerId, req.headers['user-agent'])
    return { ok: true, next: done.next }
  })

  app.post('/account/signout', async (req, reply) => {
    priv(reply)
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    await endReaderSession(req, reply)
    return { ok: true }
  })

  /* ---------- The account ---------- */

  /** Who is signed in (or null), and how comments work here. */
  app.get('/account/me', async (req, reply) => {
    priv(reply)
    const reader = await currentReader(req)
    // The site asks this on every visit: a good moment to keep a regular reader signed in.
    if (reader) await renewReaderSession(req, reply)
    const blocked = reader ? (await q('SELECT blocked_id FROM reader_blocks WHERE reader_id = $1', [reader.id])).map((b) => Number(b.blocked_id)) : []
    return { reader: reader ? me(reader) : null, blocked, comments: { enabled: config.comments, posting: config.commentsPosting, termsVersion: config.termsVersion } }
  })

  app.patch('/account/me', { preHandler: signedIn, config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = z.object({ displayName: z.string().max(80) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Choose a display name.' })
    const problem = nameProblem(body.data.displayName)
    if (problem) return reply.code(400).send({ error: problem })
    const name = cleanName(body.data.displayName)
    const taken = await one('SELECT 1 FROM readers WHERE lower(display_name) = lower($1) AND id <> $2', [name, readerOf(req).id])
    if (taken) return reply.code(409).send({ error: 'Someone already uses that name. Choose another.' })
    await q('UPDATE readers SET display_name = $2 WHERE id = $1', [readerOf(req).id, name])
    // The name shows on every published comment.
    await bump('comments')
    return { ok: true, displayName: name }
  })

  app.get('/account/comments', { preHandler: signedIn }, async (req) => {
    const rows = await q(
      `SELECT c.id, c.parent_id, c.root_id, c.body, c.status, c.created_at, c.edited_at, c.moderation_note, c.appeal IS NOT NULL AS appealed,
         c.story_id, c.headline_id, s.slug, s.data->>'h' AS story, h.title AS headline_title, h.source_name
       FROM comments c LEFT JOIN stories s ON s.id = c.story_id LEFT JOIN headline_threads h ON h.id = c.headline_id
       WHERE c.reader_id = $1 AND c.status <> 'deleted' AND (s.id IS NOT NULL OR h.id IS NOT NULL) ORDER BY c.id DESC LIMIT 200`,
      [readerOf(req).id]
    )
    // Where each comment is: one of our stories, or a headline from another outlet.
    return {
      comments: rows.map((r) => ({
        ...ownOut(r),
        page: r.story_id ? { kind: 'story', title: r.story, path: `/story/${r.slug}`, outlet: null } : { kind: 'headline', title: r.headline_title, path: `/news/${r.headline_id}`, outlet: r.source_name ?? null },
      })),
    }
  })

  app.get('/account/export', { preHandler: signedIn, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    reply.header('Content-Disposition', 'attachment; filename="mirroractu-account.json"')
    return exportAccount(readerOf(req).id)
  })

  app.delete('/account/me', { preHandler: signedIn, config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    await deleteAccount(readerOf(req).id)
    await endReaderSession(req, reply)
    return { ok: true }
  })

  /* ---------- Habits kept with the account ---------- */

  /**
   * Saved stories and headlines, followed desks, what For you has learned and the streak, so a
   * signed-in reader finds them on another device. One document per kind (readers/state.ts).
   */
  app.get('/account/state', { preHandler: signedIn, config: { rateLimit: { max: 120, timeWindow: '10 minutes' } } }, async (req) => ({ state: await readState(readerOf(req).id) }))

  /** The browser sends its copy of one kind; it is joined with the stored copy, never written over it. The answer is the result. */
  app.put('/account/state/:kind', { preHandler: signedIn, bodyLimit: 256 * 1024, config: { rateLimit: { max: 240, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const kind = (req.params as { kind?: string }).kind
    if (!isKind(kind)) return reply.code(404).send({ error: 'Nothing is kept under that name.' })
    const sent = (req.body as { data?: unknown } | null)?.data
    if (JSON.stringify(sent ?? null).length > MAX_CHARS[kind]) return reply.code(413).send({ error: 'That is more than an account can keep.' })
    const doc = cleanDoc(kind, sent, Date.now())
    if (!doc) return reply.code(400).send({ error: 'Bad request.' })
    return { data: await joinState(readerOf(req).id, kind, doc) }
  })

  /** Hide one reader's comments from yourself. The other reader is not told. */
  app.post('/account/blocks/:id', { preHandler: signedIn }, async (req, reply) => {
    const { id: other } = id.parse(req.params)
    if (other === readerOf(req).id) return reply.code(400).send({ error: 'You cannot block yourself.' })
    const n = await one<{ n: string }>('SELECT count(*) AS n FROM reader_blocks WHERE reader_id = $1', [readerOf(req).id])
    if (Number(n?.n) >= 500) return reply.code(400).send({ error: 'You have blocked 500 readers, the most allowed.' })
    await q('INSERT INTO reader_blocks (reader_id, blocked_id) SELECT $1, id FROM readers WHERE id = $2 ON CONFLICT DO NOTHING', [readerOf(req).id, other])
    return { ok: true }
  })
  app.delete('/account/blocks/:id', { preHandler: signedIn }, async (req) => {
    const { id: other } = id.parse(req.params)
    await q('DELETE FROM reader_blocks WHERE reader_id = $1 AND blocked_id = $2', [readerOf(req).id, other])
    return { ok: true }
  })

  /* ---------- Reading comments ---------- */

  /**
   * The same routes for both kinds of page a conversation can be on:
   *   /stories/:key/comments          one of our stories (by slug or id)
   *   /headlines/item/:id/comments    a headline from another outlet (/news/:id)
   */
  const kinds = [
    { base: '/stories/:key', param: 'key', find: (k: string) => storyTarget(k), missing: 'No story at this address.', closed: 'Comments on this story are closed.' },
    { base: '/headlines/item/:id', param: 'id', find: (k: string) => headlineTarget(k), missing: 'No headline at this address.', closed: 'The discussion of this headline is closed.' },
  ] as const
  const keyOf = (req: FastifyRequest, param: string) => z.string().max(200).parse((req.params as Record<string, unknown>)[param])
  const sortQuery = z.object({ cursor: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(), sort: z.enum(['newest', 'oldest', 'top']).default('newest') })

  for (const k of kinds) {
    app.get(`${k.base}/comments`, async (req, reply) => {
      const key = keyOf(req, k.param)
      const p = sortQuery.safeParse(req.query)
      if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
      if (!config.comments) return { mode: 'off', comments: [], total: 0, nextCursor: null }
      const target = await k.find(key)
      if (!target || !target.available) return reply.code(404).send({ error: k.missing })
      if (target.mode === 'off') return { mode: 'off', comments: [], total: 0, nextCursor: null }
      reply.header('Cache-Control', 'public, max-age=10')
      // Comments on other outlets' headlines are not our reporting: keep them out of search results.
      if (target.kind === 'headline') reply.header('X-Robots-Tag', 'noindex')
      // Published comments only, so the cached answer is the same for everyone.
      const page = await cached('comments', `${target.live}:${p.data.sort}:${p.data.cursor ?? 0}`, 15, () => thread(target, p.data.sort, p.data.cursor))
      return { mode: target.mode, posting: config.commentsPosting, tier: target.tier, ...page }
    })

    /** The reader's own comments here that others cannot see (waiting, or not published), and what they liked. Never cached. */
    app.get(`${k.base}/comments/mine`, async (req, reply) => {
      priv(reply)
      const reader = await currentReader(req)
      if (!reader) return { comments: [], liked: [] }
      const target = await k.find(keyOf(req, k.param))
      return target ? await mine(target, reader.id) : { comments: [], liked: [] }
    })

    app.post(`${k.base}/comments`, { preHandler: signedIn, config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
      const reader = readerOf(req)
      if (!config.comments) return reply.code(403).send({ error: 'Comments are switched off.' })
      const parsed = z.object({ body: commentBody, parentId: z.coerce.number().int().positive().optional() }).safeParse(req.body)
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Write your comment first.' })
      const { body, parentId } = parsed.data

      if (reader.status === 'banned') return reply.code(403).send({ error: 'Your account can no longer post comments.' })
      if (isMuted(reader)) return reply.code(403).send({ error: reader.mutedUntil ? `You can post again from ${new Date(reader.mutedUntil).toUTCString().slice(0, 22)} UTC.` : 'Your account cannot post comments at the moment.' })
      if (!reader.displayName) return reply.code(400).send({ error: 'Choose a display name first.', code: 'name_required' })
      if (config.commentsPosting === 'subscribers' && !reader.isSubscriber) return reply.code(403).send({ error: 'Comments are open to morning email subscribers. Confirm your subscription with this address to join in.', code: 'subscribers_only' })

      const target = await k.find(keyOf(req, k.param))
      if (!target || !target.available || target.mode === 'off') return reply.code(404).send({ error: k.missing })
      if (target.mode === 'closed') return reply.code(403).send({ error: k.closed })
      const where = targetColumns(target)

      let rootId: number | null = null
      if (parentId) {
        const parent = await one<{ id: string; root_id: string | null; story_id: string | null; headline_id: string | null; status: string }>('SELECT id, root_id, story_id, headline_id, status FROM comments WHERE id = $1', [parentId])
        if (!parent || parent.story_id !== where.story_id || parent.headline_id !== where.headline_id || parent.status !== 'published') return reply.code(400).send({ error: 'That comment is no longer there to reply to.' })
        // Any depth: parent_id is the comment answered, root_id the top of its thread.
        rootId = Number(parent.root_id ?? parent.id)
      }

      const limited = await postingLimit(reader, body)
      if (limited) return reply.code(429).send({ error: limited })

      const check = await checkComment(body)
      if (check.verdict === 'reject') return reply.code(400).send({ error: 'This comment cannot be posted: it contains words our community guidelines do not allow.', code: 'rejected' })
      // The first comment on a headline keeps a copy of it, so the discussion outlives the headline.
      if (target.kind === 'headline' && !(await ensureHeadlineThread(target.id))) return reply.code(404).send({ error: k.missing })
      const reasons = [...check.reasons, ...holdReasons(reader, target)]
      const status = reasons.length ? 'pending' : 'published'
      const row = await one(
        'INSERT INTO comments (story_id, headline_id, parent_id, root_id, reader_id, body, status, hold_reasons, ip_hash) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, parent_id, root_id, body, status, created_at, edited_at',
        [where.story_id, where.headline_id, parentId ?? null, rootId, reader.id, body, status, reasons, ipHash(req.ip)]
      )
      if (status === 'published') await commentsChanged(target.live, Number(row!.id))
      // Staff hear that the queue grew. The text is not sent.
      else publish('moderation')
      return { comment: ownOut(row) }
    })
  }

  /** One comment in its thread, for a permalink (?c=<id>). Published comments only, so shared and cached. */
  app.get('/comments/:id/context', async (req, reply) => {
    const { id: cid } = id.parse(req.params)
    if (!config.comments) return reply.code(404).send({ error: 'Comments are switched off.' })
    const found = await cached('comments', `ctx:${cid}`, 15, () => commentContext(cid))
    if (!found) return reply.code(404).send({ error: 'That comment is not there any more.' })
    reply.header('Cache-Control', 'public, max-age=10')
    reply.header('X-Robots-Tag', 'noindex')
    return found
  })

  app.get('/comments/counts', async (req, reply) => {
    const { ids } = z.object({ ids: z.string().max(2000) }).parse(req.query)
    const list = [...new Set(ids.split(',').map((s) => s.trim()).filter((s) => /^[\w-]{1,80}$/.test(s)))].sort().slice(0, 50)
    reply.header('Cache-Control', 'public, max-age=30')
    if (!config.comments || !list.length) return { counts: {} }
    return { counts: await cached('comments', `counts:${list.join(',')}`, 30, () => counts(list)) }
  })

  /** Conversations with the newest (sort=active) or the most (sort=most) published comments this week, stories and headlines alike. */
  app.get('/comments/discussions', async (req, reply) => {
    const p = z.object({ sort: z.enum(['active', 'most']).default('active'), limit: z.coerce.number().int().min(1).max(30).default(8) }).safeParse(req.query)
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    reply.header('Cache-Control', 'public, max-age=30')
    if (!config.comments) return { discussions: [] }
    return { discussions: await cached('comments', `discussions:${p.data.sort}:${p.data.limit}`, 30, () => discussions(p.data.sort, p.data.limit)) }
  })

  /* ---------- Writing ---------- */

  app.patch('/comments/:id', { preHandler: signedIn, config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { id: cid } = id.parse(req.params)
    const parsed = z.object({ body: commentBody }).safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Write your comment first.' })
    const reader = readerOf(req)
    if (reader.status === 'banned' || isMuted(reader)) return reply.code(403).send({ error: 'Your account cannot change comments at the moment.' })
    const c = await one('SELECT c.*, s.tier FROM comments c LEFT JOIN stories s ON s.id = c.story_id WHERE c.id = $1 AND c.reader_id = $2', [cid, reader.id])
    if (!c || !['pending', 'published'].includes(c.status)) return reply.code(404).send({ error: 'That comment cannot be changed.' })
    if (Date.now() - new Date(c.created_at).getTime() > EDIT_MINUTES * 60000) return reply.code(403).send({ error: `Comments can be changed for ${EDIT_MINUTES} minutes after posting.` })
    const check = await checkComment(parsed.data.body)
    if (check.verdict === 'reject') return reply.code(400).send({ error: 'This comment cannot be posted: it contains words our community guidelines do not allow.', code: 'rejected' })
    const reasons = [...check.reasons, ...holdReasons(reader, { tier: c.tier ?? 'normal' })]
    // A published comment that now needs a look goes back to the queue.
    const status = c.status === 'pending' || reasons.length ? 'pending' : 'published'
    const row = await one('UPDATE comments SET body = $2, edited_at = now(), status = $3, hold_reasons = $4 WHERE id = $1 RETURNING id, parent_id, root_id, body, status, created_at, edited_at', [cid, parsed.data.body, status, status === 'pending' ? reasons : []])
    if (c.status === 'published') await commentsChanged(liveKeyOf(c), cid)
    if (status === 'pending') publish('moderation')
    return { comment: ownOut(row) }
  })

  app.delete('/comments/:id', { preHandler: signedIn }, async (req, reply) => {
    const { id: cid } = id.parse(req.params)
    // Replies under it stay; the comment itself becomes a "deleted" marker for them (comments/service.ts).
    const c = await one("UPDATE comments SET status = 'deleted', edited_at = now() WHERE id = $1 AND reader_id = $2 AND status IN ('pending', 'published', 'rejected', 'removed') RETURNING story_id, headline_id", [cid, readerOf(req).id])
    if (!c) return reply.code(404).send({ error: 'That comment is not there any more.' })
    await commentsChanged(liveKeyOf(c), cid)
    publish('moderation')
    return { ok: true }
  })

  /** Like a comment, or stop liking it: signed-in readers, once each, from the site. Feeds the "Top" order. */
  app.post('/comments/:id/like', { preHandler: signedIn, config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { id: cid } = id.parse(req.params)
    const body = z.object({ on: z.boolean() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Bad request.' })
    const reader = readerOf(req)
    if (reader.status === 'banned') return reply.code(403).send({ error: 'Your account can no longer take part in comments.' })
    const r = await setLike(cid, reader.id, body.data.on)
    if ('error' in r) return reply.code(r.error === 'own' ? 400 : 404).send({ error: r.error === 'own' ? 'You cannot like your own comment.' : 'That comment is not there any more.' })
    return r
  })

  /** Anyone may report a comment, signed in or not; one report per person per comment. */
  app.post('/comments/:id/report', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req, reply) => {
    priv(reply)
    if (!sameOrigin(req)) return reply.code(403).send(notSite)
    const { id: cid } = id.parse(req.params)
    const body = z.object({ reason: z.enum(['spam', 'abuse', 'hate', 'harassment', 'misinformation', 'illegal', 'other']), note: z.string().trim().max(500).optional() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Choose a reason.' })
    const reader = await currentReader(req)
    const c = await one<{ reader_id: string | null }>("SELECT reader_id FROM comments WHERE id = $1 AND status = 'published'", [cid])
    if (!c) return reply.code(404).send({ error: 'That comment is not there any more.' })
    if (reader && String(c.reader_id) === String(reader.id)) return reply.code(400).send({ error: 'You cannot report your own comment. You can delete it instead.' })
    await report(cid, reader ? `r:${reader.id}` : `v:${visitorHash(req)}`, body.data.reason, body.data.note)
    return { ok: true }
  })

  /** The author of a rejected or removed comment may ask, once, for it to be looked at again. */
  app.post('/comments/:id/appeal', { preHandler: signedIn, config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const { id: cid } = id.parse(req.params)
    const body = z.object({ text: z.string().trim().min(10, 'Explain in at least a few words.').max(1000) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: body.error.issues[0]?.message ?? 'Explain why it should be published.' })
    const c = await one("UPDATE comments SET appeal = $3, appealed_at = now() WHERE id = $1 AND reader_id = $2 AND status IN ('rejected', 'removed') AND appeal IS NULL RETURNING id", [cid, readerOf(req).id, body.data.text])
    if (!c) return reply.code(400).send({ error: 'This decision cannot be appealed, or was appealed already.' })
    publish('moderation')
    return { ok: true }
  })
}
