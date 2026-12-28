/**
 * What the analytics, the match centre and the club pages read (GET /api/v1/sport/analytics,
 * /sport/match, /sport/club), built only from what the engine has stored. Nothing here asks a provider. Cached like the scoreboard, under the
 * same 'sport' version, so a new score or result is reflected at once.
 */
import { cached } from '../cache'
import { q } from '../db'
import { History, LeagueSummary, Projection, Result, TeamStats, currentSeason, headToHead, leagueSummary, positionHistory, projection, snapshotHistory, teamStats } from './analytics'
import { sportBoard } from './board'
import { storedDetail } from './details'
import { ByRank, ClubGame, Halves, clubSeason } from './club'
import { ClubInfo, Match, Player, ProviderId, Scorer, isLeagueRound, wantedFeeds } from './providers'
import { storedSquad } from './squads'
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

export type ClubPage = {
  comp: string
  team: string
  generatedAt: string
  /** How many finished league games of this club the figures rest on, and when the newest result in the competition was stored. */
  results: { count: number; updatedAt: string | null }
  /** Every finished league game this season from the club's side, newest first. */
  games: ClubGame[]
  /** Its matches not yet finished (to come, in play, postponed), soonest first: the rest of the season where the provider's schedule is stored. */
  fixtures: Match[]
  byRank: ByRank | null
  halves: Halves | null
  /** What the provider says about the club. Null when it gave nothing for it. */
  profile: (Omit<ClubInfo, 'team' | 'squad'> & { fetchedAt: string | null; source: string }) | null
  squad: { fetchedAt: string | null; source: string; players: Player[] } | null
  /** The club's players among the competition's leading scorers (`among`: how long that list is), and the club's league goals. */
  scorers: { fetchedAt: string | null; source: string; among: number; clubGoals: number; rows: Scorer[] } | null
  /** The stored league meetings with the next opponent, newest first, summed up from this club's side. */
  h2h: { opponent: string; match: Match; meetings: Result[]; wins: number; draws: number; losses: number; gf: number; ga: number } | null
}

/** One club of one competition. Null when the competition is not followed or the club is not in its table. */
export async function clubPage(id: string, team: string): Promise<ClubPage | null> {
  const key = parseComp(id)
  if (!key || !team || team.length > 80) return null
  // Only a name in the table (the scoreboard, itself cached) is looked up: a made-up name costs no query and no cache entry.
  const comp = (await sportBoard()).competitions.find((c) => c.id === id)
  const table = comp?.table.rows ?? []
  if (!table.some((r) => r.team === team)) return null
  return cached('sport', `club:${id}:${team}`, 120, async () => {
    const { results: all, updatedAt } = await finishedResults(key.provider, key.competition)
    const season = currentSeason(all)

    const feeds = await q<{ kind: string; data: any[]; fetched_at: Date | null }>("SELECT kind, data, fetched_at FROM sport_feeds WHERE provider = $1 AND competition = $2 AND kind IN ('season', 'scorers', 'teams')", [key.provider, key.competition])
    const feed = (kind: string) => feeds.find((f) => f.kind === kind)
    const at = (kind: string) => (feed(kind)?.fetched_at ? new Date(feed(kind)!.fetched_at!).toISOString() : null)
    const source = comp?.source ?? key.provider

    // Half-time scores, where the season's matches carry them.
    const halfTime = new Map<string, { home: number; away: number }>()
    for (const m of (feed('season')?.data ?? []) as Match[]) if (typeof m?.hh === 'number' && typeof m?.ha === 'number') halfTime.set(m.id, { home: m.hh, away: m.ha })
    for (const m of comp?.matches.rows ?? []) if (typeof m.hh === 'number' && typeof m.ha === 'number') halfTime.set(m.id, { home: m.hh, away: m.ha })
    const { games, byRank, halves } = clubSeason(season, team, comp?.table.computed ? [] : table, comp?.sport, halfTime)

    // Not finished yet: what is stored of the schedule, with the scoreboard's own rows (crests, live state) on top.
    const stored = await q<{ id: string; kickoff: Date; round: number | null; home: string; away: string; home_score: number | null; away_score: number | null; status: Match['status'] }>(
      `SELECT id, kickoff, round, home, away, home_score, away_score, status FROM sport_results
       WHERE provider = $1 AND competition = $2 AND (home = $3 OR away = $3)
         AND ((status IN ('scheduled', 'live', 'ht') AND kickoff > now() - interval '6 hours') OR (status = 'postponed' AND kickoff > now() - interval '150 days'))
       ORDER BY kickoff, id LIMIT 80`,
      [key.provider, key.competition, team]
    )
    const byId = new Map<string, Match>(stored.map((m) => [m.id, { id: m.id, comp: key.competition, kickoff: new Date(m.kickoff).toISOString(), status: m.status, home: m.home, away: m.away, hs: m.home_score ?? undefined, as: m.away_score ?? undefined, round: m.round ?? undefined }]))
    for (const m of comp?.matches.rows ?? []) {
      if (m.home !== team && m.away !== team) continue
      // The scoreboard knows best what has finished or been called off since the schedule was stored.
      if (m.status === 'ft' || m.status === 'cancelled') byId.delete(m.id)
      else byId.set(m.id, m)
    }
    const fixtures = [...byId.values()].sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id))

    const info = ((feed('teams')?.data ?? []) as ClubInfo[]).find((t) => t.team === team)
    const { team: _t, id: _id, squad: listed = [], ...facts } = info ?? ({ team, squad: [] } as ClubInfo)
    // football-data.org lists each squad with its club. TheSportsDB's are fetched one team at a time and kept apart (squads.ts).
    const kept = !listed.length && key.provider === 'thesportsdb' ? await storedSquad(key.competition, team).catch(() => null) : null
    const players = kept?.players ?? listed
    const profile = info && Object.values(facts).some((v) => v !== undefined) ? { ...facts, fetchedAt: at('teams'), source } : null

    const list = (feed('scorers')?.data ?? []) as Scorer[]
    const mine = list.filter((r) => r.team === team)
    const clubGoals = table.find((r) => r.team === team)?.gf ?? games.reduce((n, g) => n + g.gf, 0)

    const next = fixtures.find((m) => m.status === 'scheduled' && new Date(m.kickoff).getTime() > Date.now())
    let h2h: ClubPage['h2h'] = null
    if (next) {
      const opponent = next.home === team ? next.away : next.home
      const past = (await meetings(key.provider, team, opponent, 10)).filter((r) => r.id !== next.id && isLeagueRound(r.round))
      const h = headToHead(past, team, opponent, 6)
      if (h.meetings.length) h2h = { opponent, match: next, meetings: h.meetings, wins: h.aWins, draws: h.draws, losses: h.bWins, gf: h.aGoals, ga: h.bGoals }
    }

    return {
      comp: id,
      team,
      generatedAt: new Date().toISOString(),
      results: { count: games.length, updatedAt },
      games,
      fixtures,
      byRank,
      halves,
      profile,
      squad: players.length ? { fetchedAt: kept ? kept.fetchedAt : at('teams'), source, players } : null,
      scorers: list.length ? { fetchedAt: at('scorers'), source, among: list.length, clubGoals, rows: mine } : null,
      h2h,
    }
  })
}
