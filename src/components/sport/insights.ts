/**
 * What the table and the stored results say, as short findings for the Scoreboard: the lead at the
 * top, runs, attack and defence, home and away records, who moved. Every finding is worked out here
 * from figures the API already returned (the provider's table, and MirrorActu's analytics of the
 * stored results); a finding whose figures are missing is left out, never filled in.
 */
import { Competition, Standing, byWinRate } from '@/live/sport'
import type { Analytics, Outcome, TeamStats } from '@/live/sportStats'

export type Insight = {
  key: string
  label: string
  team: string
  /** The figure, with its unit, as one string. */
  value: string
  detail?: string
  form?: Outcome[]
  /** Which race rail to draw under this finding (a group name, or '' for a single table). */
  race?: string
}

export const ordinalOf = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`
}
/** "Eastern Conference" as "East", for tight places. */
export const groupShort = (g: string) => g.replace(/ Conference$/, '').replace(/^(East|West)ern$/, '$1')
export const pct3 = (v: number) => v.toFixed(3).replace(/^0/, '')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const names = (list: string[]) => (list.length <= 1 ? list[0] ?? '' : list.length === 2 ? `${list[0]} and ${list[1]}` : `${list[0]}, ${list[1]} and ${plural(list.length - 2, 'other')}`)

/** Games behind the leader: half the difference in wins plus half the difference in losses. */
export const gamesBehind = (leader: { w: number; l: number }, r: { w: number; l: number }) => (leader.w - r.w + (r.l - leader.l)) / 2
export const gbText = (gb: number) => (gb === 0 ? '0' : Number.isInteger(gb) ? String(gb) : gb.toFixed(1))

/** The best by `score` (higher is better), with everyone level on it. Table order breaks the tie for who is named. */
function best<T extends { team: string }>(list: T[], score: (t: T) => number, ok: (t: T) => boolean = () => true) {
  const pool = list.filter(ok)
  if (!pool.length) return null
  const top = Math.max(...pool.map(score))
  const tied = pool.filter((t) => score(t) === top)
  return { first: tied[0], others: tied.slice(1).map((t) => t.team), value: top }
}
/** Per game, to one decimal, from the totals (not from an already rounded figure). */
export const per = (n: number, games: number) => (games ? Math.round((n / games) * 10) / 10 : 0)
const level = (others: string[]) => (others.length ? ` Level with ${names(others)}.` : '')

/** The places each team moved between the last two matchdays of the rebuilt table. Football leagues only. */
export function movement(analytics: Analytics | null) {
  const h = analytics?.history
  const out = new Map<string, { from: number; to: number }>()
  if (!h || h.basis !== 'matchday' || h.labels.length < 2) return { since: null as number | string | null, moves: out }
  for (const s of h.series) {
    const to = s.pos.at(-1)
    const from = s.pos.at(-2)
    if (typeof to === 'number' && typeof from === 'number' && !h.adjusted.includes(s.team)) out.set(s.team, { from, to })
  }
  return { since: h.labels.at(-2)!, moves: out }
}

export function insightsFor(comp: Competition, analytics: Analytics | null): Insight[] {
  const rows = comp.table.rows
  if (!rows.length) return []
  const rate = byWinRate(comp.sport)
  const football = comp.sport === 'football'
  const out: Insight[] = []
  const groups = [...new Set(rows.map((r) => r.group ?? ''))]
  // In table order, so a tie names the higher-placed team.
  const order = new Map(rows.map((r, i) => [r.team, i]))
  const teams: TeamStats[] = [...(analytics?.teams ?? [])].filter((t) => order.has(t.team)).sort((a, b) => order.get(a.team)! - order.get(b.team)!)

  // The lead at the top, per table (per conference where there are conferences).
  for (const g of groups) {
    const list = rows.filter((r) => (r.group ?? '') === g)
    const [a, b] = list
    if (!a || !b || !a.p) continue
    const label = g ? `Top of the ${groupShort(g)}` : 'Top of the table'
    if (rate) {
      const gb = gamesBehind(a, b)
      out.push({
        key: `lead-${g}`, label, team: a.team, value: `${a.w}–${a.l}`, race: g,
        detail: gb > 0 ? `${plural(Number(gbText(gb)), 'game')} ahead of ${b.team} (${b.w}–${b.l}), on a win rate of ${pct3(a.pct ?? a.w / a.p)}.` : `Ahead of ${b.team} (${b.w}–${b.l}) on win rate, ${pct3(a.pct ?? a.w / a.p)}.`,
      })
    } else {
      const gap = a.pts - b.pts
      const inHand = a.p - b.p
      const hand = inHand > 0 ? ` ${b.team} have ${plural(inHand, 'game')} in hand.` : inHand < 0 ? ` ${a.team} have ${plural(-inHand, 'game')} in hand.` : ''
      out.push({
        key: `lead-${g}`, label, team: a.team, value: gap > 0 ? `+${plural(gap, 'pt')}` : 'Level', race: g,
        detail: (gap > 0 ? `${plural(gap, 'point')} clear of ${b.team} after ${plural(a.p, 'game')}.` : `Level on ${plural(a.pts, 'point')} with ${b.team}, ahead on the tie-break.`) + hand,
      })
    }
  }

  if (teams.length) {
    const winRun = best(teams, (t) => t.runs.wins, (t) => t.runs.wins >= 3)
    if (winRun) out.push({ key: 'win-run', label: rate ? 'Longest winning streak' : 'Longest winning run', team: winRun.first.team, value: `${winRun.value} wins`, detail: `Won the last ${winRun.value}.${level(winRun.others)}` })

    if (football) {
      const unbeaten = best(teams, (t) => t.runs.unbeaten, (t) => t.runs.unbeaten >= 4)
      if (unbeaten) out.push({ key: 'unbeaten', label: 'Longest unbeaten run', team: unbeaten.first.team, value: `${unbeaten.value} games`, detail: `No defeat in the last ${unbeaten.value}.${level(unbeaten.others)}` })
    }

    if (rate) {
      const lossRun = best(teams, (t) => t.runs.losses, (t) => t.runs.losses >= 2)
      if (lossRun) out.push({ key: 'loss-run', label: 'Longest losing streak', team: lossRun.first.team, value: `${lossRun.value} losses`, detail: `Lost the last ${lossRun.value}.${level(lossRun.others)}` })
    } else {
      const winless = best(teams, (t) => t.runs.winless, (t) => t.runs.winless >= 3)
      if (winless) out.push({ key: 'winless', label: 'Longest wait for a win', team: winless.first.team, value: `${winless.value} games`, detail: `No win in the last ${winless.value}.${level(winless.others)}` })
    }

    const played = (t: TeamStats) => t.all.p > 0
    if (rate || !football) {
      const attack = best(teams, (t) => per(t.all.gf, t.all.p), played)
      if (attack) out.push({ key: 'attack', label: 'Most points a game', team: attack.first.team, value: attack.value.toFixed(1), detail: `${attack.first.all.gf.toLocaleString()} points in ${plural(attack.first.all.p, 'game')}.${level(attack.others)}` })
      const defence = best(teams, (t) => -per(t.all.ga, t.all.p), played)
      if (defence) out.push({ key: 'defence', label: 'Fewest points allowed a game', team: defence.first.team, value: (-defence.value).toFixed(1), detail: `${defence.first.all.ga.toLocaleString()} allowed in ${plural(defence.first.all.p, 'game')}.${level(defence.others)}` })
    } else {
      const attack = best(teams, (t) => t.all.gf, played)
      if (attack) out.push({ key: 'attack', label: 'Most goals scored', team: attack.first.team, value: `${attack.value} goals`, detail: `${attack.first.gfPer.toFixed(2)} a game over ${plural(attack.first.all.p, 'game')}.${level(attack.others)}` })
      const defence = best(teams, (t) => -t.all.ga, played)
      if (defence) out.push({ key: 'defence', label: 'Fewest goals conceded', team: defence.first.team, value: `${defence.first.all.ga} conceded`, detail: `${defence.first.gaPer.toFixed(2)} a game, with ${plural(defence.first.cleanSheets, 'clean sheet')}.${level(defence.others)}` })
    }

    // Home and away: three games at least, so one good afternoon is not a record.
    for (const side of ['home', 'away'] as const) {
      const label = side === 'home' ? 'Best home record' : rate ? 'Best road record' : 'Best away record'
      const where = side === 'home' ? 'at home' : 'away'
      if (rate || !football) {
        const b = best(teams, (t) => t[side].w / t[side].p, (t) => t[side].p >= 3)
        if (b) out.push({ key: side, label, team: b.first.team, value: `${b.first[side].w}–${b.first[side].l}`, detail: `Win rate ${pct3(b.value)} ${where}.${level(b.others)}` })
      } else {
        const b = best(teams, (t) => (t[side].pts ?? 0) / t[side].p, (t) => t[side].p >= 3 && t[side].pts !== null)
        if (b) {
          const s = b.first[side]
          out.push({ key: side, label, team: b.first.team, value: `${s.pts} pts`, detail: `Won ${s.w}, drawn ${s.d}, lost ${s.l} ${where}: ${b.value.toFixed(2)} points a game.${level(b.others)}` })
        }
      }
    }

    if (rate) {
      const margin = best(teams, (t) => Math.round(((t.all.gf - t.all.ga) / t.all.p) * 10) / 10, played)
      if (margin && margin.value > 0) out.push({ key: 'margin', label: 'Best average margin', team: margin.first.team, value: `+${margin.value.toFixed(1)}`, detail: `Scoring ${per(margin.first.all.gf, margin.first.all.p).toFixed(1)} a game and allowing ${per(margin.first.all.ga, margin.first.all.p).toFixed(1)}.${level(margin.others)}` })
    }

    // Who moved, between the last two matchdays.
    const { since, moves } = movement(analytics)
    if (since !== null) {
      const moved = teams.filter((t) => moves.has(t.team)).map((t) => ({ team: t.team, ...moves.get(t.team)!, by: moves.get(t.team)!.from - moves.get(t.team)!.to }))
      const up = best(moved, (m) => m.by, (m) => m.by >= 2)
      if (up) out.push({ key: 'climb', label: 'Biggest climb', team: up.first.team, value: `Up ${up.value}`, detail: `From ${ordinalOf(up.first.from)} to ${ordinalOf(up.first.to)} since matchday ${since}.${level(up.others)}` })
      const down = best(moved, (m) => -m.by, (m) => m.by <= -2)
      if (down) out.push({ key: 'drop', label: 'Biggest drop', team: down.first.team, value: `Down ${-down.first.by}`, detail: `From ${ordinalOf(down.first.from)} to ${ordinalOf(down.first.to)} since matchday ${since}.${level(down.others)}` })
    }

    // The form table: most from the last five.
    const pts = (f: Outcome[]) => f.reduce((n, r) => n + (r === 'W' ? (football ? 3 : 1) : r === 'D' && football ? 1 : 0), 0)
    const form = best(teams, (t) => pts(t.form), (t) => t.form.length === 5)
    if (form) out.push({ key: 'form', label: 'Best last five', team: form.first.team, value: football ? `${form.value} pts` : `${form.value}–${5 - form.value}`, form: form.first.form, detail: level(form.others).trim() || undefined })

  }
  return out
}

/** The teams nearest the top of one table, for the race rail: how far each is behind the leader. */
export function raceFor(comp: Competition, group: string, max = 6) {
  const rate = byWinRate(comp.sport)
  const list: Standing[] = comp.table.rows.filter((r) => (r.group ?? '') === group).slice(0, max)
  if (list.length < 3) return null
  const leader = list[0]
  const runners = list.map((r) => ({ team: r.team, behind: rate ? Math.max(0, gamesBehind(leader, r)) : leader.pts - r.pts, figure: rate ? `${r.w}–${r.l}` : `${r.pts}` }))
  const span = Math.max(...runners.map((r) => r.behind))
  if (span <= 0) return null
  return { rate, runners, span, leaderFigure: rate ? `${leader.w}–${leader.l}` : `${leader.pts} pts`, lastFigure: rate ? `${gbText(span)} behind` : `${leader.pts - span} pts` }
}
