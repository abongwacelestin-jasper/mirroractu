/**
 * Live sport (GET /api/v1/sport): league tables, fixtures and scores, as the API's engine last
 * fetched them from the data provider. Readers never cause a request to the provider: the API
 * serves only what it has stored. Loaded once and shared by every block on the page, loaded again
 * when the API says the scores changed (the 'sport' nudge), and every two minutes as a fallback.
 *
 * When no provider is connected the state is 'off' and sport blocks hide themselves. Only in demo
 * mode (development, or VITE_DEMO=true) is a small snapshot shown instead, marked "Sample data".
 */
import { useEffect, useSyncExternalStore } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { DEMO } from '@/lib/demo'

export type Standing = { pos: number; team: string; logo?: string; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number; form?: string; group?: string; pct?: number }
export type MatchStatus = 'scheduled' | 'live' | 'ht' | 'ft' | 'postponed' | 'cancelled'
export type Match = { id: string; comp: string; kickoff: string; status: MatchStatus; minute?: string; home: string; away: string; homeLogo?: string; awayLogo?: string; hs?: number; as?: number }
/** Basketball, American football and baseball tables rank by win rate; the others by points. */
export type Sport = 'football' | 'basketball' | 'american-football' | 'baseball' | 'ice-hockey' | 'rugby' | 'cricket' | 'other'
export const byWinRate = (sport: Sport) => sport === 'basketball' || sport === 'american-football' || sport === 'baseball'
export type Competition = {
  id: string
  sport: Sport
  name: string
  provider: string
  source: string
  credit: { name: string; url: string }
  fetchedAt: string | null
  stale: boolean
  status: 'ok' | 'waiting' | 'unsupported' | 'error'
  table: { fetchedAt: string | null; rows: Standing[] }
  matches: { fetchedAt: string | null; rows: Match[] }
}
/** `sample` is true only for the demo snapshot, which must be labelled "Sample data" wherever it shows. */
export type SportBoard = { configured: boolean; generatedAt: string; competitions: Competition[]; sample?: boolean }
/** loading: not known yet. off: no provider connected, hide sport. unavailable: the API could not be reached. */
export type SportState = { status: 'loading' | 'ready' | 'off' | 'unavailable'; board: SportBoard | null }

let state: SportState = { status: 'loading', board: null }
const watchers = new Set<() => void>()
const set = (next: SportState) => {
  state = next
  watchers.forEach((w) => w())
}

let inflight = false
function load() {
  if (inflight) return
  if (!apiOnline) return set(DEMO ? { status: 'ready', board: sampleBoard() } : { status: state.board ? 'ready' : 'unavailable', board: state.board })
  inflight = true
  api<SportBoard>('/sport')
    .then((b) => {
      if (b?.configured) set({ status: 'ready', board: b })
      else set(DEMO ? { status: 'ready', board: sampleBoard() } : { status: 'off', board: null })
    })
    // A failed refresh keeps what is already shown; its age says how old it is.
    .catch(() => set(state.board ? state : DEMO ? { status: 'ready', board: sampleBoard() } : { status: 'unavailable', board: null }))
    .finally(() => {
      inflight = false
    })
}

let users = 0
let stop: (() => void) | null = null
function start() {
  load()
  const off = siteSocket.subscribe((m) => (m.t === 'sport' || m.t === 'resync') && load())
  const timer = window.setInterval(load, 120000)
  stop = () => {
    off()
    window.clearInterval(timer)
  }
}

export function useSport(): SportState {
  useEffect(() => {
    if (++users === 1) start()
    return () => {
      if (--users === 0) {
        stop?.()
        stop = null
      }
    }
  }, [])
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn)
      return () => void watchers.delete(fn)
    },
    () => state,
    () => state
  )
}

export const inPlay = (m: Match) => m.status === 'live' || m.status === 'ht'
export const hasScore = (m: Match) => typeof m.hs === 'number' && typeof m.as === 'number'

/* ---------- Demo mode only ---------- */

/** The 15 November 2026 snapshot, for development and demo builds. Never shown in production. */
function sampleBoard(): SportBoard {
  const epl: [string, number, number, number, number][] = [['Arsenal', 9, 0, 1, 27], ['Brighton', 7, 1, 2, 22], ['Man City', 7, 0, 3, 21], ['Liverpool', 5, 3, 2, 18], ['Chelsea', 5, 1, 4, 16], ['Everton', 4, 4, 2, 16]]
  const nba: [string, number, number, string][] = [['San Antonio', 123, 85, 'Golden State'], ['LA Clippers', 113, 112, 'Oklahoma City'], ['Memphis', 142, 111, 'New Orleans'], ['Miami', 133, 121, 'Cleveland']]
  const credit = { name: 'Sample data', url: '' }
  return {
    configured: false,
    sample: true,
    generatedAt: new Date().toISOString(),
    competitions: [
      {
        id: 'sample:epl', sport: 'football', name: 'Premier League', provider: 'sample', source: 'Sample data', credit, fetchedAt: null, stale: false, status: 'ok',
        table: { fetchedAt: null, rows: epl.map(([team, w, d, l, pts], i) => ({ pos: i + 1, team, p: w + d + l, w, d, l, gf: 0, ga: 0, pts })) },
        matches: { fetchedAt: null, rows: [] },
      },
      {
        id: 'sample:nba', sport: 'basketball', name: 'NBA', provider: 'sample', source: 'Sample data', credit, fetchedAt: null, stale: false, status: 'ok',
        table: { fetchedAt: null, rows: [] },
        matches: { fetchedAt: null, rows: nba.map(([home, hs, as, away], i) => ({ id: `s${i}`, comp: '12', kickoff: '2026-11-14T01:00:00.000Z', status: 'ft', home, away, hs, as })) },
      },
    ],
  }
}
