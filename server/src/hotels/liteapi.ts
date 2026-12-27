/**
 * Hotel rates from Nuitée's LiteAPI (https://docs.liteapi.travel, read December 2026), the
 * provider the owner chose. On with LITEAPI_KEY (a sandbox key starts "sand_", a production key
 * "prod_"); without it there is no hotel search anywhere on the site.
 *
 *   POST https://api.liteapi.travel/v3.0/hotels/rates     header X-API-Key
 *        { cityName, countryCode, checkin, checkout, occupancies: [{ adults, children: [ages] }],
 *          currency, guestNationality, limit, timeout, maxRatesPerHotel: 1, includeHotelData: true }
 *        → data[]: { hotelId, roomTypes[]: { offerId, offerRetailRate[{amount,currency}],
 *            suggestedSellingPrice[{amount,currency}], rates[]: { name, boardName, retailRate: {
 *            total[], taxesAndFees[{included,description,amount,currency}] }, cancellationPolicies: {
 *            refundableTag 'RFN'|'NRFN', cancelPolicyInfos[{cancelTime}] } } } }
 *          hotels[]: { id, name, main_photo, thumbnail, address, city_name, rating, stars, review_count }
 *        204: nothing available.
 *   GET  https://api.liteapi.travel/v3.0/data/hotel?hotelId=   one hotel's description, pictures, facilities
 *
 * What their documentation asks of a public site, and what this does about it:
 *   - "Rates and availability should be retrieved live": an answer is kept five minutes, no more.
 *   - The suggested selling price "is the floor for public selling": the price shown is never
 *     below it.
 *   - Taxes and fees with `included: false` are paid at the hotel and "always" shown apart from the
 *     total: they are, as `payAtHotel`.
 *   - Hotel content must not be harvested: a hotel's details are fetched only when a reader opens
 *     it, and kept a day.
 *   - Searches are free within a ratio of searches to bookings (5,000 to 1), so readers cannot
 *     make the site search without limit (routes.ts): only places the site lists can be searched,
 *     at most HOTELS_DAILY_SEARCHES a day counted in the database, a few a minute, and the same
 *     question is asked once however many readers ask it.
 *
 * Booking is not done here. Each result links to the provider's hosted booking pages (their
 * "whitelabel", at the address in LITEAPI_WHITELABEL: <name>.nuitee.link or the owner's own
 * domain), where Nuitée takes the payment as merchant of record, sends the confirmation and
 * handles support and refunds. The site never sees a card.
 *
 * The shapes above are from their OpenAPI files; the key their documentation publishes for trying
 * the API was refused when this was written, so mapRates and mapHotel are checked against
 * answers built from the documentation (check.ts), not against a live one.
 */
import type { HotelDetail, HotelRate } from '../../../src/live/hotelsApi'
import { config } from '../config'
import { UpstreamError, fetchJson } from '../upstream'

export const CREDIT = { name: 'Nuitée', url: 'https://nuitee.com' } as const

const API = 'https://api.liteapi.travel/v3.0'

export type Stay = { city: string; country: string; checkin: string; checkout: string; adults: number; children: number[]; rooms: number }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const web = (v: unknown) => {
  const s = str(v)
  return s && /^https:\/\//i.test(s) ? s : null
}
/** "2026-11-20 02:00:00" (GMT, as they send cancellation times) as an ISO time. */
const gmt = (t: string | null) => {
  const at = t ? Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t.replace(' ', 'T')}Z`) : NaN
  return Number.isNaN(at) ? null : new Date(at).toISOString()
}
type Money = { amount?: unknown; currency?: unknown }
/** A price: their schema says a list of one, their examples show the object alone. Either is read. */
const first = (list: unknown): { amount: number; currency: string } | null => {
  const m = (Array.isArray(list) ? list[0] : list) as Money | null | undefined
  const amount = num(m?.amount)
  const currency = str(m?.currency)?.toUpperCase()
  return amount !== null && amount > 0 && currency ? { amount, currency } : null
}

/** The guests shared out over the rooms, as LiteAPI wants them: adults evenly, children in the first rooms. */
export function occupancies(stay: Pick<Stay, 'adults' | 'children' | 'rooms'>): { adults: number; children: number[] }[] {
  const rooms = Math.max(1, Math.min(stay.rooms, stay.adults))
  const out = Array.from({ length: rooms }, (_, i) => ({ adults: Math.floor(stay.adults / rooms) + (i < stay.adults % rooms ? 1 : 0), children: [] as number[] }))
  stay.children.forEach((age, i) => out[i % rooms].children.push(age))
  return out
}

/** The address of the provider's hosted page for one hotel and stay. Null with no whitelabel set. Pure. */
export function bookingUrl(domain: string, hotelId: string, stay: Stay, currency: string): string | null {
  if (!domain) return null
  const u = new URL(`https://${domain}/hotels/${encodeURIComponent(hotelId)}`)
  u.searchParams.set('checkin', stay.checkin)
  u.searchParams.set('checkout', stay.checkout)
  u.searchParams.set('occupancies', Buffer.from(JSON.stringify(occupancies(stay))).toString('base64'))
  u.searchParams.set('currency', currency)
  return u.toString()
}

/**
 * LiteAPI's rates answer as the site's hotels: for each hotel its cheapest offer, priced at the
 * offer's retail total or the suggested selling price, whichever is higher. Pure (see check.ts).
 * A hotel with no name, or no usable price, is left out. Cheapest first.
 */
export function mapRates(body: unknown, stay: Stay, domain: string): HotelRate[] {
  const b = body as { data?: unknown; hotels?: unknown }
  if (!Array.isArray(b?.data)) return []
  const info = new Map<string, Record<string, unknown>>()
  for (const h of Array.isArray(b.hotels) ? (b.hotels as Record<string, unknown>[]) : []) if (str(h?.id)) info.set(str(h.id)!, h)
  const out: HotelRate[] = []
  for (const d of b.data as { hotelId?: unknown; roomTypes?: unknown }[]) {
    const id = str(d?.hotelId)
    const h = id ? info.get(id) : null
    const name = str(h?.name)
    if (!id || !h || !name || !Array.isArray(d.roomTypes)) continue
    let best: { price: number; currency: string; offer: Record<string, unknown> } | null = null
    for (const offer of d.roomTypes as Record<string, unknown>[]) {
      const retail = first(offer?.offerRetailRate)
      if (!retail) continue
      const floor = first(offer.suggestedSellingPrice)
      const price = floor && floor.currency === retail.currency ? Math.max(retail.amount, floor.amount) : retail.amount
      if (!best || price < best.price) best = { price, currency: retail.currency, offer }
    }
    if (!best) continue
    const rates = Array.isArray(best.offer.rates) ? (best.offer.rates as Record<string, any>[]) : []
    const rate = rates[0]
    const payAtHotel: HotelRate['payAtHotel'] = []
    for (const r of rates)
      for (const t of Array.isArray(r?.retailRate?.taxesAndFees) ? (r.retailRate.taxesAndFees as Record<string, unknown>[]) : []) {
        const amount = num(t?.amount)
        if (t?.included === false && amount !== null && amount > 0) payAtHotel.push({ description: str(t.description) ?? 'Taxes and fees', amount, currency: str(t.currency)?.toUpperCase() ?? best.currency })
      }
    const tags = rates.map((r) => str(r?.cancellationPolicies?.refundableTag))
    const refundable = tags.length && tags.every((t) => t === 'RFN') ? true : tags.some((t) => t === 'NRFN') ? false : null
    const until = refundable ? str(rate?.cancellationPolicies?.cancelPolicyInfos?.[0]?.cancelTime) : null
    const stars = num(h.stars)
    const rating = num(h.rating)
    const reviews = num(h.review_count)
    out.push({
      id,
      name,
      photo: web(h.main_photo) ?? web(h.thumbnail),
      address: str(h.address),
      city: str(h.city_name),
      stars: stars !== null && stars >= 1 && stars <= 5 ? stars : null,
      rating: rating !== null && rating > 0 && rating <= 10 ? Math.round(rating * 10) / 10 : null,
      reviews: reviews !== null && reviews > 0 ? Math.round(reviews) : null,
      price: Math.round(best.price * 100) / 100,
      currency: best.currency,
      payAtHotel,
      board: str(rate?.boardName),
      room: str(rate?.name),
      refundable,
      freeUntil: gmt(until),
      bookUrl: bookingUrl(domain, id, stay, best.currency),
    })
  }
  return out.sort((a, b) => a.price - b.price)
}

const plain = (html: string) =>
  html
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')

/** LiteAPI's hotel details as the site shows them. Pure (see check.ts). Null with no name. */
export function mapHotel(body: unknown): HotelDetail | null {
  const d = (body as { data?: Record<string, any> })?.data
  const id = str(d?.id)
  const name = str(d?.name)
  if (!d || !id || !name) return null
  const images = (Array.isArray(d.hotelImages) ? (d.hotelImages as Record<string, unknown>[]) : [])
    .slice()
    .sort((a, b) => Number(b?.defaultImage === true) - Number(a?.defaultImage === true) || (num(a?.order) ?? 99) - (num(b?.order) ?? 99))
    .map((i) => ({ url: web(i?.url) ?? web(i?.urlHd), caption: str(i?.caption) }))
    .filter((i): i is { url: string; caption: string | null } => !!i.url)
    .slice(0, 8)
  const facilities = [...new Set((Array.isArray(d.hotelFacilities) ? d.hotelFacilities : Array.isArray(d.facilities) ? d.facilities.map((f: any) => f?.name) : []).map(str).filter((f: string | null): f is string => !!f))].slice(0, 16) as string[]
  const stars = num(d.starRating)
  const rating = num(d.rating)
  const reviews = num(d.reviewCount)
  return {
    id,
    name,
    description: plain(str(d.hotelDescription) ?? '').split(/\n+/).map((p) => p.replace(/\s+/g, ' ').trim()).filter((p) => p.length > 1).slice(0, 8),
    images,
    facilities,
    address: str(d.address),
    city: str(d.city),
    country: str(d.country)?.toUpperCase() ?? null,
    stars: stars !== null && stars >= 1 && stars <= 5 ? stars : null,
    rating: rating !== null && rating > 0 && rating <= 10 ? Math.round(rating * 10) / 10 : null,
    reviews: reviews !== null && reviews > 0 ? Math.round(reviews) : null,
    checkin: str(d.checkinCheckoutTimes?.checkin_start) ?? str(d.checkinCheckoutTimes?.checkin),
    checkout: str(d.checkinCheckoutTimes?.checkout),
    credit: { ...CREDIT },
  }
}

/* ---------- Requests ---------- */

export class ProviderError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

/** One request, with the key in a header: never following a redirect, reading at most a few megabytes (upstream.ts). */
async function call(path: string, init: { method?: string; body?: string }, timeoutMs: number): Promise<unknown> {
  try {
    const res = await fetchJson(`${API}${path}`, { ...init, headers: { 'X-API-Key': config.hotels.key, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) } }, { timeoutMs, maxBytes: 8 * 1024 * 1024, name: 'LiteAPI' })
    return res.body
  } catch (e) {
    throw new ProviderError(`${path.split('?')[0]}: ${String((e as Error)?.message ?? e).slice(0, 200)}`, e instanceof UpstreamError ? e.status : 0)
  }
}

export async function fetchRates(stay: Stay): Promise<HotelRate[]> {
  const body = {
    cityName: stay.city,
    countryCode: stay.country,
    checkin: stay.checkin,
    checkout: stay.checkout,
    occupancies: occupancies(stay),
    currency: config.hotels.currency,
    guestNationality: config.hotels.nationality,
    limit: 40,
    timeout: 8,
    maxRatesPerHotel: 1,
    includeHotelData: true,
    ...(config.hotels.margin !== null ? { margin: config.hotels.margin } : {}),
  }
  return mapRates(await call('/hotels/rates', { method: 'POST', body: JSON.stringify(body) }, 12000), stay, config.hotels.whitelabel)
}

export async function fetchHotel(id: string): Promise<HotelDetail | null> {
  return mapHotel(await call(`/data/hotel?hotelId=${encodeURIComponent(id)}`, {}, 10000))
}
