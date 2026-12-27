/**
 * Airport timetables, from a pluggable schedule provider (as fares are: fares.ts). Tracking data
 * (OpenSky, adsb.lol) shows what was seen flying; a timetable says what is meant to fly: flight
 * numbers, scheduled and revised times, status, gate and terminal. With no provider configured
 * there is no timetable anywhere and the page is the tracking boards alone.
 *
 * AeroDataBox (https://doc.aerodatabox.com, OpenAPI 1.15.4 read December 2026), on with
 * AERODATABOX_KEY (bought directly: https://api.aerodatabox.com, header X-Api-Key) or
 * AERODATABOX_RAPIDAPI_KEY (through RapidAPI: https://aerodatabox.p.rapidapi.com, headers
 * X-RapidAPI-Key and X-RapidAPI-Host):
 *   GET /flights/airports/icao/{ICAO}?offsetMinutes=-120&durationMinutes=720&direction=Both
 *       &withLeg=true&withCancelled=true&withCodeshared=true&withCargo=false&withPrivate=false
 *   "FIDS (airport departures and arrivals) by relative time", a TIER 2 endpoint: 2 API units a
 *   call on every plan. One call covers at most 12 hours on the smaller plans, which is what is
 *   asked: from two hours ago to ten hours ahead, in the airport's own time.
 *   → { departures: [flight], arrivals: [flight] }, each flight { number, callSign, status,
 *     codeshareStatus, isCargo, airline { name, iata, icao }, aircraft { reg, modeS, model },
 *     departure and arrival (with withLeg): { airport { icao, iata, name, shortName,
 *     municipalityName, countryCode }, scheduledTime { utc, local }, revisedTime, runwayTime,
 *     terminal, gate, checkInDesk, baggageBelt, quality: ['Basic' | 'Live' | 'Approximate'] } }.
 *   204: no flights in the window.
 *
 * What AeroDataBox has depends on the airport (https://aerodatabox.com/data-coverage): everywhere
 * it covers, the timetable (number, airline, planned time, the other airport, often the aircraft
 * type); live status, revised times, gates and the like only where it follows the airport live.
 * Its own table (June 2026) puts live coverage at 0% for Rwanda, Kenya, Uganda, Tanzania,
 * Ethiopia, Nigeria and most of Africa (South Africa 83%, Morocco 88%), so at Kigali a row is its
 * timetable entry and nothing more. A row says which it has (`live`); a field the provider did
 * not send is null and the page leaves it out. Status "Unknown" is never shown as a status.
 *
 * Readers never cause a request. The flights engine asks (engine.ts calls timetableTick): Kigali
 * always, other airports while their board is being looked at, each at most every
 * AERODATABOX_TTL_MIN minutes, and all inside AERODATABOX_BUDGET units a day (Kigali may use all
 * of it, the others together 70%). A failed request is retried later and later; the last good
 * timetable stays in flight_timetables and keeps being served, marked stale when old.
 *
 * No key was available when this was written, so mapAeroDataBox is checked against answers built
 * from the OpenAPI schema (check.ts), not against a live one.
 */
import type { FlightPlace, ScheduledAt, ScheduledFlight, Timetable } from '../../../src/live/flightsApi'
import { cached } from '../cache'
import { config } from '../config'
import { q } from '../db'
import { log } from '../log'
import { UpstreamError, fetchJson, spend, spentToday } from '../upstream'
import { AIRPORTS, HOME, airportFor, type KnownAirport } from './airports'
import { paceSeconds } from './derive'

export type TimetableProvider = {
  id: string
  credit: { name: string; url: string }
  configured: () => boolean
  /** API units one airport's timetable costs */
  cost: number
  /** Units a day this provider may spend */
  budget: () => number
  board: (airport: KnownAirport) => Promise<{ departures: ScheduledFlight[]; arrivals: ScheduledFlight[] }>
}

/* ---------- AeroDataBox ---------- */

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** "2026-12-27 14:20Z" (their UTC times) as ISO. Null when it is not a time. */
export function adbTime(t: unknown): string | null {
  const utc = str((t as { utc?: unknown })?.utc)
  if (!utc) return null
  const at = Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(utc) ? utc.replace(' ', 'T') : `${utc.replace(' ', 'T')}Z`)
  return Number.isNaN(at) ? null : new Date(at).toISOString()
}

type Leg = { airport?: Record<string, unknown>; scheduledTime?: unknown; revisedTime?: unknown; runwayTime?: unknown; terminal?: unknown; gate?: unknown; checkInDesk?: unknown; baggageBelt?: unknown; quality?: unknown }

const STATUSES = new Set(['Unknown', 'Expected', 'EnRoute', 'CheckIn', 'Boarding', 'GateClosed', 'Departed', 'Delayed', 'Approaching', 'Arrived', 'Canceled', 'Diverted', 'CanceledUncertain'])

function flightOf(f: Record<string, any>, kind: 'departure' | 'arrival'): ScheduledFlight | null {
  const number = str(f?.number)
  if (!number) return null
  // With withLeg both ends are sent; without it, `movement` is this airport's side and names the other airport.
  const here: Leg | undefined = (kind === 'departure' ? f.departure : f.arrival) ?? f.movement
  const there: Leg | undefined = kind === 'departure' ? f.arrival : f.departure
  const otherAirport = (there?.airport ?? (f.movement && !f.departure && !f.arrival ? f.movement.airport : null)) as Record<string, unknown> | null | undefined
  const scheduled = adbTime(here?.scheduledTime)
  const live = Array.isArray(here?.quality) && here!.quality.includes('Live')
  // Without live data their "revised" time is the timetable time again: not a revision.
  const revised = live ? adbTime(here?.revisedTime) : null
  const city = str(otherAirport?.municipalityName) ?? str(otherAirport?.shortName) ?? str(otherAirport?.name)
  const status = str(f.status)
  const aircraft = { model: str(f.aircraft?.model), reg: str(f.aircraft?.reg), modeS: str(f.aircraft?.modeS)?.toLowerCase() ?? null }
  return {
    number,
    callsign: str(f.callSign)?.toUpperCase() ?? null,
    airline: str(f.airline?.name) ? { name: str(f.airline.name)!, iata: str(f.airline.iata), icao: str(f.airline.icao) } : null,
    other: city ? { icao: str(otherAirport?.icao)?.toUpperCase() ?? null, iata: str(otherAirport?.iata)?.toUpperCase() ?? null, city, country: str(otherAirport?.countryCode)?.toUpperCase() ?? null } : null,
    scheduled,
    revised,
    runway: live ? adbTime(here?.runwayTime) : null,
    status: status && STATUSES.has(status) ? status : 'Unknown',
    delayMin: scheduled && revised ? Math.round((Date.parse(revised) - Date.parse(scheduled)) / 60000) : null,
    terminal: str(here?.terminal),
    gate: str(here?.gate),
    checkInDesk: kind === 'departure' ? str(here?.checkInDesk) : null,
    baggageBelt: kind === 'arrival' ? str(here?.baggageBelt) : null,
    aircraft: aircraft.model || aircraft.reg || aircraft.modeS ? aircraft : null,
    codeshare: f.codeshareStatus === 'IsCodeshared',
    cargo: f.isCargo === true,
    live,
  }
}

const when = (f: ScheduledFlight) => f.scheduled ?? f.revised ?? ''

/** AeroDataBox's answer as timetable rows, earliest first. Pure (see check.ts). Rows with no flight number or no time at all are left out. */
export function mapAeroDataBox(body: unknown): { departures: ScheduledFlight[]; arrivals: ScheduledFlight[] } {
  const b = (body ?? {}) as { departures?: unknown; arrivals?: unknown }
  const side = (list: unknown, kind: 'departure' | 'arrival') =>
    (Array.isArray(list) ? list : [])
      .map((f) => flightOf(f as Record<string, any>, kind))
      .filter((f): f is ScheduledFlight => !!f && !!when(f))
      .sort((x, y) => when(x).localeCompare(when(y)))
      .slice(0, 400)
  return { departures: side(b.departures, 'departure'), arrivals: side(b.arrivals, 'arrival') }
}

const rapid = () => !config.flights.aerodataboxKey && !!config.flights.aerodataboxRapidKey

export class TimetableError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export const aerodatabox: TimetableProvider = {
  id: 'aerodatabox',
  credit: { name: 'AeroDataBox', url: 'https://aerodatabox.com' },
  configured: () => !!(config.flights.aerodataboxKey || config.flights.aerodataboxRapidKey),
  cost: 2,
  budget: () => config.flights.aerodataboxBudget,
  async board(airport) {
    const p = new URLSearchParams({ offsetMinutes: '-120', durationMinutes: '720', direction: 'Both', withLeg: 'true', withCancelled: 'true', withCodeshared: 'true', withCargo: 'false', withPrivate: 'false', withLocation: 'false' })
    const host = rapid() ? 'https://aerodatabox.p.rapidapi.com' : 'https://api.aerodatabox.com'
    try {
      const res = await fetchJson(
        `${host}/flights/airports/icao/${airport.icao}?${p}`,
        { headers: { Accept: 'application/json', ...(rapid() ? { 'X-RapidAPI-Key': config.flights.aerodataboxRapidKey, 'X-RapidAPI-Host': 'aerodatabox.p.rapidapi.com' } : { 'X-Api-Key': config.flights.aerodataboxKey }) } },
        { timeoutMs: 20000, maxBytes: 8 * 1024 * 1024, name: 'AeroDataBox' }
      )
      // No flights in the window (204): an empty timetable, not an error.
      return res.body === null ? { departures: [], arrivals: [] } : mapAeroDataBox(res.body)
    } catch (e) {
      throw new TimetableError(`${airport.icao}: ${String((e as Error)?.message ?? e).slice(0, 200)}`, e instanceof UpstreamError ? e.status : 0)
    }
  },
}

/** The provider in use: the first configured one. Add others here. */
const PROVIDERS: TimetableProvider[] = [aerodatabox]
export const timetableProvider = () => PROVIDERS.find((p) => p.configured()) ?? null

/* ---------- Budget and the engine's turn ---------- */

const OTHERS_SHARE = 0.7
const STALE_MS = 45 * 60000
/** Older than this, a stored timetable is no longer today's: not shown. */
const KEEP_MS = 6 * 3600000
let pausedUntil = 0

/**
 * The day's units are counted in the database (leads_usage, as "<provider>:home" for Kigali and
 * "<provider>:others"), so a restart or a new deploy does not start the count again and run the
 * plan into paid overage. Spends the units when they fit: false means do not ask.
 */
async function pay(p: TimetableProvider, icao: string): Promise<boolean> {
  if (Date.now() < pausedUntil) return false
  const [home, others] = await Promise.all([spentToday(`${p.id}:home`), spentToday(`${p.id}:others`)])
  if (home + others + p.cost > p.budget()) return false
  if (icao !== HOME && others + p.cost > p.budget() * OTHERS_SHARE) return false
  return spend(`${p.id}:${icao === HOME ? 'home' : 'others'}`, p.budget(), p.cost)
}

/**
 * One turn: the most wanted airport whose timetable is due is asked for, when the day's units
 * allow. `active`: the airports being looked at (Kigali and those readers opened), which share
 * the budget. Returns the airport whose timetable changed, for the site socket.
 */
export async function timetableTick(active: string[]): Promise<string | null> {
  const p = timetableProvider()
  if (!p || !active.length) return null
  for (const icao of active) await q('INSERT INTO flight_timetables (icao, provider) VALUES ($1, $2) ON CONFLICT (icao) DO NOTHING', [icao, p.id])
  const due = await q<{ icao: string }>(`SELECT icao FROM flight_timetables WHERE icao = ANY($1::text[]) AND next_at <= now() ORDER BY (icao = $2) DESC, next_at LIMIT 1`, [active, HOME])
  const a = airportFor(due[0]?.icao)
  if (!a || !(await pay(p, a.icao))) return null
  try {
    const board = await p.board(a)
    const next = paceSeconds(active.length, p.budget() * (a.icao === HOME ? 1 : OTHERS_SHARE), p.cost, 1, config.flights.aerodataboxTtlMin * 60)
    await q(
      `UPDATE flight_timetables SET provider = $2, board = $3::jsonb, fetched_at = now(), fails = 0, last_error = NULL, next_at = now() + make_interval(secs => $4::int) WHERE icao = $1`,
      [a.icao, p.id, JSON.stringify(board), next]
    )
    log.info(`Flights: ${a.icao} timetable from ${p.credit.name}: ${board.departures.length} departures, ${board.arrivals.length} arrivals; next in ${Math.round(next / 60)} min`)
    return a.icao
  } catch (e: any) {
    const message = String(e?.message ?? e).slice(0, 300)
    const status = e instanceof TimetableError ? e.status : 0
    // A refused key or a used-up plan will not mend in minutes: leave the provider alone for a while.
    if (status === 401 || status === 403) pausedUntil = Date.now() + 6 * 3600000
    else if (status === 429) pausedUntil = Date.now() + 3600000
    // Keep the last good timetable; try again later and later (10 minutes, doubling, up to 6 hours).
    await q(`UPDATE flight_timetables SET fails = fails + 1, last_error = $2, next_at = now() + make_interval(secs => least(21600, 600 * power(2, least(fails, 6)))::int) WHERE icao = $1`, [a.icao, message]).catch(() => {})
    log.warn(`Flights: timetable for ${a.icao} failed: ${message}`)
    return null
  }
}

/* ---------- What the site reads ---------- */

type Stored = { icao: string; provider: string; board: { departures?: ScheduledFlight[]; arrivals?: ScheduledFlight[] } | null; fetched_at: Date | null }

const creditOf = (id: string) => PROVIDERS.find((p) => p.id === id)?.credit ?? null

/** Codeshare rows repeat the operating flight under other airlines' numbers: the board shows each flight once. */
const operating = (list: ScheduledFlight[]) => (list.some((f) => !f.codeshare) ? list.filter((f) => !f.codeshare) : list)

export type Seen = { kind: string; callsign: string; at: Date | string }

/**
 * The callsign a timetable row flies under: the provider's when it sends one, otherwise the
 * airline's ICAO code and the number's digits ("WB 464" by RwandAir, RWD → "RWD464"). Most
 * airlines do that; where one does not, nothing matches and nothing is claimed.
 */
export const callsignOf = (f: Pick<ScheduledFlight, 'callsign' | 'number' | 'airline'>): string | null => {
  if (f.callsign) return f.callsign.toUpperCase()
  const digits = /(\d{1,4}[A-Z]?)\s*$/i.exec(f.number)?.[1]
  return f.airline?.icao && digits ? `${f.airline.icao.toUpperCase()}${digits.replace(/^0+(?=\d)/, '').toUpperCase()}` : null
}

/** A row with when tracking saw it here: the same callsign, the same direction, within three hours of its time. Pure (see check.ts). */
export function withObserved(f: ScheduledFlight, kind: 'departure' | 'arrival', seen: Seen[]): ScheduledFlight {
  const cs = callsignOf(f)
  const due = Date.parse(f.revised ?? f.scheduled ?? '')
  if (!cs || Number.isNaN(due)) return f
  const gap = (m: Seen) => Math.abs(new Date(m.at).getTime() - due)
  const hit = seen.filter((m) => m.kind === kind && m.callsign.trim().toUpperCase() === cs && gap(m) <= 3 * 3600000).sort((x, y) => gap(x) - gap(y))[0]
  return hit ? { ...f, observedAt: new Date(hit.at).toISOString() } : f
}

/** One airport's timetable as last fetched, or null: no provider, none stored, or too old to be today's. */
export async function timetableFor(icao: string, seen: Seen[] = []): Promise<Timetable | null> {
  if (!timetableProvider()) return null
  const row = (await q<Stored>('SELECT icao, provider, board, fetched_at FROM flight_timetables WHERE icao = $1', [icao]).catch(() => []))[0]
  const credit = row ? creditOf(row.provider) : null
  if (!row?.fetched_at || !credit) return null
  const age = Date.now() - new Date(row.fetched_at).getTime()
  if (age > KEEP_MS) return null
  const departures = operating(row.board?.departures ?? []).filter((f) => !f.cargo).map((f) => withObserved(f, 'departure', seen))
  const arrivals = operating(row.board?.arrivals ?? []).filter((f) => !f.cargo).map((f) => withObserved(f, 'arrival', seen))
  if (!departures.length && !arrivals.length) return null
  return { departures, arrivals, fetchedAt: new Date(row.fetched_at).toISOString(), stale: age > STALE_MS, live: [...departures, ...arrivals].some((f) => f.live), credit: { ...credit } }
}

const place = (a: KnownAirport): FlightPlace & { tz: string } => ({ icao: a.icao, iata: a.iata, city: a.city, country: a.country, tz: a.tz })
/** "WB 464" → "WB464": a flight number as it is compared. */
export const flightNumber = (n: string) => n.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Every timetable row stored now (codeshares too: a reader may hold either number), with its airport. Kept half a minute. */
export async function timetableRows(): Promise<{ rows: ScheduledAt[]; credit: { name: string; url: string } | null }> {
  const p = timetableProvider()
  if (!p) return { rows: [], credit: null }
  return cached('flights', 'timetable-rows', 30, async () => {
    const stored = await q<Stored>(`SELECT icao, provider, board, fetched_at FROM flight_timetables WHERE fetched_at > now() - make_interval(secs => $1::int)`, [Math.round(KEEP_MS / 1000)]).catch(() => [])
    const rows: ScheduledAt[] = []
    for (const s of stored) {
      const a = AIRPORTS.find((x) => x.icao === s.icao)
      if (!a) continue
      for (const f of s.board?.departures ?? []) rows.push({ ...f, kind: 'departure', airport: place(a) })
      for (const f of s.board?.arrivals ?? []) rows.push({ ...f, kind: 'arrival', airport: place(a) })
    }
    return { rows, credit: { ...p.credit } }
  })
}
