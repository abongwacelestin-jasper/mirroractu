/**
 * Analytics, the queries. Two sources answer the same questions:
 *
 *   the events themselves   kept 90 days (EVENTS_RETENTION_DAYS). Any stretch of days inside that
 *                           is answered from them, with every filter.
 *   the daily totals        analytics_daily and its two companions (migration 040), written from
 *                           the events by `rollupDay`. They answer stretches that reach further
 *                           back than the events do, without filters.
 *
 * Words, as used on the dashboard:
 *   visit            one tab's time on the site, ended by 30 minutes without activity
 *                    (src/lib/track.ts). Events carry the visit's random code.
 *   page view        a 'page' event.
 *   engaged time     seconds a page was on screen and the reader active ('time' events).
 *   engaged visit    a visit with two pages or more, ten engaged seconds or more, or an action.
 *   unique visitors  see uniquesFromGaps in logic.ts.
 *
 * Every figure covers readers who allowed measurement, and only them. Days are UTC days.
 * Everything here is called from the dashboard (inside `unhurried`, see routes/admin.ts) or
 * from housekeeping.
 */
import { config } from '../config'
import { one, q } from '../db'
import { ACTIONS, DEEP_SQL, Range, SIGNUP_SQL, actionSql, addDays, dayNumber, daysIn, deskSql, pageTypeSql, sourceSql, uniquesFromGaps } from './logic'

export type Filters = { country?: string; device?: string; source?: string; desk?: string; ptype?: string }
export type Row = { day?: string; key: string; visits: number; uniques: number; newVisitors: number; pageviews: number; engagedVisits: number; seconds: number; n: number }

/** Ways of cutting the figures that describe a visit as a whole. */
const VISIT_DIMS: Record<string, string> = {
  all: `'all'`,
  country: `coalesce(country, '??')`,
  device: `coalesce(device, 'unknown')`,
  browser: `coalesce(browser, 'unknown')`,
  os: `coalesce(os, 'unknown')`,
  source: 'source',
  ref: `coalesce(ref, '(direct)')`,
  campaign: 'campaign',
  entry: 'entry',
  exit: 'exit',
  newret: `CASE WHEN gap = -1 THEN 'new' WHEN gap IS NULL THEN 'unknown' ELSE 'returning' END`,
}
/** Ways of cutting that describe pages, not visits. */
const PAGE_DIMS: Record<string, string> = { page: 'e.path', ptype: 'e.ptype', desk: 'e.desk' }
export const DIMS = [...Object.keys(VISIT_DIMS), ...Object.keys(PAGE_DIMS), 'action', 'depth', 'funnel'] as const
export type Dim = (typeof DIMS)[number]
/** How many values of each are kept per day in the daily totals (the rest are a long tail of ones and twos). */
const ROLLED: [Dim, number][] = [['all', 1], ['country', 250], ['device', 10], ['browser', 10], ['os', 10], ['source', 10], ['ref', 60], ['campaign', 40], ['entry', 100], ['exit', 100], ['newret', 3], ['page', 150], ['ptype', 20], ['desk', 60], ['action', 30], ['depth', 40], ['funnel', 4]]

const utc = (p: string) => `(${p}::date)::timestamp AT TIME ZONE 'UTC'`
const dayOf = (col: string) => `(${col} AT TIME ZONE 'UTC')::date`
export const today = () => new Date().toISOString().slice(0, 10)
/** The earliest day whose events are certain to be all there still. */
export const rawFloor = () => addDays(today(), -(config.eventsRetentionDays - 2))
export const answeredFromEvents = (r: Range) => r.from >= rawFloor()

/** The visits of a range, as SQL: `e` is the events, `v` the visits that pass the filters. */
function visitsSql(range: Range, f: Filters) {
  const args: unknown[] = [range.from, range.to]
  const add = (v: unknown) => `$${args.push(v)}`
  const where: string[] = []
  if (f.country) where.push(`country = ${add(f.country.toUpperCase())}`)
  if (f.device) where.push(`device = ${add(f.device)}`)
  if (f.source) where.push(`source = ${add(f.source)}`)
  if (f.desk) where.push(`${add(f.desk)} = ANY(desks)`)
  if (f.ptype) where.push(`${add(f.ptype)} = ANY(ptypes)`)
  const sql = `WITH e AS (
      SELECT id, at, type, path, visit, visitor, country, device, browser, os, ref, campaign, medium, gap, cohort, value, engaged, depth,
             ${pageTypeSql('path')} AS ptype, ${deskSql('path')} AS desk, ${actionSql()} AS action
      FROM events WHERE visit IS NOT NULL AND at >= ${utc('$1')} AND at < ${utc('$2')} + interval '1 day'),
    v0 AS (
      SELECT visit, min(at) AS started, ${dayOf('min(at)')} AS day, max(country) AS country, max(device) AS device, max(browser) AS browser, max(os) AS os,
             count(*) FILTER (WHERE type = 'page') AS pages,
             coalesce(sum(coalesce(engaged, value)) FILTER (WHERE type = 'time'), 0)::int AS seconds,
             (array_agg(path ORDER BY at, id) FILTER (WHERE type = 'page'))[1] AS entry,
             (array_agg(path ORDER BY at DESC, id DESC) FILTER (WHERE type = 'page'))[1] AS exit,
             max(ref) AS ref, max(campaign) AS campaign, max(medium) AS medium, min(gap) AS gap, min(cohort) AS cohort, max(visitor) AS visitor,
             count(action) AS actions,
             array_agg(DISTINCT ptype) FILTER (WHERE type = 'page') AS ptypes,
             array_agg(DISTINCT desk) FILTER (WHERE type = 'page' AND desk IS NOT NULL) AS desks,
             coalesce(bool_or(type = 'page' AND ptype IN ('story', 'headline')), false) AS read,
             coalesce(bool_or(action IN (${DEEP_SQL})), false) AS acted,
             coalesce(bool_or(action IN (${SIGNUP_SQL})), false) AS signed
      FROM e GROUP BY visit),
    v1 AS (SELECT *, ${sourceSql('ref', 'medium')} AS source, (pages >= 2 OR seconds >= 10 OR actions > 0) AS engaged FROM v0 WHERE pages > 0),
    v AS (SELECT * FROM v1 ${where.length ? `WHERE ${where.join(' AND ')}` : ''})`
  return { sql, args, add }
}

/**
 * The figures for visits. `daily` counts a visitor once per day (what a day's bar shows, and what
 * the daily totals store); otherwise once for the whole range.
 */
const visitFigures = (daily: boolean) => `count(*) AS visits,
  count(*) FILTER (WHERE gap = -1 OR gap > ${daily ? '0' : '(day - $1::date)'}) + count(DISTINCT day::text || visitor) FILTER (WHERE gap IS NULL) AS uniques,
  count(*) FILTER (WHERE gap = -1) AS new_visitors, coalesce(sum(pages), 0) AS pageviews, count(*) FILTER (WHERE engaged) AS engaged_visits, coalesce(sum(seconds), 0) AS seconds, 0 AS n`

const toRow = (r: any): Row => ({ ...(r.day ? { day: typeof r.day === 'string' ? r.day : r.day.toISOString().slice(0, 10) } : {}), key: String(r.key), visits: Number(r.visits), uniques: Number(r.uniques), newVisitors: Number(r.new_visitors), pageviews: Number(r.pageviews), engagedVisits: Number(r.engaged_visits), seconds: Number(r.seconds), n: Number(r.n) })
const ORDER: Partial<Record<Dim, string>> = { page: 'pageviews DESC', ptype: 'pageviews DESC', desk: 'pageviews DESC', action: 'n DESC', depth: 'key', funnel: 'key' }

/** One way of cutting a range, from the events. With `daily`, one row per day and value. */
export async function breakdownFromEvents(dim: Dim, range: Range, f: Filters = {}, opts: { daily?: boolean; limit?: number } = {}): Promise<Row[]> {
  const { sql, args, add } = visitsSql(range, f)
  const daily = !!opts.daily
  const limit = Math.min(opts.limit ?? 50, 500)
  const order = `${ORDER[dim] ?? 'visits DESC'}, key`
  let body: string
  if (dim in VISIT_DIMS) {
    const key = VISIT_DIMS[dim]
    body = `SELECT ${daily ? `to_char(day, 'YYYY-MM-DD') AS day, ` : ''}${key} AS key, ${visitFigures(daily)} FROM v WHERE ${key} IS NOT NULL GROUP BY ${daily ? '1, 2' : '1'}`
  } else if (dim in PAGE_DIMS) {
    // Pages: views, the visits that saw them, and engaged seconds on them. The page filters apply to the pages themselves too.
    const key = PAGE_DIMS[dim]
    const narrow = [f.ptype ? `e.ptype = ${add(f.ptype)}` : '', f.desk ? `e.desk = ${add(f.desk)}` : ''].filter(Boolean).map((c) => ` AND ${c}`).join('')
    body = `SELECT ${daily ? `to_char(${dayOf('e.at')}, 'YYYY-MM-DD') AS day, ` : ''}${key} AS key, count(DISTINCT e.visit) FILTER (WHERE e.type = 'page') AS visits, 0 AS uniques, 0 AS new_visitors,
              count(*) FILTER (WHERE e.type = 'page') AS pageviews, 0 AS engaged_visits, coalesce(sum(coalesce(e.engaged, e.value)) FILTER (WHERE e.type = 'time'), 0) AS seconds, count(*) FILTER (WHERE e.type = 'time') AS n
            FROM e JOIN v USING (visit) WHERE e.type IN ('page', 'time') AND ${key} IS NOT NULL${narrow} GROUP BY ${daily ? '1, 2' : '1'} HAVING count(*) FILTER (WHERE e.type = 'page') > 0`
  } else if (dim === 'action') {
    body = `SELECT ${daily ? `to_char(${dayOf('e.at')}, 'YYYY-MM-DD') AS day, ` : ''}e.action AS key, count(DISTINCT e.visit) AS visits, 0 AS uniques, 0 AS new_visitors, 0 AS pageviews, 0 AS engaged_visits, 0 AS seconds, count(*) AS n
            FROM e JOIN v USING (visit) WHERE e.action IS NOT NULL GROUP BY ${daily ? '1, 2' : '1'}`
  } else if (dim === 'depth') {
    // How far down readers got, by kind of page: "story:75" is "reached three quarters of a story".
    body = `SELECT ${daily ? `to_char(${dayOf('e.at')}, 'YYYY-MM-DD') AS day, ` : ''}e.ptype || ':' || lpad(e.depth::text, 3, '0') AS key, count(DISTINCT e.visit) AS visits, 0 AS uniques, 0 AS new_visitors, 0 AS pageviews, 0 AS engaged_visits, 0 AS seconds, count(*) AS n
            FROM e JOIN v USING (visit) WHERE e.type = 'time' AND e.depth IS NOT NULL AND e.ptype IN ('story', 'headline', 'desk', 'front') GROUP BY ${daily ? '1, 2' : '1'}`
  } else {
    // The funnel: each step is a part of the one before.
    body = `SELECT ${daily ? `to_char(t.day, 'YYYY-MM-DD') AS day, ` : ''}x.key, x.visits, 0 AS uniques, 0 AS new_visitors, 0 AS pageviews, 0 AS engaged_visits, 0 AS seconds, 0 AS n
            FROM (SELECT ${daily ? 'day, ' : ''}count(*) AS a, count(*) FILTER (WHERE read) AS b, count(*) FILTER (WHERE read AND acted) AS c, count(*) FILTER (WHERE read AND acted AND signed) AS d FROM v ${daily ? 'GROUP BY day' : ''}) t,
            LATERAL (VALUES ('1-visit', t.a), ('2-read', t.b), ('3-act', t.c), ('4-signup', t.d)) x(key, visits)`
  }
  // With `daily` the limit is per day, so a busy day cannot push a quiet one out.
  const text = daily
    ? `${sql}, r AS (${body}) SELECT * FROM (SELECT r.*, row_number() OVER (PARTITION BY day ORDER BY ${order}) AS rank FROM r) ranked WHERE rank <= ${limit} ORDER BY day, rank`
    : `${sql}, r AS (${body}) SELECT * FROM r ORDER BY ${order} LIMIT ${limit}`
  return (await q(text, args)).map(toRow)
}

/** Hour by hour, for a single day (UTC hours). */
export async function hoursFromEvents(day: string, f: Filters = {}): Promise<Row[]> {
  const { sql, args } = visitsSql({ from: day, to: day }, f)
  const rows = await q(`${sql} SELECT to_char(h, 'HH24') AS key, s.* FROM generate_series(0, 23) g(n), LATERAL (SELECT ${utc('$1')} + make_interval(hours => g.n) AS h) hh, LATERAL (SELECT ${visitFigures(true)} FROM v WHERE started >= h AND started < h + interval '1 hour') s ORDER BY 1`, args)
  return rows.map(toRow)
}

/* ---------- The daily totals ---------- */

/** Work out one day from its events and store it, replacing what was stored for that day. */
export async function rollupDay(day: string) {
  const range = { from: day, to: day }
  const rows: [Dim, Row][] = []
  for (const [dim, limit] of ROLLED) for (const r of await breakdownFromEvents(dim, range, {}, { daily: true, limit })) rows.push([dim, r])
  // The marker that says "this day has been worked out", even when nobody came.
  if (!rows.some(([d]) => d === 'all')) rows.push(['all', { key: 'all', visits: 0, uniques: 0, newVisitors: 0, pageviews: 0, engagedVisits: 0, seconds: 0, n: 0 }])
  const { sql, args } = visitsSql(range, {})
  const gaps = await q<{ gap: number; visits: string }>(`${sql} SELECT gap, count(*) AS visits FROM v WHERE gap IS NOT NULL GROUP BY gap UNION ALL SELECT -2, count(DISTINCT visitor) FROM v WHERE gap IS NULL HAVING count(DISTINCT visitor) > 0`, args)
  // A cohort's visitors on this day: those making their first visit of the calendar week.
  const cohorts = await q<{ cohort: string; visitors: string }>(`${sql} SELECT to_char(cohort, 'YYYY-MM-DD') AS cohort, count(*) AS visitors FROM v WHERE cohort IS NOT NULL AND gap IS NOT NULL AND (gap = -1 OR gap > (day - date_trunc('week', day)::date)) GROUP BY cohort`, args)
  const payload = JSON.stringify(rows.map(([dim, r]) => ({ dim, key: r.key.slice(0, 300), visits: r.visits, uniques: r.uniques, new_visitors: r.newVisitors, pageviews: r.pageviews, engaged_visits: r.engagedVisits, seconds: r.seconds, n: r.n })))
  const gapRows = JSON.stringify(gaps.map((g) => ({ gap: g.gap, visits: Number(g.visits) })))
  const cohortRows = JSON.stringify(cohorts.map((c) => ({ cohort: c.cohort, visitors: Number(c.visitors) })))
  // Write the day's rows over what is there, then drop whatever was there and is no longer true
  // (a value that fell out of the day's top list). A reader of the tables in between sees the
  // day as it was or as it is, never an empty day.
  const incoming = `jsonb_to_recordset($2::jsonb) AS x(dim text, key text, visits int, uniques int, new_visitors int, pageviews int, engaged_visits int, seconds bigint, n int)`
  await q(
    `INSERT INTO analytics_daily (day, dim, key, visits, uniques, new_visitors, pageviews, engaged_visits, seconds, n)
     SELECT $1::date, x.dim, x.key, x.visits, x.uniques, x.new_visitors, x.pageviews, x.engaged_visits, x.seconds, x.n FROM ${incoming}
     ON CONFLICT (day, dim, key) DO UPDATE SET visits = EXCLUDED.visits, uniques = EXCLUDED.uniques, new_visitors = EXCLUDED.new_visitors, pageviews = EXCLUDED.pageviews, engaged_visits = EXCLUDED.engaged_visits, seconds = EXCLUDED.seconds, n = EXCLUDED.n`,
    [day, payload]
  )
  await q(`DELETE FROM analytics_daily a WHERE a.day = $1::date AND NOT EXISTS (SELECT 1 FROM ${incoming} WHERE x.dim = a.dim AND x.key = a.key)`, [day, payload])
  await q(`INSERT INTO analytics_gaps (day, gap, visits) SELECT $1::date, x.gap, x.visits FROM jsonb_to_recordset($2::jsonb) AS x(gap smallint, visits int) ON CONFLICT (day, gap) DO UPDATE SET visits = EXCLUDED.visits`, [day, gapRows])
  await q(`DELETE FROM analytics_gaps a WHERE a.day = $1::date AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS x(gap smallint) WHERE x.gap = a.gap)`, [day, gapRows])
  await q(`INSERT INTO analytics_cohorts (cohort, day, visitors) SELECT x.cohort, $1::date, x.visitors FROM jsonb_to_recordset($2::jsonb) AS x(cohort date, visitors int) ON CONFLICT (cohort, day) DO UPDATE SET visitors = EXCLUDED.visitors`, [day, cohortRows])
  await q(`DELETE FROM analytics_cohorts a WHERE a.day = $1::date AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS x(cohort date) WHERE x.cohort = a.cohort)`, [day, cohortRows])
}

/** The first day each newer measurement was seen (kept for ever, so it survives the events being pruned). */
export async function noteSince() {
  await q(`INSERT INTO analytics_since (metric, day)
    SELECT m, d FROM (
      SELECT 'events' AS m, ${dayOf('min(at)')} AS d FROM events WHERE visit IS NOT NULL
      UNION ALL SELECT 'gap', ${dayOf('min(at)')} FROM events WHERE gap IS NOT NULL
      UNION ALL SELECT 'engaged', ${dayOf('min(at)')} FROM events WHERE engaged IS NOT NULL
      UNION ALL SELECT 'depth', ${dayOf('min(at)')} FROM events WHERE depth IS NOT NULL
      UNION ALL SELECT 'campaign', ${dayOf('min(at)')} FROM events WHERE campaign IS NOT NULL
      UNION ALL SELECT 'action:' || label, ${dayOf('min(at)')} FROM events WHERE type = 'action' GROUP BY label
    ) s WHERE d IS NOT NULL ON CONFLICT (metric) DO NOTHING`)
}

let rolledAt = 0
/**
 * Bring the daily totals up to date: every day that has events but no totals yet (the first run
 * fills in the whole 90 days), and today and yesterday again, since they are still changing.
 * Cheap when there is nothing to do; at most once every ten minutes unless `force`.
 */
export async function ensureRollups(force = false): Promise<number> {
  if (!force && Date.now() - rolledAt < 600_000) return 0
  rolledAt = Date.now()
  const now = today()
  const missing = await q<{ day: string }>(
    `SELECT to_char(d, 'YYYY-MM-DD') AS day FROM generate_series((SELECT coalesce(${dayOf('min(at)')}, current_date) FROM events WHERE visit IS NOT NULL), $1::date, '1 day') d
     WHERE NOT EXISTS (SELECT 1 FROM analytics_daily a WHERE a.day = d::date AND a.dim = 'all')`,
    [now]
  )
  const days = [...new Set([...missing.map((m) => m.day), addDays(now, -1), now])].filter((d) => d >= addDays(now, -(config.eventsRetentionDays - 1)))
  for (const day of days) await rollupDay(day)
  await noteSince()
  return days.length
}

/** One way of cutting a range, from the daily totals. Unique visitors are each day's, added up (see `totals` for the exact figure). */
export async function breakdownFromTotals(dim: Dim, range: Range, opts: { daily?: boolean; limit?: number } = {}): Promise<Row[]> {
  const limit = Math.min(opts.limit ?? 50, 500)
  const order = `${ORDER[dim] ?? 'visits DESC'}, key`
  const rows = opts.daily
    ? await q(`SELECT to_char(day, 'YYYY-MM-DD') AS day, key, visits, uniques, new_visitors, pageviews, engaged_visits, seconds, n FROM analytics_daily WHERE dim = $3 AND day >= $1::date AND day <= $2::date ORDER BY day, ${order}`, [range.from, range.to, dim])
    : await q(`SELECT key, sum(visits) AS visits, sum(uniques) AS uniques, sum(new_visitors) AS new_visitors, sum(pageviews) AS pageviews, sum(engaged_visits) AS engaged_visits, sum(seconds) AS seconds, sum(n) AS n FROM analytics_daily WHERE dim = $3 AND day >= $1::date AND day <= $2::date GROUP BY key ORDER BY ${order} LIMIT ${limit}`, [range.from, range.to, dim])
  return rows.map(toRow)
}

export type Totals = Omit<Row, 'key' | 'day'> & { /** Part of `uniques` that could only be counted day by day (visits that sent no gap) */ uniquesEstimated: number }
const ZERO: Totals = { visits: 0, uniques: 0, newVisitors: 0, pageviews: 0, engagedVisits: 0, seconds: 0, n: 0, uniquesEstimated: 0 }

/** A range's totals. Unique visitors are counted once for the whole range. */
export async function totals(range: Range, f: Filters = {}): Promise<Totals> {
  if (answeredFromEvents(range)) {
    const { sql, args } = visitsSql(range, f)
    const r = await one(`${sql} SELECT 'all' AS key, ${visitFigures(false)}, count(DISTINCT day::text || visitor) FILTER (WHERE gap IS NULL) AS est FROM v`, args)
    return r ? { ...toRow(r), uniquesEstimated: Number(r.est) } : ZERO
  }
  const [row] = await breakdownFromTotals('all', range)
  if (!row) return ZERO
  const gaps = await q<{ day: string; gap: number; visits: number }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day, gap, visits FROM analytics_gaps WHERE day >= $1::date AND day <= $2::date`, [range.from, range.to])
  const u = uniquesFromGaps(gaps, range.from)
  return { ...row, uniques: u.exact + u.estimated, uniquesEstimated: u.estimated }
}

/** Day by day, every day of the range present (a day with no visits is a zero, not a gap). */
export async function series(range: Range, f: Filters = {}): Promise<Row[]> {
  const rows = answeredFromEvents(range) ? await breakdownFromEvents('all', range, f, { daily: true }) : await breakdownFromTotals('all', range, { daily: true })
  const by = new Map(rows.map((r) => [r.day!, r]))
  return daysIn(range).map((day) => by.get(day) ?? { day, key: 'all', visits: 0, uniques: 0, newVisitors: 0, pageviews: 0, engagedVisits: 0, seconds: 0, n: 0 })
}

export const breakdown = (dim: Dim, range: Range, f: Filters = {}, opts: { daily?: boolean; limit?: number } = {}) =>
  answeredFromEvents(range) ? breakdownFromEvents(dim, range, f, opts) : breakdownFromTotals(dim, range, opts)

/* ---------- Retention ---------- */

export type Cohort = { cohort: string; size: number; weeks: (number | null)[] }

/**
 * Of the readers whose first visit was in a given week, how many came back in each week after.
 * Counted from the first-visit week each browser reports about itself, so it only covers readers
 * who allowed measurement and whose browser kept the date. A week still to come is null.
 */
export async function retention(weeks = 8): Promise<Cohort[]> {
  const thisWeek = (await one<{ w: string }>(`SELECT to_char(date_trunc('week', $1::date), 'YYYY-MM-DD') AS w`, [today()]))!.w
  const first = addDays(thisWeek, -7 * (weeks - 1))
  const rows = await q<{ cohort: string; week: string; visitors: string }>(
    `SELECT to_char(cohort, 'YYYY-MM-DD') AS cohort, to_char(date_trunc('week', day), 'YYYY-MM-DD') AS week, sum(visitors) AS visitors FROM analytics_cohorts WHERE cohort >= $1::date AND day >= $1::date GROUP BY 1, 2`,
    [first]
  )
  return Array.from({ length: weeks }, (_, i) => {
    const cohort = addDays(first, 7 * i)
    const mine = rows.filter((r) => r.cohort === cohort)
    const at = (k: number) => Number(mine.find((r) => r.week === addDays(cohort, 7 * k))?.visitors ?? 0)
    const span = (dayNumber(thisWeek) - dayNumber(cohort)) / 7
    return { cohort, size: at(0), weeks: Array.from({ length: weeks }, (_, k) => (k > span ? null : at(k))) }
  })
}

/* ---------- Right now ---------- */

/** The last 30 minutes, minute by minute, and what is being read. Straight from the events; cheap (events_at index). */
export async function realtime() {
  const [minutes, active, pages, countries, sources] = await Promise.all([
    q<{ m: string; views: string }>(`SELECT to_char(g AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI":00Z"') AS m, count(e.id) AS views FROM generate_series(date_trunc('minute', now()) - interval '29 minutes', date_trunc('minute', now()), '1 minute') g LEFT JOIN events e ON e.type = 'page' AND e.at >= g AND e.at < g + interval '1 minute' GROUP BY g ORDER BY g`),
    one<{ now: string; half: string }>(`SELECT count(DISTINCT visit) FILTER (WHERE at > now() - interval '5 minutes') AS now, count(DISTINCT visit) AS half FROM events WHERE visit IS NOT NULL AND at > now() - interval '30 minutes'`),
    q<{ key: string; views: string }>(`SELECT path AS key, count(*) AS views FROM events WHERE type = 'page' AND at > now() - interval '30 minutes' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`),
    q<{ key: string; visits: string }>(`SELECT coalesce(country, '??') AS key, count(DISTINCT visit) AS visits FROM events WHERE visit IS NOT NULL AND at > now() - interval '30 minutes' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8`),
    q<{ key: string; visits: string }>(`SELECT ${sourceSql('ref', 'medium')} AS key, count(*) AS visits FROM events WHERE type = 'page' AND gap IS NOT NULL AND at > now() - interval '30 minutes' GROUP BY 1 ORDER BY 2 DESC`),
  ])
  return {
    at: new Date().toISOString(),
    minutes: minutes.map((r) => ({ at: r.m, views: Number(r.views) })),
    activeVisits: Number(active?.now ?? 0),
    visits30: Number(active?.half ?? 0),
    pages: pages.map((r) => ({ key: r.key, views: Number(r.views) })),
    countries: countries.map((r) => ({ key: r.key, visits: Number(r.visits) })),
    sources: sources.map((r) => ({ key: r.key, visits: Number(r.visits) })),
  }
}

/** What the dashboard needs to explain itself: when each measurement began, and how far back the events go. */
export async function meta() {
  const since = await q<{ metric: string; day: string }>(`SELECT metric, to_char(day, 'YYYY-MM-DD') AS day FROM analytics_since`)
  const first = await one<{ day: string | null }>(`SELECT to_char(min(day), 'YYYY-MM-DD') AS day FROM analytics_daily WHERE dim = 'all' AND visits > 0`)
  return { today: today(), eventsFrom: rawFloor(), retentionDays: config.eventsRetentionDays, firstDay: first?.day ?? null, since: Object.fromEntries(since.map((s) => [s.metric, s.day])), actions: ACTIONS.map((a) => ({ id: a.id, name: a.name, sent: a.sent })) }
}

/** Drop daily totals older than ANALYTICS_TOTALS_DAYS (default: a little over two years). Returns how many rows went. */
export async function pruneTotals(days = Number(process.env.ANALYTICS_TOTALS_DAYS) || 800): Promise<number> {
  const r = await one<{ n: string }>(
    `WITH a AS (DELETE FROM analytics_daily WHERE day < current_date - $1::int RETURNING 1), b AS (DELETE FROM analytics_gaps WHERE day < current_date - $1::int RETURNING 1), c AS (DELETE FROM analytics_cohorts WHERE day < current_date - $1::int RETURNING 1)
     SELECT (SELECT count(*) FROM a) + (SELECT count(*) FROM b) + (SELECT count(*) FROM c) AS n`,
    [Math.max(100, days)]
  )
  return Number(r?.n ?? 0)
}
