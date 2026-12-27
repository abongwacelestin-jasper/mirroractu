/**
 * Pure logic for the Flights page: no network, no database (see check.ts).
 *
 * What is observed and what is not. Everything here comes from aircraft positions OpenSky
 * received, or flights OpenSky matched to an airport from those positions. None of it is a
 * timetable: times are when the aircraft was seen leaving or arriving, not scheduled times, and
 * a flight OpenSky's receivers did not hear is simply missing. Coverage in much of Africa is
 * thin, so boards there can be short or empty; that is shown as it is, never filled in.
 *
 * Movements come from two sources, best first:
 *   'opensky-flights'  OpenSky's own /flights/departure and /flights/arrival, which name the other
 *                      airport when OpenSky could estimate it.
 *   'observed'         our own reading of live positions near the airport (deriveMovements):
 *                      an aircraft climbing away low over the field, or descending towards it, or
 *                      seen on the ground one time and airborne the next (or the reverse). The
 *                      other airport is unknown for these. Snapshots are minutes apart, so this
 *                      catches some movements, not all.
 */
import type { Aircraft, AirportBoard } from '../../../src/live/flightsApi'
import { airlineFor, placeFor, type KnownAirport, type Place } from './airports'
import type { Box, State } from './opensky'

/** Aircraft within this distance count as overhead. */
export const OVERHEAD_KM = 150
const KM_PER_DEG = 111.32

export function boxFor(a: { lat: number; lon: number }, km = OVERHEAD_KM): Box {
  const dLat = km / KM_PER_DEG
  const dLon = km / (KM_PER_DEG * Math.max(0.2, Math.cos((a.lat * Math.PI) / 180)))
  return { lamin: a.lat - dLat, lamax: a.lat + dLat, lomin: a.lon - dLon, lomax: a.lon + dLon }
}

/** Square degrees, which is what OpenSky charges by (25 or less: 1 credit). */
export const boxArea = (b: Box) => (b.lamax - b.lamin) * (b.lomax - b.lomin)

const rad = (d: number) => (d * Math.PI) / 180
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}
/** Initial bearing from a to b, degrees clockwise from north. */
export function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat))
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}
const angleBetween = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

type Registered = State & { registration?: string | null; type?: string | null }
const registered = (s: State) => 'registration' in s || 'type' in s
const placed = (s: State): s is State & { lat: number; lon: number } => s.lat !== null && s.lon !== null
/** Height above the airport in metres, from barometric altitude (or GPS when that is missing). */
const heightAbove = (s: State, airport: KnownAirport) => {
  const alt = s.baroAltitude ?? s.geoAltitude
  return alt === null ? null : alt - airport.elev
}

/** Aircraft within OVERHEAD_KM, nearest first, in the contract's shape. */
export function overhead(airport: KnownAirport, states: State[], limit = 150): Aircraft[] {
  return states
    .filter(placed)
    .map((s) => ({ s, d: distanceKm(airport, s) }))
    .filter((x) => x.d <= OVERHEAD_KM)
    .sort((a, b) => a.d - b.d)
    .slice(0, limit)
    .map(({ s }) => ({
      icao24: s.icao24,
      callsign: s.callsign,
      airline: airlineFor(s.callsign),
      originCountry: s.originCountry,
      lat: s.lat,
      lon: s.lon,
      altitude: s.onGround ? 0 : (s.baroAltitude ?? s.geoAltitude),
      speed: s.velocity,
      heading: s.trueTrack,
      onGround: s.onGround,
      seenAt: new Date((s.timePosition ?? s.lastContact) * 1000).toISOString(),
      // Only a source that sends them (adsb.lol): never guessed from the address.
      ...(registered(s) ? { registration: (s as Registered).registration ?? null, type: (s as Registered).type ?? null } : {}),
    }))
}

export type Movement = { kind: 'departure' | 'arrival'; icao24: string; callsign: string; other: string | null; at: Date; source: 'opensky-flights' | 'observed'; firstSeen: number | null }

/** Within this distance and height of the field, a climb or descent is taken off or landing. */
const NEAR_KM = 40
const LOW_M = 3000
const ON_FIELD_KM = 5
/** m/s */
const CLIMB = 2

/**
 * Movements read from two snapshots of live positions near one airport: `prev` (the last one,
 * or null after a restart) and `now`. Only what the positions show:
 *   arrival     on the ground within 5 km now, airborne in the last snapshot; or low (under 3 km
 *               above the field), within 40 km, descending, and heading towards it.
 *   departure   airborne now, on the ground within 5 km in the last snapshot; or low, within 40
 *               km, climbing, and heading away from it.
 * The time is the position's own time.
 */
export function deriveMovements(airport: KnownAirport, prev: State[] | null, now: State[]): Movement[] {
  const before = new Map((prev ?? []).filter(placed).map((s) => [s.icao24, s]))
  const out: Movement[] = []
  for (const s of now) {
    if (!placed(s)) continue
    const d = distanceKm(airport, s)
    if (d > NEAR_KM) continue
    const at = new Date((s.timePosition ?? s.lastContact) * 1000)
    const base = { icao24: s.icao24, callsign: (s.callsign ?? '').trim(), other: null, at, source: 'observed' as const, firstSeen: null }
    const was = before.get(s.icao24)
    const wasOnField = !!was && placed(was) && was.onGround && distanceKm(airport, was) <= ON_FIELD_KM
    if (s.onGround) {
      if (d <= ON_FIELD_KM && was && !was.onGround) out.push({ ...base, kind: 'arrival' })
      continue
    }
    if (wasOnField) {
      out.push({ ...base, kind: 'departure' })
      continue
    }
    const h = heightAbove(s, airport)
    if (h === null || h > LOW_M || s.verticalRate === null || s.trueTrack === null) continue
    const fromField = bearing(airport, s)
    if (s.verticalRate >= CLIMB && angleBetween(s.trueTrack, fromField) <= 75) out.push({ ...base, kind: 'departure' })
    else if (s.verticalRate <= -CLIMB && angleBetween(s.trueTrack, (fromField + 180) % 360) <= 75) out.push({ ...base, kind: 'arrival' })
  }
  return out
}

/**
 * An airport OpenSky estimated counts only when the aircraft was actually seen low and close to it
 * (within 10 km and 1,500 m). A flight that leaves receiver coverage at cruise height still gets
 * the nearest airport as its "estimated" end (an Emirates flight from Amsterdam "arriving" in
 * Frankfurt): that is a guess, so it is not shown.
 */
const NEAR_END_M = 10000
const LOW_END_M = 1500
const close = (horiz: number | null, vert: number | null) => horiz !== null && vert !== null && horiz <= NEAR_END_M && Math.abs(vert) <= LOW_END_M

type OsFlightLike = { icao24: string; firstSeen: number; lastSeen: number; estDepartureAirport: string | null; estArrivalAirport: string | null; callsign: string | null; depHoriz: number | null; depVert: number | null; arrHoriz: number | null; arrVert: number | null }

/** OpenSky's own flights at an airport, as movements. Departures at firstSeen, arrivals at lastSeen. */
export function flightMovements(airport: string, kind: 'departure' | 'arrival', flights: OsFlightLike[]): Movement[] {
  return flights
    .filter((f) => (kind === 'departure' ? f.estDepartureAirport === airport : f.estArrivalAirport === airport))
    .map((f) => {
      const other = kind === 'departure' ? (close(f.arrHoriz, f.arrVert) ? f.estArrivalAirport : null) : close(f.depHoriz, f.depVert) ? f.estDepartureAirport : null
      return {
        kind,
        icao24: f.icao24,
        callsign: (f.callsign ?? '').trim(),
        // A flight that "arrives" where it left (a test or training circuit) has no other end.
        other: other && other !== airport ? other : null,
        at: new Date((kind === 'departure' ? f.firstSeen : f.lastSeen) * 1000),
        source: 'opensky-flights' as const,
        firstSeen: f.firstSeen,
      }
    })
}

type Row = { kind: string; callsign: string; other: string | null }

/** Airlines seen at the airport, most movements first. Movements without a known airline are left out. */
export function aggregateAirlines(rows: Row[]): AirportBoard['airlines'] {
  const count = new Map<string, { icao: string; name: string; movements: number }>()
  for (const r of rows) {
    const a = airlineFor(r.callsign)
    if (!a) continue
    const c = count.get(a.icao) ?? { ...a, movements: 0 }
    c.movements++
    count.set(a.icao, c)
  }
  return [...count.values()].sort((a, b) => b.movements - a.movements || a.name.localeCompare(b.name))
}

/** Destinations reached from the airport (departures whose other end is known), most flights first. */
export function aggregateRoutes(rows: Row[]): AirportBoard['routes'] {
  const by = new Map<string, { other: Place; flights: number; airlines: Set<string> }>()
  for (const r of rows) {
    if (r.kind !== 'departure') continue
    const other = placeFor(r.other)
    if (!other) continue
    const e = by.get(other.icao) ?? { other, flights: 0, airlines: new Set<string>() }
    e.flights++
    const a = airlineFor(r.callsign)
    if (a) e.airlines.add(a.name)
    by.set(other.icao, e)
  }
  return [...by.values()]
    .sort((a, b) => b.flights - a.flights || a.other.city.localeCompare(b.other.city))
    .map((e) => ({ other: e.other, flights: e.flights, airlines: [...e.airlines].sort() }))
}

/**
 * How often an airport can be asked, so the day's credits last: `active` airports share
 * `budget` credits a day at `cost` credits a request, `calls` requests per refresh.
 */
export function paceSeconds(active: number, budget: number, cost: number, calls: number, minS: number) {
  return Math.max(minS, Math.ceil((Math.max(1, active) * calls * Math.max(1, cost) * 86400) / Math.max(1, budget)))
}

/**
 * How often an airport can be asked of the stand-in (adsb.lol), whose allowance is a few hundred
 * requests a day for everything: far fewer than OpenSky's, so it is spent where readers are.
 *   Home     Kigali, which is fetched whether or not anybody looks: every 20 minutes, and once an
 *            hour while its last looks all came back empty (no receiver hears it).
 *   Others   What is left of the day's allowance (`left`), less what the home airport will still
 *            use, spread over the rest of the UTC day (`secondsLeft`) and the `others` airports
 *            readers have open: never more often than every 4 minutes, never less than every 30
 *            (a page that is open is not left with a board that has gone stale).
 */
export const STAND_IN_HOME_S = 1200
export const STAND_IN_HOME_EMPTY_S = 3600
export function standInPace(o: { home: boolean; empty: boolean; others: number; left: number; secondsLeft: number }): number {
  if (o.home) return o.empty ? STAND_IN_HOME_EMPTY_S : STAND_IN_HOME_S
  if (o.left < 1) return 1800
  const secondsLeft = Math.max(60, o.secondsLeft)
  const reserve = Math.min(o.left * 0.3, Math.ceil(secondsLeft / STAND_IN_HOME_S))
  const usable = Math.max(1, o.left - reserve)
  return Math.min(1800, Math.max(240, Math.ceil((Math.max(1, o.others) * secondsLeft) / usable)))
}

/* ---------- Coverage ---------- */

/** Nothing seen for this long (the board's own window), over at least this many good looks: the airport is quiet. */
export const QUIET_MS = 12 * 3600000
export const QUIET_LOOKS = 5
/** A reader is not sent further than this for "the nearest airport with data". */
export const NEAREST_MAX_KM = 1500

/**
 * Has tracking data shown nothing at this airport for a long time? Only after we have looked long
 * enough to say so: a new airport, or one looked at once, is not called quiet.
 */
export function isQuiet(c: { watchedSince: Date | null; seenAt: Date | null; emptyLooks: number }, now = Date.now()) {
  if (!c.watchedSince || now - c.watchedSince.getTime() < QUIET_MS || c.emptyLooks < QUIET_LOOKS) return false
  return !c.seenAt || now - c.seenAt.getTime() >= QUIET_MS
}

/** The airports nearest `from`, nearest first, within `maxKm`, leaving out `from` itself. */
export function nearestAirports<T extends { icao: string; lat: number; lon: number }>(from: { icao?: string; lat: number; lon: number }, list: T[], maxKm = NEAREST_MAX_KM): (T & { km: number })[] {
  return list
    .filter((a) => a.icao !== from.icao)
    .map((a) => ({ ...a, km: Math.round(distanceKm(from, a)) }))
    .filter((a) => a.km <= maxKm)
    .sort((a, b) => a.km - b.km)
}
