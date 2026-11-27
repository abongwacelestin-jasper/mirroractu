/**
 * Where live sport comes from, and how each provider's answers are turned into one shape.
 *
 *   apisports-football    API-Football v3     https://v3.football.api-sports.io     header x-apisports-key
 *   apisports-basketball  API-Basketball v1   https://v1.basketball.api-sports.io   same key, its own daily allowance
 *   football-data         Football-Data v4    https://api.football-data.org/v4      header X-Auth-Token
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
/** `minute` is display text: "67'", "90+3'", "Q3 8'", "OT". `hs`/`as` are home and away scores, absent before kickoff. */
export type Match = { id: string; comp: string; kickoff: string; status: MatchStatus; minute?: string; home: string; away: string; homeLogo?: string; awayLogo?: string; hs?: number; as?: number }

export type Sport = 'football' | 'basketball'
export type ProviderId = 'apisports-football' | 'apisports-basketball' | 'football-data'
export type Kind = 'standings' | 'fixtures' | 'live'
/** One answer: the competition's name if the provider gave it, the items, and what is left of today's allowance if it said. */
export type Got<T> = { name?: string; items: T[] }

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
  /** Most requests per UTC day, or null when the provider has no daily cap. */
  budget: number | null
  /** How long after kickoff a match may still be in play, for the live-polling window. */
  matchMinutes: number
  standings(comp: string): Promise<Got<Standing>>
  fixtures(comp: string): Promise<Got<Match>>
  /** Matches in play (API-Football: one request for every league), or today's matches with their scores. */
  live(comps: string[]): Promise<Got<Match>>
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
 * away } } }] }. During a match `score.fullTime` holds the score so far. `minute` and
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
    }
  })
  return { name: str(body?.competition?.name) || undefined, items: items.filter((m: Match) => m.id && m.kickoff && m.home && m.away).sort(byKickoff) }
}

/* ---------- The providers ---------- */

const AF = 'https://v3.football.api-sports.io'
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
    standings: async (comp) => fdStandings(await footballData(`/competitions/${footballDataCode(comp)}/standings`)),
    // dateTo is inclusive. The free plan refuses very long ranges, so this stays under ten days.
    fixtures: async (comp) => fdMatches(await footballData(`/competitions/${footballDataCode(comp)}/matches?dateFrom=${utcDay(-2)}&dateTo=${utcDay(6)}`)),
    live: async (comps) => fdMatches(await footballData(`/competitions/${footballDataCode(comps[0])}/matches?dateFrom=${utcDay(0)}&dateTo=${utcDay(0)}`)),
  },
}

/** A feed the settings ask for: what to fetch, from whom. A live feed lists the competitions it covers. */
export type FeedDef = { provider: ProviderId; kind: Kind; competition: string; covers: string[] }

/** Every feed the current settings ask for. Empty when nothing is set up. */
export function wantedFeeds(): FeedDef[] {
  const s = config.sport
  if (!s.on) return []
  const out: FeedDef[] = []
  const per = (provider: ProviderId, comps: string[], oneLive: boolean) => {
    for (const c of comps) {
      out.push({ provider, kind: 'standings', competition: c, covers: [c] }, { provider, kind: 'fixtures', competition: c, covers: [c] })
      if (!oneLive) out.push({ provider, kind: 'live', competition: c, covers: [c] })
    }
    if (oneLive && comps.length) out.push({ provider, kind: 'live', competition: '*', covers: comps })
  }
  if (s.footballProvider === 'apisports') per('apisports-football', s.footballLeagues, true)
  if (s.footballProvider === 'football-data') per('football-data', s.footballLeagues, false)
  if (s.basketballLeagues.length) per('apisports-basketball', s.basketballLeagues, false)
  return out
}

/** Whether any live sport is set up. Without it the site shows no sport data at all. */
export const sportConfigured = () => wantedFeeds().length > 0
