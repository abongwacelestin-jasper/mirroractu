/**
 * The engine that collects news leads for editors, from NewsData.io and/or GNews, each inside its
 * own daily budget (providers.ts says what each one asks).
 *
 * Leads are for the newsroom only. They are never shown to readers, never published, and never
 * copied into a story: an editor who starts from one reports it again from scratch.
 *
 *   Providers  Each runs only with its key (NEWSDATA_API_KEY, GNEWS_API_KEY); either alone, or
 *              both. They share the loop below but nothing else: each has its own round of
 *              queries, budget, pauses and errors (leads_state and leads_usage, by provider).
 *   Queries    A fixed round of queries per provider, over the countries (LEADS_COUNTRIES, by
 *              default the African editions). Each round takes the next few, so every query
 *              comes up in turn, day after day.
 *   Pace       A round every LEADS_INTERVAL_MIN minutes (30). How many queries a round makes
 *              is what is left of today's budget spread over the rounds still to come before
 *              00:00 UTC, between 1 and 6. Requests within a round are a few seconds apart.
 *   Budget     Per UTC day: LEADS_BUDGET NewsData requests (150, under the free plan's ~200
 *              credits); GNEWS_BUDGET GNews requests (300), and never past GNEWS_DAILY_QUOTA
 *              (1000) counting the public headlines too (usage.ts, server/src/headlines). At the
 *              budget, that provider stops until 00:00 UTC.
 *   Slow down  "Too many requests" (or, for GNews, the service being down) pauses the provider,
 *              doubling if it happens again (an hour at most). "Credits used up" pauses it until
 *              00:00 UTC. A refused key pauses it for six hours and says so on the dashboard.
 *   Failure    Any other error is counted, shown, and the round moves on: one bad query never
 *              stops the others.
 *   Storage    Only title, a short description, source, link, time, countries, categories and
 *              language (see newsdata.ts, gnews.ts). The same article seen twice, from either
 *              provider, is one lead (the link hash is unique across providers).
 *   Clean-up   Dismissed leads and leads nobody touched go after 14 days; leads being followed
 *              stay until 30 days after their last change.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). The
 * dashboard's Leads page is told whenever something changes (live topic "leads", staff only).
 */
import type pg from 'pg'

import { publish } from '../bus'
import { config } from '../config'
import { one, pool, q } from '../db'
import { DayLimit, KeyRefused, RateLimited } from './common'
import { Lead } from './newsdata'
import { PROVIDERS, Provider, allQueries, leadCountries } from './providers'
import { accountUsedToday, budgetLeft, countUsage, usageToday, usedToday } from './usage'

export { allQueries, leadCountries }

const TICK_MS = 60000
const LOCK_KEY = 778212
const GAP_MS = 4000
const MAX_PER_ROUND = 6
const HOUR = 3600
let leader: pg.PoolClient | null = null
let lastPurge = 0

export const secondsToMidnightUtc = (now = new Date()) => Math.max(60, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000))
const jitter = (seconds: number) => Math.round(seconds * (0.95 + Math.random() * 0.1))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const live = () => PROVIDERS.filter((p) => p.connected())
/** True when at least one provider has its key. */
export const connected = () => live().length > 0

/** Queries for this round: today's budget left, spread over the rounds left before 00:00 UTC. */
export function perRound(budgetLeft: number, secondsLeft: number, intervalS: number, queries: number) {
  if (budgetLeft < 1 || queries < 1) return 0
  const rounds = Math.max(1, Math.ceil(secondsLeft / intervalS))
  return Math.max(1, Math.min(MAX_PER_ROUND, queries, Math.ceil(budgetLeft / rounds)))
}

/** Requests a provider may still make today: its own budget, and what other users of its key left. */
async function leftToday(p: Provider) {
  const used = await usedToday(p.id)
  return p.quota ? budgetLeft(p.budget(), used, p.quota(), await accountUsedToday(p.id)) : budgetLeft(p.budget(), used)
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

/* ---------- Storing ---------- */

/** New leads only: an article already stored (by id or by link, from any provider) is left as the editors left it. */
export async function storeLeads(provider: string, leads: Lead[]) {
  let added = 0
  for (const l of leads) {
    const r = await q(
      `INSERT INTO leads (provider, article_id, link_hash, title, description, source_id, source_name, source_url, link, published_at, countries, categories, language, desk)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT DO NOTHING RETURNING id`,
      [provider, l.articleId, l.linkHash, l.title, l.description, l.sourceId, l.sourceName, l.sourceUrl, l.link, l.publishedAt, l.countries, l.categories, l.language, l.desk]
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
async function fetchOne(p: Provider, query: unknown) {
  await countUsage(p.id, 'requests')
  await q('UPDATE leads_state SET last_fetch_at = now() WHERE provider = $1', [p.id])
  try {
    const leads = await p.fetch(query)
    const added = await storeLeads(p.id, leads)
    if (added) await countUsage(p.id, 'found', added)
    await q('UPDATE leads_state SET last_ok_at = now(), pause_s = 0 WHERE provider = $1', [p.id])
    return true
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    await countUsage(p.id, 'errors')
    const fail = (pauseS: number | null, text: string) =>
      q(
        `UPDATE leads_state SET last_error = $2, last_error_at = now()${pauseS !== null ? ', paused_until = now() + make_interval(secs => $3::int), pause_s = $3::int' : ''} WHERE provider = $1`,
        pauseS !== null ? [p.id, text, pauseS] : [p.id, text]
      )
    if (e instanceof DayLimit) {
      await fail(secondsToMidnightUtc() + 120, `Today's credits are used up (${message}). Paused until 00:00 UTC.`)
      console.warn(`Leads: ${p.name} says today's credits are used up. Paused until 00:00 UTC.`)
      return false
    }
    if (e instanceof RateLimited) {
      const prev = (await one<{ pause_s: number }>('SELECT pause_s FROM leads_state WHERE provider = $1', [p.id]))?.pause_s ?? 0
      const pause = Math.min(HOUR, Math.max(e.retryAfterS ?? 0, prev ? prev * 2 : 300))
      await fail(pause, `Asked to slow down (${message}). Paused ${Math.round(pause / 60)} min.`)
      console.warn(`Leads: ${p.name} asked us to slow down. Pausing ${Math.round(pause / 60)} min.`)
      return false
    }
    if (e instanceof KeyRefused) {
      await fail(6 * HOUR, `The key was refused (${message}). Check ${p.keyVar}.`)
      console.warn(`Leads: ${p.name} refused the key. Check ${p.keyVar}. Trying again in 6 hours.`)
      return false
    }
    await fail(null, message)
    if (config.logLevel === 'debug') console.warn(`Leads: ${p.name} query ${p.describe(query)} failed: ${message}`)
    return true
  }
}

/* ---------- The loop ---------- */

async function round(p: Provider) {
  const state = await one<{ cursor: number; paused_until: Date | null; next_round_at: Date }>('SELECT cursor, paused_until, next_round_at FROM leads_state WHERE provider = $1', [p.id])
  if (!state) return
  if (state.paused_until && new Date(state.paused_until) > new Date()) return
  if (new Date(state.next_round_at) > new Date()) return

  const queries = p.queries()
  const intervalS = config.leads.intervalMin * 60
  const n = perRound(await leftToday(p), secondsToMidnightUtc(), intervalS, queries.length)
  // Booked before fetching, so a slow round or a restart never runs the same round twice.
  await q('UPDATE leads_state SET next_round_at = now() + make_interval(secs => $2::int) WHERE provider = $1', [p.id, n ? jitter(intervalS) : secondsToMidnightUtc() + 60])
  let cursor = state.cursor
  try {
    for (let i = 0; i < n; i++) {
      if (i) await sleep(GAP_MS)
      const query = queries[cursor % queries.length]
      cursor = (cursor + 1) % queries.length
      await q('UPDATE leads_state SET cursor = $2 WHERE provider = $1', [p.id, cursor])
      if (!(await fetchOne(p, query))) break
    }
  } finally {
    publish('leads')
  }
}

async function tick() {
  if (!(await tryLead())) return
  await purge()
  // Providers run side by side: one being slow or paused never holds up the other.
  const results = await Promise.allSettled(live().map((p) => round(p)))
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.warn(`Leads: ${live()[i]?.name ?? 'a provider'} round failed`, r.reason?.message ?? r.reason)
  })
}

/** One pass of the loop, for checks. The running engine calls it every minute. */
export const leadsTick = () => tick()

export async function startLeads() {
  const on = live()
  if (!on.length) return console.log(`Leads: not connected (${PROVIDERS.map((p) => p.keyVar).join(' and ')} are not set). Nothing is fetched.`)
  for (const p of on) await q('INSERT INTO leads_state (provider) VALUES ($1) ON CONFLICT DO NOTHING', [p.id])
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
  for (const p of on) console.log(`Leads: engine started (${p.name}, ${p.queries().length} queries, ${p.budget()} requests a day at most)`)
  for (const p of PROVIDERS.filter((x) => !x.connected())) console.log(`Leads: ${p.name} not connected (${p.keyVar} is not set).`)
}

/* ---------- For the dashboard ---------- */

async function providerStatus(p: Provider) {
  const on = p.connected()
  const usage = await usageToday(p.id)
  const s = await one<{ last_fetch_at: Date | null; last_ok_at: Date | null; last_error: string | null; last_error_at: Date | null; paused_until: Date | null; next_round_at: Date }>(
    'SELECT last_fetch_at, last_ok_at, last_error, last_error_at, paused_until, next_round_at FROM leads_state WHERE provider = $1',
    [p.id]
  )
  const paused = s?.paused_until && new Date(s.paused_until) > new Date() ? s.paused_until : null
  return {
    id: p.id,
    name: p.name,
    keyVar: p.keyVar,
    connected: on,
    budget: p.budget(),
    usedToday: usage.requests,
    /** What it may still ask today, after its own budget and any other use of the same key. */
    budgetLeft: on ? await leftToday(p) : 0,
    errorsToday: usage.errors,
    foundToday: usage.found,
    lastFetchAt: s?.last_fetch_at ?? null,
    lastOkAt: s?.last_ok_at ?? null,
    // An error older than the last good answer is history, not the current state.
    lastError: s?.last_error && (!s.last_ok_at || !s.last_error_at || new Date(s.last_error_at) >= new Date(s.last_ok_at)) ? s.last_error : null,
    lastErrorAt: s?.last_error_at ?? null,
    pausedUntil: paused,
    nextRoundAt: on && s ? s.next_round_at : null,
    queries: p.queries().length,
  }
}

export async function leadsStatus() {
  return {
    connected: connected(),
    providers: await Promise.all(PROVIDERS.map(providerStatus)),
    intervalMin: config.leads.intervalMin,
    countries: leadCountries().map((c) => c.toUpperCase()),
    languages: config.leads.languages,
  }
}

/** Bring every connected provider's next round forward to now. Budgets still apply. */
export async function refreshLeads() {
  const providers = []
  for (const p of live()) {
    const r = await q('UPDATE leads_state SET next_round_at = now() WHERE provider = $1 AND (paused_until IS NULL OR paused_until < now()) RETURNING provider', [p.id])
    providers.push({ name: p.name, queued: r.length > 0, budgetLeft: await leftToday(p) })
  }
  return { queued: providers.some((p) => p.queued), budgetLeft: providers.reduce((n, p) => n + (p.queued ? p.budgetLeft : 0), 0), providers }
}
