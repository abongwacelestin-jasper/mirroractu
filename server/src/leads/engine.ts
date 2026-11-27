/**
 * The engine that collects news leads for editors from NewsData.io, inside a daily budget.
 *
 * Leads are for the newsroom only. They are never shown to readers, never published, and never
 * copied into a story: an editor who starts from one reports it again from scratch.
 *
 *   Queries    A fixed round of queries: the countries (LEADS_COUNTRIES, by default the African
 *              editions) in groups of five, each with a few sets of categories. Each round
 *              takes the next few, so every query comes up in turn, day after day.
 *   Pace       A round every LEADS_INTERVAL_MIN minutes (30). How many queries a round makes
 *              is what is left of today's budget spread over the rounds still to come before
 *              00:00 UTC, between 1 and 6. Requests within a round are a few seconds apart.
 *   Budget     LEADS_BUDGET requests per UTC day (150, under the free plan's ~200 credits). At
 *              the budget, fetching stops until 00:00 UTC.
 *   Slow down  "Too many requests" pauses the provider, doubling if it happens again (an hour
 *              at most). "Credits used up" pauses it until 00:00 UTC. A refused key pauses it
 *              for six hours and says so on the dashboard.
 *   Failure    Any other error is counted, shown, and the round moves on: one bad query never
 *              stops the others.
 *   Storage    Only title, a short description, source, link, time, countries, categories and
 *              language (see newsdata.ts). The same article seen twice is one lead.
 *   Clean-up   Dismissed leads and leads nobody touched go after 14 days; leads being followed
 *              stay until 30 days after their last change.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). The
 * dashboard's Leads page is told whenever something changes (live topic "leads", staff only).
 */
import type pg from 'pg'

import { COUNTRIES } from '../../../src/data/geo'
import { publish } from '../bus'
import { config } from '../config'
import { one, pool, q } from '../db'
import { DayLimit, KeyRefused, Lead, PROVIDER, Query, RateLimited, fetchLatest } from './newsdata'

const TICK_MS = 60000
const LOCK_KEY = 778212
const GAP_MS = 4000
const MAX_PER_ROUND = 6
const HOUR = 3600
let leader: pg.PoolClient | null = null
let lastPurge = 0

const today = "(now() AT TIME ZONE 'UTC')::date"
export const secondsToMidnightUtc = (now = new Date()) => Math.max(60, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000))
const jitter = (seconds: number) => Math.round(seconds * (0.95 + Math.random() * 0.1))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const connected = () => !!config.leads.apiKey

/* ---------- The round of queries ---------- */

/** Category sets, in NewsData's own words. Null asks for everything (its top news included). */
const CATEGORY_SETS: (string[] | null)[] = [null, ['politics', 'world', 'domestic', 'crime'], ['business', 'technology', 'science'], ['environment', 'health', 'education'], ['sports', 'entertainment', 'lifestyle']]

export const leadCountries = () => (config.leads.countries.length ? config.leads.countries : COUNTRIES.filter((c) => c.region === 'Africa').map((c) => c.code.toLowerCase()))

/**
 * Every query, in the order they are asked. Country groups alternate, so consecutive queries
 * cover different countries: group 1 everything, group 2 everything, …, group 1 politics, …
 */
export function allQueries(countries = leadCountries(), languages = config.leads.languages): Query[] {
  const groups: string[][] = []
  for (let i = 0; i < countries.length; i += 5) groups.push(countries.slice(i, i + 5))
  return CATEGORY_SETS.flatMap((categories) => groups.map((g) => ({ countries: g, categories, languages })))
}

/** Queries for this round: today's budget left, spread over the rounds left before 00:00 UTC. */
export function perRound(budgetLeft: number, secondsLeft: number, intervalS: number, queries: number) {
  if (budgetLeft < 1 || queries < 1) return 0
  const rounds = Math.max(1, Math.ceil(secondsLeft / intervalS))
  return Math.max(1, Math.min(MAX_PER_ROUND, queries, Math.ceil(budgetLeft / rounds)))
}

/* ---------- Start-up ---------- */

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
      console.log('Leads: this instance is fetching')
      return true
    }
  } catch {
    /* fall through */
  }
  client.release()
  return false
}

/* ---------- Usage ---------- */

async function count(column: 'requests' | 'errors' | 'found', by = 1) {
  await q(`INSERT INTO leads_usage (provider, ${column}) VALUES ($1, $2) ON CONFLICT (provider, day) DO UPDATE SET ${column} = leads_usage.${column} + $2`, [PROVIDER, by])
}
const usedToday = async () => Number((await one<{ requests: number }>(`SELECT requests FROM leads_usage WHERE provider = $1 AND day = ${today}`, [PROVIDER]))?.requests ?? 0)

/* ---------- Storing ---------- */

/** New leads only: an article already stored (by id or by link) is left as the editors left it. */
export async function storeLeads(leads: Lead[]) {
  let added = 0
  for (const l of leads) {
    const r = await q(
      `INSERT INTO leads (provider, article_id, link_hash, title, description, source_id, source_name, source_url, link, published_at, countries, categories, language, desk)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT DO NOTHING RETURNING id`,
      [PROVIDER, l.articleId, l.linkHash, l.title, l.description, l.sourceId, l.sourceName, l.sourceUrl, l.link, l.publishedAt, l.countries, l.categories, l.language, l.desk]
    )
    added += r.length
  }
  return added
}

async function purge() {
  if (Date.now() - lastPurge < HOUR * 1000) return
  lastPurge = Date.now()
  const gone = await q(
    `DELETE FROM leads WHERE
       (status = 'dismissed' AND coalesce(status_at, updated_at) < now() - interval '14 days')
       OR (status = 'new' AND updated_at < now() - interval '14 days')
       OR (status = 'following' AND updated_at < now() - interval '30 days')
     RETURNING id`
  )
  await q('DELETE FROM leads_usage WHERE day < current_date - 30')
  if (gone.length) publish('leads')
}

/* ---------- One request ---------- */

/** True if the round may go on. */
async function fetchOne(query: Query) {
  await count('requests')
  await q('UPDATE leads_state SET last_fetch_at = now() WHERE provider = $1', [PROVIDER])
  try {
    const { leads } = await fetchLatest(query)
    const added = await storeLeads(leads)
    if (added) await count('found', added)
    await q('UPDATE leads_state SET last_ok_at = now(), pause_s = 0 WHERE provider = $1', [PROVIDER])
    return true
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    await count('errors')
    const fail = (pauseS: number | null, text: string) =>
      q(
        `UPDATE leads_state SET last_error = $2, last_error_at = now()${pauseS !== null ? ', paused_until = now() + make_interval(secs => $3::int), pause_s = $3::int' : ''} WHERE provider = $1`,
        pauseS !== null ? [PROVIDER, text, pauseS] : [PROVIDER, text]
      )
    if (e instanceof DayLimit) {
      await fail(secondsToMidnightUtc() + 120, `Today's credits are used up (${message}). Paused until 00:00 UTC.`)
      console.warn("Leads: NewsData says today's credits are used up. Paused until 00:00 UTC.")
      return false
    }
    if (e instanceof RateLimited) {
      const prev = (await one<{ pause_s: number }>('SELECT pause_s FROM leads_state WHERE provider = $1', [PROVIDER]))?.pause_s ?? 0
      const pause = Math.min(HOUR, Math.max(e.retryAfterS ?? 0, prev ? prev * 2 : 300))
      await fail(pause, `Asked to slow down (${message}). Paused ${Math.round(pause / 60)} min.`)
      console.warn(`Leads: NewsData asked us to slow down. Pausing ${Math.round(pause / 60)} min.`)
      return false
    }
    if (e instanceof KeyRefused) {
      await fail(6 * HOUR, `The key was refused (${message}). Check NEWSDATA_API_KEY.`)
      console.warn('Leads: NewsData refused the key. Check NEWSDATA_API_KEY. Trying again in 6 hours.')
      return false
    }
    await fail(null, message)
    if (config.logLevel === 'debug') console.warn(`Leads: query ${query.countries.join(',')} ${query.categories?.join(',') ?? 'all'} failed: ${message}`)
    return true
  }
}

/* ---------- The loop ---------- */

async function tick() {
  if (!(await tryLead())) return
  await purge()
  const state = await one<{ cursor: number; paused_until: Date | null; next_round_at: Date }>('SELECT cursor, paused_until, next_round_at FROM leads_state WHERE provider = $1', [PROVIDER])
  if (!state) return
  if (state.paused_until && new Date(state.paused_until) > new Date()) return
  if (new Date(state.next_round_at) > new Date()) return

  const queries = allQueries()
  const intervalS = config.leads.intervalMin * 60
  const n = perRound(config.leads.budget - (await usedToday()), secondsToMidnightUtc(), intervalS, queries.length)
  // Booked before fetching, so a slow round or a restart never runs the same round twice.
  await q('UPDATE leads_state SET next_round_at = now() + make_interval(secs => $2::int) WHERE provider = $1', [PROVIDER, n ? jitter(intervalS) : secondsToMidnightUtc() + 60])
  let cursor = state.cursor
  try {
    for (let i = 0; i < n; i++) {
      if (i) await sleep(GAP_MS)
      const query = queries[cursor % queries.length]
      cursor = (cursor + 1) % queries.length
      await q('UPDATE leads_state SET cursor = $2 WHERE provider = $1', [PROVIDER, cursor])
      if (!(await fetchOne(query))) break
    }
  } finally {
    publish('leads')
  }
}

/** One pass of the loop, for checks. The running engine calls it every minute. */
export const leadsTick = () => tick()

export async function startLeads() {
  if (!connected()) return console.log('Leads: not connected (NEWSDATA_API_KEY is not set). Nothing is fetched.')
  await q('INSERT INTO leads_state (provider) VALUES ($1) ON CONFLICT DO NOTHING', [PROVIDER])
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => console.warn('Leads: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }
  setInterval(run, TICK_MS).unref()
  setTimeout(run, 5000).unref()
  console.log(`Leads: engine started (NewsData.io, ${allQueries().length} queries, ${config.leads.budget} requests a day at most)`)
}

/* ---------- For the dashboard ---------- */

export async function leadsStatus() {
  const usage = await one<{ requests: number; errors: number; found: number }>(`SELECT requests, errors, found FROM leads_usage WHERE provider = $1 AND day = ${today}`, [PROVIDER])
  const s = await one<{ last_fetch_at: Date | null; last_ok_at: Date | null; last_error: string | null; last_error_at: Date | null; paused_until: Date | null; next_round_at: Date }>(
    'SELECT last_fetch_at, last_ok_at, last_error, last_error_at, paused_until, next_round_at FROM leads_state WHERE provider = $1',
    [PROVIDER]
  )
  const paused = s?.paused_until && new Date(s.paused_until) > new Date() ? s.paused_until : null
  return {
    connected: connected(),
    provider: 'NewsData.io',
    budget: config.leads.budget,
    usedToday: usage?.requests ?? 0,
    errorsToday: usage?.errors ?? 0,
    foundToday: usage?.found ?? 0,
    lastFetchAt: s?.last_fetch_at ?? null,
    lastOkAt: s?.last_ok_at ?? null,
    // An error older than the last good answer is history, not the current state.
    lastError: s?.last_error && (!s.last_ok_at || !s.last_error_at || new Date(s.last_error_at) >= new Date(s.last_ok_at)) ? s.last_error : null,
    lastErrorAt: s?.last_error_at ?? null,
    pausedUntil: paused,
    nextRoundAt: connected() && s ? s.next_round_at : null,
    intervalMin: config.leads.intervalMin,
    countries: leadCountries().map((c) => c.toUpperCase()),
    languages: config.leads.languages,
    queries: allQueries().length,
  }
}

/** Bring the next round forward to now. The budget still applies. */
export async function refreshLeads() {
  const r = await q("UPDATE leads_state SET next_round_at = now() WHERE provider = $1 AND (paused_until IS NULL OR paused_until < now()) RETURNING provider", [PROVIDER])
  const left = Math.max(0, config.leads.budget - (await usedToday()))
  return { queued: r.length > 0, budgetLeft: left }
}
