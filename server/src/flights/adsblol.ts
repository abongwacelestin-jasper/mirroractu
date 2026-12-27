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
import { UpstreamError, fetchJson, spend, spentToday } from '../upstream'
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

/**
 * The day's requests are counted in the database (leads_usage, as "adsblol:positions" and
 * "adsblol:lookup"), so a restart does not start the count again. Positions (the engine) may use
 * POSITIONS_SHARE of ADSBLOL_BUDGET; readers opening single flights the rest, and never more.
 */
export type Use = 'positions' | 'lookup'
export const POSITIONS_SHARE = 0.6
const share = (use: Use) => (use === 'positions' ? POSITIONS_SHARE : 1 - POSITIONS_SHARE)
let pausedUntil = 0
/** What adsb.lol last said is left today, and when it said so. */
let left: { n: number; at: number } | null = null

const paused = () => !config.flights.adsblol || Date.now() < pausedUntil || (!!left && Date.now() - left.at < 3600000 && left.n < 5)

/** Could we ask now, for this use? Reads the day's count; spends nothing. */
export async function adsblolReady(use: Use) {
  return !paused() && (await spentToday(`adsblol:${use}`)) < config.flights.adsblolBudget * share(use)
}

/** How many requests this use may still make today (never below zero). Reads the day's count; spends nothing. */
export async function adsblolLeft(use: Use) {
  return Math.max(0, Math.floor(config.flights.adsblolBudget * share(use)) - (await spentToday(`adsblol:${use}`)))
}

/** For the staff's view (engine.ts, flightsStatus): no key, no address, only counts and times. */
export async function adsblolStatus() {
  return {
    on: config.flights.adsblol,
    key: !!config.flights.adsblolKey,
    budget: config.flights.adsblolBudget,
    positions: { share: Math.floor(config.flights.adsblolBudget * share('positions')), usedToday: await spentToday('adsblol:positions') },
    lookups: { share: Math.floor(config.flights.adsblolBudget * share('lookup')), usedToday: await spentToday('adsblol:lookup') },
    pausedUntil: Date.now() < pausedUntil ? new Date(pausedUntil).toISOString() : null,
    saysLeft: left ? { requests: left.n, at: new Date(left.at).toISOString() } : null,
    lastError: lastError ? { message: lastError.message, at: new Date(lastError.at).toISOString() } : null,
  }
}
let lastError: { message: string; at: number } | null = null

async function get(use: Use, path: string): Promise<unknown> {
  if (paused() || !(await spend(`adsblol:${use}`, config.flights.adsblolBudget * share(use)))) throw new Unavailable('adsb.lol: the day\'s requests for this are used up')
  try {
    const res = await fetchJson(`${API}${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json', ...(config.flights.adsblolKey ? { 'x-api-key': config.flights.adsblolKey } : {}) } }, { timeoutMs: 15000, maxBytes: 6 * 1024 * 1024, name: 'adsb.lol' })
    const remaining = Number(res.headers.get('x-ratelimit-remaining'))
    if (res.headers.has('x-ratelimit-remaining') && Number.isFinite(remaining)) left = { n: remaining, at: Date.now() }
    return res.body
  } catch (e) {
    if (e instanceof UpstreamError && e.status === 429) pausedUntil = Date.now() + Math.min(e.retryAfterS ?? 3600, 86400) * 1000
    lastError = { message: String((e as Error)?.message ?? e).slice(0, 200), at: Date.now() }
    throw new Unavailable(lastError.message)
  }
}

/** Aircraft within `km` of a point (the engine's stand-in for OpenSky). */
export async function fetchNear(at: { lat: number; lon: number }, km: number): Promise<Seen[]> {
  const nm = Math.min(250, Math.max(1, Math.round(km / 1.852)))
  return parseAircraft(await get('positions', `/v2/point/${at.lat.toFixed(4)}/${at.lon.toFixed(4)}/${nm}`))
}

/** The aircraft flying under a callsign now (usually one; none when it is not being picked up). A reader's lookup. */
export async function fetchCallsign(callsign: string): Promise<Seen[]> {
  return parseAircraft(await get('lookup', `/v2/callsign/${encodeURIComponent(callsign)}`))
}
