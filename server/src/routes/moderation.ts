/**
 * Comment moderation, for staff. Registered inside the dashboard API (routes/admin.ts), so
 * every route here is behind the admin gateway and needs a signed-in member of staff. Every
 * decision is written to the audit log; rejecting or removing a comment needs a reason, which
 * is sent to its author with a way to appeal.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { audit, requireUser, userOf } from '../auth'
import { publish } from '../bus'
import { bump } from '../cache'
import { one, q } from '../db'
import { forgetCustomTerms } from '../comments/filter'
import { type ModAction, moderate } from '../comments/service'

const QUEUES = ['pending', 'reported', 'published', 'rejected', 'removed', 'appealed'] as const

export async function moderationRoutes(admin: FastifyInstance) {
  /** The queue, and how many are waiting in each tab. */
  admin.get('/comments', async (req) => {
    const p = z
      .object({ status: z.enum(QUEUES).default('pending'), story: z.string().max(200).optional(), reader: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(200).default(100) })
      .parse(req.query)
    const where =
      p.status === 'reported' ? "$1::text = 'reported' AND c.report_count > 0 AND c.status IN ('pending', 'published')"
      : p.status === 'appealed' ? "$1::text = 'appealed' AND c.appeal IS NOT NULL AND c.status IN ('rejected', 'removed')"
      : 'c.status = $1'
    const rows = await q(
      `SELECT c.id::int AS id, c.story_id, c.parent_id::int AS parent_id, c.root_id::int AS root_id, c.body, c.status, c.hold_reasons, c.report_count, c.created_at, c.edited_at, c.moderated_at, c.moderation_note, c.appeal, c.appealed_at,
         s.slug AS story_slug, s.data->>'h' AS story_headline, s.tier AS story_tier,
         r.id::int AS reader_id, r.display_name AS reader_name, r.email AS reader_email, r.status AS reader_status, r.trust AS reader_trust, r.approved_count, r.rejected_count,
         EXISTS (SELECT 1 FROM subscribers x WHERE x.email = r.email AND x.status = 'confirmed') AS reader_subscriber,
         u.name AS moderated_by_name,
         (SELECT p.body FROM comments p WHERE p.id = c.parent_id) AS parent_body,
         (SELECT coalesce(json_agg(json_build_object('reason', cr.reason, 'note', cr.note, 'at', cr.created_at) ORDER BY cr.created_at), '[]') FROM comment_reports cr WHERE cr.comment_id = c.id) AS reports
       FROM comments c JOIN stories s ON s.id = c.story_id LEFT JOIN readers r ON r.id = c.reader_id LEFT JOIN users u ON u.id = c.moderated_by
       WHERE ${where} AND ($2::text IS NULL OR s.id = $2 OR s.slug = $2) AND ($3::bigint IS NULL OR c.reader_id = $3)
       ORDER BY ${p.status === 'pending' || p.status === 'appealed' ? 'c.created_at ASC' : 'c.id DESC'} LIMIT $4`,
      [p.status, p.story ?? null, p.reader ?? null, p.limit]
    )
    const counts = await one(`SELECT count(*) FILTER (WHERE status = 'pending') AS pending,
        count(*) FILTER (WHERE report_count > 0 AND status IN ('pending', 'published')) AS reported,
        count(*) FILTER (WHERE appeal IS NOT NULL AND status IN ('rejected', 'removed')) AS appealed
      FROM comments`)
    return { comments: rows, counts: { pending: Number(counts?.pending ?? 0), reported: Number(counts?.reported ?? 0), appealed: Number(counts?.appealed ?? 0) } }
  })

  /** Approve, reject, remove or restore several at once. Reject and remove need a reason. */
  admin.post('/comments/bulk', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(100), action: z.enum(['approve', 'reject', 'remove', 'restore']), note: z.string().trim().max(1000).optional() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Tick at least one comment and choose what to do.' })
    const { ids, action } = body.data
    const note = body.data.note || null
    if ((action === 'reject' || action === 'remove') && (!note || note.length < 10)) return reply.code(400).send({ error: 'Give the reason, in a sentence. It is sent to the author as the statement of reasons, with a way to appeal.' })
    const result = await moderate(ids, action as ModAction, note, userOf(req).id)
    await audit(userOf(req), `comments.${action}`, ids.join(',').slice(0, 300), { asked: ids.length, changed: result.changed, note })
    return result
  })

  /* ---------- Readers ---------- */

  admin.get('/readers', async (req) => {
    const { q: search } = z.object({ q: z.string().trim().max(100).optional() }).parse(req.query)
    const like = search ? `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
    return {
      readers: await q(
        `SELECT r.id::int AS id, r.email, r.display_name, r.status, r.muted_until, r.trust, r.approved_count, r.rejected_count, r.created_at, r.last_seen_at, r.terms_version,
           EXISTS (SELECT 1 FROM subscribers x WHERE x.email = r.email AND x.status = 'confirmed') AS subscriber,
           (SELECT count(*) FROM comments c WHERE c.reader_id = r.id AND c.status = 'published') AS published,
           (SELECT count(*) FROM comments c WHERE c.reader_id = r.id AND c.status = 'pending') AS pending
         FROM readers r WHERE ($1::text IS NULL OR r.email ILIKE $1 OR r.display_name ILIKE $1) ORDER BY r.last_seen_at DESC NULLS LAST, r.id DESC LIMIT 100`,
        [like]
      ),
    }
  })

  admin.patch('/readers/:id', async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params)
    const body = z.object({ status: z.enum(['active', 'muted', 'banned']).optional(), mutedUntil: z.string().datetime().nullable().optional(), trust: z.enum(['new', 'trusted']).optional(), note: z.string().trim().max(500).optional() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Choose a status or trust level.' })
    const b = body.data
    const row = await one(
      `UPDATE readers SET status = coalesce($2, status), muted_until = CASE WHEN $2 = 'muted' THEN $3::timestamptz WHEN $2 IS NOT NULL THEN NULL ELSE muted_until END, trust = coalesce($4, trust)
       WHERE id = $1 RETURNING id, status, muted_until, trust`,
      [id, b.status ?? null, b.mutedUntil ?? null, b.trust ?? null]
    )
    if (!row) return reply.code(404).send({ error: 'No such reader.' })
    // A banned reader is signed out everywhere.
    if (b.status === 'banned') await q('DELETE FROM reader_sessions WHERE reader_id = $1', [id])
    await audit(userOf(req), 'reader.updated', String(id), { status: b.status, mutedUntil: b.mutedUntil, trust: b.trust, note: b.note })
    publish('moderation')
    return { reader: row }
  })

  /* ---------- Per story: open, closed or off ---------- */

  admin.get('/comments/stories', async () => ({
    stories: await q(
      `SELECT s.id, s.slug, s.data->>'h' AS headline, s.tier, s.comments AS mode, s.published, to_char(s.story_date, 'YYYY-MM-DD') AS d,
         (SELECT count(*) FROM comments c WHERE c.story_id = s.id AND c.status = 'published') AS published_count,
         (SELECT count(*) FROM comments c WHERE c.story_id = s.id AND c.status = 'pending') AS pending_count
       FROM stories s ORDER BY s.story_date DESC, s.id LIMIT 300`
    ),
  }))

  admin.put('/stories/:id/comments', async (req, reply) => {
    const { id } = z.object({ id: z.string().max(200) }).parse(req.params)
    const body = z.object({ mode: z.enum(['open', 'closed', 'off']) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Choose open, closed or off.' })
    const row = await one('UPDATE stories SET comments = $2 WHERE id = $1 RETURNING id', [id, body.data.mode])
    if (!row) return reply.code(404).send({ error: 'No such story.' })
    await audit(userOf(req), 'story.comments', id, { mode: body.data.mode })
    await bump('comments')
    publish('comments', { storyId: id, id: 0 })
    return { ok: true }
  })

  /* ---------- The newsroom's own words for the filter ---------- */

  admin.get('/moderation-terms', async () => ({ terms: await q('SELECT t.term, t.action, t.added_at, u.name AS added_by_name FROM moderation_terms t LEFT JOIN users u ON u.id = t.added_by ORDER BY t.term') }))

  /** Replace the whole list. Administrators only: it changes what every reader can post. */
  admin.put('/moderation-terms', { preHandler: requireUser('admin') }, async (req, reply) => {
    const body = z.object({ terms: z.array(z.object({ term: z.string().trim().toLowerCase().min(2).max(60), action: z.enum(['hold', 'reject']) })).max(500) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Each term needs 2 to 60 characters, and hold or reject.' })
    const terms = [...new Map(body.data.terms.map((t) => [t.term, t])).values()]
    const before = await q<{ term: string }>('SELECT term FROM moderation_terms')
    await q('DELETE FROM moderation_terms WHERE NOT (term = ANY($1))', [terms.map((t) => t.term)])
    for (const t of terms) await q('INSERT INTO moderation_terms (term, action, added_by) VALUES ($1, $2, $3) ON CONFLICT (term) DO UPDATE SET action = EXCLUDED.action', [t.term, t.action, userOf(req).id])
    forgetCustomTerms()
    await audit(userOf(req), 'moderation.terms', undefined, { before: before.length, after: terms.length })
    return { ok: true, count: terms.length }
  })
}
