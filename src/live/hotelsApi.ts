/**
 * The hotel search's API contract, shared by the server (server/src/hotels/) and the site
 * (src/live/hotels.ts). Types only: no runtime code, so the server may import it (the Dockerfile
 * copies this file into the API image).
 *
 * Commercial content: rates come from a hotel rates provider (Nuitée's LiteAPI) and a booking made
 * through them earns the site a commission, so the site labels it. With no provider key the
 * answer is { configured: false } and the site shows no hotel search at all.
 *
 *   GET /api/v1/hotels/status                       is there a provider, can a reader book, in what currency
 *   GET /api/v1/hotels/search?place=rw-kigali&checkin=2027-01-26&checkout=2027-01-28&adults=2&rooms=1&children=8,6
 *                                                   hotels with a price for those dates. `place` is one of
 *                                                   the towns the site lists (src/data/towns.ts)
 *   GET /api/v1/hotels/hotel/:id?k=…                one hotel's description, pictures, rooms, facilities and
 *                                                   policies (`k`: the key its search result carried)
 *   GET /api/v1/hotels/hotel/:id/rates?k=…&place=…&checkin=…&checkout=…&adults=…&rooms=…&children=…
 *                                                   every room and rate that hotel offers for the stay (the
 *                                                   same `k`; the stay as for a search)
 */
export type HotelsCredit = { name: string; url: string }

export type HotelsStatus = {
  configured: boolean
  /** Whether results carry a link to the provider's hosted booking pages */
  booking: boolean
  currency: string
  credit: HotelsCredit | null
}

export type HotelRate = {
  id: string
  name: string
  /** The hotel's main picture, as a link to the provider's file */
  photo: string | null
  address: string | null
  city: string | null
  /** 1 to 5, or null when the provider has none */
  stars: number | null
  /** Guests' rating out of 10, and how many reviews it is from */
  rating: number | null
  reviews: number | null
  /** The lowest total found for the whole stay and every room, taxes the provider collects included */
  price: number
  currency: string
  /** Taxes and fees paid at the hotel, not in `price` (as the provider describes them) */
  payAtHotel: { description: string; amount: number; currency: string }[]
  /** "Room only", "Breakfast included"… as the provider names the board */
  board: string | null
  /** The room that price is for */
  room: string | null
  /** True: free cancellation applies (until `freeUntil` when the provider says). False: non-refundable. Null: not said. */
  refundable: boolean | null
  freeUntil: string | null
  /** The provider's hosted booking page for this hotel and these dates; null when none is set up */
  bookUrl: string | null
  /** Where it is, in degrees, when the provider gives a position */
  location?: { lat: number; lon: number }
  /** Opens this hotel's details (GET /hotels/hotel/:id?k=): only hotels a search returned can be opened */
  detailKey?: string
}

export type HotelSearchAnswer = {
  configured: boolean
  /** What was searched, as understood */
  query: { place: string; city: string; country: string; checkin: string; checkout: string; nights: number; adults: number; children: number[]; rooms: number } | null
  hotels: HotelRate[]
  fetchedAt: string | null
  credit: HotelsCredit | null
  /** Set when the search could not be made: a sentence fit to show a reader */
  problem?: string
}

/** One step of a cancellation policy: cancelling from `from` (an instant; the provider gives it in GMT) costs `amount`. */
export type CancelStep = { from: string; amount: number; currency: string }

/** One bookable offer at a hotel for a stay: a room (or the rooms asked for), a board and its conditions, with the total. */
export type HotelOffer = {
  /** Stable within one answer; not the provider's own id */
  key: string
  /** The room as the supplier names it (what the hotel is sent). One name per room asked for, repeats folded. */
  room: string
  /** The hotel-content room this offer is for (HotelDetail.rooms[].id), when the provider maps it */
  roomId: number | null
  board: string | null
  /** RO, BB, HB, FB, AI… as the provider codes the board; null when it gives none */
  boardCode: string | null
  refundable: boolean | null
  /** The instant free cancellation ends, when the offer is refundable and the provider says */
  freeUntil: string | null
  /** The cancellation charges, in order of time */
  cancellation: CancelStep[]
  /** Total for the whole stay and every room, taxes the provider collects included; never below the provider's public price */
  price: number
  currency: string
  /** Taxes and fees already in `price`, as the provider itemises them */
  included: { description: string; amount: number; currency: string }[]
  /** Taxes and fees paid at the hotel, not in `price` */
  payAtHotel: { description: string; amount: number; currency: string }[]
  /** The provider's hosted checkout for exactly this offer; null when no booking pages are set up */
  bookUrl: string | null
}

export type HotelOffersAnswer = {
  configured: boolean
  hotelId: string
  query: HotelSearchAnswer['query']
  offers: HotelOffer[]
  /** The provider's hosted page for the hotel and the stay (every room, live), when booking pages are set up */
  hotelUrl: string | null
  fetchedAt: string | null
  credit: HotelsCredit | null
  problem?: string
}

/** A kind of room at the hotel, as the provider's hotel content describes it. */
export type HotelRoom = {
  id: number
  name: string
  description: string | null
  /** "28 m²" */
  size: string | null
  /** How many people it sleeps */
  sleeps: number | null
  /** "1 king bed", "2 single beds" */
  beds: string[]
  amenities: string[]
  photos: string[]
}

export type HotelDetail = {
  id: string
  name: string
  /** Plain text paragraphs */
  description: string[]
  /** `large`: the same picture at a higher resolution, when the provider has one */
  images: { url: string; caption: string | null; large?: string | null }[]
  facilities: string[]
  /** "Hotel", "Guest house"… as the provider classes it */
  kind?: string | null
  /** Where it is, in degrees; null when the provider gives no position */
  location?: { lat: number; lon: number } | null
  /** Latest check-in time, when given */
  checkinUntil?: string | null
  /** What the hotel asks guests to know before booking: plain lines */
  important?: string[]
  /** Check-in instructions, plain lines */
  instructions?: string[]
  /** The hotel's policies, each under its own name */
  policies?: { name: string; text: string }[]
  rooms?: HotelRoom[]
  address: string | null
  city: string | null
  country: string | null
  stars: number | null
  rating: number | null
  reviews: number | null
  checkin: string | null
  checkout: string | null
  credit: HotelsCredit
}
