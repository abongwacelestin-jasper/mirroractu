/**
 * What the analytics and the match centre read (GET /api/v1/sport/analytics, /sport/match), built only
 * from what the engine has stored. Nothing here asks a provider. Cached like the scoreboard, under the
 * same 'sport' version, so a new score or result is reflected at once.
 */
import { cached } from '../cache'
import { q } from '../db'
import { History, LeagueSummary, Projection, Result, TeamStats, currentSeason, headToHead, leagueSummary, positionHistory, projection, snapshotHistory, teamStats } from './analytics'
import { sportBoard } from './board'
import { storedDetail } from './details'
import { Match, ProviderId, Scorer, isLeagueRound, wantedFeeds } from './providers'
import { finishedResults, meetings, storedMatch, tableSnapshots } from './store'

export type Upcoming = { match: Match; h2h: { meetings: number; homeWins: number; draws: number; awayWins: number; last: Result | null } }
export type Analytics = {
  comp: string
  generatedAt: string
  /** The newest stored result, and how many finished league games this season the figures rest on. */
  results: { count: number; updatedAt: string | null; complete: boolean }
  teams: TeamStats[]
  league: LeagueSummary | null
  history: History | null
  projection: Projection | null
  scorers: { fetchedAt: string | null; rows: Scorer[]; source: string } | null
  upcoming: Upcoming[]
}

/** "football-data:39" → its provider and competition, if the settings follow it. */
export function parseComp(id: string): { provider: ProviderId; competition: string } | null {
  const [provider, competition] = id.split(':')
  return wantedFeeds().some((f) => f.provider === provider && f.competition === competition && f.kind === 'standings') ? { provider: provider as ProviderId, competition } : null
}

export async function sportAnalytics(id: string): Promise<Analytics | null> {
  const key = parseComp(id)
  if (!key) return null
  return cached('sport', `analytics:${id}`, 120, async () => {
    const board = await sportBoard()
    const comp = board.competitions.find((c) => c.id === id)
    const { results: all, updatedAt } = await finishedResults(key.provider, key.competition)
    const results = currentSeason(all)
    const table = comp?.table.rows ?? []
    const stats = teamStats(results, comp?.sport)
    // In table order; teams with results but not in the table (a computed table has every team) last.
    const order = new Map(table.map((r, i) => [r.team, i]))
    const teams = [...stats.values()].sort((a, b) => (order.get(a.team) ?? 999) - (order.get(b.team) ?? 999) || a.team.localeCompare(b.team))
    const played = new Map<string, number>()
    for (const r of results) for (const t of [r.home, r.away]) played.set(t, (played.get(t) ?? 0) + 1)
    const complete = table.length > 0 && !comp?.table.computed && table.every((r) => played.get(r.team) === r.p)

    const history = positionHistory(results, comp?.table.computed ? [] : table, comp?.sport) ?? snapshotHistory(await tableSnapshots(key.provider, key.competition))
    const scorers = await q<{ data: Scorer[]; fetched_at: Date | null }>("SELECT data, fetched_at FROM sport_feeds WHERE provider = $1 AND kind = 'scorers' AND competition = $2", [key.provider, key.competition])
    const upcoming = (comp?.matches.rows ?? [])
      .filter((m) => m.status === 'scheduled')
      .slice(0, 12)
      .map((m): Upcoming => {
        const h = headToHead(all, m.home, m.away, 6)
        return { match: m, h2h: { meetings: h.meetings.length, homeWins: h.aWins, draws: h.draws, awayWins: h.bWins, last: h.meetings[0] ?? null } }
      })

    return {
      comp: id,
      generatedAt: new Date().toISOString(),
      results: { count: results.length, updatedAt, complete },
      teams,
      league: leagueSummary(results),
      history,
      projection: comp?.table.computed ? null : projection(table, comp?.sport),
      scorers: scorers[0]?.data?.length ? { fetchedAt: scorers[0].fetched_at ? new Date(scorers[0].fetched_at).toISOString() : null, rows: scorers[0].data.slice(0, 20), source: comp?.source ?? key.provider } : null,
      upcoming,
    }
  })
}

export type MatchCentre = {
  comp: string
  match: Match
  /** The two teams' stored meetings (any competition from this provider), newest first, and the tally from the home side's view. */
  h2h: { meetings: Result[]; homeWins: number; draws: number; awayWins: number; homeGoals: number; awayGoals: number }
  /** Each team's last five results this season, newest first. */
  form: { home: TeamStats['last']; away: TeamStats['last'] }
  detail: Awaited<ReturnType<typeof storedDetail>>
}

export async function matchCentre(id: string, matchId: string): Promise<MatchCentre | null> {
  const key = parseComp(id)
  if (!key || !/^[\w-]{1,40}$/.test(matchId)) return null
  // Under the scoreboard's version (a new score is shown at once) and the detail's fetch time.
  const detailAt = (await q<{ t: string }>("SELECT coalesce(extract(epoch FROM fetched_at)::bigint::text, '0') AS t FROM sport_match_details WHERE provider = $1 AND match_id = $2", [key.provider, matchId]))[0]?.t ?? '0'
  return cached('sport', `match:${id}:${matchId}:${detailAt}`, 15, async () => {
    const board = await sportBoard()
    const comp = board.competitions.find((c) => c.id === id)
    const match = comp?.matches.rows.find((m) => m.id === matchId) ?? (await storedMatch(key.provider, key.competition, matchId))
    if (!match) return null
    const past = (await meetings(key.provider, match.home, match.away, 7)).filter((r) => r.id !== match.id && isLeagueRound(r.round)).slice(0, 6)
    const h = headToHead(past, match.home, match.away, 6)
    const { results } = await finishedResults(key.provider, key.competition)
    const stats = teamStats(currentSeason(results), comp?.sport)
    return {
      comp: id,
      match,
      h2h: { meetings: h.meetings, homeWins: h.aWins, draws: h.draws, awayWins: h.bWins, homeGoals: h.aGoals, awayGoals: h.bGoals },
      form: { home: stats.get(match.home)?.last ?? [], away: stats.get(match.away)?.last ?? [] },
      detail: key.provider === 'thesportsdb' ? await storedDetail(key.provider, matchId) : null,
    }
  })
}
