/**
 * A quick check of the sport parsers and the live-polling arithmetic, with sample answers shaped
 * like each provider's documented examples. No network, no database.
 *
 *   cd server && npx tsx src/sport/check.ts
 */
import assert from 'node:assert/strict'

import { liveInterval, matchWindows, windowMinutes } from './engine'
import { DayLimit, RateLimited, Unsupported, abGames, abStandings, afFixtures, afStandings, apiSportsErrors, fdMatches, fdStandings, within } from './providers'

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

/* Live polling */
const t0 = new Date('2026-11-28T15:00:00Z').getTime()
const w = matchWindows([{ id: 'a', comp: '39', kickoff: new Date(t0).toISOString(), status: 'scheduled', home: 'A', away: 'B' }, { id: 'b', comp: '39', kickoff: new Date(t0).toISOString(), status: 'scheduled', home: 'C', away: 'D' }, { id: 'c', comp: '39', kickoff: new Date(t0 - 86400000).toISOString(), status: 'ft', home: 'E', away: 'F' }], 125)
assert.equal(w.length, 2)
assert.equal(windowMinutes(w, t0 - 3600000, t0 + 86400000), 130) // overlapping windows count once
assert.equal(windowMinutes(w, t0 + 60 * 60000, t0 + 86400000), 65)
assert.equal(liveInterval(80, 10, 130), 2 * 60) // plenty left: every 2 minutes
assert.equal(liveInterval(20, 10, 130), 13 * 60) // 10 spare over 130 minutes
assert.equal(liveInterval(12, 12, 130), 15 * 60) // nothing spare: the slowest pace

console.log('sport parsers and polling: all checks passed')
