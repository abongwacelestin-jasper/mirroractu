/**
 * The reader's town, when a proxy or CDN in front of the site says so. Nothing is looked up: no
 * address is sent to a geolocation service, and with no such header there is no town.
 *
 * Headers read (the first set that names a city wins):
 *   Cloudflare   CF-IPCity, CF-IPLatitude, CF-IPLongitude, with CF-IPCountry. Sent only when the
 *                zone has the managed transform "Add visitor location headers" turned on.
 *   Vercel       X-Vercel-IP-City (percent-encoded), X-Vercel-IP-Latitude, X-Vercel-IP-Longitude,
 *                with X-Vercel-IP-Country.
 *   Your own     X-City, X-Latitude, X-Longitude, with X-Country-Code, set on a load balancer.
 * Railway's own edge sends none of these, so there the answer is "no town" unless Cloudflare (or
 * another of the above) sits in front; the site then shows the edition's city until the reader
 * picks a town or shares their device's position.
 *
 * A header's coordinates within 30 km of a listed town (src/data/towns.ts), or a city name that
 * is one of the country's listed towns, give that town with its own coordinates. Any other city
 * is passed on as the header gave it, if it came with coordinates. A country alone, or
 * coordinates alone, name no town: none is guessed.
 *
 * Privacy: worked out per request and returned to that reader only. It is never stored, never
 * logged (the request log has no headers, see index.ts) and never sent to anyone else.
 */
import { nearestTown, townNamed, townsOf } from '../../src/data/towns'

export type HeaderPlace = { city: string; country: string; lat: number; lon: number }

const SETS = [
  { country: 'cf-ipcountry', city: 'cf-ipcity', lat: 'cf-iplatitude', lon: 'cf-iplongitude', encoded: false },
  { country: 'x-vercel-ip-country', city: 'x-vercel-ip-city', lat: 'x-vercel-ip-latitude', lon: 'x-vercel-ip-longitude', encoded: true },
  { country: 'x-country-code', city: 'x-city', lat: 'x-latitude', lon: 'x-longitude', encoded: false },
]
const SNAP_KM = 30

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** A header's city name as text: percent-decoded, or UTF-8 that Node read as Latin-1 put right. */
function cityName(raw: string, encoded: boolean): string {
  let s = raw
  try {
    if (encoded || /%[0-9A-Fa-f]{2}/.test(s)) s = decodeURIComponent(s)
    else if (/[\u0080-\u00ff]/.test(s)) {
      const utf8 = Buffer.from(s, 'latin1').toString('utf8')
      if (!utf8.includes('\ufffd')) s = utf8
    }
  } catch {
    return ''
  }
  s = s.trim()
  // Letters, spaces and the punctuation town names have; nothing else is believed.
  return s.length >= 2 && s.length <= 60 && /^[\p{L}][\p{L}\p{M} .'’-]*$/u.test(s) ? s : ''
}

const coord = (v: unknown, max: number) => {
  const s = text(v)
  const n = /^-?\d{1,3}(\.\d+)?$/.test(s) ? Number(s) : NaN
  return Number.isFinite(n) && Math.abs(n) <= max ? Math.round(n * 10000) / 10000 : null
}

export function placeFromHeaders(headers: Record<string, unknown>): HeaderPlace | null {
  for (const set of SETS) {
    const country = text(headers[set.country]).toUpperCase()
    const city = cityName(text(headers[set.city]), set.encoded)
    if (!/^[A-Z]{2}$/.test(country) || country === 'XX' || country === 'T1' || !city) continue
    const lat = coord(headers[set.lat], 90)
    const lon = coord(headers[set.lon], 180)
    const at = lat !== null && lon !== null && (lat !== 0 || lon !== 0) ? { lat, lon } : null
    const town = townNamed(country, city) ?? (at ? nearestTown(at, SNAP_KM, townsOf(country))?.town : null)
    if (town) return { city: town.city, country, lat: town.lat, lon: town.lon }
    return at ? { city, country, ...at } : null
  }
  return null
}
