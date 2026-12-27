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
 *   GET /api/v1/hotels/hotel/:id?k=…                one hotel's description, pictures and facilities (`k`: the
 *                                                   key its search result carried)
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

export type HotelDetail = {
  id: string
  name: string
  /** Plain text paragraphs */
  description: string[]
  images: { url: string; caption: string | null }[]
  facilities: string[]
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
