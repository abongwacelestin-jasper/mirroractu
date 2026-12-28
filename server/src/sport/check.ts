/**
 * A quick check of the sport parsers and the live-polling arithmetic, with sample answers shaped
 * like each provider's documented examples. No network, no database.
 *
 *   cd server && npx tsx src/sport/check.ts
 */
import assert from 'node:assert/strict'

import { Result, computedTable, currentSeason, headToHead, leagueSummary, positionHistory, projection, snapshotHistory, teamStats } from './analytics'
import { diffMatches } from './changes'
import { bandSize, clubSeason } from './club'
import { SQUAD_CAP, SquadDay, SquadIO, SquadRow, dailyPlan, failWaitS, nextSquad, runSquads, spendDay, squadCap } from './squads'
import { partsDue } from './details'
import { liveInterval, matchWindows, windowMinutes } from './engine'
import { DayLimit, KeyRefused, Match, MinuteBudget, RateLimited, Standing, Unsupported, abGames, abStandings, afFixtures, afScorers, afStandings, apiSportsErrors, byWinRate, fdMatches, fdScorers, fdStandings, fdTeams, isLeagueRound, rankScorers, roundNumber, theSportsDbId, tsdbEvents, tsdbKickoff, tsdbLeague, tsdbLineup, tsdbProblem, tsdbSport, tsdbStats, tsdbStatus, tsdbPlayers, tsdbTable, tsdbTeams, tsdbTimeline, within } from './providers'

/* API-Football v3 */
const af = afStandings([
  {
    league: {
      id: 39, name: 'Premier League', season: 2026,
      standings: [[
        { rank: 1, team: { id: 42, name: 'Arsenal', logo: 'https://media.api-sports.io/football/teams/42.png' }, points: 27, goalsDiff: 15, group: 'Premier League', form: 'WWWDW', all: { played: 10, win: 9, draw: 0, lose: 1, goals: { for: 22, against: 7 } } },
        { rank: 2, team: { id: 51, name: 'Brighton', logo: 'https://media.api-sports.io/football/teams/51.png' }, points: 22, goalsDiff: 8, group: 'Premier League', form: 'WDWWL', all: { played: 10, win: 7, draw: 1, lose: 2, goals: { for: 19, against: 11 } } },
      ]],
    },
  },
])
assert.equal(af.name, 'Premier League')
assert.deepEqual(af.items[0], { pos: 1, team: 'Arsenal', logo: 'https://media.api-sports.io/football/teams/42.png', p: 10, w: 9, d: 0, l: 1, gf: 22, ga: 7, pts: 27, form: 'WWWDW' })

const fx = afFixtures([
  { fixture: { id: 1001, date: '2026-11-28T15:00:00+00:00', status: { long: 'Second Half', short: '2H', elapsed: 90, extra: 3 } }, league: { id: 39, name: 'Premier League' }, teams: { home: { name: 'Arsenal' }, away: { name: 'Chelsea' } }, goals: { home: 2, away: 1 } },
  { fixture: { id: 1000, date: '2026-11-28T12:30:00+00:00', status: { short: 'FT', elapsed: 90 } }, league: { id: 39 }, teams: { home: { name: 'Everton' }, away: { name: 'Leeds' } }, goals: { home: 0, away: 0 } },
  { fixture: { id: 1002, date: '2026-11-29T16:30:00+00:00', status: { short: 'NS', elapsed: null } }, league: { id: 39 }, teams: { home: { name: 'Liverpool' }, away: { name: 'Man City' } }, goals: { home: null, away: null } },
  { fixture: { id: 1003, date: '2026-11-28T15:00:00+00:00', status: { short: 'HT', elapsed: 45 } }, league: { id: 39 }, teams: { home: { name: 'Fulham' }, away: { name: 'Spurs' } }, goals: { home: 1, away: 1 } },
])
assert.deepEqual(fx.items.map((m) => [m.id, m.status, m.minute, m.hs, m.as]), [
  ['1000', 'ft', undefined, 0, 0],
  ['1001', 'live', "90+3'", 2, 1],
  ['1003', 'ht', 'HT', 1, 1],
  ['1002', 'scheduled', undefined, undefined, undefined],
])
assert.equal(fx.items[0].kickoff, '2026-11-28T12:30:00.000Z')

// Errors arrive with HTTP 200.
assert.equal(apiSportsErrors({ errors: [] }), null)
assert.ok(apiSportsErrors({ errors: { requests: 'You have reached the request limit for the day, Go to https://dashboard.api-football.com to upgrade your plan.' } }) instanceof DayLimit)
assert.ok(apiSportsErrors({ errors: { rateLimit: 'Too many requests. Your rate limit is 10 requests per minute.' } }) instanceof RateLimited)
assert.ok(apiSportsErrors({ errors: { plan: 'Free plans do not have access to this season, try from 2022 to 2024.' } }) instanceof Unsupported)
const token = apiSportsErrors({ errors: { token: 'Error/Missing application key. Go to https://www.api-football.com/documentation-v3 to learn how to get your API application key.' } })
assert.ok(token && !(token instanceof Unsupported) && !(token instanceof DayLimit) && !(token instanceof RateLimited))

/* API-Basketball v1 */
const ab = abStandings([
  [
    { position: 1, stage: 'NBA - Regular Season', group: { name: 'Western Conference', points: null }, team: { id: 1, name: 'Oklahoma City Thunder', logo: 'https://media.api-sports.io/basketball/teams/1.png' }, league: { id: 12, name: 'NBA', season: '2026-2027' }, games: { played: 16, win: { total: 14, percentage: '0.875' }, lose: { total: 2, percentage: '0.125' } }, points: { for: 1900, against: 1700 }, form: 'WWWLW', description: null },
  ],
  [
    { position: 1, stage: 'NBA - Regular Season', group: { name: 'Eastern Conference', points: null }, team: { id: 2, name: 'Cleveland Cavaliers' }, league: { id: 12, name: 'NBA' }, games: { played: 16, win: { total: 12, percentage: '0.750' }, lose: { total: 4 } }, points: { for: 1850, against: 1720 }, form: null },
  ],
])
assert.equal(ab.name, 'NBA')
assert.deepEqual(ab.items.map((r) => [r.team, r.w, r.l, r.pct, r.group]), [['Oklahoma City Thunder', 14, 2, 0.875, 'Western Conference'], ['Cleveland Cavaliers', 12, 4, 0.75, 'Eastern Conference']])

const games = abGames([
  { id: 5001, date: '2026-11-28T00:30:00+00:00', status: { long: 'Quarter 3', short: 'Q3', timer: '7' }, league: { id: 12, name: 'NBA' }, teams: { home: { name: 'Miami Heat' }, away: { name: 'Boston Celtics' } }, scores: { home: { quarter_1: 25, total: 78 }, away: { quarter_1: 30, total: 81 } } },
  { id: 5000, date: '2026-11-27T23:00:00+00:00', status: { long: 'Game Finished', short: 'FT', timer: null }, league: { id: 12 }, teams: { home: { name: 'New York Knicks' }, away: { name: 'Chicago Bulls' } }, scores: { home: { total: 112 }, away: { total: 104 } } },
  { id: 5002, date: '2026-11-28T03:00:00+00:00', status: { long: 'Not Started', short: 'NS', timer: null }, league: { id: 12 }, teams: { home: { name: 'LA Lakers' }, away: { name: 'Phoenix Suns' } }, scores: { home: { total: null }, away: { total: null } } },
])
assert.deepEqual(games.items.map((m) => [m.id, m.status, m.minute, m.hs, m.as]), [
  ['5000', 'ft', undefined, 112, 104],
  ['5001', 'live', "Q3 7'", 78, 81],
  ['5002', 'scheduled', undefined, undefined, undefined],
])
assert.equal(within(games.items, 1, 1, new Date('2026-11-28T01:00:00Z').getTime()).length, 3)
assert.equal(within(games.items, 0.05, 0, new Date('2026-11-28T01:00:00Z').getTime()).length, 1)

/* Football-Data v4 */
const fd = fdStandings({
  competition: { id: 2021, name: 'Premier League', code: 'PL' },
  standings: [
    { stage: 'REGULAR_SEASON', type: 'TOTAL', group: null, table: [{ position: 1, team: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS', crest: 'https://crests.football-data.org/57.png' }, playedGames: 10, form: 'W,W,D,W,W', won: 9, draw: 0, lost: 1, points: 27, goalsFor: 22, goalsAgainst: 7, goalDifference: 15 }] },
    { stage: 'REGULAR_SEASON', type: 'HOME', group: null, table: [{ position: 1, team: { name: 'Should not appear' }, playedGames: 5 }] },
  ],
})
assert.deepEqual(fd.items, [{ pos: 1, team: 'Arsenal', logo: 'https://crests.football-data.org/57.png', p: 10, w: 9, d: 0, l: 1, gf: 22, ga: 7, pts: 27, form: 'WWDWW' }])

const fm = fdMatches({
  competition: { name: 'Premier League', code: 'PL' },
  matches: [
    { id: 9002, utcDate: '2026-11-28T15:00:00Z', status: 'IN_PLAY', minute: 67, homeTeam: { name: 'Chelsea FC', shortName: 'Chelsea' }, awayTeam: { name: 'Everton FC', shortName: 'Everton' }, score: { winner: null, fullTime: { home: 1, away: 0 }, halfTime: { home: 1, away: 0 } } },
    { id: 9001, utcDate: '2026-11-28T12:30:00Z', status: 'FINISHED', homeTeam: { name: 'Liverpool FC', shortName: 'Liverpool' }, awayTeam: { name: 'Brighton & Hove Albion FC', shortName: 'Brighton Hove' }, score: { winner: 'HOME_TEAM', fullTime: { home: 3, away: 1 } } },
    { id: 9003, utcDate: '2026-11-29T14:00:00Z', status: 'TIMED', homeTeam: { name: 'Manchester City FC', shortName: 'Man City' }, awayTeam: { name: 'Arsenal FC', shortName: 'Arsenal' }, score: { fullTime: { home: null, away: null } } },
    { id: 9004, utcDate: '2026-11-28T15:00:00Z', status: 'PAUSED', homeTeam: { shortName: 'Fulham' }, awayTeam: { shortName: 'Spurs' }, score: { fullTime: { home: 0, away: 0 } } },
  ],
})
assert.deepEqual(fm.items.map((m) => [m.id, m.comp, m.status, m.minute, m.hs, m.as]), [
  ['9001', 'PL', 'ft', undefined, 3, 1],
  ['9002', 'PL', 'live', "67'", 1, 0],
  ['9004', 'PL', 'ht', 'HT', 0, 0],
  ['9003', 'PL', 'scheduled', undefined, undefined, undefined],
])

/* TheSportsDB (samples trimmed from real v1 answers with the test key, and v2's published examples) */
const tsRow = (rank: number, team: string, played: number, win: number, draw: number, loss: number, gf: number, ga: number, points: number, form: string) => ({
  idStanding: String(10202263 + rank), intRank: String(rank), idTeam: '1336' + rank, strTeam: team, strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/uyhbfe1612467038.png/tiny',
  idLeague: '4328', strLeague: 'English Premier League', strSeason: '2026-2027', strGroup: 'Premier League', strForm: form, strDescription: 'Promotion - Champions League (League phase)',
  intPlayed: String(played), intWin: String(win), intLoss: String(loss), intDraw: String(draw), intGoalsFor: String(gf), intGoalsAgainst: String(ga), intGoalDifference: String(gf - ga), intPoints: String(points), dateUpdated: '2026-12-08 04:16:01',
})
const tt = tsdbTable({ table: [tsRow(2, 'Manchester City', 14, 8, 3, 3, 27, 17, 27, 'DWDDL'), tsRow(1, 'Arsenal', 14, 9, 4, 1, 21, 11, 31, 'DDDDW')] }, 'football')
assert.equal(tt.name, 'English Premier League')
// No badge: the row does not say its artwork is cleared (strCreativeCommons). One group: dropped.
assert.deepEqual(tt.items[0], { pos: 1, team: 'Arsenal', logo: undefined, p: 14, w: 9, d: 4, l: 1, gf: 21, ga: 11, pts: 31, pct: undefined, form: 'DDDDW' })
assert.equal(tt.items[1].team, 'Manchester City')
assert.equal(tsdbTable({ tables: [{ ...tsRow(1, 'A', 1, 1, 0, 0, 1, 0, 3, 'W'), strCreativeCommons: 'Yes' }] }).items[0].logo, 'https://r2.thesportsdb.com/images/media/team/badge/uyhbfe1612467038.png/tiny')
assert.equal(tsdbTable({ table: [{ ...tsRow(1, 'A', 1, 1, 0, 0, 1, 0, 3, 'W'), strCreativeCommons: 'Unknown' }] }).items[0].logo, undefined)
assert.equal(tsdbTable({ table: [{ ...tsRow(1, 'A', 1, 1, 0, 0, 1, 0, 3, 'W'), strCreativeCommons: 'No' }] }).items[0].logo, undefined)
assert.deepEqual(tsdbTable(null).items, []) // the test key answers some tables with an empty body
// Win-rate sports: pts is wins, pct the win rate, a tie counting half.
const nfl = tsdbTable({ table: [{ intRank: '1', strTeam: 'Kansas City Chiefs', intPlayed: '13', intWin: '10', intDraw: '1', intLoss: '2', intPoints: '0', strGroup: 'AFC West' }, { intRank: '1', strTeam: 'Detroit Lions', intPlayed: '13', intWin: '11', intDraw: '0', intLoss: '2', strGroup: 'NFC North' }] }, 'american-football')
assert.deepEqual(nfl.items.map((r) => [r.team, r.pts, r.pct, r.group]), [['Kansas City Chiefs', 10, 0.808, 'AFC West'], ['Detroit Lions', 11, 0.846, 'NFC North']])

const tsEvent = (o: Record<string, unknown>) => ({
  idEvent: '2494134', idAPIfootball: '1557506', strTimestamp: '2026-12-06T16:30:00', strEvent: 'Tottenham Hotspur vs Arsenal', strSport: 'Soccer', idLeague: '4328', strLeague: 'English Premier League',
  strSeason: '2026-2027', strHomeTeam: 'Tottenham Hotspur', strAwayTeam: 'Arsenal', intHomeScore: '1', intAwayScore: '1', dateEvent: '2026-12-06', strTime: '16:30:00',
  strHomeTeamBadge: 'https://r2.thesportsdb.com/images/media/team/badge/dfyfhl1604094109.png', strAwayTeamBadge: 'https://r2.thesportsdb.com/images/media/team/badge/uyhbfe1612467038.png', strStatus: 'FT', strPostponed: 'no', ...o,
})
const at = new Date('2026-12-10T12:00:00Z').getTime()
const te = tsdbEvents({ events: [
  tsEvent({ idEvent: '2494140', strTimestamp: '2026-12-12T15:00:00', strHomeTeam: 'Fulham', strAwayTeam: 'Brentford', intHomeScore: null, intAwayScore: null, strStatus: 'NS' }),
  tsEvent({}),
  tsEvent({ idEvent: '2494141', strTimestamp: '2026-12-13T15:00:00', strHomeTeam: 'Everton', strAwayTeam: 'Leeds United', intHomeScore: null, intAwayScore: null, strStatus: 'NS', strPostponed: 'yes' }),
  tsEvent({ idEvent: '999', strHomeTeam: '', strAwayTeam: '' }), // a race or tournament: no teams
] }, at)
assert.equal(te.name, 'English Premier League')
assert.equal(te.sport, 'football')
assert.deepEqual(te.items.map((m) => [m.id, m.comp, m.kickoff, m.status, m.hs, m.as, m.homeLogo]), [
  ['2494134', '4328', '2026-12-06T16:30:00.000Z', 'ft', 1, 1, undefined],
  ['2494140', '4328', '2026-12-12T15:00:00.000Z', 'scheduled', undefined, undefined, undefined],
  ['2494141', '4328', '2026-12-13T15:00:00.000Z', 'postponed', undefined, undefined, undefined],
])

// v2 live scores: no strTimestamp, the minute in strProgress, codes by sport.
const live = (o: Record<string, unknown>) => ({ idLiveScore: '269966122', idEvent: '2244336', strSport: 'Soccer', idLeague: '4328', strLeague: 'English Premier League', strHomeTeam: 'Chelsea', strAwayTeam: 'Everton', intHomeScore: '1', intAwayScore: '0', strStatus: '2H', strProgress: '60', strEventTime: '11:00:00', dateEvent: '2026-12-10', updated: '2026-12-10 12:01:22', ...o })
const tl = tsdbEvents({ livescore: [
  live({}),
  live({ idEvent: '2', strStatus: 'HT', strProgress: '' }),
  live({ idEvent: '3', strSport: 'Basketball', idLeague: '4387', strStatus: 'Q3', strProgress: '7', strEventTime: '01:00', intHomeScore: '78', intAwayScore: '81' }),
  live({ idEvent: '4', strSport: 'Ice Hockey', idLeague: '4380', strStatus: 'AOT', strProgress: '', intHomeScore: '3', intAwayScore: '4' }),
  live({ idEvent: '5', strSport: 'Baseball', idLeague: '4424', strStatus: 'Bottom 7th', intHomeScore: '2', intAwayScore: '2' }),
] }, at)
assert.deepEqual(tl.items.map((m) => [m.id, m.kickoff, m.status, m.minute, m.hs, m.as]), [
  ['3', '2026-12-10T01:00:00.000Z', 'live', "Q3 7'", 78, 81],
  ['2', '2026-12-10T11:00:00.000Z', 'ht', 'HT', 1, 0],
  ['2244336', '2026-12-10T11:00:00.000Z', 'live', "60'", 1, 0],
  ['4', '2026-12-10T11:00:00.000Z', 'ft', undefined, 3, 4],
  ['5', '2026-12-10T11:00:00.000Z', 'live', undefined, 2, 2],
])
assert.equal(tsdbEvents({ schedule: [tsEvent({})] }).items.length, 1) // v2 schedule
assert.deepEqual(tsdbEvents({ events: null }).items, [])
assert.equal(tsdbKickoff({ dateEvent: '2026-12-10', strEventTime: '19:45' }), '2026-12-10T19:45:00.000Z')
assert.equal(tsdbKickoff({ strTimestamp: '2026-12-10T19:45:00+00:00' }), '2026-12-10T19:45:00.000Z')
// Unknown code with scores: in play near the start, finished long after it.
assert.equal(tsdbStatus({ strStatus: 'Weird', intHomeScore: '1', intAwayScore: '0', strTimestamp: '2026-12-10T11:00:00' }, at), 'live')
assert.equal(tsdbStatus({ strStatus: 'Weird', intHomeScore: '1', intAwayScore: '0', strTimestamp: '2026-12-09T11:00:00' }, at), 'ft')
assert.equal(tsdbStatus({ strStatus: 'P2', intHomeScore: '1', intAwayScore: '0' }, at), 'live')
assert.equal(tsdbStatus({ strStatus: null }, at), 'scheduled')

assert.deepEqual(tsdbLeague({ leagues: [{ idLeague: '4328', strLeague: 'English Premier League', strSport: 'Soccer', strCurrentSeason: '2026-2027', strCreativeCommons: null }] }), { name: 'English Premier League', sport: 'football', season: '2026-2027' })
assert.deepEqual(tsdbLeague({ lookup: [{ strLeague: 'NBA', strSport: 'Basketball', strCurrentSeason: '2026-2027' }] }), { name: 'NBA', sport: 'basketball', season: '2026-2027' })
assert.deepEqual(['Soccer', 'Ice Hockey', 'American Football', 'Rugby Union', 'Handball', ''].map(tsdbSport), ['football', 'ice-hockey', 'american-football', 'rugby', 'other', undefined])
assert.ok(byWinRate('baseball') && !byWinRate('ice-hockey'))
assert.equal(theSportsDbId('39'), '4328')
assert.equal(theSportsDbId('4391'), '4391')

// Errors: 429 pauses for a minute; a refused key (as v1 and v2 answer it) is a plan refusal.
const slow = tsdbProblem(429, null)
assert.ok(slow instanceof RateLimited && slow.retryAfterS === 60)
assert.equal((tsdbProblem(429, null, 90) as RateLimited).retryAfterS, 90)
const refused = tsdbProblem(400, { Message: 'Invalid Premium API key: Signup here: https://www.thesportsdb.com/pricing' })
assert.ok(refused instanceof KeyRefused && refused instanceof Unsupported)
assert.ok(tsdbProblem(401, null) instanceof KeyRefused)
const broken = tsdbProblem(502, null)
assert.ok(broken && !(broken instanceof Unsupported) && !(broken instanceof RateLimited) && broken.message === 'answered 502')
assert.equal(tsdbProblem(200, { table: [] }), null)
assert.equal(tsdbProblem(200, null), null)

// Our own per-minute allowance.
const mb = new MinuteBudget(2)
assert.equal(mb.take(0), 0)
assert.equal(mb.take(1000), 0)
assert.equal(mb.take(2000), 58000)
assert.equal(mb.take(60000), 0) // the first has aged out

/* Live polling */
const t0 = new Date('2026-11-28T15:00:00Z').getTime()
const w = matchWindows([{ id: 'a', comp: '39', kickoff: new Date(t0).toISOString(), status: 'scheduled', home: 'A', away: 'B' }, { id: 'b', comp: '39', kickoff: new Date(t0).toISOString(), status: 'scheduled', home: 'C', away: 'D' }, { id: 'c', comp: '39', kickoff: new Date(t0 - 86400000).toISOString(), status: 'ft', home: 'E', away: 'F' }], 125)
assert.equal(w.length, 2)
assert.equal(windowMinutes(w, t0 - 3600000, t0 + 86400000), 130) // overlapping windows count once
assert.equal(windowMinutes(w, t0 + 60 * 60000, t0 + 86400000), 65)
assert.equal(liveInterval(80, 10, 130), 2 * 60) // plenty left: every 2 minutes
assert.equal(liveInterval(20, 10, 130), 13 * 60) // 10 spare over 130 minutes
assert.equal(liveInterval(12, 12, 130), 15 * 60) // nothing spare: the slowest pace

/* Rounds (matchdays) */
assert.equal(roundNumber('Regular Season - 14'), 14)
assert.equal(roundNumber('38'), 38)
assert.equal(roundNumber('500'), 500) // TheSportsDB pre-season code, kept…
assert.ok(!isLeagueRound(500) && !isLeagueRound(160) && isLeagueRound(0) && isLeagueRound(14) && isLeagueRound(undefined)) // …and left out of tables
assert.equal(roundNumber('Final'), undefined)
assert.equal(fdMatches({ competition: { code: 'PL' }, matches: [{ id: 1, utcDate: '2026-08-16T14:00:00Z', status: 'FINISHED', matchday: 1, stage: 'REGULAR_SEASON', homeTeam: { shortName: 'Arsenal' }, awayTeam: { shortName: 'Wolves' }, score: { fullTime: { home: 2, away: 0 } } }] }).items[0].round, 1)
assert.equal(fdMatches({ competition: { code: 'CL' }, matches: [{ id: 2, utcDate: '2026-08-16T14:00:00Z', status: 'FINISHED', matchday: 1, stage: 'LAST_16', homeTeam: { shortName: 'A' }, awayTeam: { shortName: 'B' }, score: { fullTime: { home: 2, away: 0 } } }] }).items[0].round, undefined)
assert.equal(afFixtures([{ fixture: { id: 1, date: '2026-08-16T14:00:00+00:00', status: { short: 'FT' } }, league: { id: 39, round: 'Regular Season - 1' }, teams: { home: { name: 'A' }, away: { name: 'B' } }, goals: { home: 1, away: 0 } }]).items[0].round, 1)
assert.equal(tsdbEvents({ schedule: [tsEvent({ intRound: '15' })] }).items[0].round, 15)

/* Top scorers */
const sc = fdScorers({ competition: { name: 'Premier League' }, scorers: [
  { player: { name: 'Erling Haaland' }, team: { name: 'Manchester City FC', shortName: 'Man City' }, playedMatches: 14, goals: 15, assists: 2, penalties: 3 },
  { player: { name: 'Bukayo Saka' }, team: { shortName: 'Arsenal' }, playedMatches: 14, goals: 8, assists: null, penalties: null },
  { player: { name: 'Igor Thiago' }, team: { shortName: 'Brentford' }, playedMatches: 14, goals: 8, assists: 1, penalties: 2 },
  { player: { name: 'Danny Welbeck' }, team: { shortName: 'Brighton Hove' }, playedMatches: 13, goals: 6, assists: 0, penalties: 0 },
] })
assert.deepEqual(sc.items.map((r) => [r.rank, r.player, r.team, r.goals, r.assists]), [[1, 'Erling Haaland', 'Man City', 15, 2], [2, 'Bukayo Saka', 'Arsenal', 8, undefined], [2, 'Igor Thiago', 'Brentford', 8, 1], [4, 'Danny Welbeck', 'Brighton Hove', 6, 0]])
assert.deepEqual(afScorers([{ player: { name: 'Mohamed Salah' }, statistics: [{ team: { name: 'Liverpool' }, league: { name: 'Premier League' }, games: { appearences: 14 }, goals: { total: 9, assists: 5 }, penalty: { scored: 2 } }] }]).items, [{ rank: 1, player: 'Mohamed Salah', team: 'Liverpool', goals: 9, assists: 5, penalties: 2, played: 14 }])
assert.deepEqual(rankScorers([{ player: 'A', team: 'X', goals: 3 }, { player: 'B', team: 'X', goals: 3 }, { player: 'C', team: 'X', goals: 3 }, { player: 'D', team: 'X', goals: 1 }]).map((r) => r.rank), [1, 1, 1, 4])

/* TheSportsDB match detail (v2 published examples) */
const stat = (strStat: string, intHome: string, intAway: string) => ({ idStatistic: '261675', idEvent: '1937584', strEvent: 'Malmo FF vs Kalmar FF', strStat, intHome, intAway })
assert.deepEqual(tsdbStats({ lookup: [stat('Shots on Goal', '10', '1'), stat('Total Shots', '24', '3'), stat('Ball Possession', '67%', '33%'), stat('expected_goals', '3', '0'), stat('Yellow Cards', '0', '0'), stat('Passes %', '92', '83')] }), [
  { name: 'Possession', home: 67, away: 33, unit: '%' },
  { name: 'Shots', home: 24, away: 3 },
  { name: 'Shots on target', home: 10, away: 1 },
  { name: 'Yellow cards', home: 0, away: 0 },
  { name: 'Pass accuracy', home: 92, away: 83, unit: '%' },
])
assert.deepEqual(tsdbStats(null), [])
const tline = (o: Record<string, unknown>) => ({ idTimeline: '1145059', idEvent: '1937584', strTimeline: 'Goal', strTimelineDetail: 'Normal Goal', strHome: 'Yes', strPlayer: 'Hugo Bolin', strAssist: 'Busanello', intTime: '4', strTeam: 'Malmo FF', ...o })
assert.deepEqual(tsdbTimeline({ lookup: [
  tline({ intTime: '31', strPlayer: 'Erik Botheim', strAssist: 'Isaac Kiese Thelin' }),
  tline({}),
  tline({ strTimeline: 'subst', strTimelineDetail: 'A. Gersbach', strHome: 'No', strPlayer: 'Arash Motaraghebjafarpour', strAssist: 'Alex Gersbach', intTime: '35' }),
  tline({ strTimeline: 'Card', strTimelineDetail: 'Yellow Card', strHome: 'No', strPlayer: 'Kalmar Six', strAssist: '', intTime: '40' }),
  tline({ strTimelineDetail: 'Own Goal', strHome: 'No', strPlayer: 'Kalmar Two', strAssist: '', intTime: '50' }),
  tline({ strTimelineDetail: 'Penalty', intTime: '88', strAssist: '' }),
  tline({ strPlayer: '', intTime: '89' }), // no player: dropped
] }).map((t) => [t.minute, t.kind, t.side, t.player, t.assist]), [
  [4, 'goal', 'home', 'Hugo Bolin', 'Busanello'],
  [31, 'goal', 'home', 'Erik Botheim', 'Isaac Kiese Thelin'],
  [35, 'sub', 'away', 'Arash Motaraghebjafarpour', 'Alex Gersbach'],
  [40, 'yellow', 'away', 'Kalmar Six', undefined],
  [50, 'own-goal', 'away', 'Kalmar Two', undefined],
  [88, 'penalty', 'home', 'Hugo Bolin', undefined],
])
assert.deepEqual(tsdbLineup({ lookup: [
  { idLineup: '438003', strPosition: 'Goalkeeper', strHome: 'Yes', strSubstitute: 'No', intSquadNumber: '27', strCutout: 'https://www.thesportsdb.com/images/media/player/cutout/idi9ro1632998859.png', strPlayer: 'Johan Dahlin' },
  { idLineup: '438009', strPosition: 'Forward', strHome: 'No', strSubstitute: 'Yes', intSquadNumber: null, strPlayer: 'Bench Player' },
] }), [{ side: 'home', player: 'Johan Dahlin', number: 27, position: 'Goalkeeper', sub: false }, { side: 'away', player: 'Bench Player', number: undefined, position: 'Forward', sub: true }])
assert.deepEqual(partsDue(undefined), ['timeline', 'stats', 'lineup'])
assert.deepEqual(partsDue({ lineup: [{ side: 'home', player: 'X', sub: false }] }), ['timeline', 'stats'])
const used = new MinuteBudget(5)
used.take(0)
used.take(30000)
assert.equal(used.used(40000), 2)
assert.equal(used.used(70000), 1)

/* Live diffing: what is pushed to open pages */
const m0 = (o: Partial<Match>): Match => ({ id: '9002', comp: 'PL', kickoff: '2026-12-12T15:00:00.000Z', status: 'scheduled', home: 'Chelsea', away: 'Everton', homeLogo: 'https://crests.football-data.org/61.png', ...o })
const before = [m0({}), m0({ id: '9003', home: 'Fulham', away: 'Spurs', status: 'live', minute: "44'", hs: 0, as: 0 }), m0({ id: '9004', home: 'Leeds', away: 'Wolves', status: 'live', minute: "88'", hs: 2, as: 1 }), m0({ id: '9005', home: 'A', away: 'B', status: 'live', minute: "60'", hs: 1, as: 1 }), m0({ id: '9006', home: 'C', away: 'D', status: 'live', minute: "70'", hs: 2, as: 0 })]
const after = [m0({ status: 'live', minute: "1'", hs: 0, as: 0 }), m0({ id: '9003', home: 'Fulham', away: 'Spurs', status: 'ht', minute: 'HT', hs: 0, as: 1 }), m0({ id: '9004', home: 'Leeds', away: 'Wolves', status: 'ft', hs: 2, as: 1 }), m0({ id: '9005', home: 'A', away: 'B', status: 'live', minute: "61'", hs: 1, as: 1 }), m0({ id: '9006', home: 'C', away: 'D', status: 'live', minute: "72'", hs: 1, as: 0 })]
const dl = diffMatches(before, after)
assert.deepEqual(dl.patches.map((p) => [p.id, p.status, p.minute, p.hs, p.as]), [['9002', 'live', "1'", 0, 0], ['9003', 'ht', 'HT', 0, 1], ['9004', 'ft', undefined, 2, 1], ['9005', 'live', "61'", 1, 1], ['9006', 'live', "72'", 1, 0]])
assert.ok(dl.patches.every((p) => !('homeLogo' in p))) // pushed without badges
assert.deepEqual(dl.events, [{ id: '9002', kind: 'kickoff' }, { id: '9003', kind: 'ht' }, { id: '9003', kind: 'goal', side: 'away' }, { id: '9004', kind: 'ft' }, { id: '9006', kind: 'correction' }])
assert.deepEqual(diffMatches(after, after), { patches: [], events: [] })
assert.deepEqual(diffMatches([m0({ status: 'ht', minute: 'HT', hs: 1, as: 0 })], [m0({ status: 'live', minute: "46'", hs: 1, as: 0 })]).events, [{ id: '9002', kind: 'resume' }])
assert.deepEqual(diffMatches([m0({})], [m0({ status: 'postponed' })]).events, [{ id: '9002', kind: 'postponed' }])
// Kick-off missed between two polls: a goal already in counts as a goal.
assert.deepEqual(diffMatches([m0({})], [m0({ status: 'live', minute: "7'", hs: 1, as: 0 })]).events, [{ id: '9002', kind: 'kickoff' }, { id: '9002', kind: 'goal', side: 'home' }])

/* Analytics: a small league, six teams, three matchdays, and one rearranged game */
const R = (id: string, day: string, round: number, home: string, hs: number, as: number, away: string): Result => ({ id, kickoff: `${day}T15:00:00.000Z`, round, home, away, hs, as })
const season: Result[] = [
  R('1', '2026-08-16', 1, 'Arsenal', 2, 0, 'Wolves'), R('2', '2026-08-16', 1, 'Chelsea', 1, 1, 'Leeds'), R('3', '2026-08-17', 1, 'Everton', 0, 3, 'Fulham'),
  R('4', '2026-08-23', 2, 'Wolves', 1, 1, 'Chelsea'), R('5', '2026-08-23', 2, 'Leeds', 0, 4, 'Arsenal'),
  R('7', '2026-08-30', 3, 'Arsenal', 1, 2, 'Chelsea'), R('8', '2026-08-30', 3, 'Fulham', 2, 2, 'Leeds'), R('9', '2026-08-30', 3, 'Wolves', 3, 1, 'Everton'),
  // Matchday 2's Fulham v Everton, moved a month: counted when it was played, after matchday 3.
  R('6', '2026-09-27', 2, 'Fulham', 1, 0, 'Everton'),
]
const st = teamStats(season, 'football')
const ars = st.get('Arsenal')!
assert.deepEqual(ars.all, { p: 3, w: 2, d: 0, l: 1, gf: 7, ga: 2, pts: 6 })
assert.deepEqual(ars.home, { p: 2, w: 1, d: 0, l: 1, gf: 3, ga: 2, pts: 3 })
assert.deepEqual(ars.away, { p: 1, w: 1, d: 0, l: 0, gf: 4, ga: 0, pts: 3 })
assert.deepEqual(ars.form, ['W', 'W', 'L'])
assert.equal(ars.ppg, 2)
assert.equal(ars.gfPer, 2.33)
assert.equal(ars.cleanSheets, 2)
assert.equal(ars.failedToScore, 0)
assert.deepEqual([ars.biggestWin?.id, ars.biggestWin?.gf, ars.biggestWin?.ga, ars.biggestWin?.venue], ['5', 4, 0, 'A'])
assert.equal(ars.heaviestDefeat?.opp, 'Chelsea')
assert.deepEqual(ars.runs, { wins: 0, unbeaten: 0, winless: 1, losses: 1 })
assert.deepEqual(ars.last.map((g) => g.id), ['7', '5', '1'])
const ful = st.get('Fulham')!
assert.deepEqual(ful.runs, { wins: 1, unbeaten: 3, winless: 0, losses: 0 })
const eve = st.get('Everton')!
assert.deepEqual([eve.failedToScore, eve.cleanSheets, eve.winRate], [2, 0, 0])
assert.equal(teamStats(season, 'basketball').get('Arsenal')!.all.pts, null) // no points outside football
assert.equal(st.get('Chelsea')!.winRate, 0.667) // a draw counts half

const lg = leagueSummary(season)!
assert.deepEqual([lg.matches, lg.goals, lg.goalsPerGame, lg.homeWins, lg.draws, lg.awayWins], [9, 25, 2.78, 33, 33, 33])
assert.equal(lg.biggestWin?.id, '5')
assert.equal(lg.highestScoring?.id, '5')
assert.equal(leagueSummary([]), null)

const sRow = (pos: number, team: string, p: number, pts: number, o: Partial<Standing> = {}): Standing => ({ pos, team, p, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts, ...o })
const tbl = [sRow(1, 'Fulham', 3, 7), sRow(2, 'Arsenal', 3, 6), sRow(3, 'Chelsea', 3, 5), sRow(4, 'Wolves', 3, 4), sRow(5, 'Leeds', 3, 2), sRow(6, 'Everton', 3, 0)]
const ph = positionHistory(season, tbl, 'football')!
assert.equal(ph.basis, 'matchday')
assert.deepEqual(ph.labels, [1, 2, 3])
const line = (t: string) => ph.series.find((s) => s.team === t)!
// MD1: Fulham ahead on goal difference. MD2: Fulham's game was moved, so Arsenal lead. The last point
// counts every game played so far (the moved one too), so it matches today's table.
assert.deepEqual(line('Arsenal').pos, [2, 1, 2])
assert.deepEqual(line('Arsenal').pts, [3, 6, 6])
assert.deepEqual(line('Fulham').pts, [3, 3, 7])
assert.deepEqual(line('Everton').pos, [6, 6, 6])
assert.deepEqual(ph.adjusted, [])
// Played within a week of its matchday, the game counts there.
const inWeek = season.map((r) => (r.id === '6' ? { ...r, kickoff: '2026-08-24T19:00:00.000Z' } : r))
const ph2 = positionHistory(inWeek, tbl, 'football')!
assert.deepEqual(ph2.series.find((s) => s.team === 'Fulham')!.pts, [3, 6, 7])
assert.deepEqual(ph2.adjusted, [])
// A points deduction shows as a difference with the official table.
assert.deepEqual(positionHistory(inWeek, tbl.map((r) => (r.team === 'Leeds' ? { ...r, pts: -4 } : r)), 'football')!.adjusted, ['Leeds'])
// Refused: results missing a game, a team not in the table, no matchdays, or not football.
assert.equal(positionHistory(inWeek.slice(1), tbl, 'football'), null)
assert.equal(positionHistory(inWeek.map((r) => ({ ...r, round: undefined })), tbl, 'football'), null)
assert.equal(positionHistory(inWeek, tbl, 'basketball'), null)

const snaps = snapshotHistory([
  { day: '2026-12-09', rows: [sRow(1, 'Arsenal', 14, 31), sRow(2, 'Man City', 14, 27)] },
  { day: '2026-12-08', rows: [sRow(1, 'Man City', 13, 27), sRow(2, 'Arsenal', 13, 28)] },
  { day: '2026-12-10', rows: [sRow(1, 'Arsenal', 15, 34), sRow(2, 'Man City', 15, 27), sRow(3, 'Liverpool', 15, 26)] },
])!
assert.deepEqual(snaps.labels, ['2026-12-08', '2026-12-09', '2026-12-10'])
assert.deepEqual(snaps.series.map((s) => [s.team, s.pos]), [['Arsenal', [2, 1, 1]], ['Man City', [1, 2, 2]], ['Liverpool', [null, null, 3]]])
assert.equal(snapshotHistory([{ day: '2026-12-10', rows: [sRow(1, 'A', 1, 3)] }]), null)

const h2h = headToHead(season, 'Chelsea', 'Arsenal')
assert.deepEqual([h2h.meetings.map((r) => r.id), h2h.aWins, h2h.draws, h2h.bWins, h2h.aGoals, h2h.bGoals], [['7'], 1, 0, 0, 2, 1])
assert.equal(headToHead(season, 'Arsenal', 'Everton').meetings.length, 0)

// Projection: today's Premier League (from the live board, 10 December 2026), 20 teams, 14 games each.
const pl = [['Arsenal', 31], ['Man City', 27], ['Liverpool', 25], ['Brighton Hove', 24], ['Leeds United', 23], ['Brentford', 22], ['Chelsea', 22], ['Bournemouth', 22], ['Hull City', 21], ['Tottenham', 20], ['Aston Villa', 19], ['Newcastle', 19], ['Everton', 18], ['Coventry City', 15], ['Nottingham', 14], ['Fulham', 13], ['Ipswich Town', 12], ['Sunderland', 12], ['Man United', 11], ['Crystal Palace', 8]].map(([t, pts], i) => sRow(i + 1, t as string, 14, pts as number))
const pr = projection(pl, 'football')!
assert.equal(pr.gamesInSeason, 38)
assert.deepEqual(pr.rows[0], { team: 'Arsenal', pos: 1, p: 14, pts: 31, ppg: 2.21, projectedPts: 84, projectedPos: 1 })
assert.equal(pr.rows.at(-1)!.projectedPts, 22) // 8 + 8/14 × 24
assert.equal(projection(pl.map((r) => ({ ...r, p: 5 })), 'football'), null) // too early in the season
assert.equal(projection(pl, 'basketball'), null)
assert.equal(projection(pl.slice(0, 6), 'football'), null)

// Seasons: only results after the summer break count.
assert.deepEqual(currentSeason([{ kickoff: '2026-05-20T15:00:00Z' }, { kickoff: '2026-08-16T15:00:00Z' }, { kickoff: '2026-08-23T15:00:00Z' }]).map((r) => r.kickoff), ['2026-08-16T15:00:00Z', '2026-08-23T15:00:00Z'])

// A computed table, for a league whose provider gives none (TheSportsDB's NBA).
const nbaGames: Result[] = [
  { id: 'n1', kickoff: '2026-12-08T00:00:00.000Z', home: 'Indiana Pacers', away: 'Miami Heat', hs: 138, as: 110 },
  { id: 'n2', kickoff: '2026-12-08T00:30:00.000Z', home: 'Toronto Raptors', away: 'Charlotte Hornets', hs: 117, as: 111 },
  { id: 'n3', kickoff: '2026-12-08T01:00:00.000Z', home: 'New Orleans Pelicans', away: 'Golden State Warriors', hs: 119, as: 120 },
  { id: 'n4', kickoff: '2026-12-09T01:00:00.000Z', home: 'Miami Heat', away: 'Toronto Raptors', hs: 101, as: 99 },
]
const nb = computedTable(nbaGames, 'basketball', true)
assert.deepEqual(nb.map((r) => [r.group, r.pos, r.team, r.w, r.l, r.pct]), [
  ['Eastern Conference', 1, 'Indiana Pacers', 1, 0, 1],
  ['Eastern Conference', 2, 'Miami Heat', 1, 1, 0.5],
  ['Eastern Conference', 3, 'Toronto Raptors', 1, 1, 0.5],
  ['Eastern Conference', 4, 'Charlotte Hornets', 0, 1, 0],
  ['Western Conference', 1, 'Golden State Warriors', 1, 0, 1],
  ['Western Conference', 2, 'New Orleans Pelicans', 0, 1, 0],
])
assert.equal(nb[0].pts, 1) // wins, for win-rate sports
assert.equal(computedTable(nbaGames, 'basketball', false)[0].group, undefined)
const fb = computedTable(season, 'football')
assert.deepEqual(fb.slice(0, 2).map((r) => [r.pos, r.team, r.pts, r.form]), [[1, 'Fulham', 7, 'WDW'], [2, 'Arsenal', 6, 'WWL']])
// TheSportsDB's NBA times are UTC: 7pm in New York is midnight UTC, kept as given.
assert.equal(tsdbKickoff({ strTimestamp: '2026-12-08T00:00:00', dateEvent: '2026-12-08', strTime: '00:00:00' }), '2026-12-08T00:00:00.000Z')

/* Clubs: football-data.org /competitions/PL/teams and TheSportsDB search_all_teams, as their answers are shaped */
const fdt = fdTeams({ competition: { name: 'Premier League' }, teams: [
  { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS', crest: 'https://crests.football-data.org/57.png', founded: 1886, clubColors: 'Red / White', venue: 'Emirates Stadium',
    coach: { id: 1, name: 'Mikel Arteta', nationality: 'Spain' },
    squad: [{ id: 1, name: 'David Raya', position: 'Goalkeeper', dateOfBirth: '1995-09-15', nationality: 'Spain' }, { id: 2, name: 'Bukayo Saka', position: 'Right Winger', dateOfBirth: '2001-09-05T00:00:00Z', nationality: 'England' }, { id: 3, name: '', position: 'Defence' }, { id: 4, name: 'A Trialist', position: null, dateOfBirth: null, nationality: null }] },
  { id: 61, name: 'Chelsea FC', shortName: 'Chelsea', tla: 'CHE', founded: null, venue: null, coach: { name: null }, squad: null },
  { id: 0, name: '', shortName: '' },
] })
assert.equal(fdt.items.length, 2)
assert.deepEqual(fdt.items[0], { team: 'Arsenal', name: 'Arsenal FC', code: 'ARS', founded: 1886, venue: 'Emirates Stadium', colours: 'Red / White', coach: { name: 'Mikel Arteta', nationality: 'Spain' },
  squad: [{ name: 'David Raya', position: 'Goalkeeper', nationality: 'Spain', born: '1995-09-15' }, { name: 'Bukayo Saka', position: 'Right Winger', nationality: 'England', born: '2001-09-05' }, { name: 'A Trialist', position: undefined, nationality: undefined, born: undefined }] })
// Nothing given, nothing made up: no coach, no ground, an empty squad.
assert.deepEqual(fdt.items[1], { team: 'Chelsea', name: 'Chelsea FC', code: 'CHE', founded: undefined, venue: undefined, colours: undefined, coach: undefined, squad: [] })
const tst = tsdbTeams({ teams: [
  { idTeam: '134860', strTeam: 'Boston Celtics', strTeamShort: 'BOS', intFormedYear: '1946', strLeague: 'NBA', idLeague: '4387', strStadium: 'TD Garden', strLocation: 'Boston, Massachusetts', strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/x.png' },
  { idTeam: '1', strTeam: 'Some Other Side', intFormedYear: '0', idLeague: '4396' },
] }, '4387')
assert.deepEqual(tst.items, [{ team: 'Boston Celtics', id: '134860', code: 'BOS', founded: 1946, venue: 'TD Garden', city: 'Boston, Massachusetts', squad: [] }])
assert.deepEqual(tsdbTeams(null).items, [])

/* Half-time scores (football-data.org): kept once both are known, absent otherwise */
const fdh = fdMatches({ competition: { code: 'PL' }, matches: [
  { id: 1, utcDate: '2026-08-16T14:00:00Z', status: 'FINISHED', matchday: 1, stage: 'REGULAR_SEASON', homeTeam: { shortName: 'Arsenal' }, awayTeam: { shortName: 'Wolves' }, score: { fullTime: { home: 2, away: 0 }, halfTime: { home: 1, away: 0 } } },
  { id: 2, utcDate: '2026-08-16T16:30:00Z', status: 'IN_PLAY', matchday: 1, stage: 'REGULAR_SEASON', homeTeam: { shortName: 'Chelsea' }, awayTeam: { shortName: 'Leeds' }, score: { fullTime: { home: 1, away: 0 }, halfTime: { home: null, away: null } } },
  { id: 3, utcDate: '2026-08-17T14:00:00Z', status: 'TIMED', matchday: 1, stage: 'REGULAR_SEASON', homeTeam: { shortName: 'Everton' }, awayTeam: { shortName: 'Fulham' }, score: { fullTime: { home: null, away: null }, halfTime: { home: null, away: null } } },
] }).items
assert.deepEqual(fdh.map((m) => [m.hh, m.ha, 'hh' in m]), [[1, 0, true], [undefined, undefined, false], [undefined, undefined, false]])

/* One club's season: every game from its side, opponents by table place, goals by half */
assert.deepEqual([20, 18, 16, 15, 12, 9, 8].map(bandSize), [6, 6, 6, 5, 4, 3, 0])
// The small league above has six teams: too few to speak of a top and a bottom.
const small = clubSeason(season, 'Arsenal', tbl, 'football')
assert.equal(small.byRank, null)
assert.equal(small.halves, null)
assert.deepEqual(small.games.map((g) => [g.id, g.opp, g.venue, g.gf, g.ga, g.res, g.round, g.oppPos]), [['7', 'Chelsea', 'H', 1, 2, 'L', 3, 3], ['5', 'Leeds', 'A', 4, 0, 'W', 2, 5], ['1', 'Wolves', 'H', 2, 0, 'W', 1, 4]])
// A league of twelve: places 1 to 4 are the top, 9 to 12 the bottom. "Us" stand 5th.
const twelve = ['T1', 'T2', 'T3', 'T4', 'Us', 'M6', 'M7', 'M8', 'B9', 'B10', 'B11', 'B12'].map((t, i) => sRow(i + 1, t, 5, 0))
const usGames: Result[] = [
  R('a', '2026-08-16', 1, 'Us', 2, 1, 'T1'), R('b', '2026-08-23', 2, 'T2', 3, 0, 'Us'), R('c', '2026-08-30', 3, 'Us', 1, 1, 'M6'),
  R('d', '2026-09-06', 4, 'B12', 0, 4, 'Us'), R('e', '2026-09-13', 5, 'Us', 2, 2, 'B9'), R('f', '2026-09-13', 5, 'T3', 1, 0, 'T4'),
]
const ht = new Map([['a', { home: 0, away: 1 }], ['b', { home: 1, away: 0 }], ['c', { home: 1, away: 1 }], ['d', { home: 0, away: 2 }], ['e', { home: 3, away: 0 }]])
const us = clubSeason(usGames, 'Us', twelve, 'football', ht)
assert.deepEqual(us.games.map((g) => g.id), ['e', 'd', 'c', 'b', 'a'])
assert.deepEqual([us.byRank!.size, us.byRank!.band], [12, 4])
assert.deepEqual(us.byRank!.bands.map((b) => [b.key, b.from, b.to, b.split]), [
  ['top', 1, 4, { p: 2, w: 1, d: 0, l: 1, gf: 2, ga: 4, pts: 3 }],
  ['middle', 5, 8, { p: 1, w: 0, d: 1, l: 0, gf: 1, ga: 1, pts: 1 }],
  ['bottom', 9, 12, { p: 2, w: 1, d: 1, l: 0, gf: 6, ga: 2, pts: 4 }],
])
// Away at B12 the half-time score is read from the club's side (0–2 at home means 2–0 to "Us").
assert.deepEqual(us.games.find((g) => g.id === 'd')!.ht, { gf: 2, ga: 0 })
// 'e' says 3–0 at half time but ended 2–2: a fault in the data, left out, so four games carry a half-time score.
assert.equal(us.games.find((g) => g.id === 'e')!.ht, undefined)
assert.deepEqual(us.halves, { games: 4, of: 5, first: { gf: 3, ga: 3 }, second: { gf: 4, ga: 2 }, ahead: { p: 1, w: 1, d: 0, l: 0 }, level: { p: 1, w: 0, d: 1, l: 0 }, behind: { p: 2, w: 1, d: 0, l: 1 } })
// Conferences each start again at 1: no "top six" across them, and no opponent places.
const conf = clubSeason(usGames, 'Us', twelve.map((r, i) => ({ ...r, group: i % 2 ? 'East' : 'West' })), 'basketball')
assert.equal(conf.byRank, null)
assert.ok(conf.games.every((g) => g.oppPos === undefined))
// A club with no results yet: empty, never invented.
assert.deepEqual(clubSeason(usGames, 'Nobody', twelve, 'football'), { games: [], byRank: null, halves: null })

/* Squads from TheSportsDB: the parser, the daily cap, the weekly rotation, and that a failure stays inside squads */
// lookup_all_players as the test key answers it: players and staff in one list, far more fields than are read.
const tp = (o: Record<string, unknown>) => ({ idPlayer: '34393628', idTeam: '134860', strTeam: 'Boston Celtics', strSport: 'Basketball', strStatus: 'Active', strNumber: '77', strWage: '$1,320,000', strHeight: '7 ft 0 in', strCutout: 'https://r2.thesportsdb.com/images/media/player/cutout/x.png', strDescriptionEN: 'A long description.', ...o })
const squad = tsdbPlayers({ player: [
  tp({ strPlayer: 'Amari Williams', strPosition: 'Center', strNationality: 'England', dateBorn: '2002-01-28' }),
  tp({ strPlayer: 'Amile Jefferson', strPosition: 'Assistant Coach', strNationality: 'United States', dateBorn: '1993-05-07', strStatus: 'Coaching' }),
  tp({ strPlayer: 'Brad Stevens', strPosition: 'President', strNationality: 'United States', dateBorn: '1976-10-22', strStatus: 'Coaching' }),
  tp({ strPlayer: 'Derrick White', strPosition: 'Shooting Guard', strNationality: 'United States', dateBorn: '1994-07-02' }),
  tp({ strPlayer: 'No Details', strPosition: '', strNationality: null, dateBorn: '0000-00-00' }),
  tp({ strPlayer: 'Someone Else', idTeam: '134861', strPosition: 'Center' }),
  tp({ strPlayer: '', strPosition: 'Center' }),
] }, '134860')
// Four fields and nothing else; staff, another team's player and a nameless row are left out; a missing detail stays missing.
assert.deepEqual(squad, [
  { name: 'Amari Williams', position: 'Center', nationality: 'England', born: '2002-01-28' },
  { name: 'Derrick White', position: 'Shooting Guard', nationality: 'United States', born: '1994-07-02' },
  { name: 'No Details', position: undefined, nationality: undefined, born: '0000-00-00' },
])
assert.deepEqual(squad.map((p) => Object.keys(p).sort().join()), Array(3).fill('born,name,nationality,position'))
// Without a status the position decides: a coach is not a player.
assert.deepEqual(tsdbPlayers({ player: [{ strPlayer: 'A Coach', strPosition: 'Head Coach' }, { strPlayer: 'A Guard', strPosition: 'Point Guard' }] }).map((p) => p.name), ['A Guard'])
assert.deepEqual(tsdbPlayers(null), [])
assert.deepEqual(tsdbPlayers({ player: null }), [])

// The cap: the setting can lower it, never raise it; 0 is off; nonsense is the cap itself.
assert.equal(SQUAD_CAP, 30)
assert.deepEqual([30, 31, 500, 12, 0, -4, '8', '', 'lots', undefined, 7.9].map(squadCap), [30, 30, 30, 12, 0, 0, 8, 30, 30, 30, 7])
// A day: thirty are counted, the thirty-first is refused, and a limit above the cap changes nothing.
let dayState: SquadDay | null = null
let granted = 0
for (let i = 0; i < 40; i++) {
  const r = spendDay(dayState, '2026-12-28', 500)
  dayState = r.state
  if (r.ok) granted++
  if (i === 29) assert.ok(r.ok)
  if (i === 30) assert.ok(!r.ok)
}
assert.equal(granted, 30)
assert.deepEqual(dayState, { day: '2026-12-28', requests: 30, stopped: false })
// A new UTC day starts again at nothing.
assert.deepEqual(spendDay(dayState, '2026-12-29', 30), { ok: true, state: { day: '2026-12-29', requests: 1, stopped: false } })
// A lower limit (the setting, or the day's plan) is the one that holds; a stopped day grants nothing; nor does a limit of 0.
assert.ok(!spendDay({ day: 'd', requests: 5, stopped: false }, 'd', 5).ok && spendDay({ day: 'd', requests: 4, stopped: false }, 'd', 5).ok)
assert.ok(!spendDay({ day: 'd', requests: 1, stopped: true }, 'd', 30).ok)
assert.ok(!spendDay(null, 'd', 0).ok)
// The plan: a seventh of the teams a day in normal running (5 for the NBA), 15 while squads are missing, never over the cap or the setting.
assert.deepEqual([dailyPlan(30, 30, 0), dailyPlan(30, 30, 12), dailyPlan(30, 20, 0), dailyPlan(3, 30, 30), dailyPlan(500, 400, 0), dailyPlan(500, 400, 400), dailyPlan(0, 30, 30)], [5, 15, 3, 3, 30, 15, 0])

// Who is next. `t` is now; a week is the refresh age.
const tNow = Date.UTC(2026, 11, 28, 12)
const dAgo = (n: number) => tNow - n * 86400000
const sq = (team: string, o: Partial<SquadRow> = {}): SquadRow => ({ competition: '4387', team, teamId: `id-${team}`, fetchedAt: null, nextAt: 0, openedAt: null, ...o })
// Fetched within the week: not due, whoever opens it. Backing off after a failure: not due.
assert.equal(nextSquad([sq('Fresh', { fetchedAt: dAgo(6), openedAt: dAgo(0) }), sq('Backing off', { nextAt: tNow + 3600000 })], tNow), null)
// A team a reader opened since its last fetch goes before one never fetched, which goes before the longest unrefreshed.
const order = (list: SquadRow[]) => {
  const out: string[] = []
  let left = list
  for (let pick = nextSquad(left, tNow); pick; pick = nextSquad(left, tNow)) {
    out.push(pick.team)
    left = left.filter((r) => r !== pick)
  }
  return out
}
assert.deepEqual(order([sq('Old', { fetchedAt: dAgo(9) }), sq('Older', { fetchedAt: dAgo(20) }), sq('Never'), sq('Opened, stale', { fetchedAt: dAgo(8), openedAt: dAgo(1) }), sq('Opened long ago', { fetchedAt: dAgo(8), openedAt: dAgo(30) }), sq('Never, opened', { openedAt: dAgo(0) }), sq('No id', { teamId: '' })]),
  ['Never, opened', 'Opened, stale', 'Never', 'Older', 'Old', 'Opened long ago'])
// Thirty teams all fetched over a week: with the plan of five a day each comes round once a week.
assert.equal(Math.ceil(30 / dailyPlan(30, 30, 0)) <= 7, true)
assert.deepEqual([1, 2, 3, 4, 9].map(failWaitS), [86400, 2 * 86400, 4 * 86400, 7 * 86400, 7 * 86400])

// A pass, with everything it can touch written down. The engine's feeds are a separate thing it is never handed.
const feedsBefore = JSON.stringify([{ provider: 'thesportsdb', kind: 'live', next_at: '2026-12-28T12:01:00Z', fails: 0 }, { provider: 'thesportsdb', kind: 'standings', next_at: '2026-12-28T12:40:00Z', fails: 0 }])
const engineState = { feeds: JSON.parse(feedsBefore), providerPausedUntil: null as string | null }
const world = (fetch: SquadIO['fetch'], o: Partial<SquadIO> = {}) => {
  const did: string[] = []
  let day: SquadDay | null = null
  const io: SquadIO = {
    cap: 30,
    busy: () => false,
    rows: async () => [sq('Boston Celtics'), sq('Miami Heat')],
    spend: async (limit) => {
      const r = spendDay(day, '2026-12-28', limit)
      day = r.state
      did.push(r.ok ? 'spend' : 'refused')
      return r.ok
    },
    fetch: async (id) => {
      did.push(`fetch ${id}`)
      return fetch(id)
    },
    save: async (r, players) => void did.push(`save ${r.team} ${players.length}`),
    fail: async (r) => void did.push(`fail ${r.team}`),
    stopDay: async () => {
      did.push('stopDay')
      if (day) day = { ...day, stopped: true }
    },
    ...o,
  }
  return { io, did, day: () => day }
}
// A good answer: counted, fetched, saved.
const good = world(async () => squad)
assert.equal(await runSquads(good.io, tNow), 'fetched')
assert.deepEqual(good.did, ['spend', 'fetch id-Boston Celtics', 'save Boston Celtics 3'])
// "Too many requests" on a squad request: the attempt was counted, squads stop for the day, and that is all.
// The pass does not throw to the engine, the team is not marked as failing, and the next pass that day sends nothing.
const limited = world(async () => { throw new RateLimited('Too many requests', 60) })
assert.equal(await runSquads(limited.io, tNow), 'stopped')
assert.deepEqual(limited.did, ['spend', 'fetch id-Boston Celtics', 'stopDay'])
assert.deepEqual(limited.day(), { day: '2026-12-28', requests: 1, stopped: true })
assert.equal(await runSquads(limited.io, tNow + 300000), 'capped')
assert.deepEqual(limited.did.slice(3), ['refused'])
// A refused key (the plan does not cover it) is treated the same way.
const keyRefused = world(async () => { throw new KeyRefused('Invalid Premium API key') })
assert.equal(await runSquads(keyRefused.io, tNow), 'stopped')
// Any other failure: counted, and only that team backs off.
const brokenSquad = world(async () => { throw new Error('answered 500') })
assert.equal(await runSquads(brokenSquad.io, tNow), 'failed')
assert.deepEqual(brokenSquad.did, ['spend', 'fetch id-Boston Celtics', 'fail Boston Celtics'])
// Even its own bookkeeping failing does not escape the pass.
assert.equal(await runSquads(world(async () => squad, { rows: async () => { throw new Error('database away') } }).io, tNow), 'failed')
// In none of these was the engine's schedule or the provider's pause within reach: both are as they were.
assert.equal(JSON.stringify(engineState.feeds), feedsBefore)
assert.equal(engineState.providerPausedUntil, null)
// The scoreboard first: while the provider is busy nothing is counted or sent. Nothing due, or a cap of 0: the same.
const busy = world(async () => squad, { busy: () => true })
assert.equal(await runSquads(busy.io, tNow), 'busy')
assert.deepEqual(busy.did, [])
const idle = world(async () => squad, { rows: async () => [sq('Fresh', { fetchedAt: dAgo(2) })] })
assert.deepEqual([await runSquads(idle.io, tNow), idle.did], ['idle', []])
const off = world(async () => squad, { cap: 0 })
assert.deepEqual([await runSquads(off.io, tNow), off.did], ['off', []])
// A whole day of passes (one every five minutes) with every team missing: the plan's fifteen, not one more.
const fill = world(async () => squad, { rows: async () => Array.from({ length: 30 }, (_, i) => sq(`Team ${i}`)) })
for (let i = 0; i < 288; i++) await runSquads(fill.io, tNow + i * 300000)
assert.equal(fill.did.filter((d) => d === 'spend').length, 15)
// And with a setting far above the cap and every request failing all day: thirty attempts, never thirty-one.
const worst = world(async () => { throw new Error('answered 500') }, { cap: 500, rows: async () => Array.from({ length: 400 }, (_, i) => sq(`Team ${i}`, { fetchedAt: dAgo(30) })) })
for (let i = 0; i < 288; i++) await runSquads(worst.io, tNow + i * 300000)
assert.equal(worst.did.filter((d) => d.startsWith('fetch')).length, 30)

console.log('sport parsers (API-Sports, football-data.org, TheSportsDB), polling, live diffing, analytics, club pages and squads: all checks passed')
