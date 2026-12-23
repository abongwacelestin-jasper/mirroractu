/**
 * Fares, from a pluggable provider. Only real prices a provider found: with no provider
 * configured the answer is { configured: false, fares: [] } and the page shows no fares at all.
 *
 * Travelpayouts (Aviasales Data API), on with TRAVELPAYOUTS_TOKEN:
 *   GET https://api.travelpayouts.com/aviasales/v3/prices_for_dates
 *       ?origin=KGL&unique=true&one_way=true&sorting=price&currency=usd&limit=30
 *   Header X-Access-Token. Cached prices Aviasales users found in the last 48 hours, the cheapest
 *   per destination (unique=true). Each has a `link` to the search on aviasales.com, to which
 *   our partner marker (TRAVELPAYOUTS_MARKER) is added so bookings are credited.
 *   City and airline names come from Travelpayouts' own open data files (no token), fetched at
 *   most once a week.
 *
 * The provider is asked at most once every few hours per airport (FARES_TTL_H), and only for the
 * airports the site lists. Answers are kept in flight_fares, shared by every API instance.
 */
import type { Fare, FaresAnswer } from '../../../src/live/flightsApi'
import { config } from '../config'
import { q } from '../db'
import { log } from '../log'
import { airportByIata, placeByIata } from './airports'

export type FareProvider = {
  id: string
  credit: { name: string; url: string }
  configured: () => boolean
  cheapestFrom: (iata: string) => Promise<Fare[]>
}

/* ---------- Travelpayouts ---------- */

type TpPrice = {
  origin?: string
  destination?: string
  origin_airport?: string
  destination_airport?: string
  price?: number
  airline?: string
  flight_number?: string | number
  departure_at?: string
  return_at?: string
  transfers?: number
  link?: string
  found_at?: string
}
type City = { code: string; name: string; country_code: string }
type Names = { cities: Map<string, City>; airlines: Map<string, string> }

/**
 * Travelpayouts' answer as fares. Pure (see check.ts). A price with no number, no destination
 * we can name, or no link is left out rather than shown half-known. `foundAt` is the provider's
 * found_at when it gives one, else when we fetched it (prices_for_dates returns prices found in
 * the last 48 hours without a per-price time).
 */
export function mapTravelpayouts(body: unknown, names: Names, marker: string, currency: string, fetchedAt: Date): Fare[] {
  const data = (body as { success?: boolean; data?: unknown; currency?: string })
  if (!data || data.success === false || !Array.isArray(data.data)) return []
  const cur = (typeof data.currency === 'string' ? data.currency : currency).toUpperCase()
  const out: Fare[] = []
  const seen = new Set<string>()
  for (const p of data.data as TpPrice[]) {
    if (typeof p?.price !== 'number' || !(p.price > 0) || typeof p.link !== 'string' || !p.link.startsWith('/')) continue
    const cityCode = (p.destination ?? '').toUpperCase()
    const city = names.cities.get(cityCode)
    const known = placeByIata(p.destination_airport) ?? placeByIata(cityCode)
    const to = city ? { iata: (p.destination_airport ?? cityCode).toUpperCase(), city: city.name, country: city.country_code } : known ? { iata: known.iata, city: known.city, country: known.country } : null
    if (!to || seen.has(to.city + to.country)) continue
    seen.add(to.city + to.country)
    const url = new URL(`https://www.aviasales.com${p.link}`)
    if (marker) url.searchParams.set('marker', marker)
    const found = p.found_at && !Number.isNaN(Date.parse(p.found_at)) ? new Date(p.found_at) : fetchedAt
    out.push({
      to,
      price: p.price,
      currency: cur,
      departDate: p.departure_at ? p.departure_at.slice(0, 10) : null,
      returnDate: p.return_at ? p.return_at.slice(0, 10) : null,
      airline: p.airline ? names.airlines.get(p.airline.toUpperCase()) ?? p.airline.toUpperCase() : null,
      stops: typeof p.transfers === 'number' ? p.transfers : null,
      url: url.toString(),
      foundAt: found.toISOString(),
    })
  }
  return out.sort((a, b) => a.price - b.price)
}

let names: { at: number; value: Names } | null = null
async function tpNames(): Promise<Names> {
  if (names && Date.now() - names.at < 7 * 86400000) return names.value
  const get = async (file: string) => {
    const res = await fetch(`https://api.travelpayouts.com/data/en/${file}`, { signal: AbortSignal.timeout(30000) })
    if (!res.ok) throw new Error(`Travelpayouts ${file} answered ${res.status}`)
    return res.json() as Promise<{ code?: string; name?: string; country_code?: string }[]>
  }
  const [cities, airlines] = await Promise.all([get('cities.json'), get('airlines.json')])
  const value: Names = { cities: new Map(), airlines: new Map() }
  for (const c of cities) if (c.code && c.name && c.country_code) value.cities.set(c.code, { code: c.code, name: c.name, country_code: c.country_code })
  for (const a of airlines) if (a.code && a.name) value.airlines.set(a.code, a.name)
  names = { at: Date.now(), value }
  return value
}

export const travelpayouts: FareProvider = {
  id: 'travelpayouts',
  credit: { name: 'Aviasales', url: 'https://www.aviasales.com' },
  configured: () => !!config.flights.travelpayoutsToken,
  async cheapestFrom(iata) {
    const p = new URLSearchParams({ origin: iata, unique: 'true', one_way: 'true', sorting: 'price', currency: config.flights.faresCurrency, limit: '30', page: '1' })
    const res = await fetch(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${p}`, {
      headers: { 'X-Access-Token': config.flights.travelpayoutsToken, Accept: 'application/json', 'Accept-Encoding': 'gzip, deflate' },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) throw new Error(`Travelpayouts prices_for_dates answered ${res.status}`)
    const body = await res.json()
    return mapTravelpayouts(body, await tpNames(), config.flights.travelpayoutsMarker, config.flights.faresCurrency, new Date())
  },
}

/** The provider in use: the first configured one. Add others here. */
const PROVIDERS: FareProvider[] = [travelpayouts]
export const fareProvider = () => PROVIDERS.find((p) => p.configured()) ?? null

/* ---------- What the site reads ---------- */

const inFlight = new Map<string, Promise<void>>()

async function refresh(provider: FareProvider, iata: string) {
  try {
    const fares = await provider.cheapestFrom(iata)
    await q(
      `INSERT INTO flight_fares (origin, provider, fares, fetched_at, next_at) VALUES ($1, $2, $3::jsonb, now(), now() + make_interval(hours => $4::int))
       ON CONFLICT (origin) DO UPDATE SET provider = $2, fares = $3::jsonb, fetched_at = now(), next_at = now() + make_interval(hours => $4::int), last_error = NULL`,
      [iata, provider.id, JSON.stringify(fares), config.flights.faresTtlH]
    )
  } catch (e: any) {
    const message = String(e?.message ?? e).slice(0, 300)
    log.warn(`Flights: fares from ${iata} failed: ${message}`)
    // Keep what we had; try again in half an hour.
    await q(
      `INSERT INTO flight_fares (origin, provider, fares, next_at, last_error) VALUES ($1, $2, '[]'::jsonb, now() + interval '30 minutes', $3)
       ON CONFLICT (origin) DO UPDATE SET next_at = now() + interval '30 minutes', last_error = $3`,
      [iata, provider.id, message]
    ).catch(() => {})
  }
}

export async function faresFrom(raw: string | undefined): Promise<FaresAnswer | null> {
  const iata = (raw ?? '').toUpperCase()
  const provider = fareProvider()
  if (!provider) return { configured: false, from: iata, fares: [], credit: null, fetchedAt: null }
  // Only airports the site lists: readers cannot make us ask for anything else.
  if (!airportByIata(iata)) return null
  type Row = { provider: string; fares: Fare[]; fetched_at: Date | null; due: boolean }
  const read = async () => (await q<Row>('SELECT provider, fares, fetched_at, next_at <= now() AS due FROM flight_fares WHERE origin = $1', [iata]))[0]
  let row = await read()
  if (!row || row.due || row.provider !== provider.id) {
    // One request per airport at a time, whoever asks; a slow provider never holds the page long.
    let job = inFlight.get(iata)
    if (!job) {
      job = refresh(provider, iata).finally(() => inFlight.delete(iata))
      inFlight.set(iata, job)
    }
    await Promise.race([job, new Promise((r) => setTimeout(r, 8000))])
    row = await read()
  }
  const usable = row && row.provider === provider.id
  return {
    configured: true,
    from: iata,
    fares: usable ? row.fares : [],
    credit: provider.credit,
    fetchedAt: usable && row.fetched_at ? new Date(row.fetched_at).toISOString() : null,
  }
}
