/**
 * News leads over HTTP. Staff only: there is no public route, and nothing here reaches readers.
 *
 *   GET   /api/v1/admin/leads?status=&desk=&country=&q=   the list, newest first
 *   PATCH /api/v1/admin/leads/:id   { status?, notes? }    follow up, dismiss, put back, notes (audited)
 *   POST  /api/v1/admin/leads/refresh                       run every provider's next round now (rate limited, audited)
 *   GET   /api/v1/admin/leads/status                        per provider: connected, today's budget, last fetch, last error
 *
 * Behind the same guard as the rest of the dashboard: the admin gateway key (throughAdminGateway
 * in auth.ts), then a signed-in member of staff (requireUser, which also checks that changes come
 * from the dashboard's own address).
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { audit, requireUser, throughAdminGateway, userOf } from '../auth'
import { publish } from '../bus'
import { one, q } from '../db'
import { connected, leadsStatus, refreshLeads } from './engine'
import { DESKS } from './newsdata'

const STATUSES = ['new', 'following', 'dismissed'] as const

const listQuery = z.object({
  status: z.enum([...STATUSES, 'all']).default('new'),
  desk: z.enum(DESKS as [string, ...string[]]).or(z.literal('')).optional(),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).or(z.literal('')).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(300).default(150),
})

const patchBody = z
  .object({
    status: z.enum(STATUSES).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((b) => b.status !== undefined || b.notes !== undefined, 'Nothing to change.')

const COLUMNS = `l.id::int AS id, l.provider, l.title, l.description, l.source_name, l.source_url, l.link, l.published_at, l.countries, l.categories, l.language, l.desk,
  l.status, l.claimed_by::int AS claimed_by, u.name AS claimed_by_name, l.notes, l.found_at, l.updated_at, l.status_at`

export async function leadsRoutes(app: FastifyInstance) {
  await app.register(async (admin) => {
    admin.addHook('onRequest', async (req, reply) => {
      if (!throughAdminGateway(req)) return reply.code(404).send({ error: 'Not found.' })
    })
    admin.addHook('preHandler', requireUser())
    admin.addHook('onSend', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store')
    })

    admin.get('/admin/leads/status', async () => leadsStatus())

    admin.get('/admin/leads', async (req, reply) => {
      const f = listQuery.safeParse(req.query ?? {})
      if (!f.success) return reply.code(400).send({ error: 'Bad filter.' })
      const { status, desk, country, q: words, limit } = f.data
      const where: string[] = []
      const params: unknown[] = []
      /** Every `?` in `sql` stands for this one value. */
      const add = (sql: string, v: unknown) => {
        params.push(v)
        where.push(sql.replace(/\?/g, `$${params.length}`))
      }
      if (status !== 'all') add('l.status = ?', status)
      if (desk) add('l.desk = ?', desk)
      if (country) add('? = ANY(l.countries)', country)
      if (words) add("(l.title ILIKE ? OR coalesce(l.description, '') ILIKE ? OR coalesce(l.source_name, '') ILIKE ? OR coalesce(l.notes, '') ILIKE ?)", `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
      const filter = where.join(' AND ')
      params.push(limit)
      const leads = await q(
        `SELECT ${COLUMNS} FROM leads l LEFT JOIN users u ON u.id = l.claimed_by
         ${filter ? `WHERE ${filter}` : ''}
         ORDER BY coalesce(l.published_at, l.found_at) DESC, l.id DESC LIMIT $${params.length}`,
        params
      )
      const counts = await q<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM leads GROUP BY status')
      return { connected: connected(), leads, counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c.status === s)?.n ?? 0])) }
    })

    admin.patch('/admin/leads/:id', async (req, reply) => {
      const id = z.coerce.number().int().positive().safeParse((req.params as any).id)
      const body = patchBody.safeParse(req.body ?? {})
      if (!id.success || !body.success) return reply.code(400).send({ error: 'Bad request.' })
      const user = userOf(req)
      const before = await one<{ status: string }>('SELECT status FROM leads WHERE id = $1', [id.data])
      if (!before) return reply.code(404).send({ error: 'That lead is no longer here.' })
      const { status, notes } = body.data
      // Following a lead claims it for whoever follows it; putting it back releases it.
      const row = await one(
        `UPDATE leads SET
           status = coalesce($2, status),
           status_at = CASE WHEN $2::text IS NOT NULL AND $2 <> status THEN now() ELSE status_at END,
           claimed_by = CASE WHEN $2 = 'following' AND (status <> 'following' OR claimed_by IS NULL) THEN $3 WHEN $2 = 'new' THEN NULL ELSE claimed_by END,
           notes = CASE WHEN $4 THEN nullif($5, '') ELSE notes END,
           updated_at = now()
         WHERE id = $1 RETURNING id`,
        [id.data, status ?? null, user.id, notes !== undefined, notes ?? null]
      )
      if (!row) return reply.code(404).send({ error: 'That lead is no longer here.' })
      await audit(user, status && status !== before.status ? `lead.${status}` : 'lead.notes', String(id.data), { from: before.status, status: status ?? before.status, notes: notes !== undefined })
      publish('leads')
      const lead = await one(`SELECT ${COLUMNS} FROM leads l LEFT JOIN users u ON u.id = l.claimed_by WHERE l.id = $1`, [id.data])
      return { lead }
    })

    admin.post('/admin/leads/refresh', { config: { rateLimit: { max: 3, timeWindow: '10 minutes' } } }, async (req, reply) => {
      if (!connected()) return reply.code(409).send({ error: 'Not connected: neither NEWSDATA_API_KEY nor GNEWS_API_KEY is set, so nothing is fetched.' })
      const result = await refreshLeads()
      await audit(userOf(req), 'leads.refresh', undefined, result)
      publish('leads')
      return result
    })
  })
}
