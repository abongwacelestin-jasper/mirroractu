/**
 * One club's season, worked out from what the engine has already stored: its finished league games
 * (sport_results), today's table, and half-time scores where the provider gave them. Pure functions:
 * no network, no database (checked in sport/check.ts). Nothing here asks a provider, and nothing is
 * estimated: a figure whose inputs are missing is left out.
 *
 *   clubSeason   every game from the club's side, newest first, each with the opponent's place in
 *                today's table and the half-time score if known; the record against the top, middle
 *                and bottom of the table; goals by half, and results by the state at half time
 */
import { Outcome, Result, Split, TeamGame, teamGames } from './analytics'
import type { Sport, Standing } from './providers'

export type ClubGame = TeamGame & { round?: number; /** The opponent's place in today's table. */ oppPos?: number; /** At half time: the club's goals, then the opponent's. */ ht?: { gf: number; ga: number } }
export type RankBand = { key: 'top' | 'middle' | 'bottom'; from: number; to: number; split: Split }
/** Against opponents by where they stand in today's table. `band`: how many places count as "top" and as "bottom". */
export type ByRank = { size: number; band: number; bands: RankBand[] }
export type Tally = { p: number; w: number; d: number; l: number }
/** Goals by half and results by the half-time state, over the `games` that have a half-time score (of `of` played). */
export type Halves = { games: number; of: number; first: { gf: number; ga: number }; second: { gf: number; ga: number }; ahead: Tally; level: Tally; behind: Tally }
export type ClubSeason = { games: ClubGame[]; byRank: ByRank | null; halves: Halves | null }

const split = (points: boolean): Split => ({ p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: points ? 0 : null })
const tally = (): Tally => ({ p: 0, w: 0, d: 0, l: 0 })
const count = (t: Tally, res: Outcome) => {
  t.p++
  if (res === 'W') t.w++
  else if (res === 'D') t.d++
  else t.l++
}

/** How many places are "the top" and "the bottom": six in a league of 16 or more, a third in a smaller one, none under nine teams. */
export const bandSize = (teams: number) => (teams >= 16 ? 6 : teams >= 9 ? Math.floor(teams / 3) : 0)

export function clubSeason(results: Result[], team: string, table: Standing[], sport?: Sport, halfTime: Map<string, { home: number; away: number }> = new Map()): ClubSeason {
  const rounds = new Map(results.map((r) => [r.id, r.round]))
  // Positions mean one thing only in a single table: conferences and groups each start again at 1.
  const single = table.length > 0 && new Set(table.map((r) => r.group ?? '')).size === 1
  const pos = new Map(single ? table.map((r) => [r.team, r.pos]) : [])
  const games = (teamGames(results).get(team) ?? []).map((g): ClubGame => {
    const ht = halfTime.get(g.id)
    const mine = ht ? (g.venue === 'H' ? { gf: ht.home, ga: ht.away } : { gf: ht.away, ga: ht.home }) : undefined
    // A half-time score above the final one is a fault in the data: left out, not corrected.
    const sound = mine && mine.gf <= g.gf && mine.ga <= g.ga
    return { ...g, ...(rounds.get(g.id) !== undefined ? { round: rounds.get(g.id) } : {}), ...(pos.has(g.opp) ? { oppPos: pos.get(g.opp) } : {}), ...(sound ? { ht: mine } : {}) }
  })

  const points = sport === 'football'
  const band = single && pos.has(team) ? bandSize(table.length) : 0
  let byRank: ByRank | null = null
  if (band && games.some((g) => g.oppPos !== undefined)) {
    const n = table.length
    const bands: RankBand[] = [
      { key: 'top', from: 1, to: band, split: split(points) },
      { key: 'middle', from: band + 1, to: n - band, split: split(points) },
      { key: 'bottom', from: n - band + 1, to: n, split: split(points) },
    ]
    for (const g of games) {
      const b = bands.find((x) => g.oppPos !== undefined && g.oppPos >= x.from && g.oppPos <= x.to)
      if (!b) continue
      const s = b.split
      s.p++
      s.gf += g.gf
      s.ga += g.ga
      if (g.res === 'W') s.w++
      else if (g.res === 'D') s.d++
      else s.l++
      if (s.pts !== null) s.pts += g.res === 'W' ? 3 : g.res === 'D' ? 1 : 0
    }
    byRank = { size: n, band, bands: bands.filter((b) => b.to >= b.from) }
  }

  const timed = games.filter((g) => g.ht)
  let halves: Halves | null = null
  if (timed.length >= 3) {
    halves = { games: timed.length, of: games.length, first: { gf: 0, ga: 0 }, second: { gf: 0, ga: 0 }, ahead: tally(), level: tally(), behind: tally() }
    for (const g of timed) {
      const h = g.ht!
      halves.first.gf += h.gf
      halves.first.ga += h.ga
      halves.second.gf += g.gf - h.gf
      halves.second.ga += g.ga - h.ga
      count(h.gf > h.ga ? halves.ahead : h.gf === h.ga ? halves.level : halves.behind, g.res)
    }
  }
  return { games: games.reverse(), byRank, halves }
}
