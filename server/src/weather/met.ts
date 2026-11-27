/**
 * MET Norway's Locationforecast 2.0 ("compact"): https://api.met.no/weatherapi/locationforecast/2.0/
 *
 * Their terms, all kept here:
 *   - an identifying User-Agent with the app's name and a way to reach us (WEATHER_USER_AGENT);
 *   - coordinates with at most 4 decimals;
 *   - Expires and Last-Modified respected: If-Modified-Since on every repeat, 304 honoured, and
 *     never asked again before Expires (the engine schedules that);
 *   - well under 20 requests a second (the engine makes one at a time, with a gap);
 *   - credit "Weather data: MET Norway", linked, under CC BY 4.0 (see CREDIT).
 *
 * What is stored is a trimmed copy of the time series (Forecast). Current conditions and the
 * three-day outlook are worked out from it when the site asks (summarise), so "now" is still
 * right an hour later even if MET has nothing new.
 */
export const CREDIT = { name: 'MET Norway', url: 'https://www.met.no/en', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/' }
const ENDPOINT = 'https://api.met.no/weatherapi/locationforecast/2.0/compact'

/** One time step. temp °C, wind m/s; s1/p1 the next hour's symbol and rain (mm), s6/p6 the next six hours'. */
export type Point = { t: string; temp: number; wind?: number; s1?: string; p1?: number; s6?: string; p6?: number }
export type Forecast = { updatedAt: string | null; points: Point[] }

export type Now = { temp: number; symbol: string | null; wind: number | null; precipNextHour: number | null; at: string }
export type Day = { date: string; min: number; max: number; symbol: string | null }

export class RateLimited extends Error {
  constructor(public retryAfterS: number | null) {
    super('MET Norway asked us to slow down (429)')
  }
}
/** 403: MET blocks requests without a proper User-Agent. */
export class Refused extends Error {}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const code = (v: unknown) => (typeof v === 'string' && /^[a-z_]{2,40}$/.test(v) ? v : undefined)
export const round4 = (n: number) => Math.round(n * 10000) / 10000

/** MET's GeoJSON → Forecast. Throws if it does not look like a forecast. Keeps five days. */
export function parseForecast(body: any, now = Date.now()): Forecast {
  const series = body?.properties?.timeseries
  if (!Array.isArray(series)) throw new Error('MET answer has no timeseries')
  const until = now + 5 * 86400000
  const points: Point[] = []
  for (const step of series) {
    const t = typeof step?.time === 'string' ? Date.parse(step.time) : NaN
    const d = step?.data
    const temp = num(d?.instant?.details?.air_temperature)
    if (!Number.isFinite(t) || temp === undefined) continue
    if (t > until) break
    const p: Point = { t: new Date(t).toISOString(), temp }
    const wind = num(d.instant.details.wind_speed)
    if (wind !== undefined) p.wind = wind
    const s1 = code(d.next_1_hours?.summary?.symbol_code)
    const p1 = num(d.next_1_hours?.details?.precipitation_amount)
    const s6 = code(d.next_6_hours?.summary?.symbol_code)
    const p6 = num(d.next_6_hours?.details?.precipitation_amount)
    if (s1) p.s1 = s1
    if (p1 !== undefined) p.p1 = p1
    if (s6) p.s6 = s6
    if (p6 !== undefined) p.p6 = p6
    points.push(p)
  }
  if (!points.length) throw new Error('MET answer has no usable time steps')
  const updatedAt = typeof body?.properties?.meta?.updated_at === 'string' ? body.properties.meta.updated_at : null
  return { updatedAt, points }
}

/** Year-month-day and hour of `ms` in time zone `tz`. */
function local(ms: number, tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}

const r1 = (n: number) => Math.round(n * 10) / 10

/**
 * Current conditions and the next three days (tomorrow onwards, in the city's own time zone).
 * `now` is null when the forecast no longer covers the present (very old data).
 */
export function summarise(f: Forecast, tz: string, at = Date.now()): { now: Now | null; days: Day[] } {
  const pts = f.points.map((p) => ({ ...p, ms: Date.parse(p.t) }))
  // The step that has started most recently, or the first one if all are ahead of us.
  const past = pts.filter((p) => p.ms <= at)
  const cur = past.length ? past[past.length - 1] : pts[0]
  const now: Now | null =
    cur && Math.abs(cur.ms - at) <= 3 * 3600000
      ? { temp: r1(cur.temp), symbol: cur.s1 ?? cur.s6 ?? null, wind: cur.wind === undefined ? null : r1(cur.wind), precipNextHour: cur.p1 === undefined ? null : r1(cur.p1), at: cur.t }
      : null

  const today = local(at, tz).date
  const byDay = new Map<string, (typeof pts[number] & { hour: number })[]>()
  for (const p of pts) {
    const l = local(p.ms, tz)
    if (l.date <= today) continue
    if (!byDay.has(l.date)) byDay.set(l.date, [])
    byDay.get(l.date)!.push({ ...p, hour: l.hour })
  }
  const days: Day[] = []
  for (const [date, list] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    if (days.length === 3) break
    // Six-hourly steps only after the first two days or so: three a day is the least for a fair min and max.
    if (list.length < 3) continue
    const temps = list.map((p) => p.temp)
    // The symbol for the middle of the day: the six-hour one nearest midday, else the hourly one.
    const near = (key: 's6' | 's1') => list.filter((p) => p[key]).sort((a, b) => Math.abs(a.hour - 10) - Math.abs(b.hour - 10))[0]?.[key]
    days.push({ date, min: Math.round(Math.min(...temps)), max: Math.round(Math.max(...temps)), symbol: near('s6') ?? near('s1') ?? null })
  }
  return { now, days }
}

export type FetchResult =
  | { changed: true; forecast: Forecast; expires: Date; lastModified: string | null; deprecated: boolean }
  | { changed: false; expires: Date; lastModified: string | null }

/** When MET says to ask again. No Expires (should not happen): thirty minutes. */
const expiresOf = (res: Response) => {
  const t = Date.parse(res.headers.get('expires') ?? '')
  return new Date(Number.isFinite(t) ? t : Date.now() + 30 * 60000)
}

/** One request to MET. `lastModified` is the header from the last answer, sent as If-Modified-Since. */
export async function fetchForecast(lat: number, lon: number, userAgent: string, lastModified: string | null): Promise<FetchResult> {
  const url = `${ENDPOINT}?lat=${round4(lat)}&lon=${round4(lon)}`
  const headers: Record<string, string> = { 'User-Agent': userAgent, Accept: 'application/json' }
  if (lastModified) headers['If-Modified-Since'] = lastModified
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) })
  const lm = res.headers.get('last-modified') ?? lastModified
  if (res.status === 304) return { changed: false, expires: expiresOf(res), lastModified: lm }
  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after'))
    throw new RateLimited(Number.isFinite(ra) && ra > 0 ? ra : null)
  }
  if (res.status === 403) throw new Refused(`MET Norway refused the request (403). Check WEATHER_USER_AGENT names the site and a contact.`)
  if (!res.ok) throw new Error(`MET Norway answered ${res.status}`)
  const forecast = parseForecast(await res.json())
  // 203: the product is deprecated or in beta. Still a good answer, but worth knowing.
  return { changed: true, forecast, expires: expiresOf(res), lastModified: lm, deprecated: res.status === 203 }
}
