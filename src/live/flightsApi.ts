/**
 * The live Flights page's API contract, shared by the server (server/src/flights/) and the site
 * (src/live/flights.ts, the Flights page). Types only: no runtime code, so the server may import
 * it (the Dockerfile copies this file into the API image).
 *
 * Everything here is real data from a named source, with its age. Nothing is invented: when a
 * source has nothing (or is not configured), the field is empty or `null` and the page leaves
 * that part out. Fares appear only from a configured fare provider, never as placeholders.
 *
 *   GET /api/v1/flights/airport/:icao        e.g. HRYR (Kigali). The board for one airport.
 *   GET /api/v1/flights/airports             The airports the site knows (the commercial airports of
 *                                            the edition countries, plus regional hubs), for the picker.
 *   GET /api/v1/flights/fares?from=KGL       Cheapest known fares from an airport (IATA), when a
 *                                            fare provider is configured; otherwise { configured: false }.
 * Pushes { t: 'flights', icao } on the site socket when an airport's board changes.
 */

export type Credit = { name: string; url: string }

export type Airport = {
  icao: string
  iata: string | null
  name: string
  city: string
  /** ISO 3166-1 alpha-2 */
  country: string
  lat: number
  lon: number
  /** IANA time zone, for showing local times */
  tz: string
}

export type FlightMovement = {
  /** Callsign as broadcast, e.g. "RWD464" */
  callsign: string
  /** Airline when the callsign prefix is known (ICAO airline code → name), else null */
  airline: { icao: string; name: string } | null
  /** The other end of the flight, when known */
  other: Pick<Airport, 'icao' | 'iata' | 'city' | 'country'> | null
  /** Seen leaving / arriving (ISO). Observed times from tracking, not timetable times. */
  at: string
  /** Aircraft ICAO24 hex, for linking to a tracker */
  icao24: string
}

export type Aircraft = {
  icao24: string
  callsign: string | null
  airline: { icao: string; name: string } | null
  originCountry: string
  lat: number
  lon: number
  /** metres */
  altitude: number | null
  /** m/s */
  speed: number | null
  /** degrees, 0 = north */
  heading: number | null
  onGround: boolean
  /** Last position report (ISO) */
  seenAt: string
}

export type AirportBoard = {
  airport: Airport
  /** Departures observed in the last ~12 hours, newest first */
  departures: FlightMovement[]
  /** Arrivals observed in the last ~12 hours, newest first */
  arrivals: FlightMovement[]
  /** Aircraft within ~150 km now */
  overhead: Aircraft[]
  /** Airlines seen at this airport in the last week, most movements first */
  airlines: { icao: string; name: string; movements: number }[]
  /** Destinations reached from here in the last week, most flights first */
  routes: { other: Pick<Airport, 'icao' | 'iata' | 'city' | 'country'>; flights: number; airlines: string[] }[]
  fetchedAt: string | null
  stale: boolean
  credit: Credit
  /**
   * Set only when tracking data has shown nothing here for a long time (receivers do not reach
   * every airport): no aircraft nearby and no movement since `since` (null: never, since we began
   * looking at `watchedSince`). `nearest` is the closest listed airport that does have data now,
   * when there is one within reach. Absent or null otherwise.
   */
  quiet?: { since: string | null; watchedSince: string; nearest: (Airport & { km: number }) | null } | null
}

export type Fare = {
  to: Pick<Airport, 'iata' | 'city' | 'country'>
  /** Lowest price found, in `currency` */
  price: number
  currency: string
  departDate: string | null
  returnDate: string | null
  airline: string | null
  stops: number | null
  /** Where the reader books it: the provider's or airline's own page */
  url: string
  /** When the provider found this price (ISO) */
  foundAt: string
}

export type FaresAnswer = { configured: boolean; from: string; fares: Fare[]; credit: Credit | null; fetchedAt: string | null }
