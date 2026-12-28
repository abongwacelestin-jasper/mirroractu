/**
 * One club's page (/sport/club/<competition>/<club>): its address, and the fuller record the API
 * keeps for it (GET /api/v1/sport/club): every finished game, the fixtures to come, the record
 * against the top and bottom of the table, goals by half, the squad, its scorers and the meetings
 * with its next opponent. All of it is worked out on the server from what it already stored: a
 * reader never causes a request to a data provider.
 *
 * The page is drawn first from the scoreboard and the analytics the site already holds; this
 * record adds to it when it arrives. An API that does not know the route yet (or a club it holds
 * nothing for) answers "not found", and the page simply shows what it has.
 */
import { useEffect, useState } from 'react'

import { siteSocket } from './socket'
import type { Competition, Match, SportBoard } from './sport'
import type { Loaded, Result, Scorer, Split, TeamGame } from './sportStats'
import { clubSlug } from '@/data/seo'
import { api, apiOnline } from '@/lib/api'

export type ClubGame = TeamGame & { round?: number; oppPos?: number; ht?: { gf: number; ga: number } }
export type RankBand = { key: 'top' | 'middle' | 'bottom'; from: number; to: number; split: Split }
export type Tally = { p: number; w: number; d: number; l: number }
export type Halves = { games: number; of: number; first: { gf: number; ga: number }; second: { gf: number; ga: number }; ahead: Tally; level: Tally; behind: Tally }
export type Player = { name: string; position?: string; nationality?: string; born?: string }
export type Club = {
  comp: string
  team: string
  generatedAt: string
  results: { count: number; updatedAt: string | null }
  games: ClubGame[]
  fixtures: Match[]
  byRank: { size: number; band: number; bands: RankBand[] } | null
  halves: Halves | null
  profile: { name?: string; code?: string; founded?: number; venue?: string; city?: string; colours?: string; coach?: { name: string; nationality?: string }; fetchedAt: string | null; source: string } | null
  squad: { fetchedAt: string | null; source: string; players: Player[] } | null
  scorers: { fetchedAt: string | null; source: string; among: number; clubGoals: number; rows: Scorer[] } | null
  h2h: { opponent: string; match: Match; meetings: Result[]; wins: number; draws: number; losses: number; gf: number; ga: number } | null
}

/* ---------- The address ---------- */

/** "Brighton Hove" → "brighton-hove", "Philadelphia 76ers" → "philadelphia-76ers". */
export const slugOf = clubSlug

export const clubPath = (comp: Pick<Competition, 'name'>, team: string) => `/sport/club/${slugOf(comp.name) || 'league'}/${slugOf(team) || 'club'}`

/** The competition and the club an address names, from the scoreboard. */
export function findClub(board: SportBoard | null, compSlug: string | undefined, teamSlug: string | undefined): { comp: Competition; team: string } | null {
  if (!board || !compSlug || !teamSlug) return null
  for (const comp of board.competitions) {
    if (slugOf(comp.name) !== compSlug) continue
    const names = new Set([...comp.table.rows.map((r) => r.team), ...comp.matches.rows.flatMap((m) => [m.home, m.away])])
    for (const team of names) if (slugOf(team) === teamSlug) return { comp, team }
  }
  return null
}

/* ---------- Coming back to the table where the reader left it ---------- */

const PLACE = 'ma-sport-place'
export type SportPlace = { y: number; comp: string; full: boolean; at: number }

/** Note where the reader is on the sport desk as they open a club, so Back returns them there. */
export function rememberSportPlace(comp: string, full: boolean) {
  try {
    sessionStorage.setItem(PLACE, JSON.stringify({ y: Math.round(window.scrollY), comp, full, at: Date.now() } satisfies SportPlace))
  } catch {
    /* private mode: Back simply opens the desk at its top */
  }
}

/** The place noted in the last half hour. Reading it leaves it there (a page may be drawn twice); `forgetSportPlace` clears it. */
export function sportPlace(): SportPlace | null {
  try {
    const raw = sessionStorage.getItem(PLACE)
    if (!raw) return null
    const p = JSON.parse(raw) as SportPlace
    return typeof p?.y === 'number' && typeof p?.comp === 'string' && Date.now() - p.at < 30 * 60000 ? p : null
  } catch {
    return null
  }
}
export function forgetSportPlace() {
  try {
    sessionStorage.removeItem(PLACE)
  } catch {
    /* nothing was kept */
  }
}

/* ---------- The record ---------- */

const cache = new Map<string, { at: number; data: Club }>()
/** Routes an older API answered "not found" for: not asked again on this visit. */
const missing = new Set<string>()

export function useClub(compId: string | undefined, team: string | undefined): Loaded<Club> {
  const key = compId && team ? `${compId}~${team}` : ''
  const [state, setState] = useState<Loaded<Club> & { key: string }>(() => {
    const hit = cache.get(key)
    return hit ? { key, status: 'ready', data: hit.data } : { key, status: key && apiOnline ? 'loading' : 'off', data: null }
  })
  useEffect(() => {
    if (!key || !apiOnline || compId!.startsWith('sample:') || missing.has(key)) {
      setState({ key, status: 'off', data: null })
      return
    }
    let alive = true
    let version = 0
    const load = (fresh = false) => {
      if (fresh) version++
      api<Club>(`/sport/club?${new URLSearchParams({ comp: compId!, team: team! })}${version ? `&v=${version}` : ''}`, { timeoutMs: 20000 })
        .then((data) => {
          if (!Array.isArray(data?.games)) throw new Error('not a club record')
          cache.set(key, { at: Date.now(), data })
          if (alive) setState({ key, status: 'ready', data })
        })
        .catch((e) => {
          if (e?.status === 404 || e?.status === 400) missing.add(key)
          if (alive) setState((s) => (s.key === key && s.data ? s : { key, status: 'off', data: null }))
        })
    }
    const hit = cache.get(key)
    setState(hit ? { key, status: 'ready', data: hit.data } : { key, status: 'loading', data: null })
    if (!hit || Date.now() - hit.at > 60000) load()
    let soon = 0
    const off = siteSocket.subscribe((m) => {
      // A result in this competition changes the record. A few seconds later, once it is stored.
      const finished = m.t === 'sport.live' && m.d?.comp === compId && (m.d?.events ?? []).some((e: any) => e?.kind === 'ft' || e?.kind === 'correction')
      if (finished || m.t === 'resync') {
        window.clearTimeout(soon)
        soon = window.setTimeout(() => load(true), 5000)
      }
    })
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(true), 600000)
    return () => {
      alive = false
      off()
      window.clearInterval(timer)
      window.clearTimeout(soon)
    }
  }, [key])
  return state.key === key ? state : { status: key && apiOnline ? 'loading' : 'off', data: null }
}
