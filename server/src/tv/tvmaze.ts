/**
 * TVmaze (https://www.tvmaze.com/api): the one place TV listings come from, and how its answers
 * are turned into one small shape.
 *
 *   broadcast   GET https://api.tvmaze.com/schedule?country=GB&date=2026-11-27
 *   web         GET https://api.tvmaze.com/schedule/web?date=2026-11-27&country=GB
 *
 * No key. Rate limit about 20 calls per 10 seconds per address. Data licence CC BY-SA 4.0: every
 * display credits "TV data: TVmaze" with a link, and each show links to its TVmaze page.
 *
 * In a broadcast answer the show is at `show`; in a web answer it is at `_embedded.show`. A
 * broadcast answer can also hold web releases (network null, webChannel set); those are left to
 * the streaming list. The parser is a pure function, checked by tv/check.ts.
 */
import { COUNTRIES, TIMEZONE_COUNTRY } from '../../../src/data/geo'

export type Kind = 'broadcast' | 'web'

/** One programme, as the site sees it. `time` is local to the edition's country ("21:00"), or null for a release with no time. */
export type Listing = {
  id: number
  time: string | null
  /** When it starts, ISO, from TVmaze's airstamp. */
  at: string | null
  channel: string
  show: string
  showUrl: string
  episode?: string
  season?: number
  number?: number
  episodeUrl?: string
  genres: string[]
  /** TVmaze's show type: Scripted, Reality, News, Talk Show, Documentary… */
  type: string
  image?: string
  showId: number
  /** TVmaze's popularity score for the show (0–100), to choose when there is more than fits. */
  weight: number
}

export const CREDIT = { name: 'TVmaze', url: 'https://www.tvmaze.com', licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' }

/** TVmaze asked us to slow down (HTTP 429). */
export class RateLimited extends Error {}

/** Each edition's main time zone: the first one listed for it in geo.ts. */
export const ZONE: Record<string, string> = {}
for (const [zone, code] of Object.entries(TIMEZONE_COUNTRY)) ZONE[code] ??= zone

/** Every country edition (not the international one). */
export const EDITIONS = COUNTRIES.map((c) => c.code).filter((c) => c !== 'INT' && ZONE[c])

/** 'YYYY-MM-DD' in a time zone, `days` from now. */
export const zoneDay = (zone: string, days = 0, at = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at + days * 86400000))

/** 'HH:MM' of an instant in a time zone. */
export const zoneTime = (zone: string, iso: string) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const https = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : undefined)
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : undefined)

/** Turn one TVmaze schedule answer into listings, times in `zone`, sorted by time. Anything malformed is skipped. */
export function parseSchedule(body: unknown, kind: Kind, zone: string): Listing[] {
  if (!Array.isArray(body)) throw new Error('TVmaze answer is not a list')
  const out: Listing[] = []
  for (const e of body as any[]) {
    const show = e?.show ?? e?._embedded?.show
    if (!show || typeof show !== 'object') continue
    const network = str(show.network?.name)
    const web = str(show.webChannel?.name)
    // A web release inside the broadcast schedule belongs to the streaming list.
    if (kind === 'broadcast' && !network) continue
    const channel = kind === 'broadcast' ? network : web || network
    const name = str(show.name)
    const showUrl = https(show.url)
    if (!channel || !name || !showUrl || typeof e.id !== 'number') continue
    const at = str(e.airstamp) || null
    // TVmaze gives a web release without a set time an airtime of "": no time is shown for it.
    const time = str(e.airtime) && at ? zoneTime(zone, at) : null
    // "Episode 45" or "TBA" says nothing the season and number do not.
    const episode = /^((episode|folge|épisode) \d+|tba|tbd)$/i.test(str(e.name)) ? '' : str(e.name)
    out.push({
      id: e.id,
      time,
      at: at && !Number.isNaN(new Date(at).getTime()) ? new Date(at).toISOString() : null,
      channel,
      show: name,
      showUrl,
      ...(episode && episode !== name ? { episode } : {}),
      ...(int(e.season) !== undefined ? { season: e.season } : {}),
      ...(int(e.number) !== undefined ? { number: e.number } : {}),
      ...(https(e.url) ? { episodeUrl: e.url } : {}),
      genres: Array.isArray(show.genres) ? show.genres.filter((g: unknown) => typeof g === 'string').slice(0, 4) : [],
      type: str(show.type),
      ...((https(show.image?.medium) ?? https(e.image?.medium)) ? { image: https(show.image?.medium) ?? https(e.image?.medium) } : {}),
      showId: typeof show.id === 'number' ? show.id : 0,
      weight: typeof show.weight === 'number' ? show.weight : 0,
    })
  }
  return out.sort(byTime)
}

export const byTime = (a: Listing, b: Listing) => (a.time ?? '99').localeCompare(b.time ?? '99') || a.channel.localeCompare(b.channel) || a.id - b.id

/** One request to TVmaze. Nothing about any reader is sent. */
export async function fetchSchedule(country: string, date: string, kind: Kind): Promise<Listing[]> {
  const url = kind === 'broadcast' ? `https://api.tvmaze.com/schedule?country=${country}&date=${date}` : `https://api.tvmaze.com/schedule/web?date=${date}&country=${country}`
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'news-tv-listings/1.0' }, signal: AbortSignal.timeout(15000) })
  if (res.status === 429) throw new RateLimited('TVmaze: too many requests (429)')
  // TVmaze answers 404 for a date or country it has nothing for: an empty day, not a fault.
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`TVmaze: HTTP ${res.status}`)
  return parseSchedule(await res.json(), kind, ZONE[country] ?? 'UTC')
}

/* ---------- What the site shows ---------- */

/** Show types that fill the evening several times over (bulletins). Left out of "tonight". */
const FILLER = new Set(['News'])

/** Each show once (its first slot), no bulletins; if more than `max`, the most popular; sorted by time. */
function pick(rows: Listing[], max: number) {
  const seen = new Set<string>()
  const once = [...rows].sort(byTime).filter((r) => {
    const key = r.showId ? String(r.showId) : r.show.toLowerCase()
    if (seen.has(key) || FILLER.has(r.type)) return false
    seen.add(key)
    return true
  })
  if (once.length <= max) return once
  return once
    .map((r, i) => [r, i] as const)
    .sort((a, b) => b[0].weight - a[0].weight || a[1] - b[1])
    .slice(0, max)
    .map(([r]) => r)
    .sort(byTime)
}

/** "Tonight": programmes starting 18:00–23:59 local time. */
export const tonight = (rows: Listing[], max = 12) => pick(rows.filter((r) => r.time && r.time >= '18:00' && r.time <= '23:59'), max)

/** New on streaming today, timed releases first. */
export const streaming = (rows: Listing[], max = 12) => pick(rows, max)
