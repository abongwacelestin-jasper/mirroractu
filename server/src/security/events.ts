/**
 * Recording security events (table security_events, migration 035).
 *
 *   recordSecurityEvent('ratelimit', { route: '/api/v1/search', ip: req.ip, country: 'RW' })
 *
 * A call only adds one to a counter in memory: it never waits for the database and never throws,
 * so recording cannot slow or break the request it is about. Every few seconds the counters are
 * written in one statement, added to the row for their (hour, kind, route, network).
 *
 * Bounded on purpose, so that an attack cannot fill the database:
 *   - one row per (hour, kind, route, network), however many requests it stands for;
 *   - `route` is a route pattern or a fixed family name, never text the caller chose (logic.ts);
 *   - an API instance keeps at most HOUR_KEYS_MAX distinct rows apart per hour; past that,
 *     further networks are counted together as 'other';
 *   - rows go after RETENTION_DAYS, and the table as a whole is cut back to ROWS_MAX (prune.ts).
 *
 * Privacy: the address is cut to its network before it is kept (net.ts: IPv4 /24, IPv6 /64).
 * No full address, no email, no user agent is stored here.
 */
import { publish } from '../bus'
import { q } from '../db'
import { log } from '../log'
import { type Kind, Tally } from './logic'
import { networkOf } from './net'

export const HOUR_KEYS_MAX = 1000
export const RETENTION_DAYS = 30
export const ROWS_MAX = 300_000
const FLUSH_MS = 5000

const tally = new Tally(HOUR_KEYS_MAX)
let timer: NodeJS.Timeout | null = null
let writing = false
let lastWarn = 0
let lastSignal = 0

export type EventDetails = { route?: string; ip?: string; country?: string | null; count?: number }

/** Count one event. Never throws, never waits. */
export function recordSecurityEvent(kind: Kind, details: EventDetails = {}) {
  try {
    const country = details.country && /^[A-Z]{2}$/.test(details.country) ? details.country : null
    tally.add(kind, details.route ?? '', details.ip ? networkOf(details.ip) : '', country, Date.now(), Math.max(1, Math.floor(details.count ?? 1)))
    if (!timer) timer = setTimeout(() => void flushSecurityEvents(), FLUSH_MS).unref()
  } catch {
    /* recording must never break a request */
  }
}

/** Write what has been counted. Called by the timer, and once more when the API stops. */
export async function flushSecurityEvents() {
  if (timer) clearTimeout(timer)
  timer = null
  if (writing || !tally.size) return
  writing = true
  const rows = tally.take()
  try {
    await q(
      `INSERT INTO security_events AS e (hour, kind, route, network, country, count, first_at, last_at)
       SELECT * FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::timestamptz[], $8::timestamptz[])
       ON CONFLICT (hour, kind, route, network) DO UPDATE SET count = e.count + EXCLUDED.count, last_at = greatest(e.last_at, EXCLUDED.last_at), country = coalesce(EXCLUDED.country, e.country)`,
      [rows.map((r) => r.hour), rows.map((r) => r.kind), rows.map((r) => r.route), rows.map((r) => r.network), rows.map((r) => r.country), rows.map((r) => r.count), rows.map((r) => new Date(r.first).toISOString()), rows.map((r) => new Date(r.last).toISOString())]
    )
    // Open Security screens load again, at most every ten seconds.
    if (Date.now() - lastSignal > 10_000) {
      lastSignal = Date.now()
      publish('security')
    }
  } catch (e) {
    // The batch is dropped rather than kept: memory must not grow while the database is away.
    if (Date.now() - lastWarn > 60_000) {
      lastWarn = Date.now()
      log.warn(`Security: could not record ${rows.length} event rows: ${(e as Error)?.message ?? e}`)
    }
  } finally {
    writing = false
    if (tally.size && !timer) timer = setTimeout(() => void flushSecurityEvents(), FLUSH_MS).unref()
  }
}

/** Old rows, and anything past the table's ceiling (oldest hours first). For prune.ts. */
export async function pruneSecurity() {
  const count = async (sql: string, params: unknown[] = []) => {
    try {
      return Number((await q<{ n: string }>(`WITH gone AS (${sql} RETURNING 1) SELECT count(*) AS n FROM gone`, params))[0]?.n ?? 0)
    } catch (e) {
      log.warn(`Prune failed: ${(e as Error).message}`)
      return 0
    }
  }
  const events = await count('DELETE FROM security_events WHERE hour < now() - make_interval(days => $1)', [RETENTION_DAYS])
  const overflow = await count('DELETE FROM security_events WHERE hour < (SELECT hour FROM security_events ORDER BY hour DESC OFFSET $1 LIMIT 1)', [ROWS_MAX])
  // Alerts and ended blocks are few; they are kept three months, long enough to look back over an incident.
  const alerts = await count("DELETE FROM security_alerts WHERE at < now() - interval '90 days'")
  const blocks = await count("DELETE FROM security_blocks WHERE coalesce(removed_at, expires_at) < now() - interval '90 days'")
  return { securityEvents: events + overflow, securityAlerts: alerts, securityBlocks: blocks }
}
