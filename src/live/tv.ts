/**
 * TV listings (GET /api/v1/tv?country=XX): tonight's broadcast highlights and today's streaming
 * releases for the reader's edition, as the API last fetched them from TVmaze. Readers never call
 * TVmaze. Loaded once per edition and shared by every block, again when the API says listings
 * changed (the 'tv' nudge), and every 10 minutes as a fallback.
 *
 * While the API has listings switched off (TV_LISTINGS), or has none for the edition, the state is
 * 'off' and the block hides itself. Only in demo mode is a small sample shown, marked "Sample data".
 */
import { useEffect, useSyncExternalStore } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { DEMO } from '@/lib/demo'

export type TvListing = {
  id: number
  /** Local time in the edition's country, "21:00"; null for a streaming release with no set time. */
  time: string | null
  at: string | null
  channel: string
  show: string
  /** The show's page on TVmaze. */
  showUrl: string
  episode?: string
  season?: number
  number?: number
  episodeUrl?: string
  genres: string[]
  type: string
  image?: string
}
export type TvBoard = {
  configured: boolean
  country: string
  date: string | null
  tonight: TvListing[]
  streaming: TvListing[]
  credit: { name: string; url: string; licence: string; licenceUrl: string }
  fetchedAt: string | null
  /** True only for the demo sample, which must be labelled "Sample data" wherever it shows. */
  sample?: boolean
}
/** loading: not known yet. off: not switched on, or nothing for this edition: hide. unavailable: the API could not be reached. */
export type TvState = { status: 'loading' | 'ready' | 'off' | 'unavailable'; board: TvBoard | null }

const states = new Map<string, TvState>()
const watchers = new Set<() => void>()
const LOADING: TvState = { status: 'loading', board: null }
const get = (country: string) => states.get(country) ?? LOADING
const set = (country: string, next: TvState) => {
  states.set(country, next)
  watchers.forEach((w) => w())
}
const hasListings = (b: TvBoard | null | undefined) => !!b && (b.tonight.length > 0 || b.streaming.length > 0)

const inflight = new Set<string>()
function load(country: string) {
  if (inflight.has(country)) return
  const before = get(country)
  const fallback = (): TvState => (DEMO ? { status: 'ready', board: sampleBoard(country) } : { status: 'off', board: null })
  if (!apiOnline) return set(country, DEMO ? fallback() : { status: before.board ? 'ready' : 'unavailable', board: before.board })
  inflight.add(country)
  api<TvBoard>(`/tv?country=${encodeURIComponent(country)}`)
    .then((b) => set(country, b?.configured && hasListings(b) ? { status: 'ready', board: b } : fallback()))
    // A failed refresh keeps what is already shown.
    .catch(() => set(country, before.board ? before : DEMO ? fallback() : { status: 'unavailable', board: null }))
    .finally(() => inflight.delete(country))
}

const users = new Map<string, number>()
const stops = new Map<string, () => void>()
function start(country: string) {
  load(country)
  const off = siteSocket.subscribe((m) => (m.t === 'tv' || m.t === 'resync') && load(country))
  const timer = window.setInterval(() => load(country), 600000)
  stops.set(country, () => {
    off()
    window.clearInterval(timer)
  })
}

/** Listings for one country edition ("GB"). The international edition has none. */
export function useTv(country: string): TvState {
  useEffect(() => {
    const n = (users.get(country) ?? 0) + 1
    users.set(country, n)
    if (n === 1) start(country)
    return () => {
      const left = (users.get(country) ?? 1) - 1
      users.set(country, left)
      if (left === 0) {
        stops.get(country)?.()
        stops.delete(country)
      }
    }
  }, [country])
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn)
      return () => void watchers.delete(fn)
    },
    () => get(country),
    () => get(country)
  )
}

/* ---------- Demo mode only ---------- */

/** A small invented evening, for development and demo builds. Never shown in production. */
function sampleBoard(country: string): TvBoard {
  const rows: [string, string, string, string][] = [
    ['19:30', 'Channel One', 'Sample nature series', 'Documentary'],
    ['20:00', 'Channel Two', 'Sample quiz night', 'Game Show'],
    ['21:00', 'Channel One', 'Sample drama', 'Scripted'],
    ['22:30', 'Channel Three', 'Sample late show', 'Talk Show'],
  ]
  return {
    configured: false,
    sample: true,
    country,
    date: null,
    tonight: rows.map(([time, channel, show, type], i) => ({ id: i, time, at: null, channel, show, showUrl: 'https://www.tvmaze.com', genres: [], type })),
    streaming: [],
    credit: { name: 'TVmaze', url: 'https://www.tvmaze.com', licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
    fetchedAt: null,
  }
}
