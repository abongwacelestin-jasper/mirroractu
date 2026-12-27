/**
 * Analytics for the dashboard (registered inside the signed-in part of routes/admin.ts, so every
 * route here needs a staff session and runs with the long query time limit).
 *
 *   GET /analytics/summary      totals, the period before, and the day-by-day (or hour-by-hour) series
 *   GET /analytics/breakdowns   one or more ways of cutting the same range: countries, sources, pages…
 *   GET /analytics/retention    first-visit weeks and how many came back
 *   GET /analytics/realtime     the last 30 minutes
 *   GET /analytics/meta         when each measurement began; how far back filters reach
 *   GET /analytics/export.csv   one breakdown as a file
 *
 * All of it is counts. No visit code, reader code or address leaves the API from here, which is
 * why editors may read it as well as administrators.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { cached } from '../cache'
import { PAGE_TYPE_IDS, Range, SOURCE_IDS, change, parseRange, previousRange, rangeDays, toCsv } from './logic'
import { DIMS, Dim, Filters, answeredFromEvents, breakdown, ensureRollups, hoursFromEvents, meta, rawFloor, realtime, retention, series, today, totals } from './queries'

const TTL = 60

const query = z.object({
  range: z.enum(['today', '7d', '28d', '90d']).optional(),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
  country: z.string().regex(/^[A-Za-z?]{2}$/).optional(),
  device: z.enum(['phone', 'tablet', 'desktop']).optional(),
  source: z.enum(SOURCE_IDS).optional(),
  desk: z.string().regex(/^[a-z][a-z0-9-]{0,40}$/).optional(),
  ptype: z.enum(PAGE_TYPE_IDS as [string, ...string[]]).optional(),
})
type Query = z.infer<typeof query>

const filtersOf = (p: Query): Filters => ({ country: p.country?.toUpperCase(), device: p.device, source: p.source, desk: p.desk, ptype: p.ptype })
const filtered = (f: Filters) => Object.values(f).some(Boolean)
const keyOf = (r: Range, f: Filters) => `${r.from}:${r.to}:${f.country ?? ''}:${f.device ?? ''}:${f.source ?? ''}:${f.desk ?? ''}:${f.ptype ?? ''}`

/** The range and filters of a request, or the sentence that says why not. */
function scope(p: Query): { range: Range; filters: Filters } | { error: string } {
  const range = parseRange({ range: p.range ?? (p.from ? undefined : '28d'), from: p.from, to: p.to }, today())
  if (!range) return { error: 'Choose a start and an end date, the start first, no more than 800 days apart.' }
  const filters = filtersOf(p)
  if (filtered(filters) && !answeredFromEvents(range)) return { error: `Filters work on dates from ${rawFloor()} onwards: before that only each day's totals are kept. Remove the filters or choose a later start.` }
  return { range, filters }
}

export async function analyticsRoutes(admin: FastifyInstance) {
  admin.get('/analytics/summary', async (req, reply) => {
    const p = query.safeParse(req.query)
    const s = p.success ? scope(p.data) : { error: 'Bad request.' }
    if ('error' in s) return reply.code(400).send({ error: s.error })
    const { range, filters } = s
    return cached('analytics', `a:summary:${keyOf(range, filters)}`, TTL, async () => {
      await ensureRollups()
      const before = previousRange(range)
      // The period before is only shown when it can be answered the same way (same filters).
      const comparable = !filtered(filters) || answeredFromEvents(before)
      const oneDay = rangeDays(range) === 1 && answeredFromEvents(range)
      const [now, prev, points, prevPoints] = await Promise.all([
        totals(range, filters),
        comparable ? totals(before, filters) : null,
        oneDay ? hoursFromEvents(range.from, filters) : series(range, filters),
        comparable ? (oneDay && answeredFromEvents(before) ? hoursFromEvents(before.from, filters) : oneDay ? null : series(before, filters)) : null,
      ])
      const delta = (k: 'visits' | 'uniques' | 'pageviews' | 'newVisitors' | 'engagedVisits' | 'seconds') => (prev ? change(now[k], prev[k]) : null)
      return {
        range,
        previous: prev ? before : null,
        unit: oneDay ? 'hour' : 'day',
        from: answeredFromEvents(range) ? 'events' : 'totals',
        includesToday: range.to === today(),
        totals: now,
        previousTotals: prev,
        change: { visits: delta('visits'), uniques: delta('uniques'), pageviews: delta('pageviews'), newVisitors: delta('newVisitors'), engagedVisits: delta('engagedVisits'), seconds: delta('seconds') },
        series: points,
        previousSeries: prevPoints,
      }
    })
  })

  const dims = z.string().max(200).transform((s) => s.split(',').filter(Boolean)).pipe(z.array(z.enum(DIMS)).min(1).max(8))

  admin.get('/analytics/breakdowns', async (req, reply) => {
    const p = query.extend({ dims, daily: z.enum(['0', '1']).default('0'), limit: z.coerce.number().int().min(1).max(200).default(25) }).safeParse(req.query)
    const s = p.success ? scope(p.data) : { error: 'Bad request.' }
    if (!p.success || 'error' in s) return reply.code(400).send({ error: 'error' in s ? s.error : 'Bad request.' })
    const { range, filters } = s
    const daily = p.data.daily === '1'
    return cached('analytics', `a:break:${keyOf(range, filters)}:${p.data.dims.join('+')}:${daily}:${p.data.limit}`, TTL, async () => {
      await ensureRollups()
      const out: Record<string, unknown> = {}
      for (const dim of p.data.dims) out[dim] = await breakdown(dim as Dim, range, filters, { daily, limit: p.data.limit })
      return { range, from: answeredFromEvents(range) ? 'events' : 'totals', rows: out }
    })
  })

  admin.get('/analytics/retention', async () => cached('analytics', 'a:retention', TTL, async () => {
    await ensureRollups()
    return { cohorts: await retention(8) }
  }))

  // Ten seconds, not sixty: this one is watched.
  admin.get('/analytics/realtime', async () => cached('analytics', 'a:realtime', 10, realtime))

  admin.get('/analytics/meta', async () => cached('analytics', 'a:meta', TTL, async () => {
    await ensureRollups()
    return meta()
  }))

  const HEADS: Record<string, [string, (r: any) => unknown][]> = {
    visit: [['visits', (r) => r.visits], ['unique_visitors_per_day_added_up', (r) => r.uniques], ['new_visitors', (r) => r.newVisitors], ['page_views', (r) => r.pageviews], ['engaged_visits', (r) => r.engagedVisits], ['engaged_seconds', (r) => r.seconds]],
    page: [['page_views', (r) => r.pageviews], ['visits', (r) => r.visits], ['engaged_seconds', (r) => r.seconds], ['times_measured', (r) => r.n]],
    count: [['count', (r) => r.n], ['visits', (r) => r.visits]],
    funnel: [['visits', (r) => r.visits]],
  }
  const shape = (dim: Dim) => (dim === 'page' || dim === 'ptype' || dim === 'desk' ? 'page' : dim === 'action' || dim === 'depth' ? 'count' : dim === 'funnel' ? 'funnel' : 'visit')

  admin.get('/analytics/export.csv', async (req, reply) => {
    const p = query.extend({ dim: z.enum(DIMS), daily: z.enum(['0', '1']).default('0') }).safeParse(req.query)
    const s = p.success ? scope(p.data) : { error: 'Bad request.' }
    if (!p.success || 'error' in s) return reply.code(400).send({ error: 'error' in s ? s.error : 'Bad request.' })
    const { range, filters } = s
    await ensureRollups()
    const daily = p.data.daily === '1'
    const rows = await breakdown(p.data.dim, range, filters, { daily, limit: 500 })
    const cols = HEADS[shape(p.data.dim)]
    const csv = toCsv([...(daily ? ['day'] : []), p.data.dim === 'all' ? 'scope' : p.data.dim, ...cols.map(([h]) => h)], rows.map((r) => [...(daily ? [r.day] : []), r.key, ...cols.map(([, get]) => get(r))]))
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="mirroractu-${p.data.dim}-${range.from}-to-${range.to}.csv"`)
    return csv
  })
}
