/**
 * The reader's own activity, read from what this browser already keeps (src/lib/store.ts,
 * src/lib/affinity.ts, src/lib/prompts.ts). Nothing here is fetched, and nothing is read from
 * readership measurement, which is counted for editors and never kept per reader.
 *
 * What carries a date, and so can be drawn over time:
 *   saved headlines   each has `savedAt` (a headline removed later takes its date with it)
 *   the streak        a run of days ending on `last`
 *   comments          `createdAt`, from the account (signed in only; see AccountPage)
 * Everything else is a current total or a current score: items opened, days visited, likes,
 * followed desks, hidden outlets, and what For you has learned about desks and outlets.
 */
import { getCategory, getStory, localIso } from '@/data'
import { useAffinity, useStreak } from '@/lib/affinity'
import { itemsRead, visitDays } from '@/lib/prompts'
import { type SavedHeadline, useStoredValue } from '@/lib/store'

const list = <T,>(raw: string): T[] => {
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) ? (v as T[]) : []
  } catch {
    return []
  }
}
const record = (raw: string): Record<string, number> => {
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export type Week = { key: string; label: string; long: string; value: number; partial: boolean }
export type Ranked = { id: string; name: string; to?: string; score: number }
export type StreakDay = { iso: string; day: number; inRun: boolean; today: boolean; future: boolean }

const DAY_MS = 864e5
const atNoon = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12)
/** The Monday of the week a day falls in, at noon (clear of clock changes). */
export function weekStart(d: Date) {
  const n = atNoon(d)
  n.setDate(n.getDate() - ((n.getDay() + 6) % 7))
  return n
}
const short = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** Count dated things into the last `count` weeks (Monday to Sunday), this week last and marked unfinished. */
export function byWeek(times: number[], count = 8, now = new Date()): Week[] {
  const first = weekStart(now)
  first.setDate(first.getDate() - (count - 1) * 7)
  const weeks: Week[] = Array.from({ length: count }, (_, i) => {
    const start = new Date(first)
    start.setDate(first.getDate() + i * 7)
    return { key: localIso(start), label: short(start), long: `Week of ${start.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`, value: 0, partial: i === count - 1 }
  })
  for (const t of times) {
    if (!Number.isFinite(t) || t > now.getTime() + DAY_MS) continue
    const i = Math.round((weekStart(new Date(t)).getTime() - first.getTime()) / (7 * DAY_MS))
    if (i >= 0 && i < count) weeks[i].value++
  }
  return weeks
}

/** The last four weeks as calendar rows (Monday first), with the days of the current run marked. */
export function streakDays(days: number, last: string, now = new Date()): StreakDay[] {
  const today = localIso(now)
  const start = weekStart(now)
  start.setDate(start.getDate() - 21)
  const run = new Set<string>()
  if (days > 0 && /^\d{4}-\d{2}-\d{2}$/.test(last)) {
    const end = new Date(`${last}T12:00:00`)
    for (let i = 0; i < Math.min(days, 60); i++) {
      const d = new Date(end)
      d.setDate(end.getDate() - i)
      run.add(localIso(d))
    }
  }
  return Array.from({ length: 28 }, (_, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const iso = localIso(d)
    return { iso, day: d.getDate(), inRun: run.has(iso), today: iso === today, future: iso > today }
  })
}

const rank = (scores: Record<string, number>, name: (id: string) => Ranked) =>
  Object.entries(scores)
    .filter(([, n]) => typeof n === 'number' && Number.isFinite(n))
    .map(([id, n]) => ({ ...name(id), score: Math.round(n * 10) / 10 }))
    .sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1))

export function useActivity() {
  const [rawStories] = useStoredValue('ma-saved', '[]')
  const [rawHeadlines] = useStoredValue('ma-saved-headlines', '[]')
  const [rawLiked] = useStoredValue('ma-liked', '[]')
  const [rawReactions] = useStoredValue('ma-reactions', '{}')
  const [streak] = useStreak()
  const { scores } = useAffinity()

  // Saved stories that are no longer published are not counted, as on the Saved page.
  const stories = list<string>(rawStories).filter((id) => getStory(id))
  const headlines = list<SavedHeadline>(rawHeadlines).filter((h) => h && typeof h.id === 'string')
  const reactions = Object.values(record(rawReactions))
  const likedHeadlines = reactions.filter((v) => v === 1).length
  const disliked = reactions.filter((v) => v === -1).length

  const opened = itemsRead()
  const days = visitDays()

  const desks = rank(scores.desk, (id) => ({ id, name: getCategory(id)?.name ?? id, to: getCategory(id) ? `/${id}` : undefined, score: 0 }))
  const outlets = rank(scores.outlet, (id) => ({ id, name: id, score: 0 }))

  // Saved headlines by the outlet they came from: plain counts.
  const byOutlet: Record<string, number> = {}
  for (const h of headlines) if (h.source?.name) byOutlet[h.source.name] = (byOutlet[h.source.name] ?? 0) + 1
  const savedOutlets = Object.entries(byOutlet).map(([name, n]) => ({ id: name, name, score: n })).sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1))

  return {
    opened,
    days,
    perDay: days > 0 && opened > 0 ? Math.round((opened / days) * 10) / 10 : null,
    streak,
    streakCalendar: streakDays(streak.days, streak.last),
    saved: { stories: stories.length, headlines: headlines.length, total: stories.length + headlines.length },
    savedWeeks: byWeek(headlines.map((h) => Date.parse(h.savedAt))),
    /** The oldest save still kept, for "since …". */
    savedSince: headlines.reduce<number | null>((min, h) => {
      const t = Date.parse(h.savedAt)
      return Number.isFinite(t) && (min === null || t < min) ? t : min
    }, null),
    savedOutlets,
    liked: { stories: list<string>(rawLiked).length, headlines: likedHeadlines, total: list<string>(rawLiked).length + likedHeadlines, disliked },
    desks: { more: desks.filter((d) => d.score > 0), less: desks.filter((d) => d.score < 0) },
    outlets: { more: outlets.filter((d) => d.score > 0), less: outlets.filter((d) => d.score < 0) },
  }
}
export type Activity = ReturnType<typeof useActivity>
