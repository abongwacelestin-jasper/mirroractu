/**
 * The engine that keeps the Flights page live, inside OpenSky Network's credits (see opensky.ts).
 *
 *   Which      Kigali (HRYR) always. Any other listed airport only while readers are looking at it
 *              (its board was opened in the last two hours). Nobody looking, nothing fetched.
 *   Positions  /states/all for a ~150 km box around the airport (1 credit). The pace is worked out
 *              from the day's budget (OPENSKY_STATES_BUDGET) and how many airports are active:
 *              Kigali alone anonymously is about every 4 minutes; never more often than every
 *              minute with an account, every 4 minutes without.
 *   Flights    /flights/departure and /flights/arrival for the last ~20 hours (anonymously:
 *              since UTC midnight). OpenSky's own flight matching, which names the other airport.
 *              Same budgeting (OPENSKY_FLIGHTS_BUDGET), at the cost per request we measure from
 *              OpenSky's X-Rate-Limit-Remaining header. Anonymously that is about 30 credits a
 *              request, so a few times a day for Kigali; with an account far more often.
 *   Observed   Between those, movements are read from the positions themselves (derive.ts).
 *   Share      Kigali may use the whole budget; other airports together at most 70% of it, so a
 *              reader clicking through every airport never leaves Kigali without data.
 *   Slow down  429 pauses that bucket (OpenSky's Retry-After, or an hour). A failing airport is
 *              retried later and later (2 minutes, doubling, up to 2 hours).
 *   Stand-in   When OpenSky cannot be asked for positions (it refuses some hosting networks, times
 *              out, or the credits are gone), adsb.lol's open data is asked instead (adsblol.ts),
 *              inside its own daily budget. Movements are then read from positions only; the
 *              board credits the source it came from. That budget is a few hundred requests a
 *              day, so it is spent where readers are (derive.ts, standInPace): an airport counts
 *              as open for 20 minutes after its board was last asked for (an open page asks
 *              every two minutes), Kigali is looked at every 20 minutes (hourly while nothing is
 *              heard there), and the rest of the day's requests are spread over the open boards.
 *              OpenSky is tried again after 10 minutes, then 20, 40, up to an hour.
 *   Seen       For the staff (GET /api/v1/admin/flights, flightsStatus): which source is in use,
 *              what OpenSky last answered, both budgets, and each airport's last fetch and error.
 *   Timetable  With a schedule provider's key (AeroDataBox: timetable.ts) the same airports'
 *              timetables are fetched too, on their own budget, and sit beside the tracking data.
 *   Never out  A failed fetch never removes anything: the last good data is served with its age,
 *              marked stale when old.
 *   Coverage   Receivers do not reach every airport. Each airport remembers when anything was last
 *              seen; after 12 hours of good looks that saw nothing, its board says so (`quiet`) and
 *              names the nearest airport that has had data in the last day. To learn that, the
 *              three nearest airports are looked at a few times (positions only, 1 credit a look,
 *              for 15 minutes, at most twice a day each, inside the same budgets). Nothing else is
 *              ever fetched for an airport nobody opened.
 *
 * Only one API instance runs the engine (a database lock decides which). Readers never cause a
 * request to OpenSky: the site reads only what is stored (boardFor); opening a board only marks the
 * airport as wanted, and the engine fetches it on its next tick.
 */
import type { Aircraft, AirportBoard, FlightMovement } from '../../../src/live/flightsApi'
import { publish } from '../bus'
import { bump, cached } from '../cache'
import { config } from '../config'
import { q } from '../db'
import { LOCKS, tryLead as takeLead } from '../leader'
import { log } from '../log'
import { AIRPORTS, HOME, airlineFor, airportFor, editionsWithoutAirport, placeFor, publicAirport, type KnownAirport } from './airports'
import { QUIET_LOOKS, aggregateAirlines, aggregateRoutes, boxFor, deriveMovements, flightMovements, isQuiet, nearestAirports, overhead, paceSeconds, standInPace, type Movement } from './derive'
import { CREDIT as ADSBLOL, adsblolLeft, adsblolReady, adsblolStatus, fetchNear } from './adsblol'
import { OVERHEAD_KM } from './derive'
import { timetableFor, timetableTick } from './timetable'
import { Bucket, CREDIT, RateLimited, Refused, State, authenticated, fetchFlights, fetchStates, remaining } from './opensky'

const TICK_MS = 15000
const WANTED_H = 2
/** Older than this, the board is marked stale; older than OVERHEAD_MAX_MS, no aircraft are shown as "now". */
const STALE_MS = 30 * 60000
const OVERHEAD_MAX_MS = 60 * 60000
const OTHERS_SHARE = 0.7
/** Coverage: a neighbour of a quiet airport is looked at for this long, no more often than PROBE_EVERY_H; data counts for DATA_H. */
const PROBE_MIN = 15
const PROBE_EVERY_H = 12
const PROBE_NEIGHBOURS = 3
const DATA_H = 24
/**
 * How far back /flights/* is asked: 20 hours with an account. Anonymous access refuses any window
 * reaching into an earlier UTC day ("You cannot access historical flights", tested December 2026),
 * so anonymously it starts a minute after the last UTC midnight (midnight itself counts as the
 * day before and is refused).
 */
const FLIGHTS_WINDOW_S = 20 * 3600
const flightsBegin = (end: number) => (authenticated() ? end - FLIGHTS_WINDOW_S : Math.max(end - FLIGHTS_WINDOW_S, end - (end % 86400) + 60))

/**
 * The stand-in for positions (adsblol.ts): asked only when OpenSky cannot be (it refused, timed
 * out, or its credits are used up). It may take this share of adsb.lol's daily budget; the rest is
 * kept for readers opening single flights (adsblol.ts counts both in the database). After OpenSky fails for a
 * reason other than its credits, it is left alone for OPENSKY_REST_S, so each tick does not wait on it again.
 */
const OPENSKY_REST_S = 600
const OPENSKY_REST_MAX_S = 3600
/** On the stand-in, an airport other than Kigali is fetched only while its board was asked for in the last this many minutes. */
const STAND_IN_WANTED_MIN = 20
/** OpenSky's failures in a row (not counting used-up credits), and what it last said: for the rest between tries, and for the staff's view. */
let openSkyFails = 0
let openSkyLast: { ok: boolean; at: number; message: string | null } | null = null
const secondsLeftToday = (now = Date.now()) => 86400 - (Math.floor(now / 1000) % 86400)
const said = (e: unknown) => String((e as any)?.cause?.message ? `${(e as Error).message}: ${(e as any).cause.message}` : ((e as Error)?.message ?? e)).slice(0, 200)
/**
 * OpenSky could not be reached or answered with an error (not "credits used up", not a refusal of
 * one request): both kinds of request rest, longer each time in a row, so a tick does not wait on
 * a host that is not answering. Returns the rest in seconds.
 */
function openSkyDown(e: unknown): number {
  const rest = Math.min(OPENSKY_REST_MAX_S, OPENSKY_REST_S * 2 ** Math.min(openSkyFails, 4))
  openSkyFails++
  openSkyLast = { ok: false, at: Date.now(), message: said(e) }
  pausedUntil.states = Math.max(pausedUntil.states, Date.now() + rest * 1000)
  pausedUntil.flights = Math.max(pausedUntil.flights, Date.now() + rest * 1000)
  return rest
}

const tryLead = () => takeLead(LOCKS.flights, 'Flights')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/* ---------- Credits ---------- */

const spent: Record<Bucket, { at: number; cost: number; home: boolean }[]> = { states: [], flights: [] }
const pausedUntil: Record<Bucket, number> = { states: 0, flights: 0 }
/** Credits a request costs, as measured; starting guesses from OpenSky's docs and our own test. */
const cost: Record<Bucket, number> = { states: 1, flights: 30 }

const budget = (b: Bucket) => (b === 'states' ? config.flights.statesBudget : config.flights.flightsBudget)
const minInterval = (b: Bucket) => (b === 'states' ? (authenticated() ? 60 : 240) : authenticated() ? 1800 : 3 * 3600)

function spentToday(b: Bucket, homeOnly?: boolean) {
  const since = Date.now() - 86400000
  spent[b] = spent[b].filter((s) => s.at > since)
  return spent[b].filter((s) => homeOnly === undefined || s.home === homeOnly).reduce((n, s) => n + s.cost, 0)
}

/** May we spend `calls` requests on this airport now? */
function affordable(b: Bucket, icao: string, calls: number) {
  if (Date.now() < pausedUntil[b]) return false
  const need = calls * cost[b]
  const left = remaining[b]
  // OpenSky's own count, when recent, is the truth.
  if (left && Date.now() - left.at < 3600000 && left.left < need) return false
  const total = spentToday(b)
  if (total + need > budget(b)) return false
  if (icao !== HOME && spentToday(b, false) + need > budget(b) * OTHERS_SHARE) return false
  return true
}

/** Note what a request cost, from OpenSky's remaining count before and after. */
function charge(b: Bucket, icao: string, before: number | null) {
  const after = remaining[b]?.left
  if (before !== null && after !== undefined && before > after && before - after <= 200) cost[b] = Math.round(cost[b] * 0.5 + (before - after) * 0.5) || 1
  spent[b].push({ at: Date.now(), cost: cost[b], home: icao === HOME })
}

function pause(b: Bucket, seconds: number, why: string) {
  pausedUntil[b] = Date.now() + seconds * 1000
  log.warn(`Flights: ${why}. Pausing OpenSky ${b} for ${Math.round(seconds / 60)} min.`)
}

/* ---------- Storing ---------- */

async function ensureRows() {
  for (const a of AIRPORTS) await q('INSERT INTO flight_airports (icao) VALUES ($1) ON CONFLICT (icao) DO NOTHING', [a.icao])
}

async function store(airport: string, moves: Movement[]): Promise<number> {
  let added = 0
  for (const m of moves) {
    if (m.source === 'opensky-flights') {
      const r = await q<{ fresh: boolean }>(
        `INSERT INTO flight_movements (airport, kind, icao24, callsign, other, at, source, first_seen) VALUES ($1, $2, $3, $4, $5, $6, 'opensky-flights', $7)
         ON CONFLICT (airport, kind, icao24, first_seen) WHERE first_seen IS NOT NULL DO UPDATE SET
           other = coalesce(EXCLUDED.other, flight_movements.other),
           callsign = CASE WHEN EXCLUDED.callsign <> '' THEN EXCLUDED.callsign ELSE flight_movements.callsign END,
           at = EXCLUDED.at
         RETURNING (xmax = 0) AS fresh`,
        [airport, m.kind, m.icao24, m.callsign, m.other, m.at, m.firstSeen]
      )
      // The same movement as we read it from positions gives way to OpenSky's own.
      await q(`DELETE FROM flight_movements WHERE airport = $1 AND kind = $2 AND icao24 = $3 AND source = 'observed' AND at BETWEEN $4::timestamptz - interval '90 minutes' AND $4::timestamptz + interval '90 minutes'`, [airport, m.kind, m.icao24, m.at])
      if (r[0]?.fresh) added++
    } else {
      const r = await q(
        `INSERT INTO flight_movements (airport, kind, icao24, callsign, other, at, source)
         SELECT $1, $2, $3, $4, NULL, $5, 'observed'
         WHERE NOT EXISTS (SELECT 1 FROM flight_movements WHERE airport = $1 AND kind = $2 AND icao24 = $3 AND at BETWEEN $5::timestamptz - interval '2 hours' AND $5::timestamptz + interval '2 hours')
         RETURNING id`,
        [airport, m.kind, m.icao24, m.callsign, m.at]
      )
      added += r.length
    }
  }
  return added
}

/* ---------- Fetching ---------- */

/** The last snapshot around each airport, to see who left the ground or landed since. */
const lastSnapshot = new Map<string, { at: number; states: State[] }>()

async function fail(a: KnownAirport, e: any, b: Bucket) {
  const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
  if (e instanceof RateLimited) return pause(b, Math.min(6 * 3600, e.retryAfterS ?? 3600), 'OpenSky says the credits are used up')
  if (e instanceof Refused && b === 'flights') {
    // e.g. the window reaches too far back for this access level: try much later, keep positions going.
    await q(`UPDATE flight_airports SET last_error = $2, flights_next_at = now() + interval '6 hours' WHERE icao = $1`, [a.icao, message])
    return log.warn(`Flights: ${message}`)
  }
  const r = await q<{ fails: number }>(
    `UPDATE flight_airports SET fails = fails + 1, last_error = $2,
       ${b === 'states' ? 'states_next_at' : 'flights_next_at'} = now() + make_interval(secs => least(7200, 120 * power(2, least(fails, 6)))::int)
     WHERE icao = $1 RETURNING fails`,
    [a.icao, message]
  )
  log.warn(`Flights: ${a.icao} ${b} failed (${r[0]?.fails ?? '?'} in a row): ${message}`)
}

async function fetchPositions(a: KnownAirport, active: number, open: number): Promise<boolean> {
  const before = remaining.states?.left ?? null
  let states: State[] | null = null
  let source: 'opensky' | 'adsblol' = 'opensky'
  let failure: unknown = null
  if (affordable('states', a.icao, 1)) {
    try {
      states = (await fetchStates(boxFor(a))).states
      charge('states', a.icao, before)
      openSkyFails = 0
      openSkyLast = { ok: true, at: Date.now(), message: null }
    } catch (e) {
      openSkyLast = { ok: false, at: Date.now(), message: said(e) }
      if (!(e instanceof RateLimited)) charge('states', a.icao, before)
      failure = e
    }
  }
  if (!states) {
    // OpenSky could not be asked, or failed: the stand-in, when it has requests left for this.
    if (!(await adsblolReady('positions'))) {
      if (failure) await fail(a, failure, 'states')
      return false
    }
    try {
      states = await fetchNear(a, OVERHEAD_KM)
      source = 'adsblol'
      if (failure instanceof RateLimited) pause('states', Math.min(6 * 3600, failure.retryAfterS ?? 3600), 'OpenSky says the credits are used up')
      else if (failure) {
        // It keeps failing (a host it refuses does not change by the minute): wait longer each time.
        const rest = openSkyDown(failure)
        log.warn(`Flights: OpenSky positions for ${a.icao} failed (${openSkyLast?.message ?? String((failure as Error)?.message ?? failure).slice(0, 160)}); using adsb.lol, and asking OpenSky again in ${rest / 60} min.`)
      }
    } catch (e) {
      await fail(a, failure ?? e, 'states')
      return false
    }
  }
  try {
    const prev = lastSnapshot.get(a.icao)
    const moves = deriveMovements(a, prev && Date.now() - prev.at < 30 * 60000 ? prev.states : null, states)
    lastSnapshot.set(a.icao, { at: Date.now(), states })
    const added = await store(a.icao, moves)
    const near = overhead(a, states)
    const seen = near.length > 0 || added > 0
    const share = a.icao === HOME ? 1 : OTHERS_SHARE
    const row = await q<{ empty_looks: number }>(
      `UPDATE flight_airports SET overhead = $2::jsonb, states_at = now(), states_source = $4, fails = 0, last_error = $5,
         watched_since = coalesce(watched_since, now()),
         seen_at = CASE WHEN $3::boolean THEN now() ELSE seen_at END,
         empty_looks = CASE WHEN $3::boolean THEN 0 ELSE empty_looks + 1 END
       WHERE icao = $1 RETURNING empty_looks`,
      [a.icao, JSON.stringify(near), seen, source, failure ? `OpenSky: ${said(failure)}` : null]
    )
    const next = source === 'opensky'
      ? paceSeconds(active, budget('states') * share, cost.states, 1, minInterval('states'))
      : standInPace({ home: a.icao === HOME, empty: (row[0]?.empty_looks ?? 0) >= QUIET_LOOKS, others: open, left: await adsblolLeft('positions'), secondsLeft: secondsLeftToday() })
    await q(`UPDATE flight_airports SET states_next_at = now() + make_interval(secs => $2::int) WHERE icao = $1`, [a.icao, next + Math.round(Math.random() * 15)])
    if (added) log.info(`Flights: ${a.icao} ${added} movement(s) seen from positions`)
    return true
  } catch (e) {
    await fail(a, e, 'states')
    return false
  }
}

async function fetchMovements(a: KnownAirport, active: number): Promise<boolean> {
  const end = Math.floor(Date.now() / 1000)
  const begin = flightsBegin(end)
  try {
    let before = remaining.flights?.left ?? null
    const deps = await fetchFlights('departure', a.icao, begin, end)
    charge('flights', a.icao, before)
    before = remaining.flights?.left ?? null
    const arrs = await fetchFlights('arrival', a.icao, begin, end)
    charge('flights', a.icao, before)
    const added = await store(a.icao, [...flightMovements(a.icao, 'departure', deps), ...flightMovements(a.icao, 'arrival', arrs)])
    const next = paceSeconds(active, budget('flights') * (a.icao === HOME ? 1 : OTHERS_SHARE), cost.flights, 2, minInterval('flights'))
    await q(`UPDATE flight_airports SET flights_at = now(), fails = 0, last_error = NULL, flights_next_at = now() + make_interval(secs => $2::int) WHERE icao = $1`, [a.icao, next])
    // Flights OpenSky matched to this airport are data too: the airport is not silent.
    await q(
      `UPDATE flight_airports a SET seen_at = greatest(a.seen_at, m.latest), empty_looks = CASE WHEN m.latest > now() - interval '12 hours' THEN 0 ELSE a.empty_looks END
       FROM (SELECT max(at) AS latest FROM flight_movements WHERE airport = $1 AND at <= now()) m WHERE a.icao = $1 AND m.latest IS NOT NULL`,
      [a.icao]
    )
    openSkyFails = 0
    openSkyLast = { ok: true, at: Date.now(), message: null }
    log.info(`Flights: ${a.icao} OpenSky flights: ${deps.length} departures, ${arrs.length} arrivals (${added} new); next in ${Math.round(next / 60)} min`)
    return true
  } catch (e) {
    // Not answering at all (rather than out of credits, or refusing this one request): positions rest too.
    if (!(e instanceof RateLimited) && !(e instanceof Refused)) openSkyDown(e)
    await fail(a, e, 'flights')
    return false
  }
}

type Due = { icao: string }
type DueStates = Due & { open: boolean; probing: boolean }
let lastPrune = 0

async function tick() {
  if (!(await tryLead())) return
  const active = await q<Due>(
    `SELECT icao FROM flight_airports WHERE icao = $1 OR wanted_at > now() - make_interval(hours => $2::int)`,
    [HOME, WANTED_H]
  )
  const activeCount = active.length
  const order = `ORDER BY (icao = $1) DESC, wanted_at DESC NULLS LAST`
  // Boards asked for in the last minutes (an open page asks every two): what the stand-in's small budget is for.
  const open = Number((await q<{ n: string }>(`SELECT count(*) AS n FROM flight_airports WHERE icao <> $1 AND wanted_at > now() - make_interval(mins => $2::int)`, [HOME, STAND_IN_WANTED_MIN]))[0]?.n ?? 0)
  const dueStates = await q<DueStates>(
    `SELECT icao, coalesce(wanted_at > now() - make_interval(mins => $4::int), false) AS open, coalesce(probe_at > now() - make_interval(mins => $3::int), false) AS probing
     FROM flight_airports WHERE states_next_at <= now()
       AND (icao = $1 OR wanted_at > now() - make_interval(hours => $2::int) OR probe_at > now() - make_interval(mins => $3::int)) ${order} LIMIT 3`,
    [HOME, WANTED_H, PROBE_MIN, STAND_IN_WANTED_MIN]
  )
  const touched = new Set<string>()
  for (const [i, row] of dueStates.entries()) {
    const a = airportFor(row.icao)
    if (!a) continue
    if (!affordable('states', a.icao, 1)) {
      if (!(await adsblolReady('positions'))) continue
      // Only the stand-in can be asked: not for a board nobody has open any more. Looked at again
      // in ten minutes, in case OpenSky is back or a reader returns (a reader's request brings it forward).
      if (a.icao !== HOME && !row.open && !row.probing) {
        await q(`UPDATE flight_airports SET states_next_at = now() + interval '10 minutes' WHERE icao = $1`, [a.icao])
        continue
      }
    }
    if (i) await wait(1000)
    if (await fetchPositions(a, activeCount, open)) touched.add(a.icao)
  }
  const dueFlights = await q<Due>(
    `SELECT icao FROM flight_airports WHERE flights_next_at <= now() AND (icao = $1 OR wanted_at > now() - make_interval(hours => $2::int)) ${order} LIMIT 1`,
    [HOME, WANTED_H]
  )
  for (const row of dueFlights) {
    const a = airportFor(row.icao)
    if (!a || !affordable('flights', a.icao, 2)) continue
    if (await fetchMovements(a, activeCount)) touched.add(a.icao)
  }
  // The timetable, when a schedule provider is configured (timetable.ts): one airport a turn, inside its own budget.
  const scheduled = await timetableTick(active.map((r) => r.icao)).catch((e) => (log.warn('Flights: timetable turn failed', e?.message ?? e), null))
  if (scheduled) touched.add(scheduled)
  // Boards answered from the cache are out of date now (boardFor keeps each for 20 seconds): a page
  // told to refetch must get what was just stored, not the board from before it.
  if (touched.size) await bump('flights')
  // Open pages showing these boards refetch them (live.ts sends { t: 'flights', icao }).
  for (const icao of touched) publish('flights', { icao })
  if (Date.now() - lastPrune > 3600000) {
    lastPrune = Date.now()
    await q(`DELETE FROM flight_movements WHERE at < now() - interval '10 days'`)
  }
}

/** One pass of the loop, for checks. */
export const flightsTick = () => tick()

export async function startFlights() {
  if (!config.flights.on) return log.info('Flights: off (FLIGHTS=off)')
  const missing = editionsWithoutAirport()
  if (missing.length) log.warn(`Flights: no airport set for the ${missing.join(', ')} edition(s). Add them to server/src/flights/airports.ts.`)
  await ensureRows()
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => log.warn('Flights: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }
  setInterval(run, TICK_MS).unref()
  setTimeout(run, 5000).unref()
  log.info(`Flights: engine started (OpenSky Network, ${authenticated() ? 'with an account' : 'anonymous'}; budgets ${config.flights.statesBudget} states / ${config.flights.flightsBudget} flights credits a day; adsb.lol ${config.flights.adsblol ? `stands in, ${config.flights.adsblolBudget} requests a day` : 'off'})`)
}

/* ---------- Demand ---------- */

const wantedAt = new Map<string, number>()
/** A reader opened this board: fetch it while they are looking, soon if it is old. */
function want(icao: string) {
  if (!config.flights.on || Date.now() - (wantedAt.get(icao) ?? 0) < 5 * 60000) return
  wantedAt.set(icao, Date.now())
  q(
    `UPDATE flight_airports SET wanted_at = now(),
       states_next_at = CASE WHEN states_at IS NULL OR states_at < now() - interval '10 minutes' THEN least(states_next_at, now()) ELSE states_next_at END,
       flights_next_at = CASE WHEN flights_at IS NULL OR flights_at < now() - interval '6 hours' THEN least(flights_next_at, now()) ELSE flights_next_at END
     WHERE icao = $1`,
    [icao]
  ).catch(() => {})
}

/* ---------- What the site reads ---------- */

type BoardRow = { overhead: Aircraft[] | null; states_at: Date | null; states_source: string | null; flights_at: Date | null; watched_since: Date | null; seen_at: Date | null; empty_looks: number }

/**
 * For a quiet airport: the nearest listed airport that has had data in the last day, if any. And
 * so that there is an answer next time, its nearest neighbours we know nothing recent about are
 * looked at a few times (see Coverage above).
 */
async function nearestWithData(a: KnownAirport): Promise<(ReturnType<typeof publicAirport> & { km: number }) | null> {
  const neighbours = nearestAirports(a, AIRPORTS)
  if (!neighbours.length) return null
  const live = new Set((await q<{ icao: string }>(`SELECT icao FROM flight_airports WHERE seen_at > now() - make_interval(hours => $1::int)`, [DATA_H])).map((r) => r.icao))
  const found = neighbours.find((n) => live.has(n.icao))
  if (config.flights.on) {
    // Those nearer than the answer (or the nearest few, with no answer yet) may have data we have not looked for.
    const unknown = neighbours.filter((n) => !live.has(n.icao) && (!found || n.km < found.km)).slice(0, PROBE_NEIGHBOURS).map((n) => n.icao)
    if (unknown.length)
      await q(
        `UPDATE flight_airports SET probe_at = now(), states_next_at = least(states_next_at, now())
         WHERE icao = ANY($1::text[]) AND (probe_at IS NULL OR probe_at < now() - make_interval(hours => $2::int))`,
        [unknown, PROBE_EVERY_H]
      ).catch(() => {})
  }
  if (!found) return null
  const { km, elev: _e, edition: _d, ...airport } = found
  return { ...airport, km }
}
type MoveRow = { kind: 'departure' | 'arrival'; icao24: string; callsign: string; other: string | null; at: Date }

const movement = (r: MoveRow): FlightMovement => ({
  callsign: r.callsign,
  airline: airlineFor(r.callsign),
  other: placeFor(r.other),
  at: new Date(r.at).toISOString(),
  icao24: r.icao24,
})

export const airportList = () => AIRPORTS.map(publicAirport)

export async function boardFor(icaoRaw: string): Promise<AirportBoard | null> {
  const a = airportFor(icaoRaw)
  if (!a) return null
  want(a.icao)
  return cached('flights', `board:${a.icao}`, 20, async () => {
    const row = (await q<BoardRow>('SELECT overhead, states_at, states_source, flights_at, watched_since, seen_at, empty_looks FROM flight_airports WHERE icao = $1', [a.icao]))[0]
    const recent = await q<MoveRow>(
      `SELECT kind, icao24, callsign, other, at FROM flight_movements
       WHERE airport = $1 AND at > now() - interval '12 hours' AND at <= now() + interval '10 minutes' ORDER BY at DESC LIMIT 300`,
      [a.icao]
    )
    const week = await q<{ kind: string; callsign: string; other: string | null }>(
      `SELECT kind, callsign, other FROM flight_movements WHERE airport = $1 AND at > now() - interval '7 days'`,
      [a.icao]
    )
    const statesAt = row?.states_at ? new Date(row.states_at) : null
    const flightsAt = row?.flights_at ? new Date(row.flights_at) : null
    const fetchedAt = statesAt ?? flightsAt
    const age = fetchedAt ? Date.now() - fetchedAt.getTime() : Infinity
    const watchedSince = row?.watched_since ? new Date(row.watched_since) : null
    const seenAt = row?.seen_at ? new Date(row.seen_at) : null
    // Who the board's data is from: the positions' source first, and OpenSky too while its flight lists are on the board.
    const standIn = row?.states_source === 'adsblol'
    const credits = standIn ? [{ ...ADSBLOL }, ...(flightsAt && Date.now() - flightsAt.getTime() < 48 * 3600000 ? [{ ...CREDIT }] : [])] : [{ ...CREDIT }]
    const quiet = !recent.length && isQuiet({ watchedSince, seenAt, emptyLooks: row?.empty_looks ?? 0 })
    return {
      airport: publicAirport(a),
      departures: recent.filter((r) => r.kind === 'departure').slice(0, 80).map(movement),
      arrivals: recent.filter((r) => r.kind === 'arrival').slice(0, 80).map(movement),
      // Positions from long ago are not "now": none rather than old ones.
      overhead: statesAt && Date.now() - statesAt.getTime() <= OVERHEAD_MAX_MS ? (row?.overhead ?? []) : [],
      airlines: aggregateAirlines(week),
      routes: aggregateRoutes(week),
      fetchedAt: fetchedAt ? fetchedAt.toISOString() : null,
      stale: age > STALE_MS,
      credit: credits[0],
      credits,
      timetable: await timetableFor(a.icao, recent),
      positionsAt: statesAt ? statesAt.toISOString() : null,
      movementsAt: flightsAt ? flightsAt.toISOString() : null,
      quiet: quiet ? { since: seenAt ? seenAt.toISOString() : null, watchedSince: watchedSince!.toISOString(), nearest: await nearestWithData(a) } : null,
    } satisfies AirportBoard
  })
}

/* ---------- For the staff ---------- */

/**
 * The engine as the staff see it (GET /api/v1/admin/flights): why a board is empty can be read
 * here instead of from the server's log. Counts, times and the sources' own error messages only:
 * no key, no token, no address. The OpenSky figures are this instance's (they are kept in memory
 * by the instance that runs the engine); the airports and the stand-in's counts are the database's.
 */
export async function flightsStatus() {
  const airports = await q<{ icao: string; wanted_at: Date | null; states_at: Date | null; states_source: string | null; states_next_at: Date; flights_at: Date | null; fails: number; last_error: string | null; empty_looks: number; seen_at: Date | null; n: number }>(
    `SELECT icao, wanted_at, states_at, states_source, states_next_at, flights_at, fails, last_error, empty_looks, seen_at, coalesce(jsonb_array_length(overhead), 0) AS n
     FROM flight_airports WHERE icao = $1 OR wanted_at > now() - interval '24 hours' OR states_at > now() - interval '24 hours' ORDER BY (icao = $1) DESC, wanted_at DESC NULLS LAST LIMIT 60`,
    [HOME]
  )
  const bucket = (b: Bucket) => ({
    budget: budget(b),
    spentToday: spentToday(b),
    costPerRequest: cost[b],
    pausedUntil: Date.now() < pausedUntil[b] ? new Date(pausedUntil[b]).toISOString() : null,
    saysLeft: remaining[b] ? { credits: remaining[b]!.left, at: new Date(remaining[b]!.at).toISOString() } : null,
  })
  return {
    on: config.flights.on,
    home: HOME,
    openSky: {
      account: authenticated(),
      states: bucket('states'),
      flights: bucket('flights'),
      failsInARow: openSkyFails,
      last: openSkyLast ? { ok: openSkyLast.ok, at: new Date(openSkyLast.at).toISOString(), message: openSkyLast.message } : null,
    },
    adsblol: await adsblolStatus(),
    timetable: !!(config.flights.aerodataboxKey || config.flights.aerodataboxRapidKey),
    airports: airports.map((r) => ({
      icao: r.icao,
      wantedAt: r.wanted_at,
      positionsAt: r.states_at,
      positionsFrom: r.states_source,
      nextAt: r.states_next_at,
      movementsAt: r.flights_at,
      aircraft: Number(r.n),
      lastSeenAt: r.seen_at,
      emptyLooks: r.empty_looks,
      fails: r.fails,
      lastError: r.last_error,
    })),
  }
}
