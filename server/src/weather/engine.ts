/**
 * The engine that keeps the weather fresh, inside MET Norway's terms (see met.ts).
 *
 *   Pace       Each city is asked again only once MET's Expires has passed, and never sooner
 *              than 30 minutes after the last answer. Repeats send If-Modified-Since; a 304
 *              keeps what we have.
 *   Spacing    One request at a time, at least half a second apart, at most six per 20-second
 *              tick: far under MET's 20 requests a second. Some 270 towns (src/data/towns.ts),
 *              each about every 30-60 minutes: about nine requests a minute at most.
 *   Slow down  429 pauses everything (a minute, doubling to an hour, or what Retry-After says).
 *              403 (MET refusing our User-Agent) pauses everything for six hours, with a warning.
 *   Failure    A city that errors is retried later and later (5 minutes, doubling, up to 6 hours).
 *   Never out  A failed fetch never removes anything: the last good forecast is kept and served
 *              with its age.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Readers
 * never cause a request: the site reads only what is in weather_locations (weatherFor).
 */

import { bump, cached } from '../cache'
import { config } from '../config'
import { q } from '../db'
import { LOCKS, tryLead as takeLead } from '../leader'
import { log } from '../log'
import { editionsWithoutCity, LOCATIONS, locationByKey, locationOf } from './locations'
import { CREDIT, Day, Forecast, Now, RateLimited, Refused, fetchForecast, summarise } from './met'

const TICK_MS = 20000
const PER_TICK = 6
const GAP_MS = 500
const MIN_INTERVAL_S = 30 * 60
const HOUR = 3600
/** Older than this, the forecast is marked stale. MET updates every hour or so. */
const STALE_MS = 3 * HOUR * 1000

let pausedUntil = 0
let pauseS = 0

type Row = { country: string; city: string; lat: string; lon: string; data: Forecast | null; status: string; fetched_at: Date | null; expires_at: Date | null; last_modified: string | null; fails: number }

const jitter = (seconds: number) => Math.round(seconds * (0.95 + Math.random() * 0.1))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** What a reader would see, to tell whether a new forecast is worth a nudge to open pages. */
const shown = (f: Forecast | null, tz: string) => {
  if (!f) return ''
  const s = summarise(f, tz)
  return JSON.stringify([s.now && Math.round(s.now.temp), s.now?.symbol, s.days])
}

async function ensureRows() {
  // `country` holds the location's key: the country code for a default town, the town's id otherwise.
  let i = 0
  for (const l of LOCATIONS) {
    // A moved city starts again: its old Last-Modified belongs to other coordinates.
    await q(
      `INSERT INTO weather_locations (country, city, lat, lon, next_at) VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5::int))
       ON CONFLICT (country) DO UPDATE SET city = $2, lat = $3, lon = $4,
         last_modified = CASE WHEN weather_locations.lat = $3 AND weather_locations.lon = $4 THEN weather_locations.last_modified ELSE NULL END`,
      [l.key, l.city, l.lat, l.lon, i++ * 4]
    )
  }
}

const tryLead = () => takeLead(LOCKS.weather, 'Weather')

function pause(seconds: number, why: string) {
  pauseS = seconds
  pausedUntil = Date.now() + seconds * 1000
  log.warn(`Weather: ${why}. Pausing ${Math.round(seconds / 60)} min.`)
}

/** Next ask: after Expires, and at least 30 minutes after this answer. */
const nextAfter = (expires: Date) => Math.max(MIN_INTERVAL_S, Math.ceil((expires.getTime() - Date.now()) / 1000)) + Math.round(Math.random() * 60)

async function fetchOne(row: Row): Promise<boolean> {
  const loc = locationByKey(row.country)
  if (!loc) return false
  try {
    const got = await fetchForecast(loc.lat, loc.lon, config.weather.userAgent, row.data ? row.last_modified : null)
    pauseS = 0
    if (!got.changed) {
      await q(
        `UPDATE weather_locations SET status = 'ok', fails = 0, last_error = NULL, fetched_at = now(), expires_at = $2, last_modified = $3, next_at = now() + make_interval(secs => $4::int) WHERE country = $1`,
        [row.country, got.expires, got.lastModified, nextAfter(got.expires)]
      )
      return row.status !== 'ok'
    }
    if (got.deprecated) log.warn('Weather: MET Norway says this product version is deprecated (203). See api.met.no for its replacement.')
    const changed = shown(got.forecast, loc.tz) !== shown(row.data, loc.tz)
    await q(
      `UPDATE weather_locations SET data = $2::jsonb, status = 'ok', fails = 0, last_error = NULL, fetched_at = now(),
         changed_at = CASE WHEN $3 THEN now() ELSE changed_at END, expires_at = $4, last_modified = $5, next_at = now() + make_interval(secs => $6::int)
       WHERE country = $1`,
      [row.country, JSON.stringify(got.forecast), changed, got.expires, got.lastModified, nextAfter(got.expires)]
    )
    return changed || row.status !== 'ok'
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    if (e instanceof RateLimited) {
      pause(Math.min(HOUR, Math.max(e.retryAfterS ?? 0, pauseS ? pauseS * 2 : 60)), 'MET Norway asked us to slow down')
      return false
    }
    if (e instanceof Refused) {
      pause(6 * HOUR, message)
      await q('UPDATE weather_locations SET last_error = $2 WHERE country = $1', [row.country, message])
      return false
    }
    const fails = row.fails + 1
    const delay = jitter(Math.min(6 * HOUR, 300 * 2 ** Math.min(fails - 1, 7)))
    await q(
      `UPDATE weather_locations SET status = CASE WHEN data IS NULL THEN 'error' ELSE status END, fails = $2, last_error = $3,
         next_at = greatest(coalesce(expires_at, now()), now() + make_interval(secs => $4::int)) WHERE country = $1`,
      [row.country, fails, message, delay]
    )
    log.warn(`Weather: ${row.city} failed ${fails} times in a row: ${message}`)
    return row.status === 'new'
  }
}

async function tick() {
  if (Date.now() < pausedUntil || !(await tryLead())) return
  const due = await q<Row>(
    `SELECT country, city, lat, lon, data, status, fetched_at, expires_at, last_modified, fails FROM weather_locations
     WHERE next_at <= now() AND country = ANY($1) ORDER BY next_at LIMIT $2`,
    [LOCATIONS.map((l) => l.key), PER_TICK]
  )
  let changed = false
  for (const [i, row] of due.entries()) {
    if (Date.now() < pausedUntil) break
    if (i) await wait(GAP_MS)
    if (await fetchOne(row)) changed = true
  }
  if (changed) await bump('weather')
}

/** One pass of the loop, for checks. The running engine calls it every 20 seconds. */
export const weatherTick = () => tick()

export async function startWeather() {
  if (!config.weather.on) return log.info('Weather: off (WEATHER=off)')
  if (!config.weather.userAgent) {
    return log.warn('Weather: WEATHER_USER_AGENT is not set. Nothing is fetched and no weather is shown. MET Norway requires a name and contact, e.g. "MirrorActu/1.0 https://mirroractu.net".')
  }
  if (!/https?:\/\/|@/.test(config.weather.userAgent)) log.warn(`Weather: WEATHER_USER_AGENT ("${config.weather.userAgent}") has no web address or email. MET Norway may block it.`)
  const missing = editionsWithoutCity()
  if (missing.length) log.warn(`Weather: no city set for the ${missing.join(', ')} edition(s). Add them to server/src/weather/locations.ts.`)
  await ensureRows()
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => log.warn('Weather: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }
  setInterval(run, TICK_MS).unref()
  setTimeout(run, 4000).unref()
  log.info(`Weather: engine started (MET Norway, ${LOCATIONS.length} towns, as "${config.weather.userAgent}")`)
}

/* ---------- What the site reads ---------- */

export type Weather = {
  configured: boolean
  country: string
  /** Null for the international edition and unknown countries: no weather is shown for them. */
  location: { city: string; lat: number; lon: number } | null
  status: 'ok' | 'waiting' | 'error' | 'none'
  now: Now | null
  days: Day[]
  /** When MET last ran the forecast, and when we last had a good answer. */
  updatedAt: string | null
  fetchedAt: string | null
  stale: boolean
  credit: typeof CREDIT
  generatedAt: string
}

/** `town` is a town id (src/data/towns.ts); one that is not that country's is ignored. */
export async function weatherFor(countryRaw: string | undefined, town?: string): Promise<Weather> {
  const country = /^[A-Za-z]{2,3}$/.test(countryRaw ?? '') ? countryRaw!.toUpperCase() : 'INT'
  const loc = locationOf(country, town)
  const base = { country, credit: CREDIT, now: null, days: [], updatedAt: null, fetchedAt: null, stale: false }
  if (!config.weather.ready) return { ...base, configured: false, location: null, status: 'none', generatedAt: new Date().toISOString() }
  if (!loc) return { ...base, configured: true, location: null, status: 'none', generatedAt: new Date().toISOString() }
  return cached('weather', loc.key, 300, async () => {
    const row = (await q<{ data: Forecast | null; status: string; fetched_at: Date | null }>('SELECT data, status, fetched_at FROM weather_locations WHERE country = $1', [loc.key]))[0]
    const location = { city: loc.city, lat: loc.lat, lon: loc.lon }
    const generatedAt = new Date().toISOString()
    if (!row?.data) return { ...base, configured: true, location, status: row?.status === 'error' ? 'error' : 'waiting', generatedAt } satisfies Weather
    const { now, days } = summarise(row.data, loc.tz)
    const fetchedAt = row.fetched_at ? new Date(row.fetched_at).toISOString() : null
    return {
      ...base,
      configured: true,
      location,
      status: 'ok',
      now,
      days,
      updatedAt: row.data.updatedAt,
      fetchedAt,
      stale: !now || !fetchedAt || Date.now() - Date.parse(fetchedAt) > STALE_MS,
      generatedAt,
    } satisfies Weather
  })
}
