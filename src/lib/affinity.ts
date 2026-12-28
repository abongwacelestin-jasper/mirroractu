/**
 * What the "For you" timeline learns about a reader, kept in their browser, and with their
 * account while they are signed in (src/lib/sync.ts); never sent for a reader who is not:
 *
 *   ma-affinity   How much they care about each desk and outlet, from what they open, like, dislike
 *                 and discuss. Scores fade by half every two weeks, so old habits give way to new.
 *   ma-streak     Days in a row they opened For you, and the last day they did.
 *   ma-feed-seen  The newest headline time they had seen at the end of their last visit, for
 *                 "new since your last visit" and the "You're up to date" marker.
 *
 * Listed on the Legal page with the other stored keys, and erased with them.
 */
import { localIso } from '@/data'
import { read, useStoredValue } from '@/lib/store'

const AFFINITY = 'ma-affinity'
const STREAK = 'ma-streak'
const SEEN = 'ma-feed-seen'

/** `set`: when the reader last set a desk by hand. `resetAt`: when they last reset. Both tell another device which copy is newer. */
type Scores = { desk: Record<string, number>; outlet: Record<string, number>; at: number; set?: Record<string, number>; resetAt?: number }
const HALF_LIFE_MS = 14 * 864e5
const empty = (): Scores => ({ desk: {}, outlet: {}, at: Date.now() })

function load(raw: string): Scores {
  try {
    const s = JSON.parse(raw) as Scores
    if (!s || typeof s !== 'object' || !s.desk || !s.outlet) return empty()
    // Fade everything by the time passed since it was last written.
    const f = Math.pow(0.5, Math.max(0, Date.now() - (s.at || Date.now())) / HALF_LIFE_MS)
    const fade = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v * f]).filter(([, v]) => Math.abs(v as number) >= 0.05))
    return { desk: fade(s.desk), outlet: fade(s.outlet), at: Date.now(), ...(s.set ? { set: s.set } : {}), ...(s.resetAt ? { resetAt: s.resetAt } : {}) }
  } catch {
    return empty()
  }
}

/** What a reader did with a post, and how much it says about them. */
export const SIGNAL = { open: 3, like: 2, comment: 3, save: 3, share: 3, dislike: -2, hide: -6, vote: 1 } as const
export type SignalKind = keyof typeof SIGNAL

/**
 * Headlines whose opening has already been counted in this visit. A card on For you counts the
 * open when it is pressed and the headline's own page counts it on arrival, so the page asks here
 * first: one open, one count, whichever way the reader came.
 */
const counted = new Set<string>()
export const openCounted = (id: string) => counted.has(id)
export const countOpen = (id: string) => void counted.add(id)

export function useAffinity() {
  const [raw, write] = useStoredValue(AFFINITY, '')
  const scores = load(raw)
  /** Note something the reader did with a post about these desks, from this outlet. */
  const note = (kind: SignalKind, desks: string[], outlet: string | null) => {
    const s = load(read(AFFINITY, ''))
    const w = SIGNAL[kind]
    // A post in several desks spreads its weight, so a story listed everywhere does not count everywhere.
    for (const d of desks) s.desk[d] = clamp((s.desk[d] ?? 0) + w / Math.max(1, desks.length))
    if (outlet) s.outlet[outlet] = clamp((s.outlet[outlet] ?? 0) + w / 2)
    write(JSON.stringify(s))
  }
  /** Set one desk's interest directly (the interest dial on the page). */
  const setDesk = (desk: string, value: number) => {
    const s = load(read(AFFINITY, ''))
    s.desk[desk] = clamp(value)
    s.set = { ...s.set, [desk]: Date.now() }
    write(JSON.stringify(s))
  }
  // The time of the reset is kept, so a signed-in reader's other devices forget too.
  const reset = () => write(JSON.stringify({ desk: {}, outlet: {}, at: Date.now(), resetAt: Date.now() }))
  return { scores, note, setDesk, reset, learned: Object.keys(scores.desk).length + Object.keys(scores.outlet).length > 0 }
}
const clamp = (n: number) => Math.max(-20, Math.min(20, n))

/**
 * Order one page of posts for this reader. Freshness stays first: a post moves up only by about
 * as many places as its score is worth, so an hour-old story the reader cares about can pass a
 * few minutes-old ones, never yesterday's. Pages are ordered as they arrive and then left alone,
 * so nothing jumps under the reader's eyes.
 */
export function rankPage<T>(items: T[], scores: Scores, desksOf: (t: T) => string[], outletOf: (t: T) => string | null): T[] {
  const weight = (t: T) => {
    const ds = desksOf(t)
    const desk = ds.length ? Math.max(...ds.map((d) => scores.desk[d] ?? 0)) : 0
    const outlet = scores.outlet[outletOf(t) ?? ''] ?? 0
    return desk + outlet * 0.6
  }
  return items
    .map((t, i) => ({ t, key: i - Math.max(-4, Math.min(6, weight(t) / 2.5)) }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.t)
}

/* ---------- Streak ---------- */

export type Streak = { days: number; last: string; best: number }
const dayBefore = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() - 1)
  return localIso(d)
}
function parseStreak(raw: string): Streak {
  try {
    const s = JSON.parse(raw)
    if (s && typeof s.days === 'number' && typeof s.last === 'string') return { days: s.days, last: s.last, best: s.best ?? s.days }
  } catch {
    /* fall through */
  }
  return { days: 0, last: '', best: 0 }
}
/** Today's visit counts once; a missed day starts again at 1. */
export function useStreak(): [Streak, () => void] {
  const [raw, write] = useStoredValue(STREAK, '')
  const s = parseStreak(raw)
  const today = localIso()
  // A streak whose last day is before yesterday has already ended, even before today is counted.
  const shown = s.last === today || s.last === dayBefore(today) ? s : { ...s, days: 0 }
  const visit = () => {
    const cur = parseStreak(read(STREAK, ''))
    if (cur.last === today) return
    const days = cur.last === dayBefore(today) ? cur.days + 1 : 1
    write(JSON.stringify({ days, last: today, best: Math.max(cur.best, days) }))
  }
  return [shown, visit]
}

/* ---------- Seen ---------- */

/** The newest post time seen at the end of the last visit (ms), 0 on a first visit. */
export const lastSeen = () => Number(read(SEEN, '0')) || 0
export function useSeen(): [number, (ms: number) => void] {
  const [raw, write] = useStoredValue(SEEN, '0')
  return [Number(raw) || 0, (ms: number) => ms > (Number(read(SEEN, '0')) || 0) && write(String(ms))]
}
