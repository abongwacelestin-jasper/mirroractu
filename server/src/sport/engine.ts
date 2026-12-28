/**
 * The engine that keeps live sport fresh inside each provider's allowance.
 *
 * Every feed (a league table, a window of fixtures, the matches in play, and where the allowance
 * affords it the whole season and the top scorers) has its own next-fetch time. Every 15 seconds the
 * engine makes at most one request per provider (TheSportsDB: a few):
 *
 *   Pace       Tables a few times a day, fixtures every few hours, live scores only while a
 *              match is on: from five minutes before kickoff until it should be over.
 *   Budget     API-Sports allows 100 requests a day per sport on the free plan. Live polling
 *              spreads what is left of the day's allowance (after the tables and fixtures still
 *              due today) over the minutes of play still to come: every 2 minutes at best, 15 at
 *              worst. At the allowance, fetching stops until 00:00 UTC.
 *   Spacing    Requests to one provider are at least 6.5 seconds apart (7 for football-data.org).
 *              TheSportsDB has no daily cap but a per-minute one: up to four feeds a pass, inside
 *              SPORT_BUDGET_THESPORTSDB_PER_MINUTE, and live scores every 2 minutes while a match is on.
 *   Slow down  "Too many requests" pauses the whole provider, doubling if it happens again.
 *              "Request limit for the day" pauses it until 00:00 UTC.
 *   Plan       A plan that does not cover the competition or season marks the feed
 *              "unsupported"; it is asked again once a day.
 *   Failure    A feed that errors is retried later and later (doubling), on its own.
 *   Never out  A failed fetch never removes anything: the last good answer is kept and served
 *              with its age.
 *   Live push  Each answer about matches is compared with the one before (changes.ts): what moved
 *              (a goal, kick-off, half time, full time, the minute) is sent at once to open pages
 *              over the live connection ('sport.live'), as well as the usual 'sport' nudge.
 *   Clubs      Once a day, one request per competition for its clubs (ground, coach, squad where
 *              the provider lists them), for the club pages (stats.ts, clubPage). TheSportsDB gives a
 *              squad only per team: those are fetched apart from the feeds, each team about once a
 *              week and never more than 30 requests a day (squads.ts).
 *   Kept       Every match seen goes into sport_results and each day's table into
 *              sport_table_snapshots (store.ts), for the analytics: no extra requests.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Readers
 * never cause a request: the site reads only what is in sport_feeds (see board.ts).
 */

import { publish } from '../bus'
import { bump } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { LOCKS, tryLead as takeLead } from '../leader'
import { log } from '../log'
import { diffMatches } from './changes'
import { detailPass } from './details'
import { DayLimit, FeedDef, Got, Kind, Match, PROVIDERS, Provider, ProviderId, RateLimited, Standing, Unsupported, remaining, wantedFeeds } from './providers'
import { squadPass } from './squads'
import { snapshotTable, storeResults } from './store'

const TICK_MS = 15000
const lastRequest = new Map<string, number>()

const MIN = 60
const HOUR = 3600
/** Normal time between fetches, in seconds. football-data.org has no daily cap, so it can afford more. */
/** The whole season and the top scorers change only when results come in: a few times a day is plenty. */
type Paced = Exclude<Kind, 'live'>
const PACE: Record<ProviderId, Partial<Record<Paced, number>> & { standings: number; fixtures: number }> = {
  'apisports-football': { standings: 8 * HOUR, fixtures: 3 * HOUR, scorers: 24 * HOUR },
  'apisports-basketball': { standings: 8 * HOUR, fixtures: 6 * HOUR },
  'football-data': { standings: 1 * HOUR, fixtures: 1 * HOUR, season: 6 * HOUR, scorers: 6 * HOUR, teams: 24 * HOUR },
  thesportsdb: { standings: 1 * HOUR, fixtures: 1 * HOUR, teams: 24 * HOUR },
}
const paceOf = (provider: ProviderId, kind: Paced) => PACE[provider][kind] ?? 6 * HOUR
const jitter = (seconds: number) => Math.round(seconds * (0.95 + Math.random() * 0.1))
const today = "(now() AT TIME ZONE 'UTC')::date"
const secondsToMidnightUtc = (now = new Date()) => Math.max(60, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000))

type Row = { provider: ProviderId; kind: Kind; competition: string; data: any[]; status: string; fetched_at: Date | null; next_at: Date; fails: number }
const feedKey = (f: { provider: string; kind: string; competition: string }) => `${f.provider}|${f.kind}|${f.competition}`

/* ---------- Start-up ---------- */

async function ensureRows() {
  const feeds = wantedFeeds()
  for (const p of new Set(feeds.map((f) => f.provider))) await q('INSERT INTO sport_providers (provider) VALUES ($1) ON CONFLICT DO NOTHING', [p])
  // Spread first fetches out so a fresh start does not ask for everything at once.
  let i = 0
  for (const f of feeds) await q("INSERT INTO sport_feeds (provider, kind, competition, next_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4)) ON CONFLICT DO NOTHING", [f.provider, f.kind, f.competition, f.kind === 'live' ? 0 : i++ * 10])
}

/** Become the one instance that fetches, if nobody else is. Holds a database lock while it runs. */
const tryLead = () => takeLead(LOCKS.sport, 'Sport')

/* ---------- When matches are on ---------- */

type Window = [number, number]

/** From five minutes before kickoff until the match should be over, for every match not yet finished. */
export function matchWindows(matches: Match[], matchMinutes: number): Window[] {
  return matches
    .filter((m) => m.status === 'scheduled' || m.status === 'live' || m.status === 'ht')
    .map((m) => {
      const t = new Date(m.kickoff).getTime()
      return [t - 5 * 60000, t + matchMinutes * 60000] as Window
    })
}

/** Minutes of `windows` between `from` and `to`, overlaps counted once. */
export function windowMinutes(windows: Window[], from: number, to: number) {
  const clipped = windows.map(([a, b]) => [Math.max(a, from), Math.min(b, to)] as Window).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  let total = 0
  let end = -Infinity
  for (const [a, b] of clipped) {
    if (b <= end) continue
    total += b - Math.max(a, end)
    end = b
  }
  return total / 60000
}

/**
 * How often to poll live scores, in seconds: what is left of today's allowance, after the tables
 * and fixtures still due today, spread over the minutes of play still to come. 2 to 15 minutes.
 */
export function liveInterval(budgetLeft: number, reserve: number, playMinutesLeft: number) {
  const spare = budgetLeft - reserve
  if (spare < 1) return 15 * MIN
  return Math.round(Math.min(15, Math.max(2, playMinutesLeft / spare)) * MIN)
}

/** Whether a live feed should be polled now, and the minutes of play left today for its matches. */
function liveState(provider: Provider, feed: FeedDef, rows: Row[], now = Date.now()) {
  const fixtures = rows.filter((r) => r.provider === provider.id && r.kind === 'fixtures' && feed.covers.includes(r.competition)).flatMap((r) => r.data as Match[])
  const own = (rows.find((r) => feedKey(r) === feedKey(feed))?.data ?? []) as Match[]
  const windows = matchWindows([...fixtures, ...own], provider.matchMinutes)
  // A match the last live answer still had in play counts as on (extra time, a delayed restart), for up to four hours.
  const stillPlaying = own.some((m) => (m.status === 'live' || m.status === 'ht') && new Date(m.kickoff).getTime() > now - 4 * 3600000)
  const on = stillPlaying || windows.some(([a, b]) => a <= now && now <= b)
  return { on, playMinutesLeft: windowMinutes(windows, now, now + secondsToMidnightUtc() * 1000) }
}

/* ---------- Usage ---------- */

async function count(provider: string, column: 'requests' | 'errors' | 'limited') {
  await q(`INSERT INTO sport_usage (provider, ${column}) VALUES ($1, 1) ON CONFLICT (provider, day) DO UPDATE SET ${column} = sport_usage.${column} + 1`, [provider])
}
const usedToday = async (provider: string) => Number((await one<{ requests: number }>(`SELECT requests FROM sport_usage WHERE provider = $1 AND day = ${today}`, [provider]))?.requests ?? 0)

/** Requests the tables and fixtures of this provider will still need before 00:00 UTC. */
function reserveToday(provider: ProviderId, feeds: FeedDef[]) {
  const left = secondsToMidnightUtc()
  return feeds.filter((f) => f.provider === provider && f.kind !== 'live').reduce((n, f) => n + Math.ceil(left / paceOf(provider, f.kind as Paced)), 0)
}

/* ---------- One fetch ---------- */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Fetch one feed and store the answer. True if the provider is now paused (slow down, day's allowance spent). */
async function fetchOne(provider: Provider, feed: FeedDef, row: Row, liveEvery: number): Promise<boolean> {
  lastRequest.set(provider.id, Date.now())
  await count(provider.id, 'requests')
  const where = 'provider = $1 AND kind = $2 AND competition = $3'
  const key = [feed.provider, feed.kind, feed.competition]
  try {
    const got: Got<unknown> = await ask(provider, feed)
    const items = got.items as unknown[]
    const old = row.data ?? []
    // An empty table never replaces a good one. An empty list of matches is a real answer (a
    // break in the season, nothing in play).
    const keep = feed.kind === 'standings' && items.length === 0 && old.length > 0
    const changed = !keep && !same(items, old)
    const interval = feed.kind === 'live' ? liveEvery : jitter(paceOf(provider.id, feed.kind))
    const status = items.length || keep ? 'ok' : 'empty'
    await q(
      `UPDATE sport_feeds SET data = CASE WHEN $4 THEN data ELSE $5::jsonb END, name = coalesce($6, name), status = $7, fails = 0, last_error = NULL,
         fetched_at = now(), changed_at = CASE WHEN $8 THEN now() ELSE changed_at END, next_at = now() + make_interval(secs => $9::int), sport = coalesce($10, sport)
       WHERE ${where}`,
      [...key, keep, JSON.stringify(items), got.name ?? null, status, changed, interval, got.sport ?? null]
    )
    let merged = false
    if (feed.kind === 'live') {
      merged = await mergeLive(provider, feed, items as Match[])
      await afterLive(provider, feed, old as Match[], items as Match[])
    }
    // Kept for the analytics, from this same answer. A failure here must not fail the fetch.
    await keepForAnalytics(provider, feed, got, old, changed).catch((e) => log.warn(`Sport: could not keep ${feed.kind} ${feed.competition} for the analytics (${e?.message ?? e})`))
    if (changed || merged || status !== row.status) await bump('sport')
    // A clean answer lifts any slow-down.
    await q('UPDATE sport_providers SET pause_s = 0 WHERE provider = $1 AND pause_s > 0 AND (paused_until IS NULL OR paused_until < now())', [provider.id])
    return false
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    if (e instanceof DayLimit) {
      await count(provider.id, 'limited')
      // Until a couple of minutes past 00:00 UTC, when the allowance starts again.
      await q('UPDATE sport_providers SET paused_until = now() + make_interval(secs => $2::int), reason = $3 WHERE provider = $1', [provider.id, secondsToMidnightUtc() + 120, message])
      log.warn(`Sport: ${provider.label} says today's requests are used up. Paused until 00:00 UTC.`)
      return true
    }
    if (e instanceof RateLimited) {
      await count(provider.id, 'limited')
      const prev = (await one<{ pause_s: number }>('SELECT pause_s FROM sport_providers WHERE provider = $1', [provider.id]))?.pause_s ?? 0
      const pause = Math.min(HOUR, Math.max(e.retryAfterS ?? 0, prev ? prev * 2 : 60))
      await q('UPDATE sport_providers SET pause_s = $2::int, paused_until = now() + make_interval(secs => $2::int), reason = $3 WHERE provider = $1', [provider.id, pause, message])
      log.warn(`Sport: ${provider.label} asked us to slow down. Pausing ${Math.round(pause / 60)} min.`)
      return true
    }
    if (e instanceof Unsupported) {
      await q(`UPDATE sport_feeds SET status = 'unsupported', fails = 0, last_error = $4, next_at = now() + interval '1 day' WHERE ${where}`, [...key, message])
      if (row.status !== 'unsupported') await bump('sport')
      log.warn(`Sport: ${provider.label} ${feed.kind} ${feed.competition} is not covered by the plan (${message})`)
      return false
    }
    await count(provider.id, 'errors')
    const fails = row.fails + 1
    // Five minutes, then ten, twenty… up to six hours. Most failures are a passing network fault.
    const wait = jitter(Math.min(6 * HOUR, 300 * 2 ** Math.min(fails - 1, 7)))
    await q(`UPDATE sport_feeds SET status = CASE WHEN jsonb_array_length(data) > 0 THEN status ELSE 'error' END, fails = $4, last_error = $5, next_at = now() + make_interval(secs => $6::int) WHERE ${where}`, [...key, fails, message, wait])
    log.warn(`Sport: ${provider.label} ${feed.kind} ${feed.competition} failed: ${message}`)
    return false
  } finally {
    const left = remaining.get(provider.id)
    if (left !== undefined) await q('UPDATE sport_usage SET remaining = $2 WHERE provider = $1 AND day = ' + today, [provider.id, left]).catch(() => {})
  }
}

/** One request for one feed. */
function ask(provider: Provider, feed: FeedDef): Promise<Got<unknown>> {
  if (feed.kind === 'standings') return provider.standings(feed.competition)
  if (feed.kind === 'fixtures') return provider.fixtures(feed.competition)
  if (feed.kind === 'live') return provider.live(feed.covers)
  if (feed.kind === 'season' && provider.season) return provider.season(feed.competition)
  if (feed.kind === 'scorers' && provider.scorers) return provider.scorers(feed.competition)
  if (feed.kind === 'teams' && provider.teams) return provider.teams(feed.competition)
  return Promise.reject(new Unsupported(`${provider.label} has no ${feed.kind} feed`))
}

/** Push what changed in one competition's matches to open pages, at once. */
function pushLive(provider: ProviderId, competition: string, before: Match[], after: Match[]) {
  const { patches, events } = diffMatches(before, after)
  if (!patches.length) return
  // The bus carries up to about 7 KB; a bigger burst goes as a bare signal and pages reload instead.
  publish('sport.live', { comp: `${provider}:${competition}`, at: new Date().toISOString(), patches, events })
}

/** Keep the answer for the analytics: each day's table, every match seen. Pushes fixture changes live. */
async function keepForAnalytics(provider: Provider, feed: FeedDef, got: Got<unknown>, old: unknown[], changed: boolean) {
  if (feed.kind === 'standings') return snapshotTable(provider.id, feed.competition, got.items as Standing[])
  if (feed.kind === 'fixtures' || feed.kind === 'season') {
    const items = got.items as Match[]
    if (feed.kind === 'fixtures' && changed) pushLive(provider.id, feed.competition, old as Match[], items)
    await storeResults(provider.id, feed.competition, (got.all ?? items) as Match[])
  }
}

/**
 * Live scores are written into the fixtures they belong to, so the site reads one list per
 * competition. A match that drops out of the in-play list keeps its last known score until the
 * fixtures are fetched again (brought forward by afterLive). True if anything changed.
 */
async function mergeLive(provider: Provider, feed: FeedDef, live: Match[]) {
  if (!live.length) return false
  let changed = false
  for (const comp of feed.covers) {
    const mine = live.filter((m) => m.comp === comp || feed.covers.length === 1)
    if (!mine.length) continue
    const row = await one<{ data: Match[] }>("SELECT data FROM sport_feeds WHERE provider = $1 AND kind = 'fixtures' AND competition = $2", [provider.id, comp])
    if (!row) continue
    const byId = new Map((row.data ?? []).map((m) => [m.id, m]))
    for (const m of mine) byId.set(m.id, { ...byId.get(m.id), ...m })
    const next = [...byId.values()].sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id))
    if (same(next, row.data)) continue
    changed = true
    await q("UPDATE sport_feeds SET data = $3::jsonb, changed_at = now() WHERE provider = $1 AND kind = 'fixtures' AND competition = $2", [provider.id, comp, JSON.stringify(next)])
    pushLive(provider.id, comp, row.data ?? [], next)
    await storeResults(provider.id, comp, mine.map((m) => byId.get(m.id)!)).catch(() => {})
  }
  return changed
}

/**
 * A match that has just finished (gone from the in-play list, or now marked full time) changes
 * the table and the results: bring those fetches forward.
 */
async function afterLive(provider: Provider, feed: FeedDef, before: Match[], after: Match[]) {
  const now = new Map(after.map((m) => [m.id, m]))
  const ended = before.filter((m) => (m.status === 'live' || m.status === 'ht') && (!now.has(m.id) || now.get(m.id)!.status === 'ft'))
  const comps = [...new Set(ended.map((m) => m.comp).filter((c) => feed.covers.includes(c)))]
  if (!comps.length && !ended.length) return
  const targets = comps.length ? comps : feed.covers
  const soon = provider.budget === null ? 120 : 600
  await q("UPDATE sport_feeds SET next_at = least(next_at, now() + make_interval(secs => $3::int)) WHERE provider = $1 AND kind IN ('standings', 'fixtures') AND competition = ANY($2)", [provider.id, targets, soon])
}

/* ---------- The loop ---------- */

async function tick() {
  if (!(await tryLead())) return
  const feeds = wantedFeeds()
  if (!feeds.length) return
  // A whole season is large and not needed to plan the pass: left out here.
  const rows = await q<Row>("SELECT provider, kind, competition, CASE WHEN kind IN ('season', 'scorers', 'teams') THEN '[]'::jsonb ELSE data END AS data, status, fetched_at, next_at, fails FROM sport_feeds")
  const paused = new Set((await q<{ provider: string }>('SELECT provider FROM sport_providers WHERE paused_until > now()')).map((r) => r.provider))
  const order: Record<Kind, number> = { live: 0, fixtures: 1, standings: 2, season: 3, scorers: 4, teams: 5 }

  await Promise.all(
    [...new Set(feeds.map((f) => f.provider))].map(async (id) => {
      const provider = PROVIDERS[id]
      if (paused.has(id) || Date.now() - (lastRequest.get(id) ?? 0) < provider.gapMs) return
      let budgetLeft = Infinity
      if (provider.budget !== null) {
        budgetLeft = provider.budget - (await usedToday(id))
        if (budgetLeft <= 0) return
      }
      const mine = feeds.filter((f) => f.provider === id)
      const due: { feed: FeedDef; row: Row; every: number }[] = []
      for (const feed of mine) {
        const row = rows.find((r) => feedKey(r) === feedKey(feed))
        if (!row || new Date(row.next_at).getTime() > Date.now()) continue
        let every = 0
        if (feed.kind === 'live') {
          const s = liveState(provider, feed, rows)
          if (!s.on) continue
          every = provider.budget === null ? (provider.liveEveryS ?? 2 * MIN) : liveInterval(budgetLeft, reserveToday(id, mine), s.playMinutesLeft)
        }
        due.push({ feed, row, every })
      }
      // Live scores first, then anything never fetched, then the longest overdue.
      due.sort((a, b) => order[a.feed.kind] - order[b.feed.kind] || Number(b.row.status === 'new') - Number(a.row.status === 'new') || new Date(a.row.next_at).getTime() - new Date(b.row.next_at).getTime())
      // Most providers: one feed a pass. One with a per-minute allowance may take a few.
      for (const next of due.slice(0, provider.perTick ?? 1)) {
        if (await fetchOne(provider, next.feed, next.row, next.every)) break
      }
    })
  )
  // Match detail (TheSportsDB v2) for matches in play or just over, with what the minute leaves.
  if (feeds.some((f) => f.provider === 'thesportsdb') && !paused.has('thesportsdb')) await detailPass().catch((e) => log.warn('Sport: match detail pass failed', e?.message ?? e))
  // Squads (TheSportsDB, one request per team): last of all, at most one request, under their own daily
  // cap and with their own back-off (squads.ts). Nothing that happens there reaches the feeds above.
  if (feeds.some((f) => f.provider === 'thesportsdb' && f.kind === 'teams')) {
    const playing = rows.some((r) => r.provider === 'thesportsdb' && (r.kind === 'fixtures' || r.kind === 'live') && (r.data as Match[]).some((m) => m.status === 'live' || m.status === 'ht'))
    await squadPass({ paused: paused.has('thesportsdb'), playing }).catch((e) => log.warn('Sport: squad pass failed', e?.message ?? e))
  }
}

/** One pass of the loop, for checks. The running engine calls it every 15 seconds. */
export const sportTick = () => tick()

export async function startSport() {
  const feeds = wantedFeeds()
  if (!config.sport.on) return log.info('Sport: off (SPORT=off)')
  if (!feeds.length) return log.info('Sport: not connected (no APISPORTS_KEY, FOOTBALL_DATA_TOKEN or THESPORTSDB_KEY). No sport data is shown.')
  if (config.production && config.sport.thesportsdbKey === '123' && feeds.some((f) => f.provider === 'thesportsdb'))
    log.warn('Sport: THESPORTSDB_KEY is the public test key, which is for development only. The live site needs a Small Business key.')
  await ensureRows()
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => log.warn('Sport: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }
  setInterval(run, TICK_MS).unref()
  setTimeout(run, 3000).unref()
  log.info(`Sport: engine started (${[...new Set(feeds.map((f) => PROVIDERS[f.provider].label))].join(', ')})`)
}

/* ---------- For the dashboard ---------- */

export async function sportStatus() {
  const feeds = wantedFeeds()
  const wanted = new Set(feeds.map(feedKey))
  const rows = await q<{ provider: string; kind: string; competition: string; name: string | null; status: string; n: number; fetched_at: Date | null; changed_at: Date | null; next_at: Date; fails: number; last_error: string | null }>(
    'SELECT provider, kind, competition, name, status, jsonb_array_length(data) AS n, fetched_at, changed_at, next_at, fails, last_error FROM sport_feeds ORDER BY provider, competition, kind'
  )
  const usage = await q<{ provider: string; requests: number; errors: number; limited: number; remaining: number | null }>(`SELECT provider, requests, errors, limited, remaining FROM sport_usage WHERE day = ${today}`)
  const state = await q<{ provider: string; paused_until: Date | null; reason: string | null }>('SELECT provider, paused_until, reason FROM sport_providers')
  return {
    configured: feeds.length > 0,
    running: config.sport.on && feeds.length > 0,
    providers: [...new Set(feeds.map((f) => f.provider))].map((id) => {
      const p = PROVIDERS[id]
      const u = usage.find((x) => x.provider === id)
      const s = state.find((x) => x.provider === id)
      return {
        id,
        label: p.label,
        credit: p.credit,
        budget: p.budget,
        requestsToday: u?.requests ?? 0,
        errorsToday: u?.errors ?? 0,
        slowDownsToday: u?.limited ?? 0,
        remainingToday: u?.remaining ?? null,
        pausedUntil: s?.paused_until && new Date(s.paused_until) > new Date() ? s.paused_until : null,
        pauseReason: s?.paused_until && new Date(s.paused_until) > new Date() ? s.reason : null,
      }
    }),
    feeds: rows.filter((r) => wanted.has(feedKey(r))),
  }
}

/**
 * Ask for tables and fixtures (of one provider, or all) now. Nothing is fetched at once: the
 * engine works through them at each provider's pace, inside its allowance. Live scores are
 * still fetched only while a match is on.
 */
export async function refreshSport(provider: string | null) {
  const rows = await q<{ provider: string }>(
    "UPDATE sport_feeds SET next_at = now(), fails = 0, status = CASE WHEN status = 'unsupported' THEN 'new' ELSE status END WHERE ($1::text IS NULL OR provider = $1) RETURNING provider",
    [provider]
  )
  return { queued: rows.length }
}
