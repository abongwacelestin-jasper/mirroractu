/**
 * Live flights (the API's contract is src/live/flightsApi.ts): the airports the site knows, one
 * airport's board as the API last observed it, and fares when a fare provider is configured.
 * Readers never call a tracking or fare service themselves: the API serves only what it stored.
 *
 * A board is loaded once per airport and shared by every part of the page, loaded again when the
 * API says that airport changed ({ t: 'flights', icao } on the site socket), and every two minutes
 * as a fallback. A failed refresh keeps what is already shown: its age says how old it is.
 *
 * Nothing here is ever a sample. With no API, or nothing observed, the state says so and the page
 * leaves those parts out.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'

import type { Airport, AirportBoard, FaresAnswer, FlightDetail, FlightHit, FlightSearchAnswer } from './flightsApi'
import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { distanceKm } from '@/lib/place'

export type { Aircraft, Airport, AirportBoard, Fare, FaresAnswer, FlightDetail, FlightHit, FlightLive, FlightMovement, FlightPlace, FlightSighting, ScheduledAt, ScheduledFlight, Timetable } from './flightsApi'

/** loading: not known yet. ready: an answer (possibly with empty lists). unavailable: the API could not be reached. */
export type BoardState = { status: 'loading' | 'ready' | 'unavailable'; board: AirportBoard | null }

/* ---------- Airports ---------- */

let airports: Airport[] | null = null
let airportsAsked: Promise<void> | null = null
const airportWatchers = new Set<() => void>()

function loadAirports() {
  if (airportsAsked || !apiOnline) return
  airportsAsked = api<{ airports: Airport[] } | Airport[]>('/flights/airports')
    .then((a) => {
      airports = (Array.isArray(a) ? a : a?.airports ?? []).filter((x) => x?.icao)
    })
    .catch(() => {
      airports = []
      // Ask again next time a page wants them.
      airportsAsked = null
    })
    .finally(() => airportWatchers.forEach((w) => w()))
}

/** The airports for the picker (empty while loading, or when the API has none). */
export function useAirports(): Airport[] {
  useEffect(loadAirports, [])
  return useSyncExternalStore(
    (fn) => {
      airportWatchers.add(fn)
      return () => void airportWatchers.delete(fn)
    },
    () => airports ?? NONE,
    () => NONE
  )
}
const NONE: Airport[] = []

/* ---------- One airport's board ---------- */

const boards = new Map<string, BoardState>()
const boardWatchers = new Set<() => void>()
const LOADING: BoardState = { status: 'loading', board: null }
const setBoard = (icao: string, next: BoardState) => {
  boards.set(icao, next)
  boardWatchers.forEach((w) => w())
}

const inflight = new Set<string>()
/** How many times each airport's still-empty first board has been asked for again. */
const early = new Map<string, number>()
function loadBoard(icao: string) {
  if (inflight.has(icao)) return
  const prev = boards.get(icao)?.board ?? null
  if (!apiOnline) return setBoard(icao, prev ? { status: 'ready', board: prev } : { status: 'unavailable', board: null })
  inflight.add(icao)
  api<AirportBoard>(`/flights/airport/${encodeURIComponent(icao)}`)
    .then((b) => {
      setBoard(icao, b?.airport ? { status: 'ready', board: b } : { status: 'unavailable', board: prev })
      // The first answer for an airport nobody has opened lately has no data yet (fetchedAt: null);
      // the real board follows within half a minute. It is usually announced on the live connection,
      // but that can be down, so ask again a few times rather than wait for the two-minute round.
      if (b?.airport && !b.fetchedAt && (early.get(icao) ?? 0) < 4) {
        early.set(icao, (early.get(icao) ?? 0) + 1)
        window.setTimeout(() => users.has(icao) && !boards.get(icao)?.board?.fetchedAt && loadBoard(icao), 9000)
      }
    })
    .catch(() => setBoard(icao, prev ? { status: 'ready', board: prev } : { status: 'unavailable', board: null }))
    .finally(() => inflight.delete(icao))
}

const users = new Map<string, number>()
let stop: (() => void) | null = null
function startShared() {
  const off = siteSocket.subscribe((m) => {
    if (m.t === 'resync') return users.forEach((_, icao) => loadBoard(icao))
    if (m.t !== 'flights') return
    const icao = String((m as { icao?: string }).icao ?? (m as { d?: { icao?: string } }).d?.icao ?? '').toUpperCase()
    if (!icao) users.forEach((_, code) => loadBoard(code))
    else if (users.has(icao)) loadBoard(icao)
  })
  const timer = window.setInterval(() => users.forEach((_, icao) => loadBoard(icao)), 120000)
  stop = () => {
    off()
    window.clearInterval(timer)
  }
}

/** One airport's live board, by its ICAO code ("HRYR" for Kigali). */
export function useAirportBoard(icao: string | null): BoardState {
  useEffect(() => {
    if (!icao) return
    const n = (users.get(icao) ?? 0) + 1
    users.set(icao, n)
    if (users.size === 1 && n === 1) startShared()
    if (n === 1) loadBoard(icao)
    return () => {
      const left = (users.get(icao) ?? 1) - 1
      if (left > 0) users.set(icao, left)
      else users.delete(icao)
      if (!users.size) {
        stop?.()
        stop = null
      }
    }
  }, [icao])
  return useSyncExternalStore(
    (fn) => {
      boardWatchers.add(fn)
      return () => void boardWatchers.delete(fn)
    },
    () => (icao ? boards.get(icao) ?? LOADING : LOADING),
    () => LOADING
  )
}

/* ---------- Fares ---------- */

const fares = new Map<string, FaresAnswer>()

/**
 * The cheapest known fares from an airport (IATA code), or null until known, when the API cannot
 * be reached, or when no fare provider is configured. Fares change slowly: asked for once per
 * airport per visit to the page, and again every half hour while it stays open.
 */
export function useFares(iata: string | null | undefined): FaresAnswer | null {
  const [answer, setAnswer] = useState<FaresAnswer | null>(() => (iata ? fares.get(iata) ?? null : null))
  useEffect(() => {
    setAnswer(iata ? fares.get(iata) ?? null : null)
    if (!iata || !apiOnline) return
    let live = true
    const ask = () =>
      api<FaresAnswer>(`/flights/fares?from=${encodeURIComponent(iata)}`)
        .then((a) => {
          if (!a) return
          fares.set(iata, a)
          if (live) setAnswer(a)
        })
        .catch(() => {})
    ask()
    const timer = window.setInterval(ask, 1800000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [iata])
  return answer?.configured && answer.fares.length ? answer : null
}

/* ---------- Finding a flight, and one flight ---------- */

export type FlightSearch = { status: 'idle' | 'searching' | 'ready' | 'unavailable'; q: string; flights: FlightHit[] }
const IDLE: FlightSearch = { status: 'idle', q: '', flights: [] }

/**
 * Flights matching what the reader typed (a callsign or flight number, an airline, a city), from
 * what the API has stored. Asked a moment after typing stops; an answer to an earlier question
 * never replaces a later one. `from`: the airport on the page, whose flights come first.
 */
export function useFlightSearch(query: string, from: string | null): FlightSearch {
  const q = query.trim()
  const [state, setState] = useState<FlightSearch>(IDLE)
  useEffect(() => {
    if (q.replace(/[^a-z0-9]/gi, '').length < 2 || !apiOnline) return setState(IDLE)
    let live = true
    setState((s) => ({ status: 'searching', q, flights: s.flights }))
    const timer = window.setTimeout(() => {
      api<FlightSearchAnswer>(`/flights/search?q=${encodeURIComponent(q)}${from ? `&from=${encodeURIComponent(from)}` : ''}`)
        .then((a) => live && setState({ status: 'ready', q, flights: Array.isArray(a?.flights) ? a.flights : [] }))
        .catch(() => live && setState({ status: 'unavailable', q, flights: [] }))
    }, 250)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [q, from])
  return q ? state : IDLE
}

/** loading: not known yet. ready: the flight. unknown: nothing is known about it. unavailable: the API could not be reached. */
export type FlightState = { status: 'loading' | 'ready' | 'unknown' | 'unavailable'; flight: FlightDetail | null }
const flights = new Map<string, FlightDetail>()

/**
 * One flight by its callsign or flight number: where it is now and when it was seen. Asked again
 * every minute while its view is open (its position moves); a failed refresh keeps what is shown,
 * with its age.
 */
export function useFlight(id: string | null): FlightState {
  const [state, setState] = useState<FlightState>(() => (id && flights.has(id) ? { status: 'ready', flight: flights.get(id)! } : { status: 'loading', flight: null }))
  useEffect(() => {
    if (!id) return
    const known = flights.get(id) ?? null
    setState(known ? { status: 'ready', flight: known } : { status: apiOnline ? 'loading' : 'unavailable', flight: null })
    if (!apiOnline) return
    let live = true
    const ask = () =>
      api<FlightDetail>(`/flights/flight/${encodeURIComponent(id)}`)
        .then((f) => {
          if (!f?.callsign) return
          flights.set(id, f)
          if (live) setState({ status: 'ready', flight: f })
        })
        .catch((e: { status?: number }) => {
          if (!live) return
          const kept = flights.get(id) ?? null
          setState(kept ? { status: 'ready', flight: kept } : { status: e?.status === 404 ? 'unknown' : 'unavailable', flight: null })
        })
    ask()
    const timer = window.setInterval(ask, 60000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [id])
  return state
}

/* ---------- Helpers ---------- */

/** "14:05" in the airport's own time zone. */
export const localTime = (iso: string, tz: string) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso))
  } catch {
    return new Date(iso).toISOString().slice(11, 16)
  }
}

/**
 * The listed airport nearest a place: one in the same country within 250 km when there is one
 * (a reader in a border town still gets their own country's airport), otherwise the nearest of all.
 */
export function nearestAirport(airports: Airport[], place: { lat: number; lon: number; country: string } | null): { airport: Airport; km: number } | null {
  if (!place || !airports.length) return null
  const ranked = airports.map((airport) => ({ airport, km: Math.round(distanceKm(place, airport)) })).sort((a, b) => a.km - b.km)
  return ranked.find((r) => r.airport.country === place.country && r.km <= 250) ?? ranked[0]
}

/** "Sat 26 Dec" in the airport's own time zone. */
export const localDay = (iso: string, tz: string) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso))
  } catch {
    return new Date(iso).toISOString().slice(0, 10)
  }
}

/**
 * ICAO aircraft type designators, as trackers send them, in words. Only common airliners and
 * freighters we are sure of; any other designator is shown as it is.
 */
const TYPES: Record<string, string> = {
  A19N: 'Airbus A319neo', A20N: 'Airbus A320neo', A21N: 'Airbus A321neo', A318: 'Airbus A318', A319: 'Airbus A319', A320: 'Airbus A320', A321: 'Airbus A321',
  A332: 'Airbus A330-200', A333: 'Airbus A330-300', A338: 'Airbus A330-800', A339: 'Airbus A330-900', A343: 'Airbus A340-300', A346: 'Airbus A340-600',
  A359: 'Airbus A350-900', A35K: 'Airbus A350-1000', A388: 'Airbus A380-800', BCS1: 'Airbus A220-100', BCS3: 'Airbus A220-300',
  B37M: 'Boeing 737 MAX 7', B38M: 'Boeing 737 MAX 8', B39M: 'Boeing 737 MAX 9', B733: 'Boeing 737-300', B734: 'Boeing 737-400', B735: 'Boeing 737-500',
  B736: 'Boeing 737-600', B737: 'Boeing 737-700', B738: 'Boeing 737-800', B739: 'Boeing 737-900', B744: 'Boeing 747-400', B748: 'Boeing 747-8',
  B752: 'Boeing 757-200', B753: 'Boeing 757-300', B762: 'Boeing 767-200', B763: 'Boeing 767-300', B764: 'Boeing 767-400', B772: 'Boeing 777-200', B77L: 'Boeing 777-200LR',
  B773: 'Boeing 777-300', B77W: 'Boeing 777-300ER', B788: 'Boeing 787-8', B789: 'Boeing 787-9', B78X: 'Boeing 787-10',
  AT43: 'ATR 42-300', AT45: 'ATR 42-500', AT46: 'ATR 42-600', AT72: 'ATR 72', AT75: 'ATR 72-500', AT76: 'ATR 72-600',
  DH8A: 'Dash 8-100', DH8B: 'Dash 8-200', DH8C: 'Dash 8-300', DH8D: 'Dash 8-400',
  CRJ2: 'Bombardier CRJ200', CRJ7: 'Bombardier CRJ700', CRJ9: 'Bombardier CRJ900', CRJX: 'Bombardier CRJ1000',
  E170: 'Embraer 170', E75L: 'Embraer 175', E75S: 'Embraer 175', E190: 'Embraer 190', E195: 'Embraer 195', E290: 'Embraer E190-E2', E295: 'Embraer E195-E2', E145: 'Embraer ERJ-145',
  MD11: 'McDonnell Douglas MD-11', C208: 'Cessna 208 Caravan',
}
export const aircraftType = (code: string | null | undefined) => (code ? TYPES[code.toUpperCase()] ?? null : null)

/** Eight compass points: 0 → "north", 259 → "west". */
export const compass = (deg: number) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((deg % 360) + 360) % 360) / 45) % 8]
