/**
 * One flight, and finding one (contract: src/live/flightsApi.ts).
 *
 *   Search   What a reader types is read four ways at once: a callsign ("RWD464"), a flight number
 *            ("WB464", "WB 464": the airline's two-letter code becomes its callsign prefix, and the
 *            number is looked for as the callsign's), an airline's name ("rwandair"), and a city or
 *            airport code ("Nairobi", "NBO": flights seen at that airport, or to and from it).
 *            Only what tracking data stored in the last ten days is searched, plus the aircraft in
 *            the air around a listed airport at the last look. Nothing is asked of any service.
 *   Flight   Every time the callsign was seen leaving or arriving in the last ten days; where it
 *            flies, when the data named the other end; on how many days it was seen and around
 *            what time; and where it is now. "Now" comes from one request to adsb.lol
 *            (adsblol.ts), which follows a callsign wherever it is, otherwise from the positions
 *            already stored when the aircraft is near a listed airport. That request is made
 *            only for a flight we already know (seen, on a timetable, or near an airport now),
 *            is kept a minute, and stops when the readers' share of the day's allowance (40%,
 *            counted in the database) is used. A callsign nobody has seen costs nothing and its
 *            "nothing known" is remembered ten minutes. No tracker in view: `live` is null and
 *            the page says so.
 *
 * A callsign is what the aircraft broadcasts. It usually carries the flight number on the ticket,
 * but not always (some airlines use other digits or letters on the radio), so the page calls it
 * a callsign and never rewrites it as a flight number.
 */
import type { Aircraft, FlightDetail, FlightHit, FlightLive, FlightPlace, FlightSearchAnswer, FlightSighting, ScheduledAt } from '../../../src/live/flightsApi'
import { cached } from '../cache'
import { q } from '../db'
import { log } from '../log'
import { CREDIT as ADSBLOL, adsblolReady, fetchCallsign } from './adsblol'
import { AIRLINES, AIRPORTS, PLACES, airlineFor, airportFor, placeFor, type KnownAirport } from './airports'
import { distanceKm } from './derive'
import { CREDIT as OPENSKY } from './opensky'
import { callsignOf, flightNumber, timetableRows } from './timetable'

const DAYS = 10
/** Positions stored around an airport count as "now" for this long. */
const LIVE_MS = 15 * 60000
const NEAR_KM = 400

/**
 * IATA airline codes (the two characters on a ticket) to the ICAO designator callsigns start with.
 * Only pairs we are sure of, for airlines in AIRLINES.
 */
export const AIRLINE_IATA: Record<string, string> = {
  WB: 'RWD', KQ: 'KQA', ET: 'ETH', UR: 'UGD', TC: 'ATC', PW: 'PRF', JM: 'JMA', SA: 'SAA', '4Z': 'LNK', FA: 'SFR',
  UM: 'AZW', BP: 'BOT', MK: 'MAU', HM: 'SEY', DT: 'DTA', MS: 'MSR', SM: 'MSC', AT: 'RAM', '3O': 'MAC', AH: 'DAH',
  TU: 'TAR', P4: 'APK', W3: 'ARA', AW: 'AFW', HF: 'VRE',
  QR: 'QTR', EK: 'UAE', EY: 'ETD', FZ: 'FDB', G9: 'ABY', SV: 'SVA', XY: 'KNE', GF: 'GFA', WY: 'OMA', KU: 'KAC', J9: 'JZR', RJ: 'RJA', ME: 'MEA',
  TK: 'THY', PC: 'PGT', XQ: 'SXS', KL: 'KLM', AF: 'AFR', SN: 'BEL', BA: 'BAW', VS: 'VIR', U2: 'EZY', FR: 'RYR', W6: 'WZZ', LH: 'DLH',
  EW: 'EWG', DE: 'CFG', LX: 'SWR', OS: 'AUA', IB: 'IBE', VY: 'VLG', UX: 'AEA', TP: 'TAP', AZ: 'ITY', SK: 'SAS', AY: 'FIN', EI: 'EIN', HV: 'TRA', TO: 'TVF',
  AI: 'AIC', '6E': 'IGO', SQ: 'SIA', CX: 'CPA', CA: 'CCA', MU: 'CES', CZ: 'CSN', JL: 'JAL', NH: 'ANA', KE: 'KAL', OZ: 'AAR', QF: 'QFA', NZ: 'ANZ', VA: 'VOZ',
  UA: 'UAL', AA: 'AAL', DL: 'DAL', WN: 'SWA', B6: 'JBU', AS: 'ASA', AC: 'ACA', WS: 'WJA', TS: 'TSC', AD: 'AZU', G3: 'GLO',
  FX: 'FDX', '5X': 'UPS', CV: 'CLX', '5Y': 'GTI',
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const like = (t: string) => t.replace(/[\\%_]/g, '\\$&')
export const isCallsign = (c: string) => /^[A-Z0-9]{2,8}$/.test(c)

export type SearchPlan = {
  /** LIKE patterns for the callsign (upper case) */
  callsigns: string[]
  /** Airports (ICAO) the words name: flights seen there, or to and from there */
  places: string[]
}

/** What a reader's words are searched as. Pure (see check.ts). Null: nothing worth searching. */
export function planSearch(raw: string): SearchPlan | null {
  const text = String(raw ?? '').trim().slice(0, 40)
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length < 2) return null
  const callsigns = new Set<string>()
  const places = new Set<string>()
  // As a callsign, or the start of one.
  if (code.length <= 8 && (/\d/.test(code) || code.length === 3)) callsigns.add(`${like(code)}%`)
  // As a flight number: WB464 → RWD464.
  const m = /^([A-Z][A-Z0-9]|[0-9][A-Z])0*(\d{1,4}[A-Z]?)$/.exec(code)
  if (m && AIRLINE_IATA[m[1]]) callsigns.add(`${AIRLINE_IATA[m[1]]}${m[2]}%`)
  // A two-character airline code alone: everything that airline flew.
  if (code.length === 2 && AIRLINE_IATA[code]) callsigns.add(`${AIRLINE_IATA[code]}%`)
  const words = fold(text)
  if (words.length >= 3 && !/\d/.test(words)) {
    for (const [icao, name] of Object.entries(AIRLINES)) if (fold(name).includes(words)) callsigns.add(`${icao}%`)
    for (const p of [...AIRPORTS, ...PLACES]) {
      const name = 'name' in p ? fold((p as KnownAirport).name) : ''
      if (fold(p.city).startsWith(words) || name.includes(words) || p.iata?.toLowerCase() === words || p.icao.toLowerCase() === words) places.add(p.icao)
    }
  }
  return callsigns.size || places.size ? { callsigns: [...callsigns].slice(0, 12), places: [...places].slice(0, 12) } : null
}

const place = (a: { icao: string; iata: string | null; city: string; country: string }): FlightPlace => ({ icao: a.icao, iata: a.iata, city: a.city, country: a.country })

type Row = { kind: 'departure' | 'arrival'; airport: string; other: string | null; at: Date; icao24: string; callsign: string }

function sighting(r: Row): FlightSighting | null {
  const a = airportFor(r.airport)
  if (!a) return null
  return { kind: r.kind, airport: { ...place(a), tz: a.tz }, other: placeFor(r.other), at: new Date(r.at).toISOString(), icao24: r.icao24 }
}

type Near = { icao: string; states_source: string | null; a: Aircraft }

/** Aircraft around listed airports at the last look, whose callsign matches. */
async function inTheAir(patterns: string[]): Promise<Near[]> {
  if (!patterns.length) return []
  return q<Near>(
    `SELECT f.icao, f.states_source, e AS a FROM flight_airports f, jsonb_array_elements(coalesce(f.overhead, '[]'::jsonb)) e
     WHERE f.states_at > now() - make_interval(secs => $2::int) AND upper(btrim(coalesce(e->>'callsign', ''))) LIKE ANY($1::text[]) LIMIT 60`,
    [patterns, Math.round(LIVE_MS / 1000)]
  ).catch(() => [])
}

/** Flights matching what a reader typed: the most recently seen first, at most 24. */
export async function searchFlights(raw: string, from?: string | null): Promise<FlightSearchAnswer> {
  const text = String(raw ?? '').trim().slice(0, 40)
  const plan = planSearch(text)
  if (!plan) return { q: text, flights: [] }
  const home = airportFor(from ?? undefined)?.icao ?? null
  return cached('flights', `search:${home ?? ''}:${JSON.stringify(plan)}`, 30, async () => {
    const rows = await q<Row & { n: number }>(
      `SELECT * FROM (
         SELECT DISTINCT ON (btrim(callsign)) btrim(callsign) AS callsign, kind, airport, other, at, icao24,
                count(*) OVER (PARTITION BY btrim(callsign))::int AS n
         FROM flight_movements
         WHERE callsign <> '' AND at > now() - make_interval(days => $3::int) AND at <= now() + interval '10 minutes'
           AND (upper(callsign) LIKE ANY($1::text[]) OR other = ANY($2::text[]) OR airport = ANY($2::text[]))
         ORDER BY btrim(callsign), at DESC
       ) x ORDER BY (x.airport = $4) DESC, x.at DESC LIMIT 24`,
      [plan.callsigns, plan.places, DAYS, home]
    )
    const flights: FlightHit[] = []
    const air = await inTheAir(plan.callsigns)
    const flying = new Set(air.filter((n) => !n.a.onGround).map((n) => (n.a.callsign ?? '').trim().toUpperCase()))
    for (const r of rows) {
      const last = sighting(r)
      if (!last || !isCallsign(r.callsign.toUpperCase())) continue
      flights.push({ callsign: r.callsign.toUpperCase(), airline: airlineFor(r.callsign), last, seen: r.n, airborne: flying.has(r.callsign.toUpperCase()) })
    }
    // In the air near a listed airport now, though never yet seen landing or leaving one.
    for (const cs of flying) {
      if (flights.length >= 24 || !isCallsign(cs) || flights.some((f) => f.callsign === cs)) continue
      flights.unshift({ callsign: cs, airline: airlineFor(cs), last: null, seen: 0, airborne: true })
    }
    // The timetable, when a schedule provider is configured: the flight number on the ticket, and flights not yet seen.
    for (const row of timetableMatches((await timetableRows()).rows, text, plan)) {
      const cs = callsignOf(row) ?? flightNumber(row.number)
      const known = flights.find((f) => f.callsign === cs)
      if (known) {
        if (!known.scheduled) Object.assign(known, { number: row.number, scheduled: row })
      } else if (flights.length < 24 && isCallsign(cs)) flights.push({ callsign: cs, number: row.number, scheduled: row, airline: airlineFor(cs), last: null, seen: 0, airborne: flying.has(cs) })
    }
    return { q: text, flights }
  })
}

const likeRe = (pattern: string) => new RegExp(`^${pattern.replace(/\\([\\%_])/g, '$1').replace(/[.*+?^${}()|[\]]/g, '\\$&').replace(/%$/, '.*')}$`)

/**
 * Timetable rows a reader's words match: the flight number as typed ("WB464", "wb 464"), the
 * callsign, the airline, or a city at either end. Pure (see check.ts). The soonest first; each
 * flight once (its row at the airport asked about first comes from the caller's order).
 */
export function timetableMatches(rows: ScheduledAt[], raw: string, plan: SearchPlan): ScheduledAt[] {
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const words = fold(raw)
  const patterns = plan.callsigns.map(likeRe)
  const byNumber = /\d/.test(code)
  const out = new Map<string, ScheduledAt>()
  for (const r of [...rows].sort((a, b) => (a.scheduled ?? '').localeCompare(b.scheduled ?? ''))) {
    const cs = callsignOf(r)
    const hit =
      (byNumber && flightNumber(r.number).startsWith(code)) ||
      (!!cs && patterns.some((p) => p.test(cs))) ||
      (!byNumber && words.length >= 3 && (fold(r.airline?.name ?? '').includes(words) || fold(r.other?.city ?? '').startsWith(words) || r.other?.iata?.toLowerCase() === words)) ||
      (!!r.other?.icao && plan.places.includes(r.other.icao)) ||
      (!byNumber && plan.places.includes(r.airport.icao))
    const key = cs ?? flightNumber(r.number)
    if (hit && !out.has(key)) out.set(key, r)
    if (out.size >= 24) break
  }
  return [...out.values()]
}

const nearestListed = (at: { lat: number; lon: number }): FlightLive['near'] => {
  const ranked = AIRPORTS.map((a) => ({ a, km: Math.round(distanceKm(at, a)) })).sort((x, y) => x.km - y.km)[0]
  return ranked && ranked.km <= NEAR_KM ? { airport: place(ranked.a), km: ranked.km } : null
}

/** The middle of a set of clock times ("14:20"), in a time zone. Pure (see check.ts). */
export function middleTime(times: Date[], tz: string): string {
  const minutes = times
    .map((t) => {
      try {
        const [h, m] = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(t).split(':').map(Number)
        return h * 60 + m
      } catch {
        return t.getUTCHours() * 60 + t.getUTCMinutes()
      }
    })
    .sort((a, b) => a - b)
  // Times either side of midnight (23:50, 00:10): measure from noon instead, so the middle is not midday.
  const wraps = minutes[minutes.length - 1] - minutes[0] > 720
  const shifted = wraps ? minutes.map((m) => (m + 720) % 1440).sort((a, b) => a - b) : minutes
  const mid = shifted[Math.floor(shifted.length / 2)]
  const back = wraps ? (mid + 720) % 1440 : mid
  return `${String(Math.floor(back / 60)).padStart(2, '0')}:${String(back % 60).padStart(2, '0')}`
}

/** On how many days, and around what time, a flight was seen at each airport. Pure (see check.ts). Three days or more only. */
export function usualOf(sightings: FlightSighting[]): FlightDetail['usual'] {
  const groups = new Map<string, FlightSighting[]>()
  for (const s of sightings) groups.set(`${s.kind}:${s.airport.icao}`, [...(groups.get(`${s.kind}:${s.airport.icao}`) ?? []), s])
  const out: FlightDetail['usual'] = []
  for (const list of groups.values()) {
    const { tz, ...airport } = list[0].airport
    const day = (iso: string) => {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso))
      } catch {
        return iso.slice(0, 10)
      }
    }
    const days = new Set(list.map((s) => day(s.at))).size
    if (days >= 3) out.push({ kind: list[0].kind, airport, days, around: middleTime(list.map((s) => new Date(s.at)), tz) })
  }
  return out.sort((a, b) => b.days - a.days || b.kind.localeCompare(a.kind))
}

/** Where the flight goes, from the newest sighting that names the other end. Pure. */
export function routeOf(sightings: FlightSighting[]): FlightDetail['route'] {
  const s = sightings.find((x) => x.other) ?? sightings[0]
  if (!s) return null
  const { tz: _tz, ...airport } = s.airport
  return s.kind === 'departure' ? { from: airport, to: s.other } : { from: s.other, to: airport }
}

/** Where the flight is now: one budgeted request to adsb.lol, else the positions already stored. */
async function liveNow(callsign: string, seenBefore: boolean): Promise<FlightLive | null> {
  const stored = (await inTheAir([like(callsign)])).sort((x, y) => (y.a.seenAt ?? '').localeCompare(x.a.seenAt ?? ''))[0]
  const known = seenBefore || !!stored
  // Only a flight we already know (seen leaving or arriving, on a timetable, or near an airport now)
  // may spend a request, and only inside the readers' share of the day's allowance: a made-up
  // callsign costs nothing.
  if (known && (await adsblolReady('lookup'))) {
    try {
      const s = (await fetchCallsign(callsign)).sort((x, y) => y.lastContact - x.lastContact)[0]
      if (s && s.lat !== null && s.lon !== null)
        return {
          icao24: s.icao24, registration: s.registration, type: s.type, lat: s.lat, lon: s.lon,
          altitude: s.onGround ? 0 : (s.baroAltitude ?? s.geoAltitude), speed: s.velocity, heading: s.trueTrack, verticalRate: s.verticalRate, onGround: s.onGround,
          seenAt: new Date((s.timePosition ?? s.lastContact) * 1000).toISOString(), near: nearestListed({ lat: s.lat, lon: s.lon }), credit: { ...ADSBLOL },
        }
    } catch (e: any) {
      log.warn(`Flights: adsb.lol could not be asked about ${callsign}: ${String(e?.message ?? e).slice(0, 160)}`)
    }
  }
  if (!stored) return null
  const a = stored.a
  return {
    icao24: a.icao24, registration: a.registration ?? null, type: a.type ?? null, lat: a.lat, lon: a.lon, altitude: a.altitude, speed: a.speed, heading: a.heading,
    verticalRate: null, onGround: a.onGround, seenAt: a.seenAt, near: nearestListed(a), credit: { ...(stored.states_source === 'adsblol' ? ADSBLOL : OPENSKY) },
  }
}

/** One flight by its callsign, or by its flight number when a timetable knows it. Null: nothing is known about it at all. */
export async function flightDetail(raw: string): Promise<FlightDetail | null> {
  const asked = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!isCallsign(asked)) return null
  // Nothing known a moment ago: still nothing, without looking again.
  if ((nothing.get(asked) ?? 0) > Date.now()) return null
  const found = await detailOf(asked)
  if (!found) {
    if (nothing.size > 5000) nothing.clear()
    nothing.set(asked, Date.now() + NOTHING_MS)
  }
  return found
}

const NOTHING_MS = 10 * 60000
const nothing = new Map<string, number>()

function detailOf(asked: string): Promise<FlightDetail | null> {
  return cached('flights', `flight:${asked}`, 60, async () => {
    // On a timetable under that number or callsign: its rows, and the callsign it flies under.
    const scheduled = (await timetableRows()).rows.filter((r) => flightNumber(r.number) === asked || callsignOf(r) === asked).sort((a, b) => (a.scheduled ?? '').localeCompare(b.scheduled ?? '')).slice(0, 12)
    const iata = /^([A-Z][A-Z0-9]|[0-9][A-Z])0*(\d{1,4}[A-Z]?)$/.exec(asked)
    const callsign = (scheduled[0] && callsignOf(scheduled[0])) || (iata && AIRLINE_IATA[iata[1]] ? `${AIRLINE_IATA[iata[1]]}${iata[2]}` : asked)
    const rows = await q<Row>(
      `SELECT kind, airport, other, at, icao24, btrim(callsign) AS callsign FROM flight_movements
       WHERE upper(btrim(callsign)) = $1 AND at > now() - make_interval(days => $2::int) AND at <= now() + interval '10 minutes'
       ORDER BY at DESC LIMIT 80`,
      [callsign, DAYS]
    )
    const sightings = rows.map(sighting).filter((s): s is FlightSighting => !!s)
    const live = await liveNow(callsign, sightings.length > 0 || scheduled.length > 0)
    if (!sightings.length && !live && !scheduled.length) return null
    // Sightings are OpenSky's flights or our reading of positions; the position now and the timetable name their own sources.
    const timetable = scheduled.length ? (await timetableRows()).credit : null
    const credits = [...new Map([...(timetable ? [timetable] : []), ...(live ? [live.credit] : []), ...(sightings.length ? [{ ...OPENSKY }] : [])].map((c) => [c.name, c])).values()]
    return {
      callsign,
      number: scheduled[0]?.number ?? null,
      scheduled,
      airline: airlineFor(callsign),
      live,
      sightings,
      route: routeOf(sightings),
      usual: usualOf(sightings),
      aircraft: [...new Set([...(live ? [live.icao24] : []), ...sightings.map((s) => s.icao24)])].slice(0, 6),
      credits,
    } satisfies FlightDetail
  })
}
