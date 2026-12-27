/**
 * The arithmetic of readership measurement, with no browser in it (so the API's check script can
 * run it too: server/src/analytics/check.ts). What uses it is src/lib/track.ts.
 */

/** A visit ends after this long without the reader opening a page, pressing or scrolling. */
export const VISIT_IDLE_MS = 30 * 60 * 1000
/** The reader counts as active for this long after the last scroll, press or key. */
export const ACTIVE_FOR_MS = 30 * 1000
export const GAP_CAP = 400

export type VisitState = { id: string; lastAt: number }

/** The visit an event at `now` belongs to: the current one, or a new one if there is none or it has gone quiet. */
export function nextVisit(state: VisitState | null, now: number, makeId: () => string): { state: VisitState; started: boolean } {
  if (state && /^[a-z0-9]{10,24}$/.test(state.id) && now - state.lastAt < VISIT_IDLE_MS && now >= state.lastAt) return { state: { id: state.id, lastAt: now }, started: false }
  return { state: { id: makeId(), lastAt: now }, started: true }
}

const DAY = 86400000
const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY)
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
/** The Monday of the week a day is in (UTC). */
export function mondayOf(day: string) {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/**
 * What this browser remembers about its own visits: the day of the first and of the latest,
 * as "2026-12-01|2026-12-27". Two dates and nothing else: no id.
 *
 * Given that and today, what a new visit reports: `gap`, the days since the previous visit
 * (-1 for a first visit, 0 for earlier today, capped), and `cohort`, the Monday of the week of
 * the first visit. Also the record to keep from now on.
 */
export function seenState(stored: string | null, today: string): { gap: number; cohort: string; keep: string } {
  const [first, last] = (stored ?? '').split('|')
  const ok = (d: string | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && d <= today
  if (!ok(first) || !ok(last) || first > last) return { gap: -1, cohort: mondayOf(today), keep: `${today}|${today}` }
  return { gap: Math.min(GAP_CAP, dayNumber(today) - dayNumber(last)), cohort: mondayOf(first), keep: `${first}|${today}` }
}

/** How far down a page the reader got, as one of four steps (0 if not a quarter of the way). */
export const depthStep = (share: number) => [25, 50, 75, 100].filter((s) => share * 100 >= s - 0.5).pop() ?? 0

/**
 * Seconds a reader was really with a page: time passes only while the page is on screen and the
 * reader did something in the last ACTIVE_FOR_MS. Feed it every change (`visible`, `activity`)
 * and read the total with `seconds`.
 */
export function engagedClock(now: number, visible: boolean) {
  let on = visible
  let from = now
  let activeUntil = visible ? now + ACTIVE_FOR_MS : 0
  let total = 0
  const settle = (t: number) => {
    if (on) total += Math.max(0, Math.min(t, activeUntil) - from)
    from = t
  }
  return {
    visible(t: number, v: boolean) {
      settle(t)
      on = v
      if (v) activeUntil = t + ACTIVE_FOR_MS
    },
    activity(t: number) {
      settle(t)
      activeUntil = t + ACTIVE_FOR_MS
    },
    seconds(t: number) {
      settle(t)
      return Math.round(total / 1000)
    },
  }
}

/**
 * Which API calls, once they succeed, count as something a reader did. The id is one of a fixed
 * list (ACTIONS in server/src/analytics/logic.ts); nothing from the call itself is recorded.
 */
export function actionForApi(method: string, path: string, body?: unknown): string | null {
  const p = path.split('?')[0]
  if (method === 'GET') {
    if (p === '/hotels/search') return 'hotel-search'
    if (p === '/flights/search') return 'flight-search'
    if (p === '/style/products') return 'style-lookup'
    return null
  }
  if (method !== 'POST' && method !== 'PUT') return null
  if (p === '/subscribe') return 'newsletter'
  if (/^\/polls\/\d+\/vote$/.test(p)) return 'poll-vote'
  // Taking a like back (value 0) is not a reaction.
  if (/^\/headlines\/item\/[^/]+\/reaction$/.test(p)) return (body as { value?: number } | undefined)?.value === 0 ? null : 'reaction'
  if (/\/comments$/.test(p)) return 'comment'
  if (p === '/reviews/mine') return 'review'
  if (p === '/account/verify-code' || p === '/account/verify') return 'signin'
  return null
}
