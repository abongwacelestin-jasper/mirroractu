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
 *   GET  https://api.liteapi.travel/v3.0/data/hotel?hotelId=   one hotel's description, pictures, facilities,
 *        rooms[] { id, roomName, description, roomSizeSquare, roomSizeUnit, maxOccupancy, bedTypes[], roomAmenities[],
 *        photos[] }, policies[] { name, description }, location { latitude, longitude }, hotelImportantInformation,
 *        checkinCheckoutTimes { checkout, checkin_start, checkin_end, instructions[] }
 *   POST /hotels/rates with hotelIds: [id], roomMapping: true   every room and rate of one hotel: the same answer
 *        shape, each rate with boardType, retailRate.taxesAndFees (null: all included), cancellationPolicies
 *        .cancelPolicyInfos[{ cancelTime, amount, currency }] (always GMT), and mappedRoomId (→ rooms[].id) where
 *        the hotel is mapped. `rateType: "package"` offers are "not for unrestricted public display": left out.
 *
 * Their hosted pages (docs: "Deeplinking to whitelabel", read 27 December 2026):
 *   https://<whitelabel>/hotels/<hotelId>?checkin=&checkout=&occupancies=<base64 JSON array>   a hotel and a stay
 *   https://<whitelabel>/booking?offerId=<offerId>     checkout for one offer ("you do not need to send any room
 *        or date parameters"; their pages prebook it, which confirms the price before anything is paid)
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
import type { CancelStep, HotelDetail, HotelOffer, HotelRate, HotelRoom } from '../../../src/live/hotelsApi'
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

/** The provider's hosted checkout for one offer. Null with no whitelabel set, or an offer id that is not one. Pure. */
export function offerUrl(domain: string, offerId: unknown, currency: string): string | null {
  const id = str(offerId)
  if (!domain || !id || id.length > 4000 || /\s/.test(id)) return null
  const u = new URL(`https://${domain}/booking`)
  u.searchParams.set('offerId', id)
  u.searchParams.set('currency', currency)
  return u.toString()
}

/**
 * A rate's cancellation policy, read once for the search and for a hotel's own rates. Each
 * cancelPolicyInfos entry says what cancelling costs from its time on (their times are GMT); an
 * entry that costs nothing is the free period itself. Free cancellation ends at the first entry
 * that costs something. Pure (see check.ts).
 */
export function cancellationOf(policies: unknown, fallbackCurrency: string): { refundable: boolean | null; freeUntil: string | null; steps: CancelStep[] } {
  const p = policies as { refundableTag?: unknown; cancelPolicyInfos?: unknown } | null | undefined
  const tag = str(p?.refundableTag)
  const refundable = tag === 'RFN' ? true : tag === 'NRFN' ? false : null
  const steps: CancelStep[] = []
  for (const i of Array.isArray(p?.cancelPolicyInfos) ? (p!.cancelPolicyInfos as Record<string, unknown>[]) : []) {
    const from = gmt(str(i?.cancelTime))
    const amount = num(i?.amount)
    if (from && amount !== null && amount > 0) steps.push({ from, amount: Math.round(amount * 100) / 100, currency: str(i?.currency)?.toUpperCase() ?? fallbackCurrency })
  }
  steps.sort((a, b) => a.from.localeCompare(b.from))
  // Refundable, and a time given with no amount at all: that time is the end of the free period, as the provider gives it.
  const lone = (Array.isArray(p?.cancelPolicyInfos) ? (p!.cancelPolicyInfos as Record<string, unknown>[]) : []).find((i) => num(i?.amount) === null)
  return { refundable, freeUntil: refundable ? (steps[0]?.from ?? gmt(str(lone?.cancelTime))) : null, steps: steps.slice(0, 6) }
}

/** The taxes and fees of a set of rates, in two piles: already in the total, and paid at the hotel. Pure. */
function taxesOf(rates: Record<string, any>[], currency: string) {
  const included: HotelOffer['included'] = []
  const payAtHotel: HotelOffer['payAtHotel'] = []
  for (const r of rates)
    for (const t of Array.isArray(r?.retailRate?.taxesAndFees) ? (r.retailRate.taxesAndFees as Record<string, unknown>[]) : []) {
      const amount = num(t?.amount)
      if (amount === null || amount <= 0) continue
      const line = { description: (str(t.description) ?? 'Taxes and fees').slice(0, 80), amount: Math.round(amount * 100) / 100, currency: str(t.currency)?.toUpperCase() ?? currency }
      // Only an explicit `false` is paid at the hotel; anything else is in the total.
      const pile = t?.included === false ? payAtHotel : included
      const same = pile.find((x) => x.description === line.description && x.currency === line.currency)
      if (same) same.amount = Math.round((same.amount + line.amount) * 100) / 100
      else pile.push(line)
    }
  return { included: included.slice(0, 8), payAtHotel: payAtHotel.slice(0, 8) }
}

/**
 * LiteAPI's rates answer for one hotel as that hotel's offers: every room and rate, cheapest
 * first, each priced at its retail total or the suggested selling price, whichever is higher.
 * Offers the provider marks as package rates are left out (not for public display on their own),
 * as is any with no usable price; an offer that repeats another's room, board, conditions and
 * price is shown once. Pure (see check.ts).
 */
export function mapOffers(body: unknown, hotelId: string, domain: string): HotelOffer[] {
  const b = body as { data?: unknown }
  const d = (Array.isArray(b?.data) ? (b.data as { hotelId?: unknown; roomTypes?: unknown }[]) : []).find((x) => str(x?.hotelId) === hotelId)
  if (!d || !Array.isArray(d.roomTypes)) return []
  const out: HotelOffer[] = []
  const seen = new Set<string>()
  for (const offer of d.roomTypes as Record<string, unknown>[]) {
    const retail = first(offer?.offerRetailRate)
    if (!retail || str(offer.rateType)?.toLowerCase() === 'package') continue
    const floor = first(offer.suggestedSellingPrice)
    const price = Math.round((floor && floor.currency === retail.currency ? Math.max(retail.amount, floor.amount) : retail.amount) * 100) / 100
    const rates = Array.isArray(offer.rates) ? (offer.rates as Record<string, any>[]) : []
    const names = rates.map((r) => str(r?.name)).filter((n): n is string => !!n)
    if (!names.length) continue
    // Two rooms of the same kind are "2 × Standard Room"; different kinds are each named.
    const kinds = [...new Set(names)]
    const room = kinds.map((k) => (names.filter((n) => n === k).length > 1 ? `${names.filter((n) => n === k).length} × ${k}` : k)).join(' + ').slice(0, 200)
    // Every room of the offer must be refundable for the offer to be; the earliest deadline is the one that counts.
    const policies = rates.map((r) => cancellationOf(r?.cancellationPolicies, retail.currency))
    const refundable = policies.every((p) => p.refundable === true) ? true : policies.some((p) => p.refundable === false) ? false : null
    const freeUntil = refundable ? (policies.map((p) => p.freeUntil).filter((t): t is string => !!t).sort()[0] ?? null) : null
    // One room: its own charges. Several: charges falling at the same time are one charge.
    const merged = new Map<string, CancelStep>()
    for (const s of policies.flatMap((p) => p.steps)) {
      const k = `${s.from}|${s.currency}`
      merged.set(k, { ...s, amount: Math.round(((merged.get(k)?.amount ?? 0) + s.amount) * 100) / 100 })
    }
    const mapped = rates.map((r) => num(r?.mappedRoomId)).filter((n): n is number => n !== null && Number.isInteger(n) && n > 0)
    const item: HotelOffer = {
      key: `o${out.length + 1}`,
      room,
      roomId: kinds.length === 1 && mapped.length ? mapped[0] : null,
      board: str(rates[0]?.boardName)?.slice(0, 80) ?? null,
      boardCode: /^[A-Z]{2,3}$/.test(str(rates[0]?.boardType) ?? '') ? str(rates[0]?.boardType) : null,
      refundable,
      freeUntil,
      cancellation: [...merged.values()].sort((a, b) => a.from.localeCompare(b.from)).slice(0, 6),
      price,
      currency: retail.currency,
      ...taxesOf(rates, retail.currency),
      bookUrl: offerUrl(domain, offer.offerId, retail.currency),
    }
    const same = JSON.stringify([item.room, item.board, item.refundable, item.freeUntil, item.price, item.currency])
    if (seen.has(same)) continue
    seen.add(same)
    out.push(item)
  }
  return out.sort((a, b) => a.price - b.price).slice(0, 40).map((o, i) => ({ ...o, key: `o${i + 1}` }))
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
    const policies = rates.map((r) => cancellationOf(r?.cancellationPolicies, best!.currency))
    const refundable = policies.length && policies.every((p) => p.refundable === true) ? true : policies.some((p) => p.refundable === false) ? false : null
    const position = { lat: num(h.latitude), lon: num(h.longitude) }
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
      // The earliest moment any of its rooms stops being free to cancel.
      freeUntil: refundable ? (policies.map((p) => p.freeUntil).filter((t): t is string => !!t).sort()[0] ?? null) : null,
      bookUrl: bookingUrl(domain, id, stay, best.currency),
      ...(position.lat !== null && position.lon !== null && Math.abs(position.lat) <= 90 && Math.abs(position.lon) <= 180 && (position.lat !== 0 || position.lon !== 0) ? { location: { lat: position.lat, lon: position.lon } } : {}),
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

const lines = (text: unknown, max: number) =>
  plain(str(text) ?? '')
    .split(/\n+/)
    // Markup taken out leaves a space before the full stop that followed it.
    .map((p) => p.replace(/\s+/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim())
    .filter((p) => p.length > 1)
    .slice(0, max)
    .map((p) => p.slice(0, 1200))

/** One of the hotel's kinds of room, from its content. Null with no id or name. */
function mapRoom(r: Record<string, any>): HotelRoom | null {
  const id = num(r?.id)
  const name = str(r?.roomName)
  if (id === null || !Number.isInteger(id) || id <= 0 || !name) return null
  const size = num(r.roomSizeSquare)
  const unit = str(r.roomSizeUnit)?.toLowerCase()
  const sleeps = num(r.maxOccupancy)
  const beds = (Array.isArray(r.bedTypes) ? (r.bedTypes as Record<string, unknown>[]) : [])
    .map((b) => {
      const type = str(b?.bedType)
      const n = num(b?.quantity)
      return type ? `${n !== null && n >= 1 ? Math.round(n) : 1} × ${type}`.slice(0, 80) : null
    })
    .filter((b): b is string => !!b)
  return {
    id,
    name: name.slice(0, 160),
    description: lines(r.description, 3).join(' ').slice(0, 900) || null,
    size: size !== null && size > 0 && size < 2000 ? `${Math.round(size)} ${unit === 'm2' || unit === 'sqm' || !unit ? 'm²' : unit === 'sqft' || unit === 'ft2' ? 'sq ft' : unit.slice(0, 8)}` : null,
    sleeps: sleeps !== null && sleeps >= 1 && sleeps <= 30 ? Math.round(sleeps) : null,
    beds: [...new Set(beds)].slice(0, 4),
    amenities: [...new Set((Array.isArray(r.roomAmenities) ? (r.roomAmenities as Record<string, unknown>[]) : []).slice().sort((a, b) => (num(a?.sort) ?? 999) - (num(b?.sort) ?? 999)).map((a) => str(a?.name)?.slice(0, 60)).filter((a): a is string => !!a))].slice(0, 14),
    photos: [...new Set((Array.isArray(r.photos) ? (r.photos as Record<string, unknown>[]) : []).slice().sort((a, b) => Number(b?.mainPhoto === true) - Number(a?.mainPhoto === true)).map((p) => web(p?.url) ?? web(p?.hd_url)).filter((u): u is string => !!u))].slice(0, 4),
  }
}

/** LiteAPI's hotel details as the site shows them. Pure (see check.ts). Null with no name. */
export function mapHotel(body: unknown): HotelDetail | null {
  const d = (body as { data?: Record<string, any> })?.data
  const id = str(d?.id)
  const name = str(d?.name)
  if (!d || !id || !name) return null
  const images = (Array.isArray(d.hotelImages) ? (d.hotelImages as Record<string, unknown>[]) : [])
    .slice()
    .sort((a, b) => Number(b?.defaultImage === true) - Number(a?.defaultImage === true) || (num(a?.order) ?? 99) - (num(b?.order) ?? 99))
    .map((i) => ({ url: web(i?.url) ?? web(i?.urlHd), caption: str(i?.caption)?.slice(0, 120) ?? null, large: web(i?.urlHd) }))
    .filter((i): i is { url: string; caption: string | null; large: string | null } => !!i.url)
    .slice(0, 24)
  const facilities = [...new Set((Array.isArray(d.hotelFacilities) ? d.hotelFacilities : Array.isArray(d.facilities) ? d.facilities.map((f: any) => f?.name) : []).map(str).filter((f: string | null): f is string => !!f).map((f: string) => f.slice(0, 80)))].slice(0, 80) as string[]
  const lat = num(d.location?.latitude)
  const lon = num(d.location?.longitude)
  const times = d.checkinCheckoutTimes
  const policies = (Array.isArray(d.policies) ? (d.policies as Record<string, unknown>[]) : [])
    .map((p) => ({ name: (str(p?.name) ?? '').slice(0, 80), text: lines(p?.description, 6).join(' ').slice(0, 1500) }))
    .filter((p) => p.name && p.text)
    .slice(0, 10)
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
    // Their schema says checkin_start; an older guide of theirs shows checkinStart and checkin. Each is read.
    checkin: str(times?.checkin_start) ?? str(times?.checkinStart) ?? str(times?.checkin),
    checkout: str(times?.checkout),
    checkinUntil: str(times?.checkin_end),
    kind: str(d.hotelType)?.slice(0, 60) ?? null,
    location: lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0) ? { lat, lon } : null,
    important: lines(d.hotelImportantInformation, 12),
    instructions: [...new Set([...(Array.isArray(times?.instructions) ? (times.instructions as Record<string, unknown>[]).map((i) => lines(i?.instruction, 2).join(' ')) : []), ...lines(times?.special_instructions, 3)].filter(Boolean))].slice(0, 8),
    policies,
    rooms: (Array.isArray(d.rooms) ? (d.rooms as Record<string, any>[]) : []).map(mapRoom).filter((r): r is HotelRoom => !!r).slice(0, 40),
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

/** Every room and rate one hotel offers for a stay. One rates request (a search, in the provider's count). */
export async function fetchOffers(id: string, stay: Stay): Promise<HotelOffer[]> {
  const body = {
    hotelIds: [id],
    checkin: stay.checkin,
    checkout: stay.checkout,
    occupancies: occupancies(stay),
    currency: config.hotels.currency,
    guestNationality: config.hotels.nationality,
    timeout: 8,
    // Their guide for one hotel: room mapping on, so each rate names the room it is for.
    roomMapping: true,
    maxRatesPerHotel: 60,
    ...(config.hotels.margin !== null ? { margin: config.hotels.margin } : {}),
  }
  return mapOffers(await call('/hotels/rates', { method: 'POST', body: JSON.stringify(body) }, 12000), id, config.hotels.whitelabel)
}

export async function fetchHotel(id: string): Promise<HotelDetail | null> {
  return mapHotel(await call(`/data/hotel?hotelId=${encodeURIComponent(id)}`, {}, 10000))
}
