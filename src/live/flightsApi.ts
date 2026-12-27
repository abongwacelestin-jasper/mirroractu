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
 *   GET /api/v1/flights/search?q=WB464       Flights seen in the last ten days, by callsign or flight
 *                                            number, airline or city (FlightSearchAnswer).
 *   GET /api/v1/flights/flight/:callsign     One flight: where it is now when a tracker can see it,
 *                                            and every time it was seen in the last ten days (FlightDetail).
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
  /** Registration ("9XR-WP") and ICAO type designator ("B738"), only when the position source sends them. */
  registration?: string | null
  type?: string | null
}

/**
 * One flight on an airport's timetable, from a schedule provider (AeroDataBox, when the API has a
 * key for it). Every field is the provider's own; null when it sent none. Live fields (`revised`,
 * `runway`, a `status` other than "Unknown", `delayMin`, gate and the like) exist only where the
 * provider follows the airport live: `live` says whether this row has that.
 */
export type ScheduledFlight = {
  /** The flight number on the ticket, "WB 464" */
  number: string
  /** The radio callsign, when the provider knows it */
  callsign: string | null
  airline: { name: string; iata: string | null; icao: string | null } | null
  /** The other end: destination of a departure, origin of an arrival */
  other: { icao: string | null; iata: string | null; city: string; country: string | null } | null
  /** Timetable time at this airport (ISO) */
  scheduled: string | null
  /** Estimated or actual time at this airport, when the provider has one (ISO) */
  revised: string | null
  /** Take-off or landing time on the runway, when known (ISO) */
  runway: string | null
  /** The provider's status word: Unknown, Expected, EnRoute, CheckIn, Boarding, GateClosed, Departed, Delayed, Approaching, Arrived, Canceled, Diverted, CanceledUncertain */
  status: string
  /** Minutes late (negative: early) by the revised time against the timetable; only with live data */
  delayMin: number | null
  terminal: string | null
  gate: string | null
  checkInDesk: string | null
  baggageBelt: string | null
  aircraft: { model: string | null; reg: string | null; modeS: string | null } | null
  /** Sold under this number by another airline than the one flying it */
  codeshare: boolean
  cargo: boolean
  live: boolean
  /** When tracking data saw this flight leave or arrive here (ISO): our own observation, never the provider's */
  observedAt?: string | null
}

export type Timetable = {
  departures: ScheduledFlight[]
  arrivals: ScheduledFlight[]
  fetchedAt: string
  stale: boolean
  /** Whether the provider follows this airport live (status, revised times); false: the timetable only */
  live: boolean
  credit: Credit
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
  /** When aircraft positions were last read, and when the departures and arrivals lists were (ISO). */
  positionsAt?: string | null
  movementsAt?: string | null
  /** Every source behind this board, when there is more than one (`credit` is the main one). */
  credits?: Credit[]
  /** The airport's timetable, when a schedule provider is configured and has one. Absent or null: none. */
  timetable?: Timetable | null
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

/* ---------- One flight ---------- */

export type FlightPlace = Pick<Airport, 'icao' | 'iata' | 'city' | 'country'>

/** One time a flight was seen leaving or arriving at an airport the site lists. */
export type FlightSighting = {
  kind: 'departure' | 'arrival'
  airport: FlightPlace & { tz: string }
  /** The other end, when the tracking data names it */
  other: FlightPlace | null
  /** Observed, not a timetable time (ISO) */
  at: string
  icao24: string
}

/** Where a flight is now, as a tracker last saw it. Every field is as broadcast; null when it was not. */
export type FlightLive = {
  icao24: string
  registration: string | null
  /** ICAO type designator as broadcast or registered, e.g. "B738" */
  type: string | null
  lat: number
  lon: number
  /** metres */
  altitude: number | null
  /** m/s over the ground */
  speed: number | null
  heading: number | null
  /** m/s, positive climbing */
  verticalRate: number | null
  onGround: boolean
  seenAt: string
  /** The nearest airport the site lists, when one is within a few hundred km */
  near: { airport: FlightPlace; km: number } | null
  credit: Credit
}

/** A timetable row with the airport it is from. */
export type ScheduledAt = ScheduledFlight & { kind: 'departure' | 'arrival'; airport: FlightPlace & { tz: string } }

export type FlightDetail = {
  callsign: string
  /** The flight number on the ticket, when a timetable names it */
  number?: string | null
  /** This flight on the timetables of listed airports (as last fetched), when a schedule provider is configured */
  scheduled?: ScheduledAt[]
  airline: { icao: string; name: string } | null
  /** Null: no tracker we may ask can see it now (on the ground with its transponder off, out of coverage, or not flying). */
  live: FlightLive | null
  /** Newest first, the last ten days */
  sightings: FlightSighting[]
  /** Where it flies, read from its sightings: only ends the data named. */
  route: { from: FlightPlace | null; to: FlightPlace | null } | null
  /**
   * What the last ten days show, per airport and direction, when it was seen on three days or
   * more: on how many days, and the middle of the times it was seen (local time, "14:20").
   */
  usual: { kind: 'departure' | 'arrival'; airport: FlightPlace; days: number; around: string }[]
  /** Aircraft that flew it (ICAO24 hex), newest first */
  aircraft: string[]
  credits: Credit[]
}

export type FlightHit = {
  /** What opens the flight: its callsign, or its flight number when only a timetable knows it */
  callsign: string
  /** The flight number on the ticket, and its timetable row, when a schedule provider is configured */
  number?: string | null
  scheduled?: ScheduledAt | null
  airline: { icao: string; name: string } | null
  /** The last time it was seen at a listed airport; null when it is only in the air near one now. */
  last: FlightSighting | null
  /** Times seen in the last ten days */
  seen: number
  /** In the air near a listed airport at the last look */
  airborne: boolean
}

export type FlightSearchAnswer = { q: string; flights: FlightHit[] }
