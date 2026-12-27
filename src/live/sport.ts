/**
 * Live sport (GET /api/v1/sport): league tables, fixtures and scores, as the API's engine last
 * fetched them from the data provider. Readers never cause a request to the provider: the API
 * serves only what it has stored. Loaded once and shared by every block on the page.
 *
 * Wired live: the moment the engine has a new score, minute or status, the API pushes the changed
 * matches over the live connection ('sport.live'); they are patched into the board in place, and
 * the match briefly flashes. The full board is then loaded again (the 'sport' nudge). If the
 * connection drops, the board is fetched every 30 seconds while a match is on (every 2 minutes
 * otherwise) until it is back.
 *
 * When no provider is connected the state is 'off' and sport blocks hide themselves. Only in demo
 * mode (development, or VITE_DEMO=true) is a small snapshot shown instead, marked "Sample data".
 */
import { useEffect, useState, useSyncExternalStore } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { DEMO } from '@/lib/demo'

export type Standing = { pos: number; team: string; logo?: string; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number; form?: string; group?: string; pct?: number }
export type MatchStatus = 'scheduled' | 'live' | 'ht' | 'ft' | 'postponed' | 'cancelled'
export type Match = { id: string; comp: string; kickoff: string; status: MatchStatus; minute?: string; home: string; away: string; homeLogo?: string; awayLogo?: string; hs?: number; as?: number; round?: number }
/** A moment pushed live. */
export type LiveEvent = { id: string; kind: 'kickoff' | 'goal' | 'correction' | 'ht' | 'resume' | 'ft' | 'postponed' | 'cancelled'; side?: 'home' | 'away' }
/** Basketball, American football and baseball tables rank by win rate; the others by points. */
export type Sport = 'football' | 'basketball' | 'american-football' | 'baseball' | 'ice-hockey' | 'rugby' | 'cricket' | 'other'
/** What the start of a match is called in each sport ("to tip-off", "Kick-off 20:00"). */
export const startWord = (sport: Sport | undefined) => (sport === 'basketball' ? 'tip-off' : sport === 'ice-hockey' ? 'face-off' : sport === 'baseball' ? 'first pitch' : sport === 'cricket' || sport === 'other' ? 'start' : 'kick-off')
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
  /** `computed`: worked out by MirrorActu from the results, the provider having no table. */
  table: { fetchedAt: string | null; rows: Standing[]; computed?: boolean }
  matches: { fetchedAt: string | null; rows: Match[] }
  /** How often scores are asked for while a match is on (seconds), and a note about them. Absent from older APIs. */
  live?: { everyS: number | null; note?: string }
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

/* ---------- Live moments: which matches just changed, for the flash ---------- */

/** Per match: when it last changed live, and the moment it was (a goal, full time…). */
const moments = new Map<string, { at: number; event?: LiveEvent }>()
/** When the last live push arrived. */
let lastPush = 0
export const lastLivePush = () => lastPush
/** The last live moment of a match, if it was in the last `withinMs`. */
export function recentMoment(id: string, withinMs = 12000) {
  const m = moments.get(id)
  return m && Date.now() - m.at < withinMs ? m : null
}
const momentKey = (compId: string, id: string) => `${compId}~${id}`
export const momentOf = (compId: string, id: string, withinMs?: number) => recentMoment(momentKey(compId, id), withinMs)

/** Moments shown to screen readers, as a polite live region reads them. */
let announcement = ''
export const sportAnnouncement = () => announcement

const momentWords = (e: LiveEvent, m: Match) => {
  const score = `${m.home} ${m.hs ?? 0}, ${m.away} ${m.as ?? 0}`
  if (e.kind === 'goal') return `Goal for ${e.side === 'home' ? m.home : m.away}. ${score}.`
  if (e.kind === 'kickoff') return `Kick-off: ${m.home} v ${m.away}.`
  if (e.kind === 'ht') return `Half time. ${score}.`
  if (e.kind === 'resume') return `Second half under way: ${m.home} v ${m.away}.`
  if (e.kind === 'ft') return `Full time. ${score}.`
  if (e.kind === 'correction') return `Score corrected. ${score}.`
  if (e.kind === 'postponed') return `${m.home} v ${m.away} is postponed.`
  return `${m.home} v ${m.away} is called off.`
}

/** Patch pushed matches into the board in place: no request, no reload. */
export function applyLive(d: any) {
  const board = state.board
  if (!board || typeof d?.comp !== 'string' || !Array.isArray(d?.patches)) return false
  const comp = board.competitions.find((c) => c.id === d.comp)
  if (!comp) return false
  const now = Date.now()
  lastPush = now
  const byId = new Map(comp.matches.rows.map((m) => [m.id, m]))
  for (const p of d.patches as Partial<Match>[]) {
    if (typeof p?.id !== 'string') continue
    // Keep what the push leaves out (badges, matchday); take everything it says, including "no minute".
    byId.set(p.id, { ...byId.get(p.id), ...p, minute: p.minute } as Match)
    moments.set(momentKey(comp.id, p.id), { at: now })
  }
  const said: string[] = []
  for (const e of (Array.isArray(d.events) ? d.events : []) as LiveEvent[]) {
    const m = byId.get(e.id)
    if (!m) continue
    moments.set(momentKey(comp.id, e.id), { at: now, event: e })
    said.push(momentWords(e, m))
  }
  if (said.length) announcement = said.slice(-3).join(' ')
  const rows = [...byId.values()].sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id))
  const at = typeof d.at === 'string' ? d.at : new Date(now).toISOString()
  set({ ...state, board: { ...board, competitions: board.competitions.map((c) => (c === comp ? { ...c, fetchedAt: at > (c.fetchedAt ?? '') ? at : c.fetchedAt, stale: false, matches: { fetchedAt: at, rows } } : c)) } })
  return true
}

let inflight = false
/** Bumped by each nudge, so the reload is not served from the browser's 30-second cache. */
let version = 0
function load(fresh = false) {
  if (inflight) return
  if (!apiOnline) return set(DEMO ? { status: 'ready', board: sampleBoard() } : { status: state.board ? 'ready' : 'unavailable', board: state.board })
  inflight = true
  if (fresh) version++
  api<SportBoard>(version ? `/sport?v=${version}` : '/sport')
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

/**
 * The sport desk asks for the board before its first render (src/App.tsx), so the page is drawn
 * with the matches rather than filling in, and moving, a moment later.
 */
let warmedAt = 0
const WARM_MS = 20000
export function warmSport(): Promise<void> {
  warmedAt = Date.now()
  return api<SportBoard>('/sport')
    .then((b) => {
      if (b?.configured) set({ status: 'ready', board: b })
      else warmedAt = 0
    })
    .catch(() => {
      warmedAt = 0
    })
}

let users = 0
let stop: (() => void) | null = null
function start() {
  if (!state.board || Date.now() - warmedAt > WARM_MS) load()
  let nudge = 0
  const off = siteSocket.subscribe((m) => {
    if (m.t === 'sport.live') {
      // With the changes: patched at once. Without (a burst too big for the bus): reload.
      if (!m.d || !applyLive(m.d)) load(true)
      return
    }
    if (m.t === 'sport' || m.t === 'resync') {
      // Several changes land together at full time: one reload for the lot.
      window.clearTimeout(nudge)
      nudge = window.setTimeout(() => load(true), m.t === 'resync' ? 0 : 1500)
    }
  })
  // The fallback: while the live connection is down, ask every 30 seconds if a match is on, else
  // every 2 minutes. While it is up, every 5 minutes, in case a push was missed.
  let last = Date.now()
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'hidden') return
    const playing = state.board?.competitions.some((c) => c.matches.rows.some(inPlay)) ?? false
    const every = siteSocket.status() === 'live' ? 300000 : playing ? 30000 : 120000
    if (Date.now() - last < every) return
    last = Date.now()
    load(true)
  }, 10000)
  stop = () => {
    off()
    window.clearInterval(timer)
    window.clearTimeout(nudge)
  }
}

/** Re-render every `ms` so "updated 2 min ago" and the flash fade stay true. */
export function useTick(ms = 15000) {
  const [, setN] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setN((n) => n + 1), ms)
    return () => window.clearInterval(t)
  }, [ms])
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
