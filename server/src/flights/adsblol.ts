/**
 * adsb.lol's open API (https://api.adsb.lol, docs at https://www.adsb.lol/docs/open-data/api/), as
 * checked in December 2026. Community receivers, published under the ODbL 1.0; "available to
 * everyone". No key: 500 requests a day per IP address (X-RateLimit-Remaining says what is left; 429
 * with Retry-After when none). A free key (ADSBLOL_API_KEY, sent as x-api-key) raises that.
 *
 *   /v2/point/{lat}/{lon}/{nm}     aircraft around a point, up to 250 nautical miles
 *   /v2/callsign/{callsign}        the aircraft flying under a callsign now, wherever it is
 *
 * Used for two things only (engine.ts, flight.ts), inside ADSBLOL_BUDGET requests a day:
 *   - positions around an airport when OpenSky could not be asked (it refuses some hosting
 *     networks, and its anonymous credits run out);
 *   - where one flight is now, when a reader opens it.
 * Unlike OpenSky it also sends the registration and the ICAO type designator, which are passed on
 * as they are. Units are converted to the ones the rest of the code uses (metres, m/s).
 */
import { config } from '../config'
import type { State } from './opensky'

export const CREDIT = { name: 'adsb.lol', url: 'https://www.adsb.lol' } as const

const API = 'https://api.adsb.lol'
const UA = 'MirrorActu/1.0 (+https://mirroractu.net)'
const FT = 0.3048
const KT = 0.514444
const FPM = 0.00508

/** A position report in OpenSky's shape, plus what only adsb.lol sends. */
export type Seen = State & { registration: string | null; type: string | null }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** adsb.lol's answer as position reports. Pure (see check.ts). Aircraft with no position are left out. */
export function parseAircraft(body: unknown): Seen[] {
  const b = body as { ac?: unknown; now?: unknown }
  if (!Array.isArray(b?.ac)) return []
  const now = (num(b.now) ?? Date.now()) / 1000
  const out: Seen[] = []
  for (const a of b.ac as Record<string, unknown>[]) {
    const hex = str(a?.hex)?.toLowerCase()
    const lat = num(a?.lat)
    const lon = num(a?.lon)
    // "~" marks an address that is not a real ICAO24 (TIS-B and the like).
    if (!hex || !/^[0-9a-f]{6}$/.test(hex) || lat === null || lon === null) continue
    const onGround = a.alt_baro === 'ground'
    const at = Math.round(now - (num(a.seen_pos) ?? num(a.seen) ?? 0))
    const baro = num(a.alt_baro)
    const geom = num(a.alt_geom)
    const rate = num(a.baro_rate) ?? num(a.geom_rate)
    out.push({
      icao24: hex,
      callsign: str(a.flight),
      originCountry: '',
      timePosition: at,
      lastContact: at,
      lon,
      lat,
      baroAltitude: baro === null ? null : baro * FT,
      onGround,
      velocity: num(a.gs) === null ? null : num(a.gs)! * KT,
      trueTrack: num(a.track) ?? num(a.true_heading),
      verticalRate: rate === null ? null : rate * FPM,
      geoAltitude: geom === null ? null : geom * FT,
      registration: str(a.r),
      type: str(a.t),
    })
  }
  return out
}

/* ---------- Budget ---------- */

export class Unavailable extends Error {}

const spent: number[] = []
let pausedUntil = 0
/** What adsb.lol last said is left today, and when it said so. */
let left: { n: number; at: number } | null = null

const usedToday = () => {
  const since = Date.now() - 86400000
  while (spent.length && spent[0] < since) spent.shift()
  return spent.length
}

/** May we ask now? `share`: the part of the day's budget this use may take (the rest is kept for the other). */
export function adsblolReady(share = 1) {
  if (!config.flights.adsblol || Date.now() < pausedUntil) return false
  if (left && Date.now() - left.at < 3600000 && left.n < 5) return false
  return usedToday() < config.flights.adsblolBudget * share
}

async function get(path: string): Promise<unknown> {
  spent.push(Date.now())
  const res = await fetch(`${API}${path}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json', ...(config.flights.adsblolKey ? { 'x-api-key': config.flights.adsblolKey } : {}) },
    signal: AbortSignal.timeout(15000),
  })
  const remaining = Number(res.headers.get('x-ratelimit-remaining'))
  if (res.headers.has('x-ratelimit-remaining') && Number.isFinite(remaining)) left = { n: remaining, at: Date.now() }
  if (res.status === 429) {
    const after = Number(res.headers.get('retry-after'))
    pausedUntil = Date.now() + (Number.isFinite(after) && after > 0 ? Math.min(after, 86400) : 3600) * 1000
    throw new Unavailable('adsb.lol: the day\'s requests are used up')
  }
  if (!res.ok) throw new Unavailable(`adsb.lol ${path.split('/').slice(0, 3).join('/')} answered ${res.status}`)
  return res.json()
}

/** Aircraft within `km` of a point. */
export async function fetchNear(at: { lat: number; lon: number }, km: number): Promise<Seen[]> {
  const nm = Math.min(250, Math.max(1, Math.round(km / 1.852)))
  return parseAircraft(await get(`/v2/point/${at.lat.toFixed(4)}/${at.lon.toFixed(4)}/${nm}`))
}

/** The aircraft flying under a callsign now (usually one; none when it is not being picked up). */
export async function fetchCallsign(callsign: string): Promise<Seen[]> {
  return parseAircraft(await get(`/v2/callsign/${encodeURIComponent(callsign)}`))
}
