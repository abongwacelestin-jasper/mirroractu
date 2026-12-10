/**
 * Sport analytics and the match centre, read from the API (GET /api/v1/sport/analytics and
 * /sport/match). Both are worked out on the server from results and tables it already stored: a
 * reader never causes a request to a data provider.
 *
 *   useSportAnalytics(compId)    form, home and away splits, position history, projection, top
 *                                scorers, head-to-head on upcoming fixtures. Loaded again when a
 *                                match in that competition finishes (pushed live), and every 10 minutes.
 *   useMatchCentre(compId, id)   one match: score, timeline, stats, line-ups, head-to-head, form.
 *                                Loaded again when that match changes, when its detail is updated,
 *                                and every minute while it is in play.
 */
import { useEffect, useRef, useState } from 'react'

import { siteSocket } from './socket'
import { Match } from './sport'
import { api, apiOnline } from '@/lib/api'

export type Outcome = 'W' | 'D' | 'L'
export type Split = { p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number | null }
export type TeamGame = { id: string; kickoff: string; opp: string; venue: 'H' | 'A'; gf: number; ga: number; res: Outcome }
export type TeamStats = {
  team: string
  all: Split
  home: Split
  away: Split
  ppg: number | null
  winRate: number
  gfPer: number
  gaPer: number
  cleanSheets: number
  failedToScore: number
  form: Outcome[]
  last: TeamGame[]
  biggestWin: TeamGame | null
  heaviestDefeat: TeamGame | null
  runs: { wins: number; unbeaten: number; winless: number; losses: number }
}
export type Result = { id: string; kickoff: string; round?: number; home: string; away: string; hs: number; as: number }
export type History = { basis: 'matchday' | 'daily'; labels: (number | string)[]; series: { team: string; pos: (number | null)[]; pts: (number | null)[] }[]; adjusted: string[] }
export type Scorer = { rank: number; player: string; team: string; goals: number; assists?: number; penalties?: number; played?: number }
export type Analytics = {
  comp: string
  generatedAt: string
  results: { count: number; updatedAt: string | null; complete: boolean }
  teams: TeamStats[]
  league: { matches: number; goals: number; goalsPerGame: number; homeWins: number; draws: number; awayWins: number; biggestWin: Result | null; highestScoring: Result | null } | null
  history: History | null
  projection: { gamesInSeason: number; rows: { team: string; pos: number; p: number; pts: number; ppg: number; projectedPts: number; projectedPos: number }[] } | null
  scorers: { fetchedAt: string | null; rows: Scorer[]; source: string } | null
  upcoming: { match: Match; h2h: { meetings: number; homeWins: number; draws: number; awayWins: number; last: Result | null } }[]
}
export type StatLine = { name: string; home: number; away: number; unit?: '%' }
export type TimelineItem = { minute: number; kind: 'goal' | 'own-goal' | 'penalty' | 'missed-penalty' | 'yellow' | 'red' | 'sub' | 'var' | 'other'; side: 'home' | 'away'; player: string; assist?: string; detail?: string }
export type LineupItem = { side: 'home' | 'away'; player: string; number?: number; position?: string; sub: boolean }
export type MatchCentreData = {
  comp: string
  match: Match
  h2h: { meetings: Result[]; homeWins: number; draws: number; awayWins: number; homeGoals: number; awayGoals: number }
  form: { home: TeamGame[]; away: TeamGame[] }
  detail: { fetchedAt: string; final: boolean; stats: StatLine[]; timeline: TimelineItem[]; lineup: LineupItem[] } | null
}

export type Loaded<T> = { status: 'loading' | 'ready' | 'off'; data: T | null }

/** Shared between every block showing the same competition. */
const analyticsCache = new Map<string, { at: number; data: Analytics }>()

export function useSportAnalytics(compId: string | undefined): Loaded<Analytics> {
  const [state, setState] = useState<Loaded<Analytics>>(() => {
    const hit = compId ? analyticsCache.get(compId) : undefined
    return hit ? { status: 'ready', data: hit.data } : { status: compId && apiOnline ? 'loading' : 'off', data: null }
  })
  const seq = useRef(0)
  useEffect(() => {
    if (!compId || !apiOnline || compId.startsWith('sample:')) {
      setState({ status: 'off', data: null })
      return
    }
    let alive = true
    let version = 0
    const load = (fresh = false) => {
      if (fresh) version = ++seq.current
      api<Analytics>(`/sport/analytics?comp=${encodeURIComponent(compId)}${version ? `&v=${version}` : ''}`)
        .then((data) => {
          analyticsCache.set(compId, { at: Date.now(), data })
          if (alive) setState({ status: 'ready', data })
        })
        // Keep what is shown; with nothing yet, the analytics blocks hide themselves.
        .catch(() => alive && setState((s) => (s.data ? s : { status: 'off', data: null })))
    }
    const hit = analyticsCache.get(compId)
    setState(hit ? { status: 'ready', data: hit.data } : { status: 'loading', data: null })
    if (!hit || Date.now() - hit.at > 60000) load()
    let soon = 0
    const off = siteSocket.subscribe((m) => {
      // A result in this competition: the tables, form and charts move. A few seconds later, once stored.
      const finished = m.t === 'sport.live' && m.d?.comp === compId && (m.d?.events ?? []).some((e: any) => e?.kind === 'ft' || e?.kind === 'correction')
      if (finished || m.t === 'resync') {
        window.clearTimeout(soon)
        soon = window.setTimeout(() => load(true), 4000)
      }
    })
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(true), 600000)
    return () => {
      alive = false
      off()
      window.clearInterval(timer)
      window.clearTimeout(soon)
    }
  }, [compId])
  return state
}

export function useMatchCentre(compId: string | null, matchId: string | null): Loaded<MatchCentreData> {
  const [state, setState] = useState<Loaded<MatchCentreData>>({ status: 'loading', data: null })
  useEffect(() => {
    if (!compId || !matchId || !apiOnline || compId.startsWith('sample:')) {
      setState({ status: 'off', data: null })
      return
    }
    let alive = true
    let n = 0
    let playing = false
    setState({ status: 'loading', data: null })
    const load = () =>
      api<MatchCentreData>(`/sport/match?comp=${encodeURIComponent(compId)}&id=${encodeURIComponent(matchId)}&v=${n++}`)
        .then((data) => {
          playing = data.match.status === 'live' || data.match.status === 'ht'
          if (alive) setState({ status: 'ready', data })
        })
        .catch(() => alive && setState((s) => (s.data ? s : { status: 'off', data: null })))
    load()
    let soon = 0
    const later = (ms: number) => {
      window.clearTimeout(soon)
      soon = window.setTimeout(load, ms)
    }
    const off = siteSocket.subscribe((m) => {
      if (m.t === 'sport.live' && m.d?.comp === compId && (m.d?.patches ?? []).some((p: any) => p?.id === matchId)) later(2500)
      if (m.t === 'sport-detail' || m.t === 'resync') later(1500)
    })
    const timer = window.setInterval(() => playing && document.visibilityState === 'visible' && load(), 60000)
    return () => {
      alive = false
      off()
      window.clearInterval(timer)
      window.clearTimeout(soon)
    }
  }, [compId, matchId])
  return state
}
