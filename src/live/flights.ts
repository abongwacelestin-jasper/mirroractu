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

import type { Airport, AirportBoard, FaresAnswer } from './flightsApi'
import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { distanceKm } from '@/lib/place'

export type { Aircraft, Airport, AirportBoard, Fare, FaresAnswer, FlightMovement } from './flightsApi'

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
function loadBoard(icao: string) {
  if (inflight.has(icao)) return
  const prev = boards.get(icao)?.board ?? null
  if (!apiOnline) return setBoard(icao, prev ? { status: 'ready', board: prev } : { status: 'unavailable', board: null })
  inflight.add(icao)
  api<AirportBoard>(`/flights/airport/${encodeURIComponent(icao)}`)
    .then((b) => setBoard(icao, b?.airport ? { status: 'ready', board: b } : { status: 'unavailable', board: prev }))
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
