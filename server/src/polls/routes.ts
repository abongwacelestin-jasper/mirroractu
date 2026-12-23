/**
 * Reader polls over HTTP (contract: src/live/timelineApi.ts). Registered by timeline/routes.ts.
 *
 *   GET    /api/v1/polls/current?country=RW     public: open polls, newest first, at most 5
 *   GET    /api/v1/polls/:id                    public: one poll, open or closed
 *          Both read X-Device-Id for `mine`; the counts are cached, `mine` never is.
 *   POST   /api/v1/polls/:id/vote               from the site: { option, device }
 *   GET    /api/v1/admin/polls                  staff: every poll, newest first, with counts
 *   POST   /api/v1/admin/polls                  staff: { question, options, about?, country?, opensAt?, closesAt? }
 *   PATCH  /api/v1/admin/polls/:id              staff: the same fields, or { close: true }
 *   DELETE /api/v1/admin/polls/:id              staff: the poll and its votes
 */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'

import { audit, requireUser, sameOrigin, throughAdminGateway, userOf } from '../auth'
import { one, q } from '../db'
import { reactionOrigin, voterId } from '../headlines/details'
import { isItemId } from '../headlines/lists'
import { currentReader } from '../readers/session'
import { countryFromHeaders } from '../trends'
import { type PollRow, OPTION_MAX, QUESTION_MAX, cleanOptions, countsFor, currentPolls, onePoll, pollChanged, toPoll, vote } from './service'

const deviceOf = (req: FastifyRequest, body?: unknown) => {
  const d = (body as { device?: unknown })?.device ?? req.headers['x-device-id']
  return typeof d === 'string' ? d : null
}
const idParam = (req: FastifyRequest) => {
  const p = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) }).safeParse(req.params)
  return p.success ? p.data.id : null
}
const voterOf = async (req: FastifyRequest, body?: unknown) => {
  const reader = await currentReader(req)
  return { reader, voter: voterId(reader ? Number(reader.id) : null, deviceOf(req, body)) }
}

const country = z.string().trim().toUpperCase().regex(/^([A-Z]{2}|INT)$/)
const when = z.string().datetime({ offset: true })
const pollIn = z.object({
  question: z.string().trim().min(3).max(QUESTION_MAX),
  options: z.array(z.string().max(OPTION_MAX)).min(2).max(4),
  /** A headline id (16 hex characters) or one of our stories' slugs (or id). Empty: about nothing. */
  about: z.string().trim().max(160).optional().or(z.literal('')).nullable(),
  /** One edition's readers only; empty or null: everyone. */
  country: country.optional().or(z.literal('')).nullable(),
  opensAt: when.optional().nullable(),
  closesAt: when.optional().nullable(),
})

type About = { kind: 'headline' | 'story'; id: string; title: string }

/** What a poll is about, from a headline id or a story's slug or id. Null: nothing by that name. */
async function resolveAbout(ref: string): Promise<About | null> {
  if (isItemId(ref)) {
    const h = await one<{ id: string; title: string }>('SELECT id, title FROM headline_items WHERE id = $1', [ref])
    if (h) return { kind: 'headline', id: h.id, title: h.title }
  }
  // A full address pasted in: /story/<slug> or /news/<id>.
  const m = /\/(story|news)\/([^/?#]+)/.exec(ref)
  if (m) return m[1] === 'news' ? (isItemId(m[2]) ? resolveAbout(m[2]) : null) : resolveAbout(decodeURIComponent(m[2]))
  const s = await one<{ slug: string; title: string }>("SELECT slug, data->>'h' AS title FROM stories WHERE (slug = $1 OR id = $1) AND published", [ref])
  return s ? { kind: 'story', id: s.slug, title: s.title ?? s.slug } : null
}

const ADMIN_COLUMNS = `p.id, p.kind, p.question, p.options, p.about_kind, p.about_id, p.about_title, p.country, p.opens_at, p.closes_at, p.created_at, u.name AS created_by_name`

export async function pollsRoutes(app: FastifyInstance) {
  app.get('/polls/current', async (req, reply) => {
    const p = z.object({ country: z.string().trim().max(3).regex(/^[A-Za-z]{2,3}$/).optional().or(z.literal('')) }).safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    reply.header('Cache-Control', 'private, no-store')
    const { voter } = await voterOf(req)
    const c = (p.data.country || countryFromHeaders(req.headers) || '').toUpperCase() || null
    return { polls: await currentPolls(c, voter) }
  })

  app.get('/polls/:id', async (req, reply) => {
    const id = idParam(req)
    if (!id) return reply.code(404).send({ error: 'Not found.' })
    reply.header('Cache-Control', 'private, no-store')
    const { voter } = await voterOf(req)
    const poll = await onePoll(id, voter)
    if (!poll) return reply.code(404).send({ error: 'Not found.' })
    return poll
  })

  app.post('/polls/:id/vote', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    const id = idParam(req)
    if (!id) return reply.code(404).send({ error: 'Not found.' })
    const p = z.object({ option: z.number().int().min(0).max(3), device: z.string().max(64).optional() }).safeParse(req.body ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Choose one of the answers.' })
    const { reader, voter } = await voterOf(req, p.data)
    if (!voter) return reply.code(400).send({ error: 'This browser could not be recognised. Allow site storage and try again.' })
    const r = await vote(id, voter, p.data.option, reader ? null : reactionOrigin(req.ip))
    if ('poll' in r) return r.poll
    if (r.error === 'not_found') return reply.code(404).send({ error: 'Not found.' })
    if (r.error === 'closed') return reply.code(409).send({ error: 'This poll has closed.' })
    return reply.code(400).send({ error: 'Choose one of the answers.' })
  })

  await app.register(async (admin) => {
    admin.addHook('onRequest', async (req, reply) => {
      if (!throughAdminGateway(req)) return reply.code(404).send({ error: 'Not found.' })
    })
    admin.addHook('preHandler', requireUser())
    admin.addHook('onSend', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store')
    })

    admin.get('/admin/polls', async () => {
      const rows = await q<PollRow & { created_at: Date; created_by_name: string | null }>(`SELECT ${ADMIN_COLUMNS} FROM polls p LEFT JOIN users u ON u.id = p.created_by ORDER BY p.opens_at DESC, p.id DESC LIMIT 100`)
      const counts = await countsFor(rows.map((r) => r.id))
      return { polls: rows.map((r) => ({ ...toPoll(r, counts[r.id], null), country: r.country, createdAt: new Date(r.created_at).toISOString(), createdBy: r.created_by_name })) }
    })

    admin.post('/admin/polls', async (req, reply) => {
      const p = pollIn.safeParse(req.body ?? {})
      if (!p.success) return reply.code(400).send({ error: 'Some fields need attention.', fields: p.error.issues.map((i) => ({ field: i.path.join('.'), problem: i.message })) })
      const options = cleanOptions(p.data.options)
      if (!options) return reply.code(400).send({ error: `Give 2 to 4 different answers, each up to ${OPTION_MAX} characters.` })
      const about = p.data.about ? await resolveAbout(p.data.about) : null
      if (p.data.about && !about) return reply.code(400).send({ error: 'No headline or published story by that id or address.' })
      const opens = p.data.opensAt ? new Date(p.data.opensAt) : new Date()
      const closes = p.data.closesAt ? new Date(p.data.closesAt) : new Date(opens.getTime() + 24 * 3600_000)
      if (closes <= opens) return reply.code(400).send({ error: 'A poll must close after it opens.' })
      const user = userOf(req)
      const r = await one<{ id: number }>(
        `INSERT INTO polls (kind, question, options, about_kind, about_id, about_title, country, opens_at, closes_at, created_by)
         VALUES ('editor', $1, $2::jsonb, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [p.data.question, JSON.stringify(options), about?.kind ?? null, about?.id ?? null, about?.title.slice(0, 300) ?? null, p.data.country || null, opens, closes, user.id]
      )
      await audit(user, 'poll.create', String(r!.id), { question: p.data.question })
      await pollChanged(r!.id)
      return { ok: true, id: r!.id }
    })

    admin.patch('/admin/polls/:id', async (req, reply) => {
      const id = idParam(req)
      if (!id) return reply.code(404).send({ error: 'Not found.' })
      const p = pollIn.partial().extend({ close: z.literal(true).optional() }).safeParse(req.body ?? {})
      if (!p.success) return reply.code(400).send({ error: 'Some fields need attention.', fields: p.error.issues.map((i) => ({ field: i.path.join('.'), problem: i.message })) })
      const row = await one<PollRow & { votes: number }>('SELECT *, (SELECT count(*)::int FROM poll_votes v WHERE v.poll_id = polls.id) AS votes FROM polls WHERE id = $1', [id])
      if (!row) return reply.code(404).send({ error: 'Not found.' })
      const user = userOf(req)
      if (p.data.close) {
        await q('UPDATE polls SET closes_at = least(closes_at, now()), opens_at = least(opens_at, now() - interval \'1 second\') WHERE id = $1', [id])
        await audit(user, 'poll.close', String(id))
        await pollChanged(id)
        return { ok: true }
      }
      const d = p.data
      if (row.kind !== 'editor' && (d.question !== undefined || d.options !== undefined || d.about !== undefined)) return reply.code(409).send({ error: 'The daily poll’s question and answers are fixed. Close or delete it instead.' })
      let options = row.options
      if (d.options) {
        const next = cleanOptions(d.options)
        if (!next) return reply.code(400).send({ error: `Give 2 to 4 different answers, each up to ${OPTION_MAX} characters.` })
        if (row.votes > 0 && JSON.stringify(next) !== JSON.stringify(row.options)) return reply.code(409).send({ error: 'Readers have voted: the answers can no longer change.' })
        options = next
      }
      let about: About | null | undefined
      if (d.about !== undefined) {
        about = d.about ? await resolveAbout(d.about) : null
        if (d.about && !about) return reply.code(400).send({ error: 'No headline or published story by that id or address.' })
      }
      const opens = d.opensAt ? new Date(d.opensAt) : new Date(row.opens_at)
      const closes = d.closesAt ? new Date(d.closesAt) : new Date(row.closes_at)
      if (closes <= opens) return reply.code(400).send({ error: 'A poll must close after it opens.' })
      await q(
        `UPDATE polls SET question = $2, options = $3::jsonb, about_kind = $4, about_id = $5, about_title = $6, country = $7, opens_at = $8, closes_at = $9 WHERE id = $1`,
        [
          id,
          d.question ?? row.question,
          JSON.stringify(options),
          about === undefined ? row.about_kind : (about?.kind ?? null),
          about === undefined ? row.about_id : (about?.id ?? null),
          about === undefined ? row.about_title : (about?.title.slice(0, 300) ?? null),
          d.country === undefined ? row.country : d.country || null,
          opens,
          closes,
        ]
      )
      await audit(user, 'poll.edit', String(id), { fields: Object.keys(d) })
      await pollChanged(id)
      return { ok: true }
    })

    admin.delete('/admin/polls/:id', async (req, reply) => {
      const id = idParam(req)
      if (!id) return reply.code(404).send({ error: 'Not found.' })
      const r = await q<{ question: string }>('DELETE FROM polls WHERE id = $1 RETURNING question', [id])
      if (!r.length) return reply.code(404).send({ error: 'Not found.' })
      const user = userOf(req)
      await audit(user, 'poll.delete', String(id), { question: r[0].question })
      await pollChanged(id)
      return { ok: true }
    })
  })
}

