/**
 * Hotel search over HTTP (contract: src/live/hotelsApi.ts; the provider: liteapi.ts).
 *
 *   GET /api/v1/hotels/status          { configured, booking, currency, credit }
 *   GET /api/v1/hotels/search?city=&country=&checkin=&checkout=&adults=&rooms=&children=8,6
 *   GET /api/v1/hotels/hotel/:id       one hotel's details, when a reader opens it
 *
 * Off without LITEAPI_KEY: status says so and the site shows no hotel search. A search is kept
 * five minutes (rates are meant to be live); a hotel's details a day. Readers together can cause
 * at most SEARCHES_A_MINUTE searches at the provider; past that the answer says to try again
 * shortly, and nothing is invented in the meantime.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import type { HotelDetail, HotelSearchAnswer, HotelsStatus } from '../../../src/live/hotelsApi'
import { cached } from '../cache'
import { config } from '../config'
import { log } from '../log'
import { CREDIT, ProviderError, Stay, fetchHotel, fetchRates } from './liteapi'

export const hotelsOn = () => !!config.hotels.key
const SEARCHES_A_MINUTE = 20
const MAX_NIGHTS = 28
const MAX_AHEAD_DAYS = 365

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const ask = z.object({
  city: z.string().trim().min(2).max(60).regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u),
  country: z.string().trim().regex(/^[A-Za-z]{2}$/),
  checkin: day,
  checkout: day,
  adults: z.coerce.number().int().min(1).max(8).default(2),
  rooms: z.coerce.number().int().min(1).max(4).default(1),
  children: z.string().regex(/^(\d{1,2})(,\d{1,2}){0,3}$/).optional().or(z.literal('')),
})

const utc = (d: string) => Date.parse(`${d}T00:00:00Z`)

/** A reader's question as a stay, or the reason it cannot be one. Pure (see check.ts). */
export function stayOf(input: unknown, now = Date.now()): { stay: Stay; nights: number } | { problem: string } {
  const p = ask.safeParse(input ?? {})
  if (!p.success) return { problem: 'Choose a destination, your dates and how many guests.' }
  const { city, checkin, checkout, adults, rooms } = p.data
  const [a, b] = [utc(checkin), utc(checkout)]
  if (Number.isNaN(a) || Number.isNaN(b) || new Date(a).toISOString().slice(0, 10) !== checkin || new Date(b).toISOString().slice(0, 10) !== checkout) return { problem: 'One of those dates does not exist.' }
  const nights = Math.round((b - a) / 86400000)
  // Yesterday is allowed: it is still today somewhere west of here.
  if (a < now - 36 * 3600000) return { problem: 'The check-in date has passed.' }
  if (nights < 1) return { problem: 'Check-out must be after check-in.' }
  if (nights > MAX_NIGHTS) return { problem: `Stays of up to ${MAX_NIGHTS} nights can be searched.` }
  if (a > now + MAX_AHEAD_DAYS * 86400000) return { problem: 'Hotels can be searched up to a year ahead.' }
  const children = (p.data.children || '').split(',').filter(Boolean).map(Number)
  if (children.some((age) => age > 17)) return { problem: 'Children are guests of 17 or under.' }
  return { stay: { city: city.replace(/\s+/g, ' '), country: p.data.country.toUpperCase(), checkin, checkout, adults, children, rooms: Math.min(rooms, adults) }, nights }
}

const recent: number[] = []
function mayAsk() {
  const since = Date.now() - 60000
  while (recent.length && recent[0] < since) recent.shift()
  if (recent.length >= SEARCHES_A_MINUTE) return false
  recent.push(Date.now())
  return true
}

class Busy extends Error {}

export async function hotelsRoutes(app: FastifyInstance) {
  app.get('/hotels/status', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=300')
    return { configured: hotelsOn(), booking: hotelsOn() && !!config.hotels.whitelabel, currency: config.hotels.currency, credit: hotelsOn() ? { ...CREDIT } : null } satisfies HotelsStatus
  })

  app.get('/hotels/search', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, reply): Promise<HotelSearchAnswer> => {
    const none = { configured: hotelsOn(), query: null, hotels: [], fetchedAt: null, credit: hotelsOn() ? { ...CREDIT } : null }
    if (!hotelsOn()) return none
    const read = stayOf(req.query)
    if ('problem' in read) return reply.code(400).send({ ...none, problem: read.problem })
    const { stay, nights } = read
    const query = { ...stay, nights }
    try {
      const found = await cached('hotels', `search:${JSON.stringify(stay)}:${config.hotels.currency}`, 300, async () => {
        if (!mayAsk()) throw new Busy()
        return { hotels: await fetchRates(stay), fetchedAt: new Date().toISOString() }
      })
      reply.header('Cache-Control', 'public, max-age=120')
      return { configured: true, query, hotels: found.hotels, fetchedAt: found.fetchedAt, credit: { ...CREDIT } }
    } catch (e: any) {
      if (!(e instanceof Busy)) log.warn(`Hotels: search for ${stay.city}, ${stay.country} failed: ${String(e?.message ?? e).slice(0, 240)}`)
      // The provider's own "nothing matches that place" is an answer, not a failure.
      if (e instanceof ProviderError && e.status === 400) return { configured: true, query, hotels: [], fetchedAt: new Date().toISOString(), credit: { ...CREDIT } }
      return reply.code(503).send({ ...none, query, problem: e instanceof Busy ? 'Many people are searching at the moment. Try again in a minute.' : 'Hotel prices could not be fetched just now. Try again in a moment.' })
    }
  })

  app.get('/hotels/hotel/:id', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const id = String((req.params as { id?: unknown })?.id ?? '')
    if (!hotelsOn() || !/^[A-Za-z0-9_-]{2,40}$/.test(id)) return reply.code(404).send({ error: 'Not found.' })
    try {
      const hotel = await cached<HotelDetail | null>('hotels', `hotel:${id}`, 86400, () => fetchHotel(id))
      if (!hotel) return reply.code(404).send({ error: 'Not found.' })
      reply.header('Cache-Control', 'public, max-age=3600')
      return hotel
    } catch (e: any) {
      log.warn(`Hotels: details for ${id} failed: ${String(e?.message ?? e).slice(0, 240)}`)
      return reply.code(503).send({ error: 'This hotel’s details could not be fetched just now.' })
    }
  })
}
