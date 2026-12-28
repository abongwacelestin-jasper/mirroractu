/**
 * "How they play, in results": plain readings of one club's figures, each set against the rest of
 * its league. Every line is arithmetic on results the API already holds (goals for and against,
 * where the game was played, the score at half time where the provider gives it). Nothing here
 * describes tactics: the data holds no possession, pressing, shots, formations or expected goals,
 * so none is claimed. A reading whose figures are missing is left out.
 */
import { ordinalOf, pct3 } from './insights'
import { Competition, byWinRate } from '@/live/sport'
import type { Club } from '@/live/sportClub'
import type { Analytics, TeamStats } from '@/live/sportStats'

export type Reading = { key: string; label: string; value: string; detail?: string }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const share = (part: number, whole: number) => Math.round((part / whole) * 100)

/**
 * Where `team` stands among `teams` on `score` (higher is better): "most in the league", "3rd most",
 * "joint 3rd most". Null when the league's figures are not all in.
 */
export function standing(teams: TeamStats[], team: string, score: (t: TeamStats) => number, words: { best: string; worst: string }): string | null {
  const mine = teams.find((t) => t.team === team)
  if (!mine || teams.length < 4) return null
  const v = score(mine)
  const better = teams.filter((t) => score(t) > v).length
  const level = teams.filter((t) => score(t) === v).length
  const worse = teams.length - better - level
  const joint = level > 1 ? 'joint ' : ''
  if (better === 0) return `${joint}${words.best} in the league`
  if (worse === 0) return `${joint}${words.worst} in the league`
  // The lower half is counted from the bottom, as a reader would say it.
  return better < teams.length / 2 ? `${joint}${ordinalOf(better + 1)} ${words.best}` : `${joint}${ordinalOf(worse + 1)} ${words.worst}`
}

export function readingsFor(comp: Competition, analytics: Analytics | null, team: string, club: Club | null): Reading[] {
  const teams = (analytics?.teams ?? []).filter((t) => t.all.p > 0)
  const s = teams.find((t) => t.team === team)
  if (!s) return []
  const football = comp.sport === 'football'
  const rate = byWinRate(comp.sport)
  const unit = football ? 'goal' : 'point'
  const dp = football ? 2 : 1
  const out: Reading[] = []
  const per = (n: number, games: number) => (games ? n / games : 0)

  const attack = standing(teams, team, (t) => per(t.all.gf, t.all.p), { best: 'most', worst: 'fewest' })
  out.push({ key: 'attack', label: 'In attack', value: `Scores ${per(s.all.gf, s.all.p).toFixed(dp)} a game`, detail: `${s.all.gf.toLocaleString()} ${unit}s in ${plural(s.all.p, 'game')}${attack ? `: ${attack}` : ''}.` })

  const defence = standing(teams, team, (t) => -per(t.all.ga, t.all.p), { best: 'fewest', worst: 'most' })
  out.push({ key: 'defence', label: 'In defence', value: `${football ? 'Concedes' : 'Allows'} ${per(s.all.ga, s.all.p).toFixed(dp)} a game`, detail: `${s.all.ga.toLocaleString()} against${defence ? `: ${defence}` : ''}.` })

  if (football && s.all.pts && s.home.pts !== null && s.home.p > 0 && s.away.p > 0) {
    const home = share(s.home.pts, s.all.pts)
    const lean = standing(teams.filter((t) => (t.all.pts ?? 0) > 0 && t.home.pts !== null), team, (t) => t.home.pts! / t.all.pts!, { best: 'highest share', worst: 'lowest share' })
    out.push({ key: 'home-share', label: 'Home and away', value: `${home}% of points won at home`, detail: `${s.home.pts} of ${s.all.pts} points from ${plural(s.home.p, 'home game')}; ${s.away.pts ?? 0} from ${s.away.p} away${lean ? `. ${lean[0].toUpperCase()}${lean.slice(1)}` : ''}.` })
  } else if (rate && s.home.p > 0 && s.away.p > 0) {
    out.push({ key: 'home-share', label: 'Home and away', value: `${pct3(s.home.w / s.home.p)} at home, ${pct3(s.away.w / s.away.p)} away`, detail: `Won ${s.home.w} of ${s.home.p} at home and ${s.away.w} of ${s.away.p} away.` })
  }

  if (s.home.p > 0 && s.away.p > 0) {
    out.push({ key: 'venue-goals', label: football ? 'Goals by venue' : 'Scoring by venue', value: `${per(s.home.gf, s.home.p).toFixed(dp)} a game at home, ${per(s.away.gf, s.away.p).toFixed(dp)} away`, detail: `${football ? 'Concedes' : 'Allows'} ${per(s.home.ga, s.home.p).toFixed(dp)} a game at home and ${per(s.away.ga, s.away.p).toFixed(dp)} away.` })
  }

  if (football) {
    const sheets = standing(teams, team, (t) => per(t.cleanSheets, t.all.p), { best: 'most', worst: 'fewest' })
    out.push({ key: 'clean', label: 'Clean sheets', value: `${s.cleanSheets} in ${plural(s.all.p, 'game')}`, detail: `${sheets ? `${sheets[0].toUpperCase()}${sheets.slice(1)}. ` : ''}Failed to score in ${s.failedToScore}.` })

    const total = standing(teams, team, (t) => per(t.all.gf + t.all.ga, t.all.p), { best: 'highest', worst: 'lowest' })
    out.push({ key: 'total', label: 'Goals in their games', value: `${per(s.all.gf + s.all.ga, s.all.p).toFixed(2)} a game, both sides`, detail: total ? `${total[0].toUpperCase()}${total.slice(1)}.` : undefined })
  } else {
    const margin = per(s.all.gf - s.all.ga, s.all.p)
    const m = standing(teams, team, (t) => per(t.all.gf - t.all.ga, t.all.p), { best: 'best', worst: 'worst' })
    out.push({ key: 'margin', label: 'Average margin', value: `${margin > 0 ? '+' : margin < 0 ? '−' : ''}${Math.abs(margin).toFixed(1)} a game`, detail: m ? `${m[0].toUpperCase()}${m.slice(1)}.` : undefined })
  }

  // From the full list of games, when the API has sent it.
  const games = club?.games ?? []
  if (football && games.length >= 6) {
    const wins = games.filter((g) => g.res === 'W')
    const byOne = wins.filter((g) => g.gf - g.ga === 1).length
    if (wins.length >= 3) out.push({ key: 'margins', label: 'How the wins come', value: `${byOne} of ${plural(wins.length, 'win')} by a single goal`, detail: `${wins.filter((g) => g.gf - g.ga >= 3).length} by three or more.` })
  }
  const h = club?.halves
  if (football && h && h.first.gf + h.second.gf > 0) {
    const scored = h.first.gf + h.second.gf
    out.push({ key: 'halves', label: 'When the goals come', value: `${share(h.second.gf, scored)}% scored after half time`, detail: `${h.first.gf} before the interval, ${h.second.gf} after${h.first.ga + h.second.ga ? `; conceded ${h.first.ga} before and ${h.second.ga} after` : ''}.${h.games < h.of ? ` From the ${h.games} of ${h.of} games with a half-time score.` : ''}` })
    if (h.ahead.p >= 2) out.push({ key: 'ahead', label: 'Ahead at half time', value: `Won ${h.ahead.w} of ${h.ahead.p}`, detail: `Drew ${h.ahead.d}, lost ${h.ahead.l} after leading at the interval.` })
    if (h.behind.p >= 2) out.push({ key: 'behind', label: 'Behind at half time', value: `${h.behind.w * 3 + h.behind.d} ${h.behind.w * 3 + h.behind.d === 1 ? 'point' : 'points'} from ${plural(h.behind.p, 'game')}`, detail: `Won ${h.behind.w}, drew ${h.behind.d}, lost ${h.behind.l} after trailing at the interval.` })
  }
  return out
}

/* ---------- Headlines that mention the club ---------- */

/** The names a headline may use for a club: the table's own, the registered one without "FC", and "Man …" spelled out. */
export function clubPhrases(team: string, fullName?: string): string[] {
  const out = new Set<string>([team])
  const spelled = team.replace(/^Man /, 'Manchester ')
  out.add(spelled)
  if (/^Man United$/.test(team)) out.add('Man Utd')
  if (fullName) {
    const bare = fullName.replace(/\b(A?FC|CF|SC|AC|SSC|BC)\b\.?/g, ' ').replace(/\s+/g, ' ').trim()
    if (bare.length >= 4) {
      out.add(bare)
      out.add(bare.replace(/ & /g, ' and '))
    }
  }
  return [...out].filter((p) => p.length >= 4)
}

/** What to ask the headline search for: the fullest plain name. */
export const clubQuery = (team: string, fullName?: string) => clubPhrases(team, fullName).find((p) => p !== team && !/^Man /.test(p)) ?? team

/** Whether a headline's own words name the club: the search itself matches loosely, word by word. */
export function mentions(text: string, phrases: string[]) {
  const t = text.toLowerCase()
  return phrases.some((p) => new RegExp(`(^|[^\\p{L}\\p{N}])${p.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(t))
}
