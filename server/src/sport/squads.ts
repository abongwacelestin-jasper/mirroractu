/**
 * Squads from TheSportsDB, for the club pages of its competitions (the NBA). A squad is one request
 * per team (v1 lookup_all_players), so it is the one sport fetch that could grow with the number of
 * teams. It is therefore kept apart from the engine's feeds, slow, and under a hard cap:
 *
 *   Cap        At most 30 requests in a UTC day, whatever the setting says (SQUAD_CAP). The setting
 *              SPORT_BUDGET_THESPORTSDB_SQUADS_PER_DAY can only lower it; 0 fetches nothing. Every
 *              attempt is counted before it is made, failures and retries included, in one statement
 *              that adds one only while the day's count is under the limit (`spend`), so two API
 *              instances cannot overshoot; the table's own CHECK refuses a 31st in any case.
 *   Plan       Far under the cap in normal running: each team once a week, a seventh of the teams a
 *              day (5 for the NBA's 30). While some team has no squad yet: up to 15 a day, so a new
 *              league fills in two days. Teams whose page a reader opened since their last fetch go first.
 *   Pace       One request per pass, a pass every five minutes at most, and none while a match is in
 *              play, while the provider is paused, or while more than half of the per-minute
 *              allowance is in use: the scoreboard always comes first.
 *   Apart      Nothing here writes to sport_feeds, sport_providers or sport_usage. "Too many
 *              requests" (or a refused key) on a squad request stops squad requests until the next
 *              UTC day (sport_squad_days.stopped) and nothing else: tables, fixtures and live scores
 *              keep their own schedule. Any other failure backs off that one team (a day, then two,
 *              four, a week).
 *   Readers    Never cause a request. A club page shows the stored squad, or no squad block.
 *
 * The choices are pure functions (the cap, the day's count, the plan, who is next, what a failure
 * does), checked in sport/check.ts. `squadPass` wires them to the database and the provider.
 */
import { config } from '../config'
import { one, q } from '../db'
import { log } from '../log'
import { Player, RateLimited, Unsupported, tsdbMinuteUse, tsdbSquad, wantedFeeds } from './providers'

/** The most squad requests in a UTC day. Not a setting: the setting can only go below it. */
export const SQUAD_CAP = 30
const WEEK_MS = 7 * 86400000
const PASS_EVERY_MS = 5 * 60000
/** While teams are still without a squad: this many a day at most. */
const FILL_PER_DAY = 15

/** The day's limit from the setting: a whole number from 0 to 30. Anything unreadable is the cap itself. */
export function squadCap(wanted: unknown): number {
  const n = typeof wanted === 'number' ? wanted : typeof wanted === 'string' && wanted.trim() !== '' ? Number(wanted) : NaN
  return Number.isFinite(n) ? Math.max(0, Math.min(SQUAD_CAP, Math.floor(n))) : SQUAD_CAP
}

/** How many requests today's work may use: a seventh of the teams, or up to 15 while squads are missing. Never over the cap. */
export function dailyPlan(cap: number, teams: number, unfetched: number): number {
  const limit = Math.min(SQUAD_CAP, Math.max(0, cap))
  return Math.min(limit, unfetched > 0 ? FILL_PER_DAY : Math.ceil(teams / 7))
}

export type SquadDay = { day: string; requests: number; stopped: boolean }
/**
 * Count one request against a UTC day, exactly as the statement in `spend` does: refused once the
 * count has reached the limit or the day was stopped; a new day starts again at nothing. The limit
 * is held to the cap here too, so no caller can raise it.
 */
export function spendDay(state: SquadDay | null, today: string, limit: number): { ok: boolean; state: SquadDay } {
  const max = Math.min(SQUAD_CAP, Math.floor(limit))
  const now: SquadDay = state && state.day === today ? state : { day: today, requests: 0, stopped: false }
  if (max < 1 || now.stopped || now.requests >= max) return { ok: false, state: now }
  return { ok: true, state: { ...now, requests: now.requests + 1 } }
}

export type SquadRow = { competition: string; team: string; teamId: string; fetchedAt: number | null; nextAt: number; openedAt: number | null }

/**
 * The team to fetch next, or null when none is due. Due: never fetched, or fetched a week or more
 * ago, and not backing off after a failure. First the teams a reader opened since their last fetch
 * (most recently opened first), then those never fetched, then the longest unrefreshed.
 */
export function nextSquad(rows: SquadRow[], now: number): SquadRow | null {
  const due = rows.filter((r) => r.teamId && r.nextAt <= now && (r.fetchedAt === null || now - r.fetchedAt >= WEEK_MS))
  const wanted = (r: SquadRow) => (r.openedAt !== null && r.openedAt > (r.fetchedAt ?? 0) ? r.openedAt : 0)
  return [...due].sort((a, b) => wanted(b) - wanted(a) || Number(b.fetchedAt === null) - Number(a.fetchedAt === null) || (a.fetchedAt ?? 0) - (b.fetchedAt ?? 0) || a.team.localeCompare(b.team))[0] ?? null
}

/** Seconds before a team that failed is tried again: a day, two, four, then a week. */
export const failWaitS = (fails: number) => Math.min(7, 2 ** Math.max(0, Math.min(fails - 1, 3))) * 86400

/**
 * Everything a pass may touch. There is no way here to reach the engine's feeds, the provider's
 * pause or its usage: a squad request that goes wrong can only stop squads for the day or back off
 * its own team.
 */
export type SquadIO = {
  cap: number
  /** The scoreboard needs the provider now (a match in play, a pause, the minute's allowance half used). */
  busy(): boolean
  rows(): Promise<SquadRow[]>
  /** Count one request against today, if today's count is under `limit`. False: nothing counted, nothing to be sent. */
  spend(limit: number): Promise<boolean>
  fetch(teamId: string): Promise<Player[]>
  save(row: SquadRow, players: Player[]): Promise<void>
  fail(row: SquadRow, message: string): Promise<void>
  stopDay(reason: string): Promise<void>
}
export type SquadOutcome = 'off' | 'busy' | 'idle' | 'capped' | 'fetched' | 'failed' | 'stopped'

/** One pass: at most one request. Never throws: whatever happens stays inside squads. */
export async function runSquads(io: SquadIO, now = Date.now()): Promise<SquadOutcome> {
  try {
    if (squadCap(io.cap) < 1) return 'off'
    if (io.busy()) return 'busy'
    const rows = await io.rows()
    const pick = nextSquad(rows, now)
    if (!pick) return 'idle'
    const plan = dailyPlan(squadCap(io.cap), rows.length, rows.filter((r) => r.fetchedAt === null).length)
    // Counted first: an attempt that fails, or never comes back, has still been spent.
    if (!(await io.spend(plan))) return 'capped'
    try {
      await io.save(pick, await io.fetch(pick.teamId))
      return 'fetched'
    } catch (e: any) {
      const message = String(e?.message ?? e).slice(0, 300)
      // "Too many requests", or a key the plan does not cover: no more squad requests today. Only that.
      if (e instanceof RateLimited || e instanceof Unsupported) {
        await io.stopDay(message)
        return 'stopped'
      }
      await io.fail(pick, message)
      return 'failed'
    }
  } catch (e: any) {
    log.warn(`Sport: squad pass failed (${e?.message ?? e})`)
    return 'failed'
  }
}

/* ---------- Wired to the database and the provider ---------- */

const today = "(now() AT TIME ZONE 'UTC')::date"
const squadComps = () => wantedFeeds().filter((f) => f.provider === 'thesportsdb' && f.kind === 'teams').map((f) => f.competition)

/** The statement that counts: adds one only while today's count is under the limit and the day is not stopped. */
async function spend(limit: number): Promise<boolean> {
  const max = Math.min(SQUAD_CAP, Math.floor(limit))
  if (max < 1) return false
  const r = await one<{ requests: number }>(
    `INSERT INTO sport_squad_days (day, requests) VALUES (${today}, 1)
     ON CONFLICT (day) DO UPDATE SET requests = sport_squad_days.requests + 1 WHERE sport_squad_days.requests < $1 AND NOT sport_squad_days.stopped
     RETURNING requests`,
    [max]
  )
  return !!r && r.requests <= max
}

async function rows(): Promise<SquadRow[]> {
  const comps = squadComps()
  if (!comps.length) return []
  // The teams the provider lists today, each with its id; a team that has left the league is no longer refreshed.
  await q(
    `INSERT INTO sport_squads (provider, competition, team, team_id)
     SELECT 'thesportsdb', f.competition, t->>'team', t->>'id' FROM sport_feeds f, jsonb_array_elements(f.data) t
     WHERE f.provider = 'thesportsdb' AND f.kind = 'teams' AND f.competition = ANY($1) AND coalesce(t->>'team', '') <> '' AND coalesce(t->>'id', '') <> ''
     ON CONFLICT (provider, competition, team) DO UPDATE SET team_id = EXCLUDED.team_id WHERE sport_squads.team_id IS DISTINCT FROM EXCLUDED.team_id`,
    [comps]
  )
  const list = await q<{ competition: string; team: string; team_id: string; fetched_at: Date | null; next_at: Date; opened_at: Date | null }>(
    `SELECT s.competition, s.team, s.team_id, s.fetched_at, s.next_at, s.opened_at FROM sport_squads s
     WHERE s.provider = 'thesportsdb' AND s.competition = ANY($1)
       AND EXISTS (SELECT 1 FROM sport_feeds f, jsonb_array_elements(f.data) t WHERE f.provider = 'thesportsdb' AND f.kind = 'teams' AND f.competition = s.competition AND t->>'team' = s.team)`,
    [comps]
  )
  const ms = (d: Date | null) => (d ? new Date(d).getTime() : null)
  return list.map((r) => ({ competition: r.competition, team: r.team, teamId: r.team_id, fetchedAt: ms(r.fetched_at), nextAt: ms(r.next_at) ?? 0, openedAt: ms(r.opened_at) }))
}

let lastPass = 0
/** After "too many requests": nothing is even looked up until the next UTC day (the day's row says the same, for other instances). */
let restUntil = 0
const nextUtcDay = (now: number) => new Date(now).setUTCHours(24, 0, 0, 0)

/**
 * Called by the engine after its own feeds, on the instance that leads. `paused`: the provider is
 * paused by the engine. `playing`: one of its matches is in play.
 */
export async function squadPass(state: { paused: boolean; playing: boolean }, now = Date.now()): Promise<SquadOutcome> {
  const cap = squadCap(config.sport.squadsPerDay)
  if (cap < 1 || !config.sport.analytics || now < restUntil || now - lastPass < PASS_EVERY_MS) return cap < 1 ? 'off' : 'busy'
  lastPass = now
  const where = "provider = 'thesportsdb' AND competition = $1 AND team = $2"
  return runSquads(
    {
      cap,
      busy: () => {
        const { used, of } = tsdbMinuteUse()
        return state.paused || state.playing || used > of * 0.5
      },
      rows,
      spend,
      fetch: tsdbSquad,
      save: async (r, players) => {
        await q(`UPDATE sport_squads SET players = $3::jsonb, fetched_at = now(), next_at = now() + interval '7 days', fails = 0, last_error = NULL WHERE ${where}`, [r.competition, r.team, JSON.stringify(players)])
      },
      fail: async (r, message) => {
        await q(`UPDATE sport_squad_days SET errors = errors + 1 WHERE day = ${today}`).catch(() => {})
        const fails = (await one<{ fails: number }>(`UPDATE sport_squads SET fails = fails + 1, last_error = $3 WHERE ${where} RETURNING fails`, [r.competition, r.team, message]))?.fails ?? 1
        await q(`UPDATE sport_squads SET next_at = now() + make_interval(secs => $3::int) WHERE ${where}`, [r.competition, r.team, failWaitS(fails)])
        if (config.logLevel === 'debug') log.warn(`Sport: squad of ${r.team} failed: ${message}`)
      },
      stopDay: async (reason) => {
        restUntil = nextUtcDay(Date.now())
        await q(`UPDATE sport_squad_days SET stopped = true, reason = $1, errors = errors + 1 WHERE day = ${today}`, [reason]).catch(() => {})
        log.warn(`Sport: TheSportsDB refused a squad request (${reason}). No more squad requests until 00:00 UTC; the scoreboard is unaffected.`)
      },
    },
    now
  )
}

/* ---------- Read by the club page (stats.ts) ---------- */

/** The stored squad of one team, if any. A reader opening the page is noted (at most once an hour), so that team is refreshed first. */
export async function storedSquad(competition: string, team: string): Promise<{ players: Player[]; fetchedAt: string | null } | null> {
  const r = await one<{ players: Player[]; fetched_at: Date | null }>(
    `UPDATE sport_squads SET opened_at = CASE WHEN opened_at IS NULL OR opened_at < now() - interval '1 hour' THEN now() ELSE opened_at END
     WHERE provider = 'thesportsdb' AND competition = $1 AND team = $2 RETURNING players, fetched_at`,
    [competition, team]
  )
  if (!r?.fetched_at || !Array.isArray(r.players) || !r.players.length) return null
  return { players: r.players, fetchedAt: new Date(r.fetched_at).toISOString() }
}
