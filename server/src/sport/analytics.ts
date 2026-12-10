/**
 * Sport analytics, worked out from what the engine has already stored: finished matches
 * (sport_results), today's table and the daily table snapshots. Pure functions: no network, no
 * database, so each can be checked with sample data (sport/check.ts). Nothing here asks a provider.
 *
 *   teamStats        form (last five), points per game, home and away splits, goals for and against
 *                    per game, clean sheets, games without scoring, biggest win and heaviest defeat,
 *                    current runs
 *   leagueSummary    goals per game, home win / draw / away win shares, the season's biggest win
 *   positionHistory  each team's position and points after every matchday, rebuilt from the results;
 *                    only when the stored results account for every game in today's table
 *   snapshotHistory  the same from the daily snapshots of the official table (builds up day by day)
 *   headToHead       the two teams' meetings that are stored, with a summary
 *   projection       "if every team kept its current points per game": a plain extrapolation, labelled
 *                    as such wherever it is shown. Never odds, never a probability.
 *
 * Points (3 for a win, 1 for a draw) are used for football only. Other sports are compared by win rate,
 * since their points rules differ (overtime losses, bonus points) and are not in the data.
 */
import type { Sport, Standing } from './providers'

export type Result = { id: string; kickoff: string; round?: number; home: string; away: string; hs: number; as: number }
export type Outcome = 'W' | 'D' | 'L'
export type Split = { p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number | null }
export type TeamGame = { id: string; kickoff: string; opp: string; venue: 'H' | 'A'; gf: number; ga: number; res: Outcome }
export type TeamStats = {
  team: string
  all: Split
  home: Split
  away: Split
  /** Points per game (football), else null. */
  ppg: number | null
  /** Wins, a draw counting half, per game played: 0 to 1. */
  winRate: number
  gfPer: number
  gaPer: number
  cleanSheets: number
  failedToScore: number
  /** The last five results, oldest first, as shown in a form guide. */
  form: Outcome[]
  /** The last five games, newest first. */
  last: TeamGame[]
  biggestWin: TeamGame | null
  heaviestDefeat: TeamGame | null
  /** Current runs, counted back from the latest game. */
  runs: { wins: number; unbeaten: number; winless: number; losses: number }
}

const pointsSport = (sport?: Sport) => sport === 'football'
const round2 = (n: number) => Math.round(n * 100) / 100
const emptySplit = (points: boolean): Split => ({ p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: points ? 0 : null })
const add = (s: Split, gf: number, ga: number) => {
  s.p++
  s.gf += gf
  s.ga += ga
  if (gf > ga) s.w++
  else if (gf === ga) s.d++
  else s.l++
  if (s.pts !== null) s.pts += gf > ga ? 3 : gf === ga ? 1 : 0
}
const byTime = (a: { kickoff: string; id: string }, b: { kickoff: string; id: string }) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id)

/** Each team's games, oldest first, from its own side. */
export function teamGames(results: Result[]) {
  const games = new Map<string, TeamGame[]>()
  const push = (team: string, g: TeamGame) => {
    if (!games.has(team)) games.set(team, [])
    games.get(team)!.push(g)
  }
  for (const r of [...results].sort(byTime)) {
    const res = (a: number, b: number): Outcome => (a > b ? 'W' : a === b ? 'D' : 'L')
    push(r.home, { id: r.id, kickoff: r.kickoff, opp: r.away, venue: 'H', gf: r.hs, ga: r.as, res: res(r.hs, r.as) })
    push(r.away, { id: r.id, kickoff: r.kickoff, opp: r.home, venue: 'A', gf: r.as, ga: r.hs, res: res(r.as, r.hs) })
  }
  return games
}

/** How far a game is from level, then how many goals: the measure for "biggest". */
const margin = (g: TeamGame) => Math.abs(g.gf - g.ga) * 100 + g.gf + g.ga

export function teamStats(results: Result[], sport?: Sport): Map<string, TeamStats> {
  const points = pointsSport(sport)
  const out = new Map<string, TeamStats>()
  for (const [team, games] of teamGames(results)) {
    const all = emptySplit(points)
    const home = emptySplit(points)
    const away = emptySplit(points)
    let cleanSheets = 0
    let failedToScore = 0
    for (const g of games) {
      add(all, g.gf, g.ga)
      add(g.venue === 'H' ? home : away, g.gf, g.ga)
      if (g.ga === 0) cleanSheets++
      if (g.gf === 0) failedToScore++
    }
    const newest = [...games].reverse()
    const run = (ok: (o: Outcome) => boolean) => {
      let n = 0
      for (const g of newest) {
        if (!ok(g.res)) break
        n++
      }
      return n
    }
    const wins = games.filter((g) => g.res === 'W')
    const losses = games.filter((g) => g.res === 'L')
    // Ties for "biggest" go to the most recent.
    const pick = (list: TeamGame[]) => list.reduce<TeamGame | null>((best, g) => (!best || margin(g) >= margin(best) ? g : best), null)
    out.set(team, {
      team,
      all,
      home,
      away,
      ppg: points && all.p ? round2(all.pts! / all.p) : null,
      winRate: all.p ? Math.round(((all.w + all.d / 2) / all.p) * 1000) / 1000 : 0,
      gfPer: all.p ? round2(all.gf / all.p) : 0,
      gaPer: all.p ? round2(all.ga / all.p) : 0,
      cleanSheets,
      failedToScore,
      form: games.slice(-5).map((g) => g.res),
      last: newest.slice(0, 5),
      biggestWin: pick(wins),
      heaviestDefeat: pick(losses),
      runs: { wins: run((o) => o === 'W'), unbeaten: run((o) => o !== 'L'), winless: run((o) => o !== 'W'), losses: run((o) => o === 'L') },
    })
  }
  return out
}

export type LeagueSummary = {
  matches: number
  goals: number
  goalsPerGame: number
  /** Shares of results, in whole percent. */
  homeWins: number
  draws: number
  awayWins: number
  biggestWin: Result | null
  highestScoring: Result | null
}

export function leagueSummary(results: Result[]): LeagueSummary | null {
  if (!results.length) return null
  const n = results.length
  const goals = results.reduce((s, r) => s + r.hs + r.as, 0)
  const pct = (k: number) => Math.round((k / n) * 100)
  const sorted = [...results].sort(byTime)
  const best = (score: (r: Result) => number) => sorted.reduce<Result | null>((b, r) => (!b || score(r) >= score(b) ? r : b), null)
  return {
    matches: n,
    goals,
    goalsPerGame: round2(goals / n),
    homeWins: pct(results.filter((r) => r.hs > r.as).length),
    draws: pct(results.filter((r) => r.hs === r.as).length),
    awayWins: pct(results.filter((r) => r.hs < r.as).length),
    biggestWin: best((r) => Math.abs(r.hs - r.as) * 100 + r.hs + r.as),
    highestScoring: best((r) => (r.hs + r.as) * 100 + Math.abs(r.hs - r.as)),
  }
}

export type History = {
  /** 'matchday': rebuilt from results after each matchday. 'daily': the official table, one snapshot a day. */
  basis: 'matchday' | 'daily'
  /** Matchday numbers, or days ("2026-12-10"). */
  labels: (number | string)[]
  /** Per team, its position (1 = top) and points at each label; null where the team is not in that snapshot. */
  series: { team: string; pos: (number | null)[]; pts: (number | null)[] }[]
  /** Teams whose rebuilt points differ from today's table (a points deduction, an awarded game): shown with a note. */
  adjusted: string[]
}

/** Sort like a football table: points, goal difference, goals scored, then name. */
const tableOrder = (a: { team: string; pts: number; gf: number; ga: number }, b: typeof a) => b.pts - a.pts || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf || a.team.localeCompare(b.team)

/**
 * Positions after each matchday, rebuilt from the results. Football only (3 points a win), one
 * table, every result numbered by matchday, and the results must account for every game each team
 * has played in today's table; otherwise null (the daily snapshots are used instead).
 *
 * A game moved to another date counts when it was played: "after matchday 9" means after the last
 * game of matchday 9 played within a week of that matchday's middle date. The last point counts
 * every game played so far.
 */
export function positionHistory(results: Result[], table: Standing[], sport?: Sport): History | null {
  if (!pointsSport(sport) || table.length < 4 || new Set(table.map((r) => r.group ?? '')).size > 1) return null
  if (!results.length || results.some((r) => !r.round)) return null
  const teams = table.map((r) => r.team)
  const known = new Set(teams)
  if (results.some((r) => !known.has(r.home) || !known.has(r.away))) return null
  const played = new Map<string, number>()
  for (const r of results) for (const t of [r.home, r.away]) played.set(t, (played.get(t) ?? 0) + 1)
  if (table.some((r) => (played.get(r.team) ?? 0) !== r.p)) return null

  const rounds = [...new Set(results.map((r) => r.round!))].sort((a, b) => a - b)
  const WEEK = 7 * 86400000
  let lastCut = -Infinity
  const cuts = rounds.map((n, i) => {
    // The last point counts every game played so far, so it always matches today's table.
    if (i === rounds.length - 1) return Infinity
    const times = results.filter((r) => r.round === n).map((r) => new Date(r.kickoff).getTime()).sort((a, b) => a - b)
    const middle = times[Math.floor((times.length - 1) / 2)]
    const cut = Math.max(lastCut, ...times.filter((t) => t <= middle + WEEK))
    lastCut = cut
    return cut
  })
  const series = teams.map((team) => ({ team, pos: [] as (number | null)[], pts: [] as (number | null)[] }))
  const index = new Map(teams.map((t, i) => [t, i]))
  const sorted = [...results].sort(byTime)
  const acc = teams.map((team) => ({ team, pts: 0, gf: 0, ga: 0 }))
  let k = 0
  for (const cut of cuts) {
    while (k < sorted.length && new Date(sorted[k].kickoff).getTime() <= cut) {
      const r = sorted[k++]
      const h = acc[index.get(r.home)!]
      const a = acc[index.get(r.away)!]
      h.gf += r.hs
      h.ga += r.as
      a.gf += r.as
      a.ga += r.hs
      h.pts += r.hs > r.as ? 3 : r.hs === r.as ? 1 : 0
      a.pts += r.as > r.hs ? 3 : r.hs === r.as ? 1 : 0
    }
    const order = [...acc].sort(tableOrder)
    order.forEach((t, i) => {
      const s = series[index.get(t.team)!]
      s.pos.push(i + 1)
      s.pts.push(t.pts)
    })
  }
  const adjusted = table.filter((r) => acc[index.get(r.team)!].pts !== r.pts).map((r) => r.team)
  return { basis: 'matchday', labels: rounds, series, adjusted }
}

/** Position over time from the daily snapshots of the official table. Null with fewer than two days or more than one group. */
export function snapshotHistory(snaps: { day: string; rows: Standing[] }[]): History | null {
  const days = [...snaps].filter((s) => s.rows.length).sort((a, b) => a.day.localeCompare(b.day))
  if (days.length < 2 || days.some((s) => new Set(s.rows.map((r) => r.group ?? '')).size > 1)) return null
  const latest = days.at(-1)!.rows
  const series = latest.map((r) => ({
    team: r.team,
    pos: days.map((s) => s.rows.find((x) => x.team === r.team)?.pos ?? null),
    pts: days.map((s) => s.rows.find((x) => x.team === r.team)?.pts ?? null),
  }))
  return { basis: 'daily', labels: days.map((s) => s.day), series, adjusted: [] }
}

export type HeadToHead = { meetings: Result[]; aWins: number; draws: number; bWins: number; aGoals: number; bGoals: number }

/** The stored meetings of `a` and `b`, either venue, newest first (at most `limit`), summed up from `a`'s side. */
export function headToHead(results: Result[], a: string, b: string, limit = 6): HeadToHead {
  const meetings = results.filter((r) => (r.home === a && r.away === b) || (r.home === b && r.away === a)).sort(byTime).reverse().slice(0, limit)
  const h: HeadToHead = { meetings, aWins: 0, draws: 0, bWins: 0, aGoals: 0, bGoals: 0 }
  for (const r of meetings) {
    const ga = r.home === a ? r.hs : r.as
    const gb = r.home === a ? r.as : r.hs
    h.aGoals += ga
    h.bGoals += gb
    if (ga > gb) h.aWins++
    else if (ga < gb) h.bWins++
    else h.draws++
  }
  return h
}

export type Projection = { gamesInSeason: number; rows: { team: string; pos: number; p: number; pts: number; ppg: number; projectedPts: number; projectedPos: number }[] }

/**
 * Where each team would finish if it kept its current points per game (official table points, so
 * deductions are included) for the rest of a double round-robin season. Football leagues of 10 to
 * 24 teams in one table, once every team has played at least six games; otherwise null.
 */
export function projection(table: Standing[], sport?: Sport): Projection | null {
  const n = table.length
  if (!pointsSport(sport) || n < 10 || n > 24 || new Set(table.map((r) => r.group ?? '')).size > 1) return null
  const total = 2 * (n - 1)
  if (table.some((r) => r.p < 6 || r.p > total)) return null
  const rows = table.map((r) => {
    const ppg = r.pts / r.p
    return { team: r.team, pos: r.pos, p: r.p, pts: r.pts, ppg: round2(ppg), projectedPts: Math.round(r.pts + ppg * (total - r.p)), projectedPos: 0 }
  })
  ;[...rows].sort((a, b) => b.projectedPts - a.projectedPts || a.pos - b.pos).forEach((r, i) => (r.projectedPos = i + 1))
  return { gamesInSeason: total, rows: rows.sort((a, b) => a.projectedPos - b.projectedPos) }
}

/** The latest season in a list of results: everything after the last gap of more than 45 days with no games. */
export function currentSeason<T extends { kickoff: string }>(results: T[]): T[] {
  const sorted = [...results].sort((a, b) => a.kickoff.localeCompare(b.kickoff))
  let start = 0
  for (let i = 1; i < sorted.length; i++) if (new Date(sorted[i].kickoff).getTime() - new Date(sorted[i - 1].kickoff).getTime() > 45 * 86400000) start = i
  return sorted.slice(start)
}

/** NBA conferences, by TheSportsDB's team names, so a computed NBA table can be split the usual way. */
const NBA_EAST = ['Atlanta Hawks', 'Boston Celtics', 'Brooklyn Nets', 'Charlotte Hornets', 'Chicago Bulls', 'Cleveland Cavaliers', 'Detroit Pistons', 'Indiana Pacers', 'Miami Heat', 'Milwaukee Bucks', 'New York Knicks', 'Orlando Magic', 'Philadelphia 76ers', 'Toronto Raptors', 'Washington Wizards']
const NBA_WEST = ['Dallas Mavericks', 'Denver Nuggets', 'Golden State Warriors', 'Houston Rockets', 'Los Angeles Clippers', 'Los Angeles Lakers', 'Memphis Grizzlies', 'Minnesota Timberwolves', 'New Orleans Pelicans', 'Oklahoma City Thunder', 'Phoenix Suns', 'Portland Trail Blazers', 'Sacramento Kings', 'San Antonio Spurs', 'Utah Jazz']
const conferenceOf = (team: string) => (NBA_EAST.includes(team) ? 'Eastern Conference' : NBA_WEST.includes(team) ? 'Western Conference' : undefined)

/**
 * A league table worked out from the results, for a competition whose provider gives none (TheSportsDB
 * has tables for featured football leagues only). Football: 3 points a win, ordered by points, goal
 * difference, goals. Other sports: wins, losses and win rate (a tie counting half), ordered by win rate
 * then wins; NBA teams split into their conferences when every team is known. Shown labelled as
 * computed: it can differ from the official standings (tie-breakers, games the league does not count).
 */
export function computedTable(results: Result[], sport?: Sport, nba = false): Standing[] {
  const stats = teamStats(results, sport)
  const rows: Standing[] = [...stats.values()].map((s) => ({
    pos: 0,
    team: s.team,
    p: s.all.p,
    w: s.all.w,
    d: s.all.d,
    l: s.all.l,
    gf: s.all.gf,
    ga: s.all.ga,
    pts: pointsSport(sport) ? s.all.pts! : s.all.w,
    pct: pointsSport(sport) ? undefined : s.winRate,
    form: s.form.join('') || undefined,
  }))
  const split = nba && rows.length > 0 && rows.every((r) => conferenceOf(r.team))
  if (split) for (const r of rows) r.group = conferenceOf(r.team)
  const order = (a: Standing, b: Standing) =>
    pointsSport(sport) ? tableOrder(a, b) : (b.pct ?? 0) - (a.pct ?? 0) || b.w - a.w || a.l - b.l || a.team.localeCompare(b.team)
  const groups = [...new Set(rows.map((r) => r.group ?? ''))].sort()
  return groups.flatMap((g) => rows.filter((r) => (r.group ?? '') === g).sort(order).map((r, i) => ({ ...r, pos: i + 1 })))
}
