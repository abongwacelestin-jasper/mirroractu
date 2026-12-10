/**
 * The engine that keeps "Headlines from around the web" fresh, from GNews, inside its share of
 * the GNews account's daily quota (lists.ts says what each list asks).
 *
 *   On         Whenever GNEWS_API_KEY is set, unless HEADLINES=off. Off: nothing is fetched and
 *              the site hides the panel.
 *   Demand     A list a reader asked for in the last two hours is refreshed about every 30
 *              minutes; others drift to every 4 hours. A list asked for the first time jumps the
 *              queue. One request at a time, a few seconds apart.
 *   Budget     GNEWS_HEADLINES_BUDGET requests per UTC day (650), and never past
 *              GNEWS_DAILY_QUOTA (1000) counting the leads' requests too (leads/usage.ts, as
 *              "gnews:headlines"). Running ahead of the clock slows every list down; at the
 *              budget, fetching stops until 00:00 UTC.
 *   Slow down  "Too many requests" (or GNews being down) pauses the engine, doubling if it happens
 *              again (an hour at most). "Quota used up" pauses it until 00:00 UTC. A refused key
 *              pauses it for six hours.
 *   Failure    A list that errors is retried later and later (doubling, from ten minutes).
 *   Never out  A failed fetch or an empty answer never removes a list: the last good one keeps
 *              being served, with its age, until it is 36 hours old.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Everything it
 * knows is in the database (headline_lists, and leads_state / leads_usage under
 * "gnews:headlines"), so a restart carries on where it left off.
 */
import type pg from 'pg'

import { bump, cached } from '../cache'
import { publish } from '../bus'
import { config } from '../config'
import { one, pool, q } from '../db'
import { DayLimit, KeyRefused, RateLimited } from '../leads/common'
import { fetchGNews } from '../leads/gnews'
import { accountUsedToday, budgetLeft, countUsage, usageToday } from '../leads/usage'
import { blockedTerms } from '../webtrends/engine'
import { CREDIT, HeadlineItem, ListDef, allLists, cleanItems, listByKey, listKeyFor, toItems } from './lists'

export const CALLER = 'gnews:headlines'
const TICK_MS = 5000
const GAP_MS = 3000
const LOCK_KEY = 778214
const HOUR = 3600
/** Lists readers look at. */
export const WANTED_S = 1800
/** Lists nobody has asked for lately. */
export const IDLE_S = 4 * HOUR
/** Older than this, a list is not shown at all. */
export const KEEP_S = 36 * HOUR
/** Older than this, a list is shown marked as stale. */
export const STALE_S = 3 * HOUR
let leader: pg.PoolClient | null = null
let lastRequest = 0

export const headlinesOn = () => config.headlines.on && !!config.leads.gnews.apiKey
const jitter = (seconds: number) => Math.round(seconds * (0.9 + Math.random() * 0.2))
const secondsToMidnightUtc = (now = new Date()) => Math.max(60, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000))

/** What the headlines may still ask today: their own share, and what the leads left of the account's quota. */
export async function headlinesLeft() {
  return budgetLeft(config.headlines.budget, (await usageToday(CALLER)).requests, config.leads.gnews.quota, await accountUsedToday('gnews'))
}

/**
 * How much to slow down because of today's budget: 1 on pace, more when the day's use is ahead
 * of the clock, Infinity when nothing is left. Exported for the check script.
 */
export function budgetFactor(used: number, left: number, share: number, now = new Date()) {
  if (left < 1) return Infinity
  const dayPart = Math.max(0.05, (now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds()) / 86400)
  const ahead = used / Math.max(1, share) - dayPart
  return ahead > 0.1 ? 1 + ahead * 6 : 1
}

/* ---------- Start-up ---------- */

async function ensureRows() {
  const keys = allLists().map((l) => l.key)
  // Spread first fetches out, so a fresh start does not ask for everything at once. International first.
  await q(
    `INSERT INTO headline_lists (key, next_at)
     SELECT k, now() + (row_number() OVER () * 20) * interval '1 second' FROM unnest($1::text[]) AS k
     ON CONFLICT DO NOTHING`,
    [['ed:INT', ...keys.filter((k) => k !== 'ed:INT')]]
  )
  await q('INSERT INTO leads_state (provider) VALUES ($1) ON CONFLICT DO NOTHING', [CALLER])
}

async function tryLead() {
  if (leader) return true
  const client = await pool.connect()
  try {
    const r = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])
    if (r.rows[0].ok) {
      leader = client
      client.on('error', () => {
        leader = null
      })
      console.log('Headlines: this instance is fetching')
      return true
    }
  } catch {
    /* fall through */
  }
  client.release()
  return false
}

/* ---------- One fetch ---------- */

type Row = { key: string; items: HeadlineItem[]; fails: number; wanted: boolean }

async function fetchOne(def: ListDef, row: Row, slow: number) {
  lastRequest = Date.now()
  await countUsage(CALLER, 'requests')
  await q('UPDATE leads_state SET last_fetch_at = now() WHERE provider = $1', [CALLER])
  try {
    const got = await fetchGNews(def.request, config.leads.gnews.apiKey)
    const items = toItems(got.articles, await blockedTerms())
    const keep = items.length === 0 && (row.items ?? []).length > 0
    const same = JSON.stringify(items.map((i) => i.url)) === JSON.stringify((row.items ?? []).map((i) => i.url))
    const interval = jitter(Math.min(12 * HOUR, (row.wanted ? WANTED_S : IDLE_S) * slow))
    // An empty answer does not wipe a good list: the old one stays until it is too old to show.
    await q(
      `UPDATE headline_lists SET items = CASE WHEN $2 THEN items ELSE $3::jsonb END, status = $4, fails = 0, last_error = NULL,
         fetched_at = CASE WHEN $2 THEN fetched_at ELSE now() END, interval_s = $5::int, next_at = now() + make_interval(secs => $5::int)
       WHERE key = $1`,
      [def.key, keep, JSON.stringify(items), items.length ? 'ok' : 'empty', interval]
    )
    await q('UPDATE leads_state SET last_ok_at = now(), pause_s = 0 WHERE provider = $1', [CALLER])
    if (!same && !keep) await bump('headlines')
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    await countUsage(CALLER, 'errors')
    const pauseAll = (pauseS: number, text: string) =>
      q('UPDATE leads_state SET last_error = $2, last_error_at = now(), paused_until = now() + make_interval(secs => $3::int), pause_s = $3::int WHERE provider = $1', [CALLER, text, pauseS])
    if (e instanceof DayLimit) {
      await pauseAll(secondsToMidnightUtc() + 120, `Today's quota is used up (${message}). Paused until 00:00 UTC.`)
      console.warn("Headlines: GNews says today's quota is used up. Paused until 00:00 UTC.")
    } else if (e instanceof RateLimited) {
      const prev = (await one<{ pause_s: number }>('SELECT pause_s FROM leads_state WHERE provider = $1', [CALLER]))?.pause_s ?? 0
      const pause = Math.min(HOUR, Math.max(e.retryAfterS ?? 0, prev ? prev * 2 : 300))
      await pauseAll(pause, `Asked to slow down (${message}). Paused ${Math.round(pause / 60)} min.`)
      console.warn(`Headlines: GNews asked us to slow down. Pausing ${Math.round(pause / 60)} min.`)
    } else if (e instanceof KeyRefused) {
      await pauseAll(6 * HOUR, `The key was refused (${message}). Check GNEWS_API_KEY.`)
      console.warn('Headlines: GNews refused the key. Check GNEWS_API_KEY. Trying again in 6 hours.')
    } else {
      await q('UPDATE leads_state SET last_error = $2, last_error_at = now() WHERE provider = $1', [CALLER, `${def.key}: ${message}`])
      if (config.logLevel === 'debug') console.warn(`Headlines: ${def.key} failed: ${message}`)
    }
    // This list waits its turn again: ten minutes, then twenty, forty… up to six hours.
    const fails = row.fails + 1
    const wait = jitter(Math.min(6 * HOUR, 600 * 2 ** Math.min(fails - 1, 6)))
    await q(
      "UPDATE headline_lists SET status = CASE WHEN jsonb_array_length(items) > 0 THEN status ELSE 'error' END, fails = $2, last_error = $3, next_at = now() + make_interval(secs => $4::int) WHERE key = $1",
      [def.key, fails, message, wait]
    )
  } finally {
    // The dashboard follows the engine as it works.
    publish('engine')
  }
}

async function tick() {
  if (!headlinesOn() || !(await tryLead())) return
  if (Date.now() - lastRequest < GAP_MS) return
  const state = await one<{ paused: boolean }>('SELECT coalesce(paused_until > now(), false) AS paused FROM leads_state WHERE provider = $1', [CALLER])
  if (state?.paused) return
  const left = await headlinesLeft()
  const slow = budgetFactor((await usageToday(CALLER)).requests, left, config.headlines.budget)
  if (slow === Infinity) return
  const known = allLists(config.leads.gnews.max).map((l) => l.key)
  // The most wanted list that is due: asked for by a reader first, then the longest overdue.
  const row = await one<Row>(
    `SELECT key, items, fails, coalesce(wanted_at > now() - interval '2 hours', false) AS wanted FROM headline_lists
     WHERE next_at <= now() AND key = ANY($1)
     ORDER BY (wanted_at > now() - interval '2 hours') DESC NULLS LAST, next_at LIMIT 1`,
    [known]
  )
  const def = row && listByKey(row.key, config.leads.gnews.max)
  if (row && def) await fetchOne(def, row, slow)
}

export async function startHeadlines() {
  if (!config.headlines.on) return console.log('Headlines: off (HEADLINES=off)')
  if (!config.leads.gnews.apiKey) return console.log('Headlines: not connected (GNEWS_API_KEY is not set). Nothing is fetched and the panel is hidden.')
  await ensureRows()
  let busy = false
  setInterval(() => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => console.warn('Headlines: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }, TICK_MS).unref()
  console.log(`Headlines: engine started (GNews, ${allLists().length} lists, ${config.headlines.budget} requests a day at most)`)
}

/* ---------- Demand ---------- */

const wantedAt = new Map<string, number>()
/** A reader asked for this list. Refresh it ahead of ones nobody is looking at. */
export function want(key: string) {
  if (Date.now() - (wantedAt.get(key) ?? 0) < 10 * 60000) return
  wantedAt.set(key, Date.now())
  // Never fetched, or drifting slowly because nobody wanted it: bring the next fetch forward.
  q(`UPDATE headline_lists SET wanted_at = now(), next_at = CASE WHEN status = 'new' OR (fails = 0 AND interval_s > ${WANTED_S * 1.5}) THEN least(next_at, now()) ELSE next_at END WHERE key = $1`, [key]).catch(() => {})
}

/* ---------- Reading ---------- */

export type HeadlinesAnswer = {
  configured: boolean
  list: string | null
  name: string | null
  fetchedAt: string | null
  stale: boolean
  credit: typeof CREDIT
  items: HeadlineItem[]
}

/** What the public route answers, from a stored row. Exported for the check script. */
export function answer(key: string | null, name: string | null, row: { items: HeadlineItem[]; fetched_at: Date | string | null; age_s: number } | null, blocked: string[]): HeadlinesAnswer {
  const fresh = row && row.fetched_at && row.age_s < KEEP_S ? row : null
  return {
    configured: true,
    list: key,
    name,
    fetchedAt: fresh ? new Date(fresh.fetched_at!).toISOString() : null,
    stale: !!fresh && fresh.age_s > STALE_S,
    credit: CREDIT,
    // Only these five fields leave the server, whatever is stored.
    items: fresh ? cleanItems(fresh.items, blocked).slice(0, 10).map((i) => ({ title: i.title, url: i.url, source: { name: i.source?.name ?? null, url: i.source?.url ?? null }, publishedAt: i.publishedAt ?? null, lang: i.lang ?? null })) : [],
  }
}

/** The list for a page: a desk's own, or the reader's edition (INT when unknown). */
export async function headlines(country: string | null | undefined, desk: string | null | undefined): Promise<HeadlinesAnswer> {
  const key = listKeyFor(country, desk)
  if (!headlinesOn() || !key) return { configured: headlinesOn(), list: key, name: null, fetchedAt: null, stale: false, credit: CREDIT, items: [] }
  want(key)
  return cached('headlines', key, 60, async () => {
    const def = listByKey(key)
    const row = await one<{ items: HeadlineItem[]; fetched_at: Date | null; age_s: number }>('SELECT items, fetched_at, extract(epoch FROM now() - fetched_at)::int AS age_s FROM headline_lists WHERE key = $1 AND fetched_at IS NOT NULL', [key])
    return answer(key, def?.name ?? null, row ?? null, await blockedTerms())
  })
}

/* ---------- For the dashboard ---------- */

export async function headlinesStatus() {
  const usage = await usageToday(CALLER)
  const s = await one<{ last_fetch_at: Date | null; last_ok_at: Date | null; last_error: string | null; last_error_at: Date | null; paused_until: Date | null }>(
    'SELECT last_fetch_at, last_ok_at, last_error, last_error_at, paused_until FROM leads_state WHERE provider = $1',
    [CALLER]
  )
  const lists = await q<{ key: string; n: number; fails: number; wanted: boolean; fetched_at: Date | null; next_at: Date }>(
    "SELECT key, jsonb_array_length(items) AS n, fails, coalesce(wanted_at > now() - interval '2 hours', false) AS wanted, fetched_at, next_at FROM headline_lists ORDER BY key"
  )
  return {
    on: config.headlines.on,
    connected: !!config.leads.gnews.apiKey,
    running: headlinesOn(),
    budget: config.headlines.budget,
    quota: config.leads.gnews.quota,
    usedToday: usage.requests,
    errorsToday: usage.errors,
    accountUsedToday: await accountUsedToday('gnews'),
    budgetLeft: headlinesOn() ? await headlinesLeft() : 0,
    lastFetchAt: s?.last_fetch_at ?? null,
    lastOkAt: s?.last_ok_at ?? null,
    // An error older than the last good answer is history, not the current state.
    lastError: s?.last_error && (!s.last_ok_at || !s.last_error_at || new Date(s.last_error_at) >= new Date(s.last_ok_at)) ? s.last_error : null,
    lastErrorAt: s?.last_error_at ?? null,
    pausedUntil: s?.paused_until && new Date(s.paused_until) > new Date() ? s.paused_until : null,
    lists: { total: lists.length, ok: lists.filter((l) => l.n > 0).length, failing: lists.filter((l) => l.fails > 0).length, wanted: lists.filter((l) => l.wanted).length },
  }
}
