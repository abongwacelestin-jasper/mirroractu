/**
 * Keeping what the engine fetches, for the analytics: every match seen (sport_results) and the
 * table as it stood each day (sport_table_snapshots). Written only by the engine, from answers it
 * already has; read by board.ts and stats.ts. No request to a provider is made here.
 */
import { q } from '../db'
import type { Result } from './analytics'
import { Match, ProviderId, Standing, isLeagueRound } from './providers'

/** Save matches into the results history. Only rows that changed are written. */
export async function storeResults(provider: ProviderId, competition: string, matches: Match[]) {
  const rows = matches.filter((m) => m.id && m.kickoff && m.home && m.away)
  if (!rows.length) return
  // In slices, so a season of 1,300 NBA games stays a modest statement.
  for (let i = 0; i < rows.length; i += 400) {
    const slice = rows.slice(i, i + 400).map((m) => ({ id: m.id, kickoff: m.kickoff, round: m.round ?? null, home: m.home, away: m.away, hs: m.hs ?? null, as: m.as ?? null, status: m.status }))
    await q(
      `INSERT INTO sport_results (provider, competition, id, kickoff, round, home, away, home_score, away_score, status)
       SELECT $1, $2, x.id, x.kickoff::timestamptz, x.round, x.home, x.away, x.hs, x."as", x.status
       FROM jsonb_to_recordset($3::jsonb) AS x(id text, kickoff text, round int, home text, away text, hs int, "as" int, status text)
       ON CONFLICT (provider, competition, id) DO UPDATE SET kickoff = EXCLUDED.kickoff, round = coalesce(EXCLUDED.round, sport_results.round), home = EXCLUDED.home,
         away = EXCLUDED.away, home_score = EXCLUDED.home_score, away_score = EXCLUDED.away_score, status = EXCLUDED.status, updated_at = now()
       WHERE (sport_results.kickoff, sport_results.home, sport_results.away, sport_results.home_score, sport_results.away_score, sport_results.status, sport_results.round)
         IS DISTINCT FROM (EXCLUDED.kickoff, EXCLUDED.home, EXCLUDED.away, EXCLUDED.home_score, EXCLUDED.away_score, EXCLUDED.status, coalesce(EXCLUDED.round, sport_results.round))`,
      [provider, competition, JSON.stringify(slice)]
    )
  }
}

/** Today's table (UTC day) as the last answer gave it. One row a day per competition. */
export async function snapshotTable(provider: ProviderId, competition: string, rows: Standing[]) {
  if (!rows.length) return
  await q(
    `INSERT INTO sport_table_snapshots (provider, competition, day, rows) VALUES ($1, $2, (now() AT TIME ZONE 'UTC')::date, $3::jsonb)
     ON CONFLICT (provider, competition, day) DO UPDATE SET rows = EXCLUDED.rows, taken_at = now()`,
    [provider, competition, JSON.stringify(rows.map(({ logo: _l, ...r }) => r))]
  )
}

type ResultRow = { id: string; kickoff: Date; round: number | null; home: string; away: string; home_score: number; away_score: number }

/** Finished league games of one competition's current season, oldest first (pre-season and play-offs left out). */
export async function finishedResults(provider: ProviderId, competition: string): Promise<{ results: Result[]; updatedAt: string | null }> {
  const rows = await q<ResultRow & { updated_at: Date }>(
    `SELECT id, kickoff, round, home, away, home_score, away_score, updated_at FROM sport_results
     WHERE provider = $1 AND competition = $2 AND status = 'ft' AND home_score IS NOT NULL AND away_score IS NOT NULL AND kickoff > now() - interval '400 days'
     ORDER BY kickoff, id`,
    [provider, competition]
  )
  const results = rows.filter((r) => isLeagueRound(r.round ?? undefined)).map((r): Result => ({ id: r.id, kickoff: new Date(r.kickoff).toISOString(), round: r.round ?? undefined, home: r.home, away: r.away, hs: r.home_score, as: r.away_score }))
  const updated = rows.reduce((t, r) => Math.max(t, new Date(r.updated_at).getTime()), 0)
  return { results, updatedAt: updated ? new Date(updated).toISOString() : null }
}

/** Finished games between two teams, any competition of this provider, newest first. */
export async function meetings(provider: ProviderId, a: string, b: string, limit = 6): Promise<Result[]> {
  const rows = await q<ResultRow>(
    `SELECT id, kickoff, round, home, away, home_score, away_score FROM sport_results
     WHERE provider = $1 AND status = 'ft' AND home_score IS NOT NULL AND ((home = $2 AND away = $3) OR (home = $3 AND away = $2))
     ORDER BY kickoff DESC LIMIT $4`,
    [provider, a, b, limit]
  )
  return rows.map((r) => ({ id: r.id, kickoff: new Date(r.kickoff).toISOString(), round: r.round ?? undefined, home: r.home, away: r.away, hs: r.home_score, as: r.away_score }))
}

/** One stored match, if the fixtures window no longer has it. */
export async function storedMatch(provider: ProviderId, competition: string, id: string): Promise<Match | null> {
  const r = await q<ResultRow & { status: Match['status'] }>(`SELECT id, kickoff, round, home, away, home_score, away_score, status FROM sport_results WHERE provider = $1 AND competition = $2 AND id = $3`, [provider, competition, id])
  const m = r[0]
  if (!m) return null
  return { id: m.id, comp: competition, kickoff: new Date(m.kickoff).toISOString(), status: m.status, home: m.home, away: m.away, hs: m.home_score ?? undefined, as: m.away_score ?? undefined, round: m.round ?? undefined }
}

/** The daily table snapshots of the current season (at most a year). */
export async function tableSnapshots(provider: ProviderId, competition: string) {
  const rows = await q<{ day: string; rows: Standing[] }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day, rows FROM sport_table_snapshots WHERE provider = $1 AND competition = $2 AND day > now() - interval '370 days' ORDER BY day`, [provider, competition])
  // From the start of the current season: after the last day the games played went down (a new season).
  const played = (rs: Standing[]) => rs.reduce((n, x) => n + x.p, 0)
  let start = 0
  for (let i = 1; i < rows.length; i++) if (played(rows[i].rows) < played(rows[i - 1].rows)) start = i
  return rows.slice(start)
}
