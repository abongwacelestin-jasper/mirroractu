/**
 * Hotel search over HTTP (contract: src/live/hotelsApi.ts; the provider: liteapi.ts).
 *
 *   GET /api/v1/hotels/status          { configured, booking, currency, credit }
 *   GET /api/v1/hotels/search?place=rw-kigali&checkin=&checkout=&adults=&rooms=&children=8,6
 *   GET /api/v1/hotels/hotel/:id?k=    one hotel's details, when a reader opens it
 *   GET /api/v1/hotels/hotel/:id/rates?k=&place=&checkin=&checkout=&adults=&rooms=&children=
 *                                      every room and rate of that hotel for the stay, when a reader opens it
 *
 * Off without LITEAPI_KEY: status says so and the site shows no hotel search.
 *
 * Every search costs the site a request at the provider, so what a reader can cause is bounded:
 *   - only the towns the site lists can be searched (src/data/towns.ts), by their id: no free
 *     text reaches the provider, and "Kigali" and "kigali" are one question;
 *   - the same question is asked once: answers are kept five minutes (rates are meant to be
 *     live), "nothing there" and failures included, and readers asking at the same moment share
 *     one request;
 *   - at most HOTELS_DAILY_SEARCHES searches and HOTELS_DAILY_DETAILS detail requests a day, counted
 *     in the database (leads_usage), so a restart does not start the count again; and at most
 *     SEARCHES_A_MINUTE in any minute;
 *   - a hotel's details open only with the key its search result carried (a signature made with
 *     the provider key, good for two days), so an id nobody was shown costs nothing; details are
 *     kept a day, a "no such hotel" too, a failure ten minutes;
 *   - a hotel's own rooms and rates are one more rates request at the provider, so they are asked
 *     under the same rules as a search and count as one: only with the key a search gave for that
 *     hotel, only for a stay a search could ask (stayOf), once per hotel and stay (kept five
 *     minutes, failures included), within the same daily and per-minute allowances; each address
 *     may ask twenty times in ten minutes;
 *   - each address may search ten times in ten minutes.
 * Prices are only ever the provider's: nothing a reader sends is shown back as a price, and the
 * booking links are built here from the provider's own offer ids.
 * Past any of these the answer says to try again later, and nothing is invented in the meantime.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { townById } from '../../../src/data/towns'
import type { HotelDetail, HotelOffer, HotelOffersAnswer, HotelRate, HotelSearchAnswer, HotelsStatus } from '../../../src/live/hotelsApi'
import { cached } from '../cache'
import { config } from '../config'
import { log } from '../log'
import { spend } from '../upstream'
import { CREDIT, ProviderError, Stay, bookingUrl, fetchHotel, fetchOffers, fetchRates } from './liteapi'

export const hotelsOn = () => !!config.hotels.key
const SEARCHES_A_MINUTE = 20
const MAX_NIGHTS = 28
const MAX_AHEAD_DAYS = 365

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const ask = z.object({
  place: z.string().trim().regex(/^[a-z]{2}-[a-z0-9-]{1,60}$/),
  checkin: day,
  checkout: day,
  adults: z.coerce.number().int().min(1).max(8).default(2),
  rooms: z.coerce.number().int().min(1).max(4).default(1),
  children: z.string().regex(/^(\d{1,2})(,\d{1,2}){0,3}$/).optional().or(z.literal('')),
})

const utc = (d: string) => Date.parse(`${d}T00:00:00Z`)

/** A reader's question as a stay, or the reason it cannot be one. Pure (see check.ts). */
export function stayOf(input: unknown, now = Date.now()): { stay: Stay; place: string; nights: number } | { problem: string } {
  const p = ask.safeParse(input ?? {})
  if (!p.success) return { problem: 'Choose a destination, your dates and how many guests.' }
  const town = townById(p.data.place)
  if (!town) return { problem: 'Choose a destination from the list.' }
  const { checkin, checkout, adults, rooms } = p.data
  const [a, b] = [utc(checkin), utc(checkout)]
  if (Number.isNaN(a) || Number.isNaN(b) || new Date(a).toISOString().slice(0, 10) !== checkin || new Date(b).toISOString().slice(0, 10) !== checkout) return { problem: 'One of those dates does not exist.' }
  const nights = Math.round((b - a) / 86400000)
  // Yesterday is allowed: it is still today somewhere west of here.
  if (a < now - 36 * 3600000) return { problem: 'The check-in date has passed.' }
  if (nights < 1) return { problem: 'Check-out must be after check-in.' }
  if (nights > MAX_NIGHTS) return { problem: `Stays of up to ${MAX_NIGHTS} nights can be searched.` }
  if (a > now + MAX_AHEAD_DAYS * 86400000) return { problem: 'Hotels can be searched up to a year ahead.' }
  // Sorted, so the same family in another order is the same question.
  const children = (p.data.children || '').split(',').filter(Boolean).map(Number).sort((x, y) => x - y)
  if (children.some((age) => age > 17)) return { problem: 'Children are guests of 17 or under.' }
  return { stay: { city: town.city, country: town.country, checkin, checkout, adults, children, rooms: Math.min(rooms, adults) }, place: town.id, nights }
}

/* ---------- A hotel's details open only for hotels a search returned ---------- */

const dayNumber = (now = Date.now()) => Math.floor(now / 86400000)
const sign = (id: string, on: number, secret = config.hotels.key) => createHmac('sha256', `hotel-details:${secret}`).update(`${id}:${on}`).digest('hex').slice(0, 24)
/** The key a search result carries for one hotel. Pure, given the secret (see check.ts). */
export const detailKey = (id: string, now = Date.now(), secret?: string) => sign(id, dayNumber(now), secret)
/** Is this the key a search gave for this hotel, today or yesterday? */
export function detailKeyOk(id: string, key: string, now = Date.now(), secret?: string) {
  if (!/^[a-f0-9]{24}$/.test(key)) return false
  return [0, 1].some((back) => timingSafeEqual(Buffer.from(sign(id, dayNumber(now) - back, secret)), Buffer.from(key)))
}

/* ---------- Asking the provider, within limits ---------- */

const recent: number[] = []
function minuteHasRoom() {
  const since = Date.now() - 60000
  while (recent.length && recent[0] < since) recent.shift()
  if (recent.length >= SEARCHES_A_MINUTE) return false
  recent.push(Date.now())
  return true
}

type Found = { hotels: HotelRate[]; fetchedAt: string | null; problem?: 'busy' | 'failed' }
const searching = new Map<string, Promise<Found>>()

async function search(stay: Stay): Promise<Found> {
  const key = `search:${JSON.stringify(stay)}:${config.hotels.currency}`
  // One request for one question, whoever asks and however many at once; the answer, good or bad, is kept.
  const running = searching.get(key)
  if (running) return running
  const job = cached<Found>('hotels', key, 300, async () => {
    if (!minuteHasRoom() || !(await spend('liteapi:rates', config.hotels.dailySearches))) return { hotels: [], fetchedAt: null, problem: 'busy' }
    try {
      return { hotels: await fetchRates(stay), fetchedAt: new Date().toISOString() }
    } catch (e: any) {
      log.warn(`Hotels: search for ${stay.city}, ${stay.country} failed: ${String(e?.message ?? e).slice(0, 240)}`)
      // The provider's own "nothing matches that place" is an answer, not a failure.
      if (e instanceof ProviderError && e.status === 400) return { hotels: [], fetchedAt: new Date().toISOString() }
      return { hotels: [], fetchedAt: null, problem: 'failed' }
    }
  }).finally(() => searching.delete(key))
  searching.set(key, job)
  return job
}

type Offered = { offers: HotelOffer[]; fetchedAt: string | null; problem?: 'busy' | 'failed' }
const offering = new Map<string, Promise<Offered>>()

/** One hotel's rooms and rates for a stay: one request for one question, the answer (good or bad) kept five minutes. */
async function offers(id: string, stay: Stay): Promise<Offered> {
  const key = `offers:${id}:${JSON.stringify(stay)}:${config.hotels.currency}`
  const running = offering.get(key)
  if (running) return running
  const job = cached<Offered>('hotels', key, 300, async () => {
    if (!minuteHasRoom() || !(await spend('liteapi:rates', config.hotels.dailySearches))) return { offers: [], fetchedAt: null, problem: 'busy' }
    try {
      return { offers: await fetchOffers(id, stay), fetchedAt: new Date().toISOString() }
    } catch (e: any) {
      log.warn(`Hotels: rates for ${id} failed: ${String(e?.message ?? e).slice(0, 240)}`)
      if (e instanceof ProviderError && e.status === 400) return { offers: [], fetchedAt: new Date().toISOString() }
      return { offers: [], fetchedAt: null, problem: 'failed' }
    }
  }).finally(() => offering.delete(key))
  offering.set(key, job)
  return job
}

type Details = { hotel: HotelDetail | null }
const failedUntil = new Map<string, number>()

export async function hotelsRoutes(app: FastifyInstance) {
  if (hotelsOn() && config.production && /^sand/i.test(config.hotels.key)) log.warn('Hotels: LITEAPI_KEY is a sandbox key (sand_…) on the live site. Its rates are test data: readers must not be shown them. Set a production key (prod_…).')
  if (hotelsOn() && !config.hotels.whitelabel) log.warn('Hotels: LITEAPI_WHITELABEL is not set, so hotel results carry no booking link.')

  app.get('/hotels/status', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=300')
    return { configured: hotelsOn(), booking: hotelsOn() && !!config.hotels.whitelabel, currency: config.hotels.currency, credit: hotelsOn() ? { ...CREDIT } : null } satisfies HotelsStatus
  })

  app.get('/hotels/search', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply): Promise<HotelSearchAnswer> => {
    const none = { configured: hotelsOn(), query: null, hotels: [], fetchedAt: null, credit: hotelsOn() ? { ...CREDIT } : null }
    if (!hotelsOn()) return none
    const read = stayOf(req.query)
    if ('problem' in read) return reply.code(400).send({ ...none, problem: read.problem, error: read.problem })
    const { stay, nights, place } = read
    const query = { place, ...stay, nights }
    const found = await search(stay)
    if (found.problem) {
      const problem = found.problem === 'busy' ? 'Many people are searching at the moment. Try again in a few minutes.' : 'Hotel prices could not be fetched just now. Try again in a few minutes.'
      return reply.code(503).send({ ...none, query, problem, error: problem })
    }
    reply.header('Cache-Control', 'public, max-age=120')
    return { configured: true, query, hotels: found.hotels.map((h) => ({ ...h, detailKey: detailKey(h.id) })), fetchedAt: found.fetchedAt, credit: { ...CREDIT } }
  })

  app.get('/hotels/hotel/:id/rates', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const id = String((req.params as { id?: unknown })?.id ?? '')
    const { k, ...asked } = (req.query ?? {}) as Record<string, unknown>
    // Only a hotel a search returned (its result carried this key): any other id costs nothing.
    if (!hotelsOn() || !/^[A-Za-z0-9_-]{2,40}$/.test(id) || !detailKeyOk(id, String(k ?? ''))) return reply.code(404).send({ error: 'Not found.' })
    const none = { configured: true, hotelId: id, query: null, offers: [], hotelUrl: null, fetchedAt: null, credit: { ...CREDIT } }
    const read = stayOf(asked)
    if ('problem' in read) return reply.code(400).send({ ...none, problem: read.problem, error: read.problem })
    const { stay, nights, place } = read
    const query = { place, ...stay, nights }
    const found = await offers(id, stay)
    if (found.problem) {
      const problem = found.problem === 'busy' ? 'Many people are searching at the moment. Try again in a few minutes.' : 'This hotel’s rooms and prices could not be fetched just now. Try again in a few minutes.'
      return reply.code(503).send({ ...none, query, problem, error: problem })
    }
    reply.header('Cache-Control', 'private, max-age=120')
    return { ...none, query, offers: found.offers, hotelUrl: bookingUrl(config.hotels.whitelabel, id, stay, config.hotels.currency), fetchedAt: found.fetchedAt } satisfies HotelOffersAnswer
  })

  app.get('/hotels/hotel/:id', { config: { rateLimit: { max: 40, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const id = String((req.params as { id?: unknown })?.id ?? '')
    const key = String((req.query as { k?: unknown })?.k ?? '')
    // Only a hotel a search returned (its result carried this key): any other id costs nothing.
    if (!hotelsOn() || !/^[A-Za-z0-9_-]{2,40}$/.test(id) || !detailKeyOk(id, key)) return reply.code(404).send({ error: 'Not found.' })
    // A failure is remembered ten minutes (here, not in the shared cache), then it may be asked again.
    if ((failedUntil.get(id) ?? 0) > Date.now()) return reply.code(503).send({ error: 'This hotel’s details could not be fetched just now.' })
    let found: Details
    try {
      // What the provider said is kept a day, "no such hotel" included. A failure throws, so it is not kept.
      found = await cached<Details>('hotels', `hotel:v2:${id}`, 86400, async () => {
        if (!(await spend('liteapi:hotel', config.hotels.dailyDetails))) throw new Error('the day\'s detail requests are used up')
        try {
          return { hotel: await fetchHotel(id) }
        } catch (e) {
          if (e instanceof ProviderError && (e.status === 404 || e.status === 400)) return { hotel: null }
          throw e
        }
      })
    } catch (e: any) {
      log.warn(`Hotels: details for ${id} failed: ${String(e?.message ?? e).slice(0, 240)}`)
      if (failedUntil.size > 2000) failedUntil.clear()
      failedUntil.set(id, Date.now() + 600000)
      return reply.code(503).send({ error: 'This hotel’s details could not be fetched just now.' })
    }
    if (!found.hotel) return reply.code(404).send({ error: 'Not found.' })
    reply.header('Cache-Control', 'private, max-age=3600')
    return found.hotel
  })
}
