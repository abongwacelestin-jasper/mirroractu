/**
 * Where live sport comes from, and how each provider's answers are turned into one shape.
 *
 *   apisports-football    API-Football v3     https://v3.football.api-sports.io     header x-apisports-key
 *   apisports-basketball  API-Basketball v1   https://v1.basketball.api-sports.io   same key, its own daily allowance
 *   football-data         Football-Data v4    https://api.football-data.org/v4      header X-Auth-Token
 *   thesportsdb           TheSportsDB v2/v1   https://www.thesportsdb.com/api       v2: header X-API-KEY; v1: key in the path
 *                         Many sports. v2 (premium keys only) for schedules and live scores; v1 for
 *                         league tables (v2 has none), and for everything if v2 refuses the key.
 *
 * Every fetch is one plain request from the server; nothing about any reader is sent. The parsers
 * below are pure functions (no network, no database), so they can be checked against sample
 * answers: see sport/check.ts.
 *
 * Shapes were written against the providers' published documentation and example answers. Where
 * a field is not certain it is read defensively and noted.
 */
import { config } from '../config'

/* ---------- The shapes the site sees ---------- */

/** One row of a league table. Basketball has no draws: `d` is 0, `pts` is wins and `pct` is the win rate. */
export type Standing = { pos: number; team: string; logo?: string; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number; form?: string; group?: string; pct?: number }
export type MatchStatus = 'scheduled' | 'live' | 'ht' | 'ft' | 'postponed' | 'cancelled'
/**
 * `minute` is display text: "67'", "90+3'", "Q3 8'", "OT". `hs`/`as` are home and away scores, absent before kickoff.
 * `round` is the matchday (football-data `matchday`, TheSportsDB `intRound`, API-Football "Regular Season - 14"), when given.
 */
export type Match = { id: string; comp: string; kickoff: string; status: MatchStatus; minute?: string; home: string; away: string; homeLogo?: string; awayLogo?: string; hs?: number; as?: number; round?: number; /** The score at half time, home then away, where the provider gives it (football-data.org). */ hh?: number; ha?: number }
/** One row of a competition's top scorers. */
export type Scorer = { rank: number; player: string; team: string; goals: number; assists?: number; penalties?: number; played?: number }
/** One squad member, as the provider lists them. `born` is a date (YYYY-MM-DD). Nothing is filled in. */
export type Player = { name: string; position?: string; nationality?: string; born?: string }
/**
 * A club as its provider describes it, for the club page. `team` is the same name the table and the
 * matches use, so the three can be joined. Every other field is present only when the provider gave it.
 */
export type ClubInfo = { team: string; /** The provider's own id for the team, where a squad is asked for by it (TheSportsDB). Never sent to the site. */ id?: string; name?: string; code?: string; founded?: number; venue?: string; city?: string; colours?: string; coach?: { name: string; nationality?: string }; squad: Player[] }

/**
 * Team sports the board can show. Basketball, American football and baseball tables rank by win
 * rate (`pct`); the others by points. 'other' is any other team sport TheSportsDB covers.
 */
export type Sport = 'football' | 'basketball' | 'american-football' | 'baseball' | 'ice-hockey' | 'rugby' | 'cricket' | 'other'
export type ProviderId = 'apisports-football' | 'apisports-basketball' | 'football-data' | 'thesportsdb'
/**
 * standings, fixtures (the days around today) and live are the scoreboard. season (every match of the
 * season, for results history) and scorers feed the analytics; only providers that can afford them
 * within their allowance have them. teams (every club of the competition: ground, founded, coach and
 * squad where the provider lists them) feeds the club pages: one request a day.
 */
export type Kind = 'standings' | 'fixtures' | 'live' | 'season' | 'scorers' | 'teams'
/**
 * One answer: the competition's name and sport if the provider gave them, and the items. `all` is a
 * wider list than `items` that came in the same request (TheSportsDB's whole season, trimmed to the
 * days around today for `items`): it is kept as results history, at no extra cost.
 */
export type Got<T> = { name?: string; sport?: Sport; items: T[]; all?: T[] }

/** The provider asked us to slow down. The whole provider is paused. */
export class RateLimited extends Error {
  constructor(message: string, public retryAfterS?: number) {
    super(message)
  }
}
/** Today's allowance is spent (API-Sports: "You have reached the request limit for the day"). Paused until 00:00 UTC. */
export class DayLimit extends Error {}
/** The plan does not cover this competition or season. Asked again once a day. */
export class Unsupported extends Error {}

export type Provider = {
  id: ProviderId
  sport: Sport
  label: string
  credit: { name: string; url: string }
  /** Least time between two requests to this provider. */
  gapMs: number
  /** Most feeds fetched in one pass of the engine (every 15 seconds). Default 1. */
  perTick?: number
  /** Most requests per UTC day, or null when the provider has no daily cap. */
  budget: number | null
  /** How long after kickoff a match may still be in play, for the live-polling window. */
  matchMinutes: number
  /** Providers with no daily cap: seconds between live fetches while a match is on (default 120). */
  liveEveryS?: number
  standings(comp: string): Promise<Got<Standing>>
  fixtures(comp: string): Promise<Got<Match>>
  /** Matches in play (API-Football: one request for every league), or today's matches with their scores. */
  live(comps: string[]): Promise<Got<Match>>
  /** Every match of the current season, in one request. Only where the allowance affords it. */
  season?(comp: string): Promise<Got<Match>>
  /** The competition's top scorers, in one request. Only where the plan and allowance afford it. */
  scorers?(comp: string): Promise<Got<Scorer>>
  /** Every club of the competition, in one request: what the provider says about each, and its squad if listed. */
  teams?(comp: string): Promise<Got<ClubInfo>>
}

/** The provider's reported requests left today, from the last answer. The engine records it. */
export const remaining = new Map<ProviderId, number>()

/* ---------- Small helpers ---------- */

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback)
const optNum = (v: unknown) => (v === null || v === undefined || v === '' ? undefined : Number.isFinite(Number(v)) ? Number(v) : undefined)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const url = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : undefined)
const iso = (v: unknown) => {
  const d = new Date(str(v))
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}
/**
 * "Regular Season - 14" → 14, "38" → 38. TheSportsDB also uses codes: 0 for a regular-season game
 * with no matchday (NBA), 500 for pre-season, 125 to 200 for play-off rounds; they are kept as given
 * (isLeagueRound tells them apart). Anything else (cup rounds, "Final") → undefined.
 */
export const roundNumber = (v: unknown) => {
  const m = /(?:^|\s)(\d{1,3})$/.exec(str(v))
  const n = m ? Number(m[1]) : optNum(v)
  return n !== undefined && Number.isInteger(n) && n >= 0 && n < 1000 ? n : undefined
}
/** A game that counts in the league table: no round given, or a matchday (1-99). Not pre-season (500) or play-offs (125-200). */
export const isLeagueRound = (round?: number) => round === undefined || round < 100
const byKickoff = (a: Match, b: Match) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id)
/** One group only (a plain league): the group name adds nothing, so it is dropped. */
const tidyGroups = (rows: Standing[]) => (new Set(rows.map((r) => r.group ?? '')).size <= 1 ? rows.map(({ group: _g, ...r }) => r) : rows)

/** 'YYYY-MM-DD' in UTC, `days` from today. */
export const utcDay = (days = 0, from = new Date()) => new Date(from.getTime() + days * 86400000).toISOString().slice(0, 10)
/** 'YYYY-MM-DD' in a time zone. */
export const zoneDay = (zone: string, at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

/** Football seasons are named by the year they start: from July, this year; before, last year. */
export function footballSeason(at = new Date()) {
  if (/^\d{4}$/.test(config.sport.seasonFootball)) return config.sport.seasonFootball
  return String(at.getUTCMonth() >= 6 ? at.getUTCFullYear() : at.getUTCFullYear() - 1)
}
/** NBA seasons span two years, "2026-2027", and start in October. */
export function basketballSeason(at = new Date()) {
  if (/^\d{4}(-\d{4})?$/.test(config.sport.seasonBasketball)) return config.sport.seasonBasketball
  const y = at.getUTCMonth() >= 9 ? at.getUTCFullYear() : at.getUTCFullYear() - 1
  return `${y}-${y + 1}`
}

/* ---------- API-Sports (football and basketball share the answer envelope) ---------- */

/**
 * API-Sports answers problems with HTTP 200 and a non-empty `errors`, which is [] when all is
 * well and otherwise an object such as { requests: "You have reached the request limit for the
 * day…" }, { rateLimit: "Too many requests…" }, { plan: "Free plans do not have access to this
 * season, try from 2022 to 2024." } or { token: "Error/Missing application key…" }.
 */
export function apiSportsErrors(body: any): Error | null {
  const errors = body?.errors
  const entries: [string, string][] = Array.isArray(errors) ? errors.map((e, i) => [String(i), str(e)]) : errors && typeof errors === 'object' ? Object.entries(errors).map(([k, v]) => [k, str(v)]) : []
  if (!entries.length) return null
  const text = entries.map(([, v]) => v).join('; ').slice(0, 300) || 'error'
  const keys = entries.map(([k]) => k.toLowerCase())
  if (keys.includes('requests') || /request limit|limit for the day|daily/i.test(text)) return new DayLimit(text)
  if (keys.includes('ratelimit') || /too many requests|per minute|rate ?limit/i.test(text)) return new RateLimited(text)
  if (keys.includes('plan') || /\bplan\b|do not have access|not (available|included)|subscription|season/i.test(text)) return new Unsupported(text)
  return new Error(text)
}

async function apiSports(id: ProviderId, base: string, path: string, params: Record<string, string>) {
  const res = await fetch(`${base}${path}?${new URLSearchParams(params)}`, { headers: { 'x-apisports-key': config.sport.apisportsKey, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
  const left = optNum(res.headers.get('x-ratelimit-requests-remaining'))
  if (left !== undefined) remaining.set(id, left)
  if (res.status === 429) throw new RateLimited(`HTTP 429`, optNum(res.headers.get('retry-after')))
  if (!res.ok) throw new Error(`answered ${res.status}`)
  const body: any = await res.json()
  const problem = apiSportsErrors(body)
  if (problem) throw problem
  return Array.isArray(body?.response) ? body.response : []
}

/* API-Football v3 */

/**
 * /standings → response[0].league = { id, name, season, standings: [[ { rank, team: { name, logo },
 * points, goalsDiff, group, form, all: { played, win, draw, lose, goals: { for, against } } } ]] }.
 * `standings` is a list of groups; a plain league has one.
 */
export function afStandings(response: any[]): Got<Standing> {
  const league = response?.[0]?.league
  const groups: any[] = Array.isArray(league?.standings) ? league.standings : []
  const rows = groups.flat().filter(Boolean).map((r: any): Standing => ({
    pos: num(r.rank),
    team: str(r.team?.name),
    logo: url(r.team?.logo),
    p: num(r.all?.played),
    w: num(r.all?.win),
    d: num(r.all?.draw),
    l: num(r.all?.lose),
    gf: num(r.all?.goals?.for),
    ga: num(r.all?.goals?.against),
    pts: num(r.points),
    form: str(r.form) || undefined,
    group: str(r.group) || undefined,
  }))
  return { name: str(league?.name) || undefined, items: tidyGroups(rows.filter((r) => r.team)) }
}

/** API-Football's short status codes. */
const AF_STATUS: Record<string, MatchStatus> = {
  TBD: 'scheduled', NS: 'scheduled',
  '1H': 'live', '2H': 'live', ET: 'live', BT: 'live', P: 'live', SUSP: 'live', INT: 'live', LIVE: 'live',
  HT: 'ht',
  FT: 'ft', AET: 'ft', PEN: 'ft', AWD: 'ft', WO: 'ft',
  PST: 'postponed',
  CANC: 'cancelled', ABD: 'cancelled',
}

/**
 * /fixtures → [{ fixture: { id, date, status: { short, elapsed, extra } }, league: { id, name },
 * teams: { home: { name, logo }, away: { … } }, goals: { home, away } }]. `status.extra` (added
 * time) is newer in the API and may be absent.
 */
export function afFixtures(response: any[]): Got<Match> {
  const items = (response ?? []).map((r: any): Match => {
    const short = str(r.fixture?.status?.short).toUpperCase()
    const status = AF_STATUS[short] ?? 'scheduled'
    const elapsed = optNum(r.fixture?.status?.elapsed)
    const extra = optNum(r.fixture?.status?.extra)
    const minute = status === 'ht' ? 'HT' : status === 'live' ? (short === 'P' ? 'Pens' : short === 'BT' ? 'Break' : short === 'SUSP' || short === 'INT' ? 'Stopped' : elapsed !== undefined ? `${elapsed}${extra ? `+${extra}` : ''}'` : undefined) : undefined
    const started = status === 'live' || status === 'ht' || status === 'ft'
    return {
      id: str(r.fixture?.id),
      comp: str(r.league?.id),
      kickoff: iso(r.fixture?.date),
      status,
      minute,
      home: str(r.teams?.home?.name),
      away: str(r.teams?.away?.name),
      homeLogo: url(r.teams?.home?.logo),
      awayLogo: url(r.teams?.away?.logo),
      hs: started ? optNum(r.goals?.home) : undefined,
      as: started ? optNum(r.goals?.away) : undefined,
      round: /regular season/i.test(str(r.league?.round)) ? roundNumber(r.league?.round) : undefined,
    }
  })
  return { name: str(response?.[0]?.league?.name) || undefined, items: items.filter((m) => m.id && m.kickoff && m.home && m.away).sort(byKickoff) }
}

/* API-Basketball v1 */

/**
 * /standings → a list of groups, each a list of { position, group: { name }, team: { name, logo },
 * league: { name }, games: { played, win: { total, percentage }, lose: { total } },
 * points: { for, against }, form }. For the NBA the groups are the conferences and divisions
 * (names such as "Eastern Conference"); exactly which groups come back is not certain, so every
 * row keeps its group and the board picks.
 */
export function abStandings(response: any[]): Got<Standing> {
  const rows = (response ?? []).flat().filter(Boolean)
  const items = rows.map((r: any): Standing => ({
    pos: num(r.position),
    team: str(r.team?.name),
    logo: url(r.team?.logo),
    p: num(r.games?.played),
    w: num(r.games?.win?.total),
    d: 0,
    l: num(r.games?.lose?.total),
    gf: num(r.points?.for),
    ga: num(r.points?.against),
    pts: num(r.games?.win?.total),
    pct: optNum(r.games?.win?.percentage),
    form: str(r.form) || undefined,
    group: str(r.group?.name) || undefined,
  }))
  return { name: str(rows[0]?.league?.name) || undefined, items: tidyGroups(items.filter((r) => r.team)) }
}

const AB_STATUS: Record<string, MatchStatus> = {
  NS: 'scheduled',
  Q1: 'live', Q2: 'live', Q3: 'live', Q4: 'live', OT: 'live', BT: 'live', SUSP: 'live',
  HT: 'ht',
  FT: 'ft', AOT: 'ft', AWD: 'ft',
  POST: 'postponed',
  CANC: 'cancelled', ABD: 'cancelled',
}

/**
 * /games → [{ id, date, status: { short, timer }, league: { id, name }, teams: { home: { name, logo },
 * away }, scores: { home: { total }, away: { total } } }]. `timer` is the minute within the quarter
 * and is often null, even in play.
 */
export function abGames(response: any[]): Got<Match> {
  const items = (response ?? []).map((r: any): Match => {
    const short = str(r.status?.short).toUpperCase()
    const status = AB_STATUS[short] ?? 'scheduled'
    const timer = optNum(r.status?.timer)
    const minute = status === 'ht' ? 'HT' : status === 'live' ? (short === 'BT' ? 'Break' : short === 'SUSP' ? 'Stopped' : `${short}${timer !== undefined ? ` ${timer}'` : ''}`) : undefined
    const started = status === 'live' || status === 'ht' || status === 'ft'
    return {
      id: str(r.id),
      comp: str(r.league?.id),
      kickoff: iso(r.date),
      status,
      minute,
      home: str(r.teams?.home?.name),
      away: str(r.teams?.away?.name),
      homeLogo: url(r.teams?.home?.logo),
      awayLogo: url(r.teams?.away?.logo),
      hs: started ? optNum(r.scores?.home?.total) : undefined,
      as: started ? optNum(r.scores?.away?.total) : undefined,
    }
  })
  return { name: str(response?.[0]?.league?.name) || undefined, items: items.filter((m) => m.id && m.kickoff && m.home && m.away).sort(byKickoff) }
}

/** Keep only matches from `before` days ago to `after` days ahead. */
export const within = (items: Match[], before: number, after: number, now = Date.now()) => items.filter((m) => {
  const t = new Date(m.kickoff).getTime()
  return t >= now - before * 86400000 && t <= now + after * 86400000
})

/* ---------- Football-Data.org v4 ---------- */

/** API-Football league ids that football-data.org also covers, so SPORT_FOOTBALL_LEAGUES=39 works with either. */
const FD_CODES: Record<string, string> = { '39': 'PL', '40': 'ELC', '140': 'PD', '135': 'SA', '78': 'BL1', '61': 'FL1', '88': 'DED', '94': 'PPL', '71': 'BSA', '2': 'CL', '1': 'WC', '4': 'EC' }
export const footballDataCode = (comp: string) => FD_CODES[comp] ?? comp.toUpperCase()

async function footballData(path: string) {
  const res = await fetch(`https://api.football-data.org/v4${path}`, { headers: { 'X-Auth-Token': config.sport.footballDataToken, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
  const body: any = await res.json().catch(() => null)
  const message = str(body?.message) || `answered ${res.status}`
  // "You reached your request limit. Wait 60 seconds." The reset header says how long, in seconds.
  if (res.status === 429) throw new RateLimited(message, optNum(res.headers.get('x-requestcounter-reset')))
  // "The resource you are looking for is restricted. Please pass a valid API token and check your subscription for permission."
  if (res.status === 403) throw new Unsupported(message)
  if (!res.ok) throw new Error(message)
  return body
}

/**
 * /competitions/PL/standings → { competition: { name }, standings: [{ type: 'TOTAL'|'HOME'|'AWAY',
 * group, table: [{ position, team: { name, shortName, crest }, playedGames, form, won, draw, lost,
 * points, goalsFor, goalsAgainst }] }] }. `form` is "W,D,L,W,W" or null.
 */
export function fdStandings(body: any): Got<Standing> {
  const tables: any[] = (Array.isArray(body?.standings) ? body.standings : []).filter((s: any) => !s?.type || s.type === 'TOTAL')
  const rows = tables.flatMap((t: any) => (Array.isArray(t?.table) ? t.table : []).map((r: any): Standing => ({
    pos: num(r.position),
    team: str(r.team?.shortName) || str(r.team?.name),
    logo: url(r.team?.crest),
    p: num(r.playedGames),
    w: num(r.won),
    d: num(r.draw),
    l: num(r.lost),
    gf: num(r.goalsFor),
    ga: num(r.goalsAgainst),
    pts: num(r.points),
    form: str(r.form).replace(/[^WDL]/gi, '').toUpperCase() || undefined,
    group: str(t.group).replace(/_/g, ' ') || undefined,
  })))
  return { name: str(body?.competition?.name) || undefined, items: tidyGroups(rows.filter((r) => r.team)) }
}

const FD_STATUS: Record<string, MatchStatus> = {
  SCHEDULED: 'scheduled', TIMED: 'scheduled',
  IN_PLAY: 'live', SUSPENDED: 'live', LIVE: 'live',
  PAUSED: 'ht',
  FINISHED: 'ft', AWARDED: 'ft',
  POSTPONED: 'postponed',
  CANCELLED: 'cancelled',
}

/**
 * /competitions/PL/matches → { competition: { name, code }, matches: [{ id, utcDate, status,
 * minute?, injuryTime?, homeTeam: { name, shortName, crest }, awayTeam, score: { fullTime: { home,
 * away }, halfTime: { home, away } } }] }. During a match `score.fullTime` holds the score so far. `minute` and
 * `injuryTime` are given on some plans only; without them a live match shows no minute. On the
 * free plan live scores may arrive late.
 */
export function fdMatches(body: any): Got<Match> {
  const code = str(body?.competition?.code)
  const items = (Array.isArray(body?.matches) ? body.matches : []).map((r: any): Match => {
    const status = FD_STATUS[str(r.status).toUpperCase()] ?? 'scheduled'
    const minute = optNum(r.minute)
    const injury = optNum(r.injuryTime)
    const started = status === 'live' || status === 'ht' || status === 'ft'
    const hh = optNum(r.score?.halfTime?.home)
    const ha = optNum(r.score?.halfTime?.away)
    return {
      id: str(r.id),
      comp: str(r.competition?.code) || code,
      kickoff: iso(r.utcDate),
      status,
      minute: status === 'ht' ? 'HT' : status === 'live' && minute !== undefined ? `${minute}${injury ? `+${injury}` : ''}'` : undefined,
      home: str(r.homeTeam?.shortName) || str(r.homeTeam?.name),
      away: str(r.awayTeam?.shortName) || str(r.awayTeam?.name),
      homeLogo: url(r.homeTeam?.crest),
      awayLogo: url(r.awayTeam?.crest),
      hs: started ? optNum(r.score?.fullTime?.home) : undefined,
      as: started ? optNum(r.score?.fullTime?.away) : undefined,
      round: str(r.stage) && !/REGULAR_SEASON/i.test(str(r.stage)) ? undefined : roundNumber(r.matchday),
      // score.halfTime: { home, away }, null until the interval. Kept only once both are known.
      ...(started && hh !== undefined && ha !== undefined ? { hh, ha } : {}),
    }
  })
  return { name: str(body?.competition?.name) || undefined, items: items.filter((m: Match) => m.id && m.kickoff && m.home && m.away).sort(byKickoff) }
}

/**
 * /competitions/PL/scorers → { scorers: [{ player: { name }, team: { name, shortName }, playedMatches,
 * goals, assists, penalties }] }. assists and penalties may be null. Ranked by goals, ties share a rank.
 */
export function fdScorers(body: any): Got<Scorer> {
  const rows = (Array.isArray(body?.scorers) ? body.scorers : []).map((r: any) => ({
    player: str(r?.player?.name),
    team: str(r?.team?.shortName) || str(r?.team?.name),
    goals: num(r?.goals),
    assists: optNum(r?.assists),
    penalties: optNum(r?.penalties),
    played: optNum(r?.playedMatches),
  }))
  return { name: str(body?.competition?.name) || undefined, items: rankScorers(rows.filter((r: Omit<Scorer, 'rank'>) => r.player && r.goals > 0)) }
}

const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined)
const year = (v: unknown) => {
  const n = optNum(v)
  return n !== undefined && n > 1800 && n < 2100 ? n : undefined
}

/**
 * /competitions/PL/teams → { teams: [{ name, shortName, tla, founded, clubColors, venue, coach: { name,
 * nationality }, squad: [{ name, position, dateOfBirth, nationality }] }] }. `team` is the short name,
 * as in the table and the matches. A club with no squad listed has an empty one.
 */
export function fdTeams(body: any): Got<ClubInfo> {
  const items = (Array.isArray(body?.teams) ? body.teams : []).map((t: any): ClubInfo => {
    const coach = str(t?.coach?.name)
    const squad = (Array.isArray(t?.squad) ? t.squad : []).map((p: any): Player => ({ name: str(p?.name), position: str(p?.position) || undefined, nationality: str(p?.nationality) || undefined, born: day(p?.dateOfBirth) }))
    return {
      team: str(t?.shortName) || str(t?.name),
      name: str(t?.name) || undefined,
      code: str(t?.tla) || undefined,
      founded: year(t?.founded),
      venue: str(t?.venue) || undefined,
      colours: str(t?.clubColors) || undefined,
      coach: coach ? { name: coach, nationality: str(t?.coach?.nationality) || undefined } : undefined,
      squad: squad.filter((p: Player) => p.name),
    }
  })
  return { name: str(body?.competition?.name) || undefined, items: items.filter((t: ClubInfo) => t.team) }
}

/**
 * API-Football /players/topscorers → [{ player: { name }, statistics: [{ team: { name }, games: {
 * appearences }, goals: { total, assists }, penalty: { scored } }] }] (sic: "appearences").
 */
export function afScorers(response: any[]): Got<Scorer> {
  const rows = (response ?? []).map((r: any) => {
    const st = r?.statistics?.[0]
    return { player: str(r?.player?.name), team: str(st?.team?.name), goals: num(st?.goals?.total), assists: optNum(st?.goals?.assists), penalties: optNum(st?.penalty?.scored), played: optNum(st?.games?.appearences) }
  })
  return { name: str(response?.[0]?.statistics?.[0]?.league?.name) || undefined, items: rankScorers(rows.filter((r) => r.player && r.goals > 0)) }
}

/** Most goals first; equal goals share a rank ("1, 2, 2, 4"). */
export function rankScorers(rows: Omit<Scorer, 'rank'>[]): Scorer[] {
  const sorted = [...rows].sort((a, b) => b.goals - a.goals || a.player.localeCompare(b.player))
  return sorted.map((r, i) => ({ rank: i > 0 && sorted[i - 1].goals === r.goals ? 0 : i + 1, ...r })).map((r, i, all) => {
    if (r.rank) return r
    let j = i
    while (j > 0 && !all[j].rank) j--
    return { ...r, rank: all[j].rank }
  })
}

/* ---------- TheSportsDB (v2 and v1) ---------- */

/**
 * The key was refused ("Invalid Premium API key", HTTP 400). From v2 it means the key is not a
 * premium one: v1 is used instead and live scores are marked unavailable. From v1 the key is
 * wrong altogether; like any plan refusal the feed is asked again once a day.
 */
export class KeyRefused extends Unsupported {}

/** API-Football league ids with a TheSportsDB twin, so SPORT_FOOTBALL_LEAGUES=39 works here too. */
const TSDB_IDS: Record<string, string> = { '39': '4328', '40': '4329', '140': '4335', '135': '4332', '78': '4331', '61': '4334', '88': '4337', '94': '4344', '71': '4351', '2': '4480', '3': '4481' }
export const theSportsDbId = (comp: string) => TSDB_IDS[comp] ?? comp

/** The sport of a few well-known leagues, for the board before the first answer says. */
const TSDB_SPORT: Record<string, Sport> = { '4387': 'basketball', '4516': 'basketball', '4391': 'american-football', '4424': 'baseball', '4380': 'ice-hockey' }
export const theSportsDbSport = (comp: string): Sport | undefined => TSDB_SPORT[comp] ?? (Object.values(TSDB_IDS).includes(comp) ? 'football' : undefined)

/** TheSportsDB's strSport ("Soccer", "Ice Hockey", "American Football") as the board's sport. */
export function tsdbSport(v: unknown): Sport | undefined {
  const s = str(v).toLowerCase()
  if (!s) return undefined
  if (s === 'soccer') return 'football'
  if (s === 'basketball') return 'basketball'
  if (s === 'american football') return 'american-football'
  if (s === 'baseball') return 'baseball'
  if (s === 'ice hockey') return 'ice-hockey'
  if (s.startsWith('rugby')) return 'rugby'
  if (s === 'cricket') return 'cricket'
  return 'other'
}
/** Sports ranked by win rate rather than points. */
export const byWinRate = (sport?: Sport) => sport === 'basketball' || sport === 'american-football' || sport === 'baseball'

/**
 * Images. TheSportsDB's artwork is mostly made by fans; its terms allow public use only where the
 * item's strCreativeCommons says yes ("Unknown", "No", empty or missing are not cleared). Tables,
 * events and live scores carry no such field, so in practice no TheSportsDB badge is ever shown.
 */
const cleared = (r: any) => /^yes$/i.test(str(r?.strCreativeCommons))

/** strTimestamp is UTC without a zone ("2026-12-12T15:00:00"); live scores give dateEvent and strEventTime ("01:00"). */
export function tsdbKickoff(r: any) {
  const ts = str(r?.strTimestamp)
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(ts)) return iso(`${ts}Z`)
  if (ts && iso(ts)) return iso(ts)
  const day = str(r?.dateEvent)
  const time = str(r?.strEventTime) || str(r?.strTime)
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return ''
  const hm = /^\d\d:\d\d(:\d\d)?$/.test(time) ? (time.length === 5 ? `${time}:00` : time) : '00:00:00'
  return iso(`${day}T${hm}Z`)
}

const TSDB_STATUS: Record<string, MatchStatus> = {
  NS: 'scheduled', TBD: 'scheduled', 'NOT STARTED': 'scheduled', 'TIME TO BE DEFINED': 'scheduled',
  '1H': 'live', '2H': 'live', ET: 'live', BT: 'live', P: 'live', LIVE: 'live', INT: 'live', SUSP: 'live', OT: 'live', 'IN PROGRESS': 'live',
  HT: 'ht', HALFTIME: 'ht', 'HALF TIME': 'ht',
  FT: 'ft', AET: 'ft', PEN: 'ft', AOT: 'ft', AP: 'ft', AWD: 'ft', WO: 'ft', 'MATCH FINISHED': 'ft', FINISHED: 'ft', FINAL: 'ft', 'GAME FINISHED': 'ft',
  PST: 'postponed', POST: 'postponed', POSTPONED: 'postponed',
  CANC: 'cancelled', ABD: 'cancelled', CANCELLED: 'cancelled', ABANDONED: 'cancelled',
}

/**
 * TheSportsDB's status codes vary by sport and are not all documented: football's are
 * API-Football's (NS, 1H, HT, 2H, FT, AET, PEN, PST…); basketball and American football use
 * quarters (Q1–Q4, OT, AOT); ice hockey periods (P1–P3, OT, AP); baseball innings (IN1…). An
 * unknown code is judged by the scores: none, not started; scores within five hours of the
 * start, in play; later, finished.
 */
export function tsdbStatus(r: any, now = Date.now()): MatchStatus {
  if (/^yes$/i.test(str(r?.strPostponed))) return 'postponed'
  const code = str(r?.strStatus).toUpperCase()
  if (TSDB_STATUS[code]) return TSDB_STATUS[code]
  if (/^(Q[1-4]|P[1-3]|OT\d*|IN\d+|[1-9](ST|ND|RD|TH)\b|TOP|BOT)/.test(code)) return 'live'
  const scored = optNum(r?.intHomeScore) !== undefined && optNum(r?.intAwayScore) !== undefined
  if (!scored) return 'scheduled'
  const t = new Date(tsdbKickoff(r)).getTime()
  return Number.isFinite(t) && now - t < 5 * 3600000 ? 'live' : 'ft'
}

/**
 * Events, from v1 (`events`: eventsnextleague, eventspastleague, eventsseason) or v2 (`schedule`:
 * /schedule/…, `livescore`: /livescore/…). The same fields in all three: idEvent, idLeague,
 * strLeague, strSport, strHomeTeam, strAwayTeam, intHomeScore, intAwayScore (strings or null),
 * strStatus, strProgress (the minute, in play), strTimestamp or dateEvent + strEventTime.
 * Events without two teams (races, tournaments) are left out.
 */
export function tsdbEvents(body: any, now = Date.now()): Got<Match> {
  const list: any[] = [body?.events, body?.schedule, body?.livescore, body].find(Array.isArray) ?? []
  const items = list.map((r: any): Match => {
    const status = tsdbStatus(r, now)
    const code = str(r?.strStatus).toUpperCase()
    const progress = optNum(r?.strProgress)
    const minute = status === 'ht'
      ? 'HT'
      : status === 'live'
        ? code === 'P' ? 'Pens' : code === 'BT' ? 'Break' : code === 'SUSP' || code === 'INT' ? 'Stopped' : code === '1H' || code === '2H' || code === 'ET' ? (progress !== undefined ? `${progress}'` : undefined) : code && code !== 'LIVE' && code.length <= 4 ? `${code}${progress !== undefined ? ` ${progress}'` : ''}` : undefined
        : undefined
    const started = status === 'live' || status === 'ht' || status === 'ft'
    return {
      id: str(r?.idEvent),
      comp: str(r?.idLeague),
      kickoff: tsdbKickoff(r),
      status,
      minute,
      home: str(r?.strHomeTeam),
      away: str(r?.strAwayTeam),
      homeLogo: cleared(r) ? url(r?.strHomeTeamBadge) : undefined,
      awayLogo: cleared(r) ? url(r?.strAwayTeamBadge) : undefined,
      hs: started ? optNum(r?.intHomeScore) : undefined,
      as: started ? optNum(r?.intAwayScore) : undefined,
      round: roundNumber(r?.intRound),
    }
  })
  const kept = items.filter((m) => m.id && m.kickoff && m.home && m.away)
  // One event per id: a season list and a live list can overlap.
  const unique = [...new Map(kept.map((m) => [m.id, m])).values()]
  return { name: str(list[0]?.strLeague) || undefined, sport: tsdbSport(list[0]?.strSport), items: unique.sort(byKickoff) }
}

/**
 * v1 lookuptable.php → { table: [{ intRank, strTeam, strBadge, strGroup, strForm, intPlayed,
 * intWin, intDraw, intLoss, intGoalsFor, intGoalsAgainst, intPoints, strLeague }] } (all numbers
 * as strings). The published spec says `tables`; the live answer says `table`: both are read.
 * An empty table may come back as an empty body. Win-rate sports get `pct` (a tie counts half).
 */
export function tsdbTable(body: any, sport?: Sport): Got<Standing> {
  const list: any[] = [body?.table, body?.tables].find(Array.isArray) ?? []
  const rate = byWinRate(sport)
  const rows = list.map((r: any): Standing => {
    const p = num(r?.intPlayed)
    const w = num(r?.intWin)
    const d = num(r?.intDraw)
    return {
      pos: num(r?.intRank),
      team: str(r?.strTeam),
      logo: cleared(r) ? url(r?.strBadge) : undefined,
      p,
      w,
      d,
      l: num(r?.intLoss),
      gf: num(r?.intGoalsFor),
      ga: num(r?.intGoalsAgainst),
      pts: rate ? w : num(r?.intPoints),
      pct: rate && p ? Math.round(((w + d / 2) / p) * 1000) / 1000 : undefined,
      form: str(r?.strForm).replace(/[^WDL]/gi, '').toUpperCase() || undefined,
      group: str(r?.strGroup) || undefined,
    }
  })
  return { name: str(list[0]?.strLeague) || undefined, sport, items: tidyGroups(rows.filter((r) => r.team).sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || a.pos - b.pos)) }
}

/** v2 /lookup/league → { lookup: [league] }; v1 lookupleague.php → { leagues: [league] }. */
export function tsdbLeague(body: any) {
  const l = body?.lookup?.[0] ?? body?.leagues?.[0]
  return { name: str(l?.strLeague) || undefined, sport: tsdbSport(l?.strSport), season: str(l?.strCurrentSeason) || undefined }
}

/**
 * v1 search_all_teams.php?l=NBA → { teams: [{ strTeam, strTeamShort, intFormedYear, strStadium,
 * strLocation, idLeague, idTeam }] }. No squad comes with it (a squad is one request per team: see
 * tsdbPlayers and sport/squads.ts), and no artwork is taken. Kept to the league asked for when the answer says which league each team is in.
 */
export function tsdbTeams(body: any, comp?: string): Got<ClubInfo> {
  const list: any[] = Array.isArray(body?.teams) ? body.teams : []
  const items = list
    .filter((t) => !comp || !str(t?.idLeague) || str(t?.idLeague) === comp)
    .map((t): ClubInfo => ({ team: str(t?.strTeam), ...(str(t?.idTeam) ? { id: str(t?.idTeam) } : {}), code: str(t?.strTeamShort) || undefined, founded: year(t?.intFormedYear), venue: str(t?.strStadium) || undefined, city: str(t?.strLocation) || undefined, squad: [] }))
  return { name: str(list[0]?.strLeague) || undefined, items: items.filter((t) => t.team) }
}

/**
 * v1 lookup_all_players.php?id=<team> → { player: [{ strPlayer, strPosition, strNationality, dateBorn,
 * strStatus, idTeam }] } (seen on the test key, December 2026). The list also holds the coaching
 * staff and front office (strStatus "Coaching": "Assistant Coach", "President"): only players are
 * kept. Four fields are read and nothing else: no photographs, wages, descriptions or numbers.
 */
export function tsdbPlayers(body: any, teamId?: string): Player[] {
  const list: any[] = Array.isArray(body?.player) ? body.player : []
  return list
    .filter((p) => !teamId || !str(p?.idTeam) || str(p?.idTeam) === teamId)
    .filter((p) => (str(p?.strStatus) ? /^active$/i.test(str(p?.strStatus)) : !/coach|manager|president|director|owner|scout|trainer/i.test(str(p?.strPosition))))
    .map((p): Player => ({ name: str(p?.strPlayer), position: str(p?.strPosition) || undefined, nationality: str(p?.strNationality) || undefined, born: day(p?.dateBorn) }))
    .filter((p) => p.name)
}

/**
 * What an answer means. 429: over the per-minute limit, wait a minute. 400/401/403 naming the
 * key ("Invalid Premium API key: Signup here…"): refused. An empty body is an empty answer.
 */
export function tsdbProblem(status: number, body: any, retryAfterS?: number): Error | null {
  const message = (str(body?.Message) || str(body?.message) || str(body?.error) || `answered ${status}`).slice(0, 300)
  if (status === 429) return new RateLimited(message, retryAfterS ?? 60)
  if ((status === 400 || status === 401 || status === 403) && /key|premium|subscri|unauthori/i.test(message)) return new KeyRefused(message)
  if (status === 401 || status === 403) return new KeyRefused(message)
  if (status < 200 || status >= 300) return new Error(message)
  return null
}

/**
 * A per-minute allowance kept on our side, under the plan's own (Small Business: 120 a minute).
 * `take` says how many milliseconds to wait before the next request, 0 to go now (and counts it).
 */
export class MinuteBudget {
  private times: number[] = []
  constructor(public perMinute: number) {}
  /** Requests in the last minute. */
  used(now = Date.now()) {
    return this.times.filter((t) => now - t < 60000).length
  }
  take(now = Date.now()) {
    this.times = this.times.filter((t) => now - t < 60000)
    if (this.times.length < this.perMinute) {
      this.times.push(now)
      return 0
    }
    return this.times[0] + 60000 - now
  }
}

const TSDB = 'https://www.thesportsdb.com/api'
const tsdbMinute = new MinuteBudget(config.sport.thesportsdbPerMinute)
/** When v2 last refused the key. A day later it is tried again (the plan may have changed). */
let v2RefusedAt = 0
export const tsdbV2Usable = (now = Date.now()) => now - v2RefusedAt > 86400000
/** The current season of each league, from its lookup, kept for twelve hours. */
const leagues = new Map<string, { at: number; name?: string; sport?: Sport; season?: string }>()

async function theSportsDb(version: 'v1' | 'v2', path: string) {
  for (;;) {
    const wait = tsdbMinute.take()
    if (!wait) break
    // Waiting longer than a pass of the engine is a slow-down, not a pause in the loop.
    if (wait > 20000) throw new RateLimited('per-minute budget (SPORT_BUDGET_THESPORTSDB_PER_MINUTE) reached', Math.ceil(wait / 1000))
    await new Promise((r) => setTimeout(r, wait))
  }
  const key = config.sport.thesportsdbKey
  const target = version === 'v2' ? `${TSDB}/v2/json${path}` : `${TSDB}/v1/json/${encodeURIComponent(key)}${path}`
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (version === 'v2') headers['X-API-KEY'] = key
  const res = await fetch(target, { headers, signal: AbortSignal.timeout(20000) })
  const text = await res.text().catch(() => '')
  let body: any = null
  try {
    body = text.trim() ? JSON.parse(text) : null
  } catch {
    if (res.ok) throw new Error('answered with something other than JSON')
  }
  const problem = tsdbProblem(res.status, body, optNum(res.headers.get('retry-after')))
  if (problem) throw problem
  return body
}

/** Try v2; if it refuses the key, note it and give null so the caller uses v1. */
async function tsdbTryV2(path: string) {
  if (!tsdbV2Usable()) return null
  try {
    return await theSportsDb('v2', path)
  } catch (e) {
    if (!(e instanceof KeyRefused)) throw e
    v2RefusedAt = Date.now()
    console.warn(`Sport: TheSportsDB v2 refused the key (${e.message}). Using v1; live scores unavailable.`)
    return null
  }
}

async function tsdbLeagueInfo(comp: string) {
  const known = leagues.get(comp)
  if (known && Date.now() - known.at < 12 * 3600000) return known
  try {
    const body = (await tsdbTryV2(`/lookup/league/${encodeURIComponent(comp)}`)) ?? (await theSportsDb('v1', `/lookupleague.php?id=${encodeURIComponent(comp)}`))
    const info = { at: Date.now(), ...tsdbLeague(body) }
    leagues.set(comp, info)
    return info
  } catch (e) {
    if (e instanceof RateLimited) throw e
    // Without the lookup the current table and the next and last events still work.
    return known ?? { at: 0 }
  }
}

/* ---------- TheSportsDB match detail (v2 premium: stats, timeline, line-ups) ---------- */

export type StatLine = { name: string; home: number; away: number; unit?: '%' }
export type TimelineItem = { minute: number; kind: 'goal' | 'own-goal' | 'penalty' | 'missed-penalty' | 'yellow' | 'red' | 'sub' | 'var' | 'other'; side: 'home' | 'away'; player: string; assist?: string; detail?: string }
export type LineupItem = { side: 'home' | 'away'; player: string; number?: number; position?: string; sub: boolean }
export type MatchDetail = { stats: StatLine[]; timeline: TimelineItem[]; lineup: LineupItem[] }

/** The stats worth showing, in this order, with plain names. Others (expected_goals, given as whole numbers, goals_prevented) are left out. */
const STAT_NAMES: [RegExp, string, ('%' | undefined)?][] = [
  [/^ball possession$/i, 'Possession', '%'],
  [/^total shots$/i, 'Shots'],
  [/^shots on goal$/i, 'Shots on target'],
  [/^shots insidebox$/i, 'Shots inside the box'],
  [/^blocked shots$/i, 'Shots blocked'],
  [/^corner kicks$/i, 'Corners'],
  [/^offsides$/i, 'Offsides'],
  [/^fouls$/i, 'Fouls'],
  [/^yellow cards$/i, 'Yellow cards'],
  [/^red cards$/i, 'Red cards'],
  [/^goalkeeper saves$/i, 'Saves'],
  [/^total passes$/i, 'Passes'],
  [/^passes %$/i, 'Pass accuracy', '%'],
]

/** v2 /lookup/event_stats/{id} → { lookup: [{ strStat, intHome, intAway }] } (numbers as strings, possession "67" or "67%"). */
export function tsdbStats(body: any): StatLine[] {
  const list: any[] = Array.isArray(body?.lookup) ? body.lookup : []
  const out: StatLine[] = []
  for (const [re, name, unit] of STAT_NAMES) {
    const r = list.find((x) => re.test(str(x?.strStat)))
    if (!r) continue
    const home = optNum(str(r.intHome).replace('%', ''))
    const away = optNum(str(r.intAway).replace('%', ''))
    if (home === undefined || away === undefined) continue
    out.push(unit ? { name, home, away, unit } : { name, home, away })
  }
  return out
}

/** v2 /lookup/event_timeline/{id} → { lookup: [{ strTimeline, strTimelineDetail, strHome, strPlayer, strAssist, intTime }] }, oldest first. */
export function tsdbTimeline(body: any): TimelineItem[] {
  const list: any[] = Array.isArray(body?.lookup) ? body.lookup : []
  const items = list.map((r): TimelineItem | null => {
    const type = str(r?.strTimeline).toLowerCase()
    const detail = str(r?.strTimelineDetail)
    const d = detail.toLowerCase()
    const kind: TimelineItem['kind'] = type === 'goal'
      ? /own/.test(d) ? 'own-goal' : /missed/.test(d) ? 'missed-penalty' : /penalty/.test(d) ? 'penalty' : 'goal'
      : type === 'card' ? (/red/.test(d) ? 'red' : 'yellow')
      : type.startsWith('subst') ? 'sub'
      : type === 'var' ? 'var'
      : 'other'
    const player = str(r?.strPlayer)
    if (!player && kind !== 'var') return null
    const minute = num(r?.intTime, -1)
    if (minute < 0) return null
    // For a substitution strPlayer comes on and strAssist goes off; detail repeats a name.
    return { minute, kind, side: /^yes$/i.test(str(r?.strHome)) ? 'home' : 'away', player, assist: str(r?.strAssist) || undefined, detail: kind === 'other' || kind === 'var' ? detail || undefined : undefined }
  })
  return items.filter((x): x is TimelineItem => !!x).sort((a, b) => a.minute - b.minute)
}

/** v2 /lookup/event_lineup/{id} → { lookup: [{ strPlayer, strHome, strSubstitute, intSquadNumber, strPosition }] }. Player photos are never used. */
export function tsdbLineup(body: any): LineupItem[] {
  const list: any[] = Array.isArray(body?.lookup) ? body.lookup : []
  return list
    .map((r): LineupItem => ({ side: /^yes$/i.test(str(r?.strHome)) ? 'home' : 'away', player: str(r?.strPlayer), number: optNum(r?.intSquadNumber), position: str(r?.strPosition) || undefined, sub: /^yes$/i.test(str(r?.strSubstitute)) }))
    .filter((r) => r.player)
}

/** Requests TheSportsDB's per-minute allowance has used in the last minute, and its size. */
export const tsdbMinuteUse = () => ({ used: tsdbMinute.used(), of: tsdbMinute.perMinute })

/**
 * One part of a match's detail from v2. Null when v2 is not usable (the key is not premium):
 * the match centre then simply has no detail. Throws RateLimited and network errors.
 */
export async function tsdbDetail(part: 'stats' | 'timeline' | 'lineup', eventId: string) {
  const body = await tsdbTryV2(`/lookup/event_${part}/${encodeURIComponent(eventId)}`)
  if (body === null && !tsdbV2Usable()) return null
  return part === 'stats' ? tsdbStats(body) : part === 'timeline' ? tsdbTimeline(body) : tsdbLineup(body)
}

/**
 * One team's squad from v1: one request, inside the per-minute allowance kept above. It throws what
 * any request throws (RateLimited, KeyRefused, a plain error) and touches nothing else: the caller
 * (sport/squads.ts) keeps its own count, cap and back-off, apart from the engine's.
 */
export async function tsdbSquad(teamId: string): Promise<Player[]> {
  return tsdbPlayers(await theSportsDb('v1', `/lookup_all_players.php?id=${encodeURIComponent(teamId)}`), teamId)
}

/* ---------- The providers ---------- */

/** An answer with no clubs in it is a fault, not news: the last good list is kept and it is asked again later. */
const someTeams = (got: Got<ClubInfo>) => {
  if (!got.items.length) throw new Error('no teams in the answer')
  return got
}

const AF ='https://v3.football.api-sports.io'
const AB = 'https://v1.basketball.api-sports.io'

export const PROVIDERS: Record<ProviderId, Provider> = {
  'apisports-football': {
    id: 'apisports-football',
    sport: 'football',
    label: 'API-Football',
    credit: { name: 'API-SPORTS', url: 'https://www.api-football.com' },
    gapMs: 6500,
    budget: config.sport.budget['apisports-football'],
    matchMinutes: 125,
    standings: async (comp) => afStandings(await apiSports('apisports-football', AF, '/standings', { league: comp, season: footballSeason() })),
    fixtures: async (comp) => afFixtures(await apiSports('apisports-football', AF, '/fixtures', { league: comp, season: footballSeason(), from: utcDay(-2), to: utcDay(7), timezone: 'UTC' })),
    // One request for every league: live=39-140.
    live: async (comps) => afFixtures(await apiSports('apisports-football', AF, '/fixtures', { live: comps.join('-'), timezone: 'UTC' })),
    // Once a day: one request of the 100.
    scorers: async (comp) => afScorers(await apiSports('apisports-football', AF, '/players/topscorers', { league: comp, season: footballSeason() })),
  },
  'apisports-basketball': {
    id: 'apisports-basketball',
    sport: 'basketball',
    label: 'API-Basketball',
    credit: { name: 'API-SPORTS', url: 'https://api-sports.io' },
    gapMs: 6500,
    budget: config.sport.budget['apisports-basketball'],
    matchMinutes: 170,
    standings: async (comp) => abStandings(await apiSports('apisports-basketball', AB, '/standings', { league: comp, season: basketballSeason() })),
    // API-Basketball's /games has no date range: one request for the whole season (over a
    // thousand games for the NBA), trimmed here to the days around today.
    fixtures: async (comp) => {
      const got = abGames(await apiSports('apisports-basketball', AB, '/games', { league: comp, season: basketballSeason(), timezone: 'UTC' }))
      return { ...got, items: within(got.items, 3, 8) }
    },
    // No "in play" filter for basketball: today's games in US Eastern time, with their scores.
    // Until 4am Eastern "today" is still the evening before, so late games are not lost at midnight.
    live: async (comps) => {
      const day = zoneDay('America/New_York', new Date(Date.now() - 4 * 3600000))
      const got = abGames(await apiSports('apisports-basketball', AB, '/games', { league: comps[0], season: basketballSeason(), date: day, timezone: 'UTC' }))
      return got
    },
  },
  'football-data': {
    id: 'football-data',
    sport: 'football',
    label: 'football-data.org',
    credit: { name: 'football-data.org', url: 'https://www.football-data.org' },
    // The free plan allows 10 requests a minute.
    gapMs: 7000,
    budget: null,
    matchMinutes: 125,
    // Live scores every minute while a match is on: well inside 10 a minute with the rest.
    liveEveryS: 60,
    standings: async (comp) => fdStandings(await footballData(`/competitions/${footballDataCode(comp)}/standings`)),
    // dateTo is inclusive. The free plan refuses very long ranges, so this stays under ten days.
    fixtures: async (comp) => fdMatches(await footballData(`/competitions/${footballDataCode(comp)}/matches?dateFrom=${utcDay(-2)}&dateTo=${utcDay(6)}`)),
    live: async (comps) => fdMatches(await footballData(`/competitions/${footballDataCode(comps[0])}/matches?dateFrom=${utcDay(0)}&dateTo=${utcDay(0)}`)),
    // With no dates, the whole current season: every result so far, for the analytics.
    season: async (comp) => fdMatches(await footballData(`/competitions/${footballDataCode(comp)}/matches`)),
    // The league's leading hundred, so a club page can show its own scorers; the league list shows the first twenty.
    // If the plan refuses the longer list, the twenty are asked for as before.
    scorers: async (comp) => {
      try {
        return fdScorers(await footballData(`/competitions/${footballDataCode(comp)}/scorers?limit=100`))
      } catch (e) {
        if (e instanceof RateLimited) throw e
        return fdScorers(await footballData(`/competitions/${footballDataCode(comp)}/scorers?limit=20`))
      }
    },
    // Every club with its ground, coach and squad, in one request a day.
    teams: async (comp) => someTeams(fdTeams(await footballData(`/competitions/${footballDataCode(comp)}/teams`))),
  },
  thesportsdb: {
    id: 'thesportsdb',
    // Each competition carries its own sport (from the answers); this is only the default.
    sport: 'football',
    label: 'TheSportsDB',
    credit: { name: 'TheSportsDB', url: 'https://www.thesportsdb.com' },
    // The per-minute allowance is kept by tsdbMinute; this only spaces the engine's passes.
    gapMs: 1000,
    perTick: 4,
    budget: null,
    // Long enough for an NFL or MLB game; football matches simply drop out of play sooner.
    matchMinutes: 210,
    // Its live scores are refreshed every 2 minutes on the paid plans.
    liveEveryS: 120,
    // v2 has no tables: always v1, for the league's current season.
    standings: async (comp) => {
      const info = await tsdbLeagueInfo(comp)
      const body = await theSportsDb('v1', `/lookuptable.php?l=${encodeURIComponent(comp)}${info.season ? `&s=${encodeURIComponent(info.season)}` : ''}`)
      const sport = info.sport ?? theSportsDbSport(comp)
      const got = tsdbTable(body, sport)
      return { ...got, name: info.name ?? got.name, sport }
    },
    // v2: the whole season (one request), trimmed to the days around today. Without v2 (a key
    // that is not premium, such as the public test key): v1's last and next events of the league.
    fixtures: async (comp) => {
      const info = await tsdbLeagueInfo(comp)
      const id = encodeURIComponent(comp)
      const v2 = info.season ? await tsdbTryV2(`/schedule/league/${id}/${encodeURIComponent(info.season)}`) : null
      if (v2) {
        const got = tsdbEvents(v2)
        // The whole season came in the same request: kept as results history.
        return { ...got, name: info.name ?? got.name, sport: info.sport ?? got.sport, items: within(got.items, 3, 8), all: got.items }
      }
      const past = tsdbEvents(await theSportsDb('v1', `/eventspastleague.php?id=${id}`))
      const next = tsdbEvents(await theSportsDb('v1', `/eventsnextleague.php?id=${id}`))
      const items = [...new Map([...past.items, ...next.items].map((m) => [m.id, m])).values()].sort(byKickoff)
      return { name: info.name ?? past.name ?? next.name, sport: info.sport ?? past.sport ?? next.sport, items }
    },
    // Every match in play, every sport, in one v2 request, kept to the leagues followed. Live
    // scores need a premium key: without one the feed is marked unsupported (asked again daily).
    live: async (comps) => {
      if (!config.sport.thesportsdbLive) throw new Unsupported('live scores turned off (SPORT_THESPORTSDB_LIVE=off)')
      const body = await tsdbTryV2('/livescore/all')
      if (!body) throw new Unsupported('live scores need a premium TheSportsDB key (v2)')
      const got = tsdbEvents(body)
      return { name: undefined, items: got.items.filter((m) => comps.includes(m.comp)) }
    },
    // The league's teams by its name (v1 has no lookup by league id on every plan): ground and year founded.
    teams: async (comp) => {
      const info = await tsdbLeagueInfo(comp)
      if (!info.name) throw new Unsupported('the league’s name is not known yet, so its teams cannot be listed')
      return someTeams(tsdbTeams(await theSportsDb('v1', `/search_all_teams.php?l=${encodeURIComponent(info.name)}`), comp))
    },
  },
}

/** A feed the settings ask for: what to fetch, from whom. A live feed lists the competitions it covers. */
export type FeedDef = { provider: ProviderId; kind: Kind; competition: string; covers: string[] }

/** Every feed the current settings ask for. Empty when nothing is set up. */
export function wantedFeeds(): FeedDef[] {
  const s = config.sport
  if (!s.on) return []
  const out: FeedDef[] = []
  const per = (provider: ProviderId, comps: string[], oneLive: boolean, live = true) => {
    for (const c of comps) {
      out.push({ provider, kind: 'standings', competition: c, covers: [c] }, { provider, kind: 'fixtures', competition: c, covers: [c] })
      if (!oneLive && live) out.push({ provider, kind: 'live', competition: c, covers: [c] })
    }
    if (oneLive && live && comps.length) out.push({ provider, kind: 'live', competition: '*', covers: comps })
  }
  if (s.footballProvider === 'apisports') per('apisports-football', s.footballLeagues, true)
  if (s.footballProvider === 'football-data') {
    per('football-data', s.footballLeagues, false)
    // The whole season (results history) and top scorers: a few requests a day each.
    if (s.analytics) for (const c of s.footballLeagues) out.push({ provider: 'football-data', kind: 'season', competition: c, covers: [c] }, { provider: 'football-data', kind: 'scorers', competition: c, covers: [c] }, { provider: 'football-data', kind: 'teams', competition: c, covers: [c] })
  }
  if (s.footballProvider === 'apisports' && s.analytics) for (const c of s.footballLeagues) out.push({ provider: 'apisports-football', kind: 'scorers', competition: c, covers: [c] })
  if (s.basketballLeagues.length) per('apisports-basketball', s.basketballLeagues, false)
  // TheSportsDB: the football leagues if it is the football provider, then its own list (any sport).
  const tsdb = [...new Set([...(s.footballProvider === 'thesportsdb' ? s.footballLeagues.map(theSportsDbId) : []), ...s.thesportsdbLeagues])]
  if (tsdb.length) per('thesportsdb', tsdb, true, s.thesportsdbLive)
  // The clubs of each league, for the club pages: one request a day each.
  if (s.analytics) for (const c of tsdb) out.push({ provider: 'thesportsdb', kind: 'teams', competition: c, covers: [c] })
  return out
}

/** Whether any live sport is set up. Without it the site shows no sport data at all. */
export const sportConfigured = () => wantedFeeds().length > 0
