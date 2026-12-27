/**
 * What the Security screen and the alerts read from the database. Every query is bounded by a
 * time range on security_events' primary key (hour first), so none walks the whole table.
 */
import { one, q } from '../db'
import { budgetsNow } from './budgets'
import { networkOf } from './net'
import { type Metrics, REFUSED, assess, budgetSteps, median, slidingHour } from './logic'

const UTC_HOUR = "date_trunc('hour', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"
const NEW_SIGNIN = ['staff.login.new_device', 'staff.login.new_country']

type HourRow = { hour: Date; refused: number; probes: number; fails: number; pauses: number; fresh: number }

/** One row per hour for the last `hours` hours (the hour in progress last), hours with nothing included. */
async function hourly(hours: number): Promise<HourRow[]> {
  return q<HourRow>(
    `SELECT h.hour,
            coalesce(sum(e.count) FILTER (WHERE e.kind = ANY($2)), 0)::int AS refused,
            coalesce(sum(e.count) FILTER (WHERE e.kind = 'probe'), 0)::int AS probes,
            coalesce(sum(e.count) FILTER (WHERE e.kind = 'staff.login.failed'), 0)::int AS fails,
            coalesce(sum(e.count) FILTER (WHERE e.kind = 'staff.login.locked'), 0)::int AS pauses,
            coalesce(sum(e.count) FILTER (WHERE e.kind = ANY($3)), 0)::int AS fresh
       FROM generate_series(${UTC_HOUR} - make_interval(hours => $1 - 1), ${UTC_HOUR}, interval '1 hour') AS h(hour)
       LEFT JOIN security_events e ON e.hour = h.hour
      GROUP BY h.hour ORDER BY h.hour`,
    [hours, REFUSED, NEW_SIGNIN]
  )
}

/** The figures the status line and the alerts are decided on (logic.ts, assess). */
export function metricsFrom(rows: HourRow[], budgetsSpent: string[], now = new Date()): Metrics {
  const current = rows.at(-1)
  const previous = rows.at(-2)
  // An ordinary hour: the middle one of the week before the last two hours.
  const before = rows.slice(0, -2)
  const minute = now.getUTCMinutes()
  const last24 = rows.slice(-24)
  const sum = (list: HourRow[], f: (r: HourRow) => number) => list.reduce((n, r) => n + f(r), 0)
  return {
    refusedLastHour: slidingHour(current?.refused ?? 0, previous?.refused ?? 0, minute),
    refusedOrdinaryHour: median(before.map((r) => r.refused)),
    probesLastHour: slidingHour(current?.probes ?? 0, previous?.probes ?? 0, minute),
    probesOrdinaryHour: median(before.map((r) => r.probes)),
    staffFailsLastHour: slidingHour(current?.fails ?? 0, previous?.fails ?? 0, minute),
    staffPausesLastHour: slidingHour(current?.pauses ?? 0, previous?.pauses ?? 0, minute),
    staffPauses24h: sum(last24, (r) => r.pauses),
    newSignIns24h: sum(last24, (r) => r.fresh),
    budgetsSpent,
  }
}

export async function metricsNow() {
  const [rows, budgets] = await Promise.all([hourly(170), budgetsNow()])
  const metrics = metricsFrom(rows, budgets.filter((b) => budgetSteps(b.used, b.limit).includes(100)).map((b) => b.label))
  return { rows, budgets, metrics, status: assess(metrics) }
}

const RANGES = { '24h': 24, '7d': 168 } as const
type Range = keyof typeof RANGES

async function perRange<T>(f: (hours: number) => Promise<T>): Promise<Record<Range, T>> {
  const [a, b] = await Promise.all([f(RANGES['24h']), f(RANGES['7d'])])
  return { '24h': a, '7d': b }
}
const since = `${UTC_HOUR} - make_interval(hours => $1 - 1)`

/** Everything the Security screen shows, in one answer. */
export async function securityOverview() {
  const { rows, budgets, metrics, status } = await metricsNow()

  const [routes, kinds, networks, probes, probeNetworks, staffNetworks, bursts, blocks, ended, alerts, audit, staffRecent, networkCount] = await Promise.all([
    perRange((h) => q(`SELECT route, kind, sum(count)::int AS count FROM security_events WHERE hour >= ${since} AND kind = ANY($2) GROUP BY route, kind ORDER BY count DESC LIMIT 12`, [h, REFUSED])),
    perRange((h) => q<{ kind: string; count: number }>(`SELECT kind, sum(count)::int AS count FROM security_events WHERE hour >= ${since} GROUP BY kind`, [h])),
    perRange((h) =>
      q(
        `SELECT network, (array_agg(country ORDER BY last_at DESC) FILTER (WHERE country IS NOT NULL))[1] AS country, sum(count)::int AS count, max(last_at) AS last_at,
                (SELECT jsonb_object_agg(kind, n) FROM (SELECT kind, sum(count)::int AS n FROM security_events k WHERE k.hour >= ${since} AND k.network = e.network AND k.kind = ANY($2) GROUP BY kind) x) AS kinds
           FROM security_events e WHERE hour >= ${since} AND kind = ANY($2) AND network NOT IN ('', 'other')
          GROUP BY network ORDER BY count DESC LIMIT 12`,
        [h, REFUSED]
      )
    ),
    perRange((h) => q(`SELECT route AS family, sum(count)::int AS count FROM security_events WHERE hour >= ${since} AND kind = 'probe' GROUP BY route ORDER BY count DESC`, [h])),
    q(`SELECT network, (array_agg(country ORDER BY last_at DESC) FILTER (WHERE country IS NOT NULL))[1] AS country, sum(count)::int AS count, max(last_at) AS last_at FROM security_events WHERE hour >= ${since} AND kind IN ('probe', 'gateway.refused') AND network NOT IN ('', 'other') GROUP BY network ORDER BY count DESC LIMIT 8`, [168]),
    q(`SELECT network, (array_agg(country ORDER BY last_at DESC) FILTER (WHERE country IS NOT NULL))[1] AS country, sum(count)::int AS count, max(last_at) AS last_at FROM security_events WHERE hour >= ${since} AND kind = 'staff.login.failed' AND network NOT IN ('', 'other') GROUP BY network ORDER BY count DESC LIMIT 8`, [168]),
    // A burst: one network asking for ten or more sign-in emails within one hour.
    q(`SELECT hour, network, country, count FROM security_events WHERE hour >= ${since} AND kind = 'reader.signin.request' AND count >= 10 AND network NOT IN ('', 'other') ORDER BY hour DESC, count DESC LIMIT 12`, [168]),
    q(`SELECT b.id::int AS id, b.network, b.scope, b.note, b.country, b.created_at, b.expires_at, u.name AS by FROM security_blocks b LEFT JOIN users u ON u.id = b.created_by WHERE b.removed_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > now()) ORDER BY b.created_at DESC`),
    q(`SELECT b.id::int AS id, b.network, b.scope, b.note, b.created_at, coalesce(b.removed_at, b.expires_at) AS ended_at, b.removed_at IS NOT NULL AS removed, u.name AS by FROM security_blocks b LEFT JOIN users u ON u.id = b.created_by WHERE b.removed_at IS NOT NULL OR b.expires_at <= now() ORDER BY coalesce(b.removed_at, b.expires_at) DESC LIMIT 8`),
    q(`SELECT id::int AS id, at, kind, title, detail, mailed, recipients FROM security_alerts ORDER BY at DESC LIMIT 15`),
    q(`SELECT a.id::int AS id, a.at, a.action, a.target, a.detail, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.at DESC LIMIT 30`),
    q(`SELECT a.id::int AS id, a.at, a.action, a.target, a.detail, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.at > now() - interval '7 days' AND (a.action LIKE 'login%' OR a.action LIKE 'password%' OR a.action LIKE 'security.%') ORDER BY a.at DESC LIMIT 14`),
    one<{ n: number }>(`SELECT count(DISTINCT network)::int AS n FROM security_events WHERE hour >= ${since} AND kind = ANY($2) AND network NOT IN ('', 'other')`, [24, REFUSED]),
  ])

  // The last 7 days by UTC day, from the hourly rows already read.
  const days = new Map<string, number>()
  for (const r of rows.slice(-168)) {
    const day = new Date(r.hour).toISOString().slice(0, 10)
    days.set(day, (days.get(day) ?? 0) + r.refused)
  }
  const count = (range: Range, kind: string) => kinds[range].find((k) => k.kind === kind)?.count ?? 0
  const staff = (range: Range) => ({
    failed: count(range, 'staff.login.failed'),
    paused: count(range, 'staff.login.locked'),
    signedIn: count(range, 'staff.login.ok'),
    newDevice: count(range, 'staff.login.new_device'),
    newCountry: count(range, 'staff.login.new_country'),
    codeSent: count(range, 'staff.code.sent'),
    codeOk: count(range, 'staff.code.ok'),
    codeFailed: count(range, 'staff.code.failed'),
  })
  const readers = (range: Range) => ({ requests: count(range, 'reader.signin.request'), wrongCodes: count(range, 'reader.code.wrong'), wrongLinks: count(range, 'reader.link.wrong') })
  const refused = (range: Range) => REFUSED.reduce((n, k) => n + count(range, k), 0)
  // A network counts as blocked when it is, or when one address inside it is.
  const live = new Set(blocks.flatMap((b: any) => [b.network as string, networkOf(String(b.network).split('/')[0])]))
  const blockedNow = (network: string) => live.has(network)

  return {
    generatedAt: new Date().toISOString(),
    status,
    lastHour: { refused: metrics.refusedLastHour, ordinary: Math.round(metrics.refusedOrdinaryHour) },
    totals: { '24h': refused('24h'), '7d': refused('7d'), networks24h: networkCount?.n ?? 0 },
    byKind: { '24h': Object.fromEntries(REFUSED.map((k) => [k, count('24h', k)])), '7d': Object.fromEntries(REFUSED.map((k) => [k, count('7d', k)])) },
    hours: rows.slice(-24).map((r) => ({ hour: r.hour, value: r.refused })),
    days: [...days].slice(-7).map(([day, value]) => ({ day, value })),
    routes,
    networks: { '24h': networks['24h'].map((n: any) => ({ ...n, blocked: blockedNow(n.network) })), '7d': networks['7d'].map((n: any) => ({ ...n, blocked: blockedNow(n.network) })) },
    staff: { '24h': staff('24h'), '7d': staff('7d'), networks: staffNetworks.map((n: any) => ({ ...n, blocked: blockedNow(n.network) })), recent: staffRecent },
    readers: { '24h': readers('24h'), '7d': readers('7d'), bursts: bursts.map((b: any) => ({ ...b, blocked: blockedNow(b.network) })) },
    probes: { '24h': probes['24h'], '7d': probes['7d'], networks: probeNetworks.map((n: any) => ({ ...n, blocked: blockedNow(n.network) })) },
    budgets,
    blocks: { live: blocks, ended },
    alerts,
    audit,
  }
}
