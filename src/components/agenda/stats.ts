/**
 * The figures the Coming up page states about what is ahead. Every one is read from data the site
 * already holds: a competition's table (GET /api/v1/sport), the fixtures themselves, the forecast.
 * Nothing is predicted, rated or estimated here. Where a table is missing, the figure is left out.
 *
 *   sideOf        a side's place in its table and its record ("6th", "27 pts"; "2nd East", ".677")
 *   daySummary    for one competition on one day: the pick of the day and the widest gap, each by a
 *                 plain rule that the page states beside it
 *   agendaCounts  how many entries today, tomorrow and in the next seven days, by kind
 */
import { Entry, KINDS, Kind, dayKey, dayStart } from './model'
import { groupShort, ordinalOf, pct3 } from '@/components/sport/insights'
import type { Competition, Match, Standing } from '@/live/sport'
import { byWinRate } from '@/live/sport'

export type Side = {
  team: string
  row: Standing | null
  /** "6th", or "2nd East" where the table is in groups. */
  place: string | null
  /** "27 pts", or the win rate ".677" in sports ranked by it. */
  record: string | null
}

const rowCache = new WeakMap<object, Map<string, Standing>>()
function rowOf(comp: Competition, team: string) {
  let map = rowCache.get(comp.table)
  if (!map) {
    map = new Map(comp.table.rows.map((r) => [r.team, r]))
    rowCache.set(comp.table, map)
  }
  return map.get(team) ?? null
}

/** The win rate of a table row: the provider's own where it sends one, else wins over games decided. */
const rateOf = (r: Standing) => (typeof r.pct === 'number' ? r.pct : r.w + r.l > 0 ? r.w / (r.w + r.l) : null)

export function sideOf(comp: Competition, team: string): Side {
  const row = rowOf(comp, team)
  if (!row || !row.p) return { team, row: null, place: null, record: null }
  const rate = rateOf(row)
  return {
    team,
    row,
    place: `${ordinalOf(row.pos)}${row.group ? ` ${groupShort(row.group)}` : ''}`,
    record: byWinRate(comp.sport) ? (rate === null ? null : pct3(rate)) : `${row.pts} pts`,
  }
}

export type Summary = {
  /** The fixture between the two best-placed sides, by the rule in `pickRule`. */
  pick: { id: string; text: string } | null
  pickRule: string
  /** The fixture whose sides are furthest apart in the table. */
  gap: { id: string; text: string } | null
}

/**
 * One competition's fixtures on one day. Needs at least two fixtures with both sides in the table,
 * or there is nothing to compare. Tables in groups ranked by points (cup group stages) are left
 * alone: places in different groups do not compare.
 */
export function daySummary(comp: Competition, entries: Entry[]): Summary | null {
  const rated = byWinRate(comp.sport)
  if (!rated && comp.table.rows.some((r) => r.group)) return null
  const rows = entries
    .filter((e) => e.match && e.state !== 'postponed')
    .map((e) => {
      const m = e.match!.m as Match
      const h = rowOf(comp, m.home)
      const a = rowOf(comp, m.away)
      if (!h || !a || !h.p || !a.p) return null
      if (rated) {
        const hr = rateOf(h)
        const ar = rateOf(a)
        if (hr === null || ar === null) return null
        // Higher is better for both: the weaker record of the two, then the two together.
        return { e, m, floor: Math.min(hr, ar), both: hr + ar, apart: Math.abs(hr - ar), words: `${pct3(hr)} v ${pct3(ar)}` }
      }
      return { e, m, floor: -Math.max(h.pos, a.pos), both: -(h.pos + a.pos), apart: Math.abs(h.pts - a.pts), words: `${ordinalOf(h.pos)} v ${ordinalOf(a.pos)}` }
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
  if (rows.length < 2) return null

  const byBest = [...rows].sort((x, y) => y.floor - x.floor || y.both - x.both)
  // Two fixtures exactly level by the rule: no pick, rather than one chosen by chance.
  const top = byBest[0].floor === byBest[1].floor && byBest[0].both === byBest[1].both ? null : byBest[0]
  const byApart = [...rows].sort((x, y) => y.apart - x.apart)
  const wide = byApart[0].apart > 0 && byApart[0].apart !== byApart[1].apart ? byApart[0] : null
  return {
    pick: top && { id: top.e.id, text: `${top.m.home} v ${top.m.away} (${top.words})` },
    pickRule: rated ? 'the game whose weaker side has the best win rate' : 'the match whose lower-placed side stands highest in the table',
    gap: wide && {
      id: wide.e.id,
      text: rated ? `${wide.m.home} v ${wide.m.away} (${wide.words})` : `${wide.m.home} v ${wide.m.away}, ${wide.apart} ${wide.apart === 1 ? 'point' : 'points'} apart (${wide.words})`,
    },
  }
}

/* ---------- The page's counts ---------- */

export type Tally = { total: number; kinds: [Kind, number][] }
const tally = (list: Entry[]): Tally => ({ total: list.length, kinds: KINDS.map((k) => [k, list.filter((e) => e.kind === k).length] as [Kind, number]).filter(([, n]) => n > 0) })

export function agendaCounts(entries: Entry[], now: number) {
  const today = dayKey(now)
  const t = new Date(dayStart(today))
  const plus = (n: number) => dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() + n).getTime())
  const tomorrow = plus(1)
  const weekEnd = plus(7)
  const perDay = new Map<string, number>()
  for (const e of entries) perDay.set(e.day, (perDay.get(e.day) ?? 0) + 1)
  let busiest: { day: string; n: number } | null = null
  for (const [day, n] of perDay) if (!busiest || n > busiest.n) busiest = { day, n }
  const on = entries.filter((e) => e.state === 'now' || e.state === 'due').length
  return {
    today: tally(entries.filter((e) => e.day === today)),
    tomorrow: tally(entries.filter((e) => e.day === tomorrow)),
    /** Today and the six days after it. */
    week: tally(entries.filter((e) => e.day >= today && e.day < weekEnd)),
    busiest: perDay.size > 1 ? busiest : null,
    on,
  }
}
