/**
 * OpenSky Network's REST API (https://opensky-network.org/api), as checked in December 2026.
 *
 *   /states/all?lamin&lomin&lamax&lomax   live positions in a box. Anonymous works: the newest
 *                                         positions only, 10-second resolution. 1 credit for a box
 *                                         of 25 square degrees or less (ours are ~7-12).
 *   /flights/departure, /flights/arrival  flights OpenSky matched to an airport (estDepartureAirport /
 *                                         estArrivalAirport), at most two days per request. Anonymous
 *                                         works for the last day only ("You cannot access historical
 *                                         flights" otherwise), at about 30 credits a request (measured;
 *                                         the docs say 4 for "live / under 24 h" - we measure it from
 *                                         X-Rate-Limit-Remaining rather than trust either). 404 = none.
 *
 * Credits come in three separate buckets (states, flights, tracks): 400 a day each anonymously,
 * counted per IP address; 4,000 with a free account; 8,000 for active feeders. Every answer says
 * what is left (X-Rate-Limit-Remaining); 429 means none, with X-Rate-Limit-Retry-After-Seconds.
 *
 * Accounts use OAuth2 client credentials only (basic auth was retired): OPENSKY_CLIENT_ID and
 * OPENSKY_CLIENT_SECRET are exchanged for a token that lasts 30 minutes.
 */
import { config } from '../config'

export const CREDIT = { name: 'OpenSky Network', url: 'https://opensky-network.org' } as const

const API = 'https://opensky-network.org/api'
const TOKEN_URL = 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token'
const UA = 'MirrorActu/1.0 (+https://mirroractu.net)'

export type Bucket = 'states' | 'flights'

export class RateLimited extends Error {
  constructor(public bucket: Bucket, public retryAfterS: number | null) {
    super(`OpenSky: no ${bucket} credits left`)
  }
}
export class Refused extends Error {}

/** One position report, from OpenSky's state vector (an array; indexes are OpenSky's). */
export type State = {
  icao24: string
  callsign: string | null
  originCountry: string
  /** seconds since epoch of the last position */
  timePosition: number | null
  lastContact: number
  lon: number | null
  lat: number | null
  baroAltitude: number | null
  onGround: boolean
  velocity: number | null
  trueTrack: number | null
  verticalRate: number | null
  geoAltitude: number | null
}

/** One flight from /flights/departure or /flights/arrival. */
export type OsFlight = {
  icao24: string
  firstSeen: number
  lastSeen: number
  estDepartureAirport: string | null
  estArrivalAirport: string | null
  callsign: string | null
  /** How far (m) the last/first airborne position was from the estimated airports, when OpenSky says */
  depHoriz: number | null
  depVert: number | null
  arrHoriz: number | null
  arrVert: number | null
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

export function parseStates(body: unknown): State[] {
  const rows = (body as { states?: unknown })?.states
  if (!Array.isArray(rows)) return []
  const out: State[] = []
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 12 || typeof r[0] !== 'string') continue
    out.push({
      icao24: r[0].toLowerCase(),
      callsign: str(r[1]),
      originCountry: str(r[2]) ?? '',
      timePosition: num(r[3]),
      lastContact: num(r[4]) ?? 0,
      lon: num(r[5]),
      lat: num(r[6]),
      baroAltitude: num(r[7]),
      onGround: r[8] === true,
      velocity: num(r[9]),
      trueTrack: num(r[10]),
      verticalRate: num(r[11]),
      geoAltitude: num(r[13]),
    })
  }
  return out
}

export function parseFlights(body: unknown): OsFlight[] {
  if (!Array.isArray(body)) return []
  const out: OsFlight[] = []
  for (const f of body) {
    if (typeof f?.icao24 !== 'string' || !num(f.firstSeen) || !num(f.lastSeen)) continue
    out.push({
      icao24: f.icao24.toLowerCase(),
      firstSeen: f.firstSeen,
      lastSeen: f.lastSeen,
      estDepartureAirport: str(f.estDepartureAirport)?.toUpperCase() ?? null,
      estArrivalAirport: str(f.estArrivalAirport)?.toUpperCase() ?? null,
      callsign: str(f.callsign),
      depHoriz: num(f.estDepartureAirportHorizDistance),
      depVert: num(f.estDepartureAirportVertDistance),
      arrHoriz: num(f.estArrivalAirportHorizDistance),
      arrVert: num(f.estArrivalAirportVertDistance),
    })
  }
  return out
}

/* ---------- Access token (only with an account) ---------- */

let token: { value: string; until: number } | null = null

async function bearer(): Promise<string | null> {
  const { clientId, clientSecret } = config.flights
  if (!clientId || !clientSecret) return null
  if (token && Date.now() < token.until) return token.value
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Refused(`OpenSky refused the client credentials (${res.status}). Check OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET.`)
  const body = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!body.access_token) throw new Refused('OpenSky gave no access token')
  token = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 1800) - 60) * 1000 }
  return token.value
}

/* ---------- Requests ---------- */

/** Credits left in each bucket, as OpenSky last reported them, and when. */
export const remaining: Record<Bucket, { left: number; at: number } | null> = { states: null, flights: null }

async function get(bucket: Bucket, path: string, retried = false): Promise<unknown> {
  const auth = await bearer()
  const res = await fetch(`${API}${path}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    signal: AbortSignal.timeout(20000),
  })
  const left = Number(res.headers.get('x-rate-limit-remaining'))
  if (res.headers.has('x-rate-limit-remaining') && Number.isFinite(left)) remaining[bucket] = { left, at: Date.now() }
  if (res.status === 401 && auth && !retried) {
    token = null
    return get(bucket, path, true)
  }
  if (res.status === 429) {
    const after = Number(res.headers.get('x-rate-limit-retry-after-seconds'))
    remaining[bucket] = { left: 0, at: Date.now() }
    throw new RateLimited(bucket, Number.isFinite(after) && after > 0 ? after : null)
  }
  // No flights in the window: an empty answer, not an error.
  if (res.status === 404) return []
  if (res.status === 403) throw new Refused(`OpenSky refused ${path.split('?')[0]} (403): ${(await res.text()).slice(0, 120)}`)
  if (!res.ok) throw new Error(`OpenSky ${path.split('?')[0]} answered ${res.status}`)
  return res.json()
}

export type Box = { lamin: number; lomin: number; lamax: number; lomax: number }

export async function fetchStates(box: Box): Promise<{ time: number; states: State[] }> {
  const p = new URLSearchParams({ lamin: box.lamin.toFixed(4), lomin: box.lomin.toFixed(4), lamax: box.lamax.toFixed(4), lomax: box.lomax.toFixed(4) })
  const body = (await get('states', `/states/all?${p}`)) as { time?: number }
  return { time: num(body?.time) ?? Math.floor(Date.now() / 1000), states: parseStates(body) }
}

export async function fetchFlights(kind: 'departure' | 'arrival', airport: string, begin: number, end: number): Promise<OsFlight[]> {
  return parseFlights(await get('flights', `/flights/${kind}?airport=${airport}&begin=${Math.floor(begin)}&end=${Math.floor(end)}`))
}

export const authenticated = () => !!(config.flights.clientId && config.flights.clientSecret)
