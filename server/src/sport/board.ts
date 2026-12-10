/**
 * The scoreboard the site reads (GET /api/v1/sport), built only from what the engine has stored.
 * Nothing here asks a provider. Each competition says where its figures come from, when they
 * were fetched, and whether they are older than they should be ("stale").
 */
import { cached } from '../cache'
import { q } from '../db'
import { computedTable, currentSeason } from './analytics'
import { Match, PROVIDERS, ProviderId, Sport, Standing, theSportsDbSport, wantedFeeds } from './providers'
import { finishedResults } from './store'

export type Competition = {
  /** "football-data:PL", "apisports-basketball:12", "thesportsdb:4387" */
  id: string
  sport: Sport
  name: string
  provider: ProviderId
  source: string
  credit: { name: string; url: string }
  /** The newest of the table's and the fixtures' fetch times. Null until the first answer. */
  fetchedAt: string | null
  stale: boolean
  /** 'ok', or why there is nothing: 'waiting' (not fetched yet), 'unsupported' (the plan does not cover it), 'error'. */
  status: 'ok' | 'waiting' | 'unsupported' | 'error'
  /**
   * `computed`: the provider gives no table for this competition (TheSportsDB has tables for featured
   * football leagues only), so it was worked out from the stored results; `fetchedAt` is then the time
   * of the newest result. Labelled as computed wherever it shows.
   */
  table: { fetchedAt: string | null; rows: Standing[]; computed?: boolean }
  matches: { fetchedAt: string | null; rows: Match[] }
  /** While a match is on: how often the scores are asked for, in seconds, and anything a reader should know about them. */
  live: { everyS: number | null; note?: string }
}
export type Board = { configured: boolean; generatedAt: string; competitions: Competition[] }

/** Names to show before the provider has told us. */
const KNOWN: Record<string, string> = { '4328': 'Premier League', '4387': 'NBA', '4391': 'NFL', '4424': 'MLB', '4380': 'NHL', '4335': 'La Liga', '4332': 'Serie A', '4331': 'Bundesliga', '4334': 'Ligue 1', '4480': 'Champions League', '39': 'Premier League', PL: 'Premier League', '12': 'NBA', '140': 'La Liga', PD: 'La Liga', '135': 'Serie A', SA: 'Serie A', '78': 'Bundesliga', BL1: 'Bundesliga', '61': 'Ligue 1', FL1: 'Ligue 1', '2': 'Champions League', CL: 'Champions League' }

const HOUR = 3600000
/** Older than this, a block is marked stale. Tables change after each round; fixtures every few hours; scores by the minute. */
const STALE = { standings: 36 * HOUR, fixtures: 12 * HOUR, inPlay: 20 * 60000 }

type Row = { provider: ProviderId; kind: string; competition: string; name: string | null; sport: Sport | null; data: any[]; status: string; fetched_at: Date | null }

export async function sportBoard(): Promise<Board> {
  const feeds = wantedFeeds()
  if (!feeds.length) return { configured: false, generatedAt: new Date().toISOString(), competitions: [] }
  return cached('sport', 'board', 30, async () => {
    const rows = await q<Row>("SELECT provider, kind, competition, name, sport, data, status, fetched_at FROM sport_feeds WHERE kind IN ('standings', 'fixtures', 'live')")
    const now = Date.now()
    const find = (provider: string, kind: string, competition: string) => rows.find((r) => r.provider === provider && r.kind === kind && r.competition === competition)
    const at = (r?: Row) => (r?.fetched_at ? new Date(r.fetched_at).toISOString() : null)
    const old = (r: Row | undefined, ms: number) => !!r?.fetched_at && now - new Date(r.fetched_at).getTime() > ms

    const competitions = await Promise.all(feeds
      .filter((f) => f.kind === 'standings')
      .map(async (f): Promise<Competition> => {
        const p = PROVIDERS[f.provider]
        const table = find(f.provider, 'standings', f.competition)
        const fixtures = find(f.provider, 'fixtures', f.competition)
        const live = rows.find((r) => r.provider === f.provider && r.kind === 'live' && (r.competition === f.competition || r.competition === '*'))
        // One provider may cover many sports (TheSportsDB): each answer says which.
        const sport: Sport = table?.sport || fixtures?.sport || (f.provider === 'thesportsdb' ? theSportsDbSport(f.competition) : undefined) || p.sport
        let standings = (table?.data ?? []) as Standing[]
        // Basketball tables come in conferences and divisions: show the conferences when there are any.
        if (sport === 'basketball' && standings.some((s) => /conference/i.test(s.group ?? ''))) standings = standings.filter((s) => /conference/i.test(s.group ?? ''))
        // No table from the provider: work one out from the season's results, if there are enough.
        let computed: { at: string | null } | null = null
        if (!standings.length) {
          const { results, updatedAt } = await finishedResults(f.provider, f.competition).catch(() => ({ results: [], updatedAt: null }))
          const season = currentSeason(results)
          if (season.length >= 10) {
            standings = computedTable(season, sport, f.provider === 'thesportsdb' && f.competition === '4387')
            computed = { at: updatedAt }
          }
        }
        const matches = ((fixtures?.data ?? []) as Match[]).filter((m) => {
          const t = new Date(m.kickoff).getTime()
          return t > now - 3 * 24 * HOUR && t < now + 8 * 24 * HOUR
        })
        const inPlay = matches.some((m) => m.status === 'live' || m.status === 'ht')
        // Scores in play are only as fresh as the last live fetch (or the fixtures, if newer).
        const newestScores = Math.max(live?.fetched_at ? new Date(live.fetched_at).getTime() : 0, fixtures?.fetched_at ? new Date(fixtures.fetched_at).getTime() : 0)
        const stale = old(table, STALE.standings) || old(fixtures, STALE.fixtures) || (inPlay && now - newestScores > STALE.inPlay)
        const times = [at(table), at(fixtures)].filter((t): t is string => !!t).sort()
        const statuses = [table?.status, fixtures?.status]
        const tableAt = computed ? computed.at : at(table)
        const status: Competition['status'] = standings.length || matches.length ? 'ok' : statuses.includes('unsupported') ? 'unsupported' : statuses.includes('error') ? 'error' : 'waiting'
        return {
          id: `${f.provider}:${f.competition}`,
          sport,
          name: table?.name || fixtures?.name || KNOWN[f.competition] || `League ${f.competition}`,
          provider: f.provider,
          source: p.label,
          credit: p.credit,
          fetchedAt: times.at(-1) ?? null,
          stale,
          status,
          table: computed ? { fetchedAt: tableAt, rows: standings, computed: true } : { fetchedAt: tableAt, rows: standings },
          matches: { fetchedAt: newestScores ? new Date(newestScores).toISOString() : null, rows: matches },
          live: {
            everyS: live ? (p.liveEveryS ?? (p.budget === null ? 120 : null)) : null,
            note: f.provider === 'football-data' ? 'On football-data.org’s free plan, live scores can run a few minutes behind.' : undefined,
          },
        }
      }))
    return { configured: true, generatedAt: new Date().toISOString(), competitions }
  })
}
