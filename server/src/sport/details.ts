/**
 * Match detail from TheSportsDB v2 (premium keys only): the timeline (goals, cards, substitutions),
 * the match stats and the line-ups, for the match centre.
 *
 * Fetched only for matches in the leagues followed that are in play or finished in the last six
 * hours, and only with room to spare in the per-minute allowance (at most 60% of it in use, three
 * requests a pass): the scoreboard always comes first.
 *
 *   In play      timeline and stats every 4 minutes; line-ups once
 *   Full time    one last fetch, then never again
 *   Nothing      two answers in a row with no detail at all (most sports other than football): stop
 *   Refused      a key v2 refuses, or SPORT_THESPORTSDB_DETAILS=off: nothing is fetched, and the
 *                match centre simply shows no detail
 *   Slow down    "too many requests": no detail for five minutes; the scoreboard is unaffected
 */
import { bump } from '../cache'
import { config } from '../config'
import { q } from '../db'
import { LineupItem, Match, MatchDetail, RateLimited, StatLine, TimelineItem, tsdbDetail, tsdbMinuteUse, tsdbV2Usable } from './providers'

type Stored = Partial<MatchDetail> & { empty?: number }
type Row = { match_id: string; final: boolean; next_at: Date; fails: number; data: Stored }

let restUntil = 0
const LIVE_EVERY_S = 240
const RECENT_MS = 6 * 3600000

const inPlay = (m: Match) => m.status === 'live' || m.status === 'ht'

/** The parts to ask for now: timeline and stats every time, line-ups until we have them. */
export function partsDue(stored: Stored | undefined): ('timeline' | 'stats' | 'lineup')[] {
  return stored?.lineup?.length ? ['timeline', 'stats'] : ['timeline', 'stats', 'lineup']
}

export async function detailPass(now = Date.now()) {
  if (!config.sport.thesportsdbDetails || !tsdbV2Usable(now) || now < restUntil) return
  const { used, of } = tsdbMinuteUse()
  let room = Math.min(3, Math.floor(of * 0.6) - used)
  if (room <= 0) return

  const feeds = await q<{ competition: string; data: Match[] }>("SELECT competition, data FROM sport_feeds WHERE provider = 'thesportsdb' AND kind = 'fixtures'")
  const candidates = feeds.flatMap((f) => (f.data ?? []).filter((m) => inPlay(m) || (m.status === 'ft' && now - new Date(m.kickoff).getTime() < RECENT_MS)).map((m) => ({ comp: f.competition, m })))
  if (!candidates.length) return
  const rows = await q<Row>("SELECT match_id, final, next_at, fails, data FROM sport_match_details WHERE provider = 'thesportsdb' AND match_id = ANY($1)", [candidates.map((c) => c.m.id)])
  const byId = new Map(rows.map((r) => [r.match_id, r]))
  const due = candidates
    .filter(({ m }) => {
      const r = byId.get(m.id)
      return !r || (!r.final && new Date(r.next_at).getTime() <= now)
    })
    // In play first, then the oldest kick-off.
    .sort((a, b) => Number(inPlay(b.m)) - Number(inPlay(a.m)) || a.m.kickoff.localeCompare(b.m.kickoff))

  for (const { comp, m } of due) {
    const row = byId.get(m.id)
    const parts = partsDue(row?.data)
    if (parts.length > room) break
    const got: Stored = { ...(row?.data ?? {}) }
    try {
      for (const part of parts) {
        room--
        const answer = await tsdbDetail(part, m.id)
        if (answer === null) return // v2 refused the key: no detail from now on (until it is tried again tomorrow)
        if (part === 'stats') got.stats = answer as StatLine[]
        if (part === 'timeline') got.timeline = answer as TimelineItem[]
        if (part === 'lineup') got.lineup = answer as LineupItem[]
      }
      const nothing = !got.stats?.length && !got.timeline?.length && !got.lineup?.length
      got.empty = nothing ? (got.empty ?? 0) + 1 : 0
      const final = m.status === 'ft' || got.empty >= 2
      await q(
        `INSERT INTO sport_match_details (provider, match_id, competition, data, final, fetched_at, next_at, fails) VALUES ('thesportsdb', $1, $2, $3::jsonb, $4, now(), now() + make_interval(secs => $5::int), 0)
         ON CONFLICT (provider, match_id) DO UPDATE SET data = EXCLUDED.data, final = EXCLUDED.final, fetched_at = now(), next_at = EXCLUDED.next_at, fails = 0`,
        [m.id, comp, JSON.stringify(got), final, LIVE_EVERY_S]
      )
      if (!nothing) await bump('sport-detail')
    } catch (e: any) {
      if (e instanceof RateLimited) {
        restUntil = Date.now() + 5 * 60000
        return
      }
      const fails = (row?.fails ?? 0) + 1
      const wait = Math.min(1800, 120 * 2 ** Math.min(fails - 1, 4))
      await q(
        `INSERT INTO sport_match_details (provider, match_id, competition, next_at, fails) VALUES ('thesportsdb', $1, $2, now() + make_interval(secs => $3::int), $4)
         ON CONFLICT (provider, match_id) DO UPDATE SET next_at = EXCLUDED.next_at, fails = EXCLUDED.fails, final = sport_match_details.final OR EXCLUDED.fails >= 6`,
        [m.id, comp, wait, fails]
      )
      if (config.logLevel === 'debug') console.warn(`Sport: TheSportsDB detail for ${m.id} failed: ${e?.message ?? e}`)
    }
    if (room <= 0) break
  }
}

/** What the match centre shows: the stored detail, if any, with its age. */
export async function storedDetail(provider: string, matchId: string) {
  const r = await q<{ data: Stored; fetched_at: Date | null; final: boolean }>('SELECT data, fetched_at, final FROM sport_match_details WHERE provider = $1 AND match_id = $2', [provider, matchId])
  const row = r[0]
  if (!row?.fetched_at) return null
  const d = row.data ?? {}
  if (!d.stats?.length && !d.timeline?.length && !d.lineup?.length) return null
  return { fetchedAt: new Date(row.fetched_at).toISOString(), final: row.final, stats: d.stats ?? [], timeline: d.timeline ?? [], lineup: d.lineup ?? [] }
}
