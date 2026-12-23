/**
 * A signed-in reader's habits, kept with their account so a new phone starts where the old one
 * left off: saved stories, saved headlines, followed desks, what For you has learned, the streak.
 *
 * Each kind is one small JSON document. This file holds their shapes, the check that turns
 * anything received into a valid document (or null), and the rules for joining two copies of a
 * document. The website and the API run the same rules (server/src/readers/state.ts), so whichever
 * of them joins two copies, nothing a reader did on either device is lost:
 *
 *   saved, follows   An item is kept if it was last added at or after it was last removed. A
 *   headlines        removal is remembered with its time for 30 days, so a device that still
 *                    holds the item does not bring it back.
 *   tuning           For a desk the reader set by hand, the newest such choice wins. Everything
 *                    else takes the stronger of the two scores (they are never added together, so
 *                    the same reading is not counted twice). A reset empties a copy written before it.
 *   streak           The two runs of days are joined when they touch or overlap, so a day read on
 *                    both devices counts once; otherwise the run that ended later stands.
 *
 * It imports nothing, so the API can use it as it is.
 */

export const KINDS = ['saved', 'headlines', 'follows', 'tuning', 'streak'] as const
export type Kind = (typeof KINDS)[number]
export const isKind = (k: unknown): k is Kind => typeof k === 'string' && (KINDS as readonly string[]).includes(k)

/** How long a removal is remembered. */
export const TOMBSTONE_MS = 30 * 864e5
/** The most a document may weigh when sent, in characters of JSON. */
export const MAX_CHARS: Record<Kind, number> = { saved: 60_000, headlines: 220_000, follows: 20_000, tuning: 40_000, streak: 200 }
const MAX_ITEMS: Record<'saved' | 'headlines' | 'follows', number> = { saved: 500, headlines: 200, follows: 100 }
const MAX_REMOVED = 600
const MAX_DESKS = 100
const MAX_OUTLETS = 300
const HALF_LIFE_MS = 14 * 864e5
/** A clock a little ahead of ours is believed; one far ahead is not. */
const AHEAD_MS = 5 * 60_000

/** Ids with the time each was added, and ids removed with the time of removal (both in ms). */
export type SetDoc = { v: 1; items: Record<string, number>; removed: Record<string, number> }
/** The same small copy of a headline the Saved page keeps (src/lib/store.ts). */
export type Headline = { id: string; title: string; url: string; source: { name: string | null; url: string | null }; publishedAt: string | null; image: string | null; country: string | null; lang: string | null; savedAt: string }
export type HeadlinesDoc = { v: 1; items: Record<string, Headline>; removed: Record<string, number> }
/** Scores as of `at`; `set` is when the reader last set a desk by hand; `resetAt` their last reset. */
export type TuningDoc = { v: 1; desk: Record<string, number>; outlet: Record<string, number>; at: number; set: Record<string, number>; resetAt: number }
/** `days` in a row ending on `last` (a calendar date as the reader's device wrote it). */
export type StreakDoc = { v: 1; days: number; last: string; best: number }
export type Docs = { saved: SetDoc; headlines: HeadlinesDoc; follows: SetDoc; tuning: TuningDoc; streak: StreakDoc }

export function emptyDoc<K extends Kind>(kind: K): Docs[K] {
  const docs: Docs = {
    saved: { v: 1, items: {}, removed: {} },
    headlines: { v: 1, items: {}, removed: {} },
    follows: { v: 1, items: {}, removed: {} },
    tuning: { v: 1, desk: {}, outlet: {}, at: 0, set: {}, resetAt: 0 },
    streak: { v: 1, days: 0, last: '', best: 0 },
  }
  return docs[kind]
}

/* ---------- Small helpers ---------- */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const okId = (id: string) => id.length > 0 && id.length <= 200 && id !== '__proto__'
const time = (v: unknown, now: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), now + AHEAD_MS) : 0)
const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : null)
const sorted = <T>(r: Record<string, T>): Record<string, T> => Object.fromEntries(Object.keys(r).sort().map((k) => [k, r[k]]))

/** The same text for the same document, whatever order its keys were written in. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  return JSON.stringify(v ?? null)
}
export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** Keep the `max` entries with the highest rank. Equal ranks fall back to the id, so every device keeps the same ones. */
function newest<T>(r: Record<string, T>, max: number, rank: (v: T) => number): Record<string, T> {
  const keys = Object.keys(r)
  if (keys.length <= max) return sorted(r)
  keys.sort((a, b) => rank(r[b]) - rank(r[a]) || (a < b ? -1 : 1))
  return sorted(Object.fromEntries(keys.slice(0, max).map((k) => [k, r[k]])))
}
const dropOld = (removed: Record<string, number>, now: number) => newest(Object.fromEntries(Object.entries(removed).filter(([, at]) => at > now - TOMBSTONE_MS)), MAX_REMOVED, (at) => at)

/* ---------- Checking what arrives ---------- */

function times(v: unknown, now: number): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isObj(v)) return out
  for (const [id, at] of Object.entries(v)) {
    const t = time(at, now)
    if (okId(id) && t) out[id] = t
  }
  return out
}

function cleanSet(v: Record<string, unknown>, now: number, max: number): SetDoc {
  const items = times(v.items, now)
  const removed = times(v.removed, now)
  // One id is either kept or removed, never both.
  for (const id of Object.keys(removed)) {
    if (!(id in items)) continue
    if (items[id] >= removed[id]) delete removed[id]
    else delete items[id]
  }
  return { v: 1, items: newest(items, max, (at) => at), removed: dropOld(removed, now) }
}

const savedMs = (h: Headline) => Date.parse(h.savedAt) || 0

function cleanHeadline(id: string, v: unknown, now: number): Headline | null {
  if (!isObj(v) || !okId(id)) return null
  const title = str(v.title, 400)
  const url = str(v.url, 800)
  const at = time(Date.parse(String(v.savedAt)), now)
  if (!title || !url || !/^https?:\/\//i.test(url) || !at) return null
  const src = isObj(v.source) ? v.source : {}
  const opt = (x: unknown, max: number) => (x == null ? null : str(x, max))
  return { id, title, url, source: { name: opt(src.name, 160), url: opt(src.url, 800) }, publishedAt: opt(v.publishedAt, 40), image: opt(v.image, 800), country: opt(v.country, 8), lang: opt(v.lang, 12), savedAt: new Date(at).toISOString() }
}

function cleanHeadlines(v: Record<string, unknown>, now: number): HeadlinesDoc {
  const items: Record<string, Headline> = {}
  if (isObj(v.items)) {
    for (const [id, h] of Object.entries(v.items)) {
      const ok = cleanHeadline(id, h, now)
      if (ok) items[id] = ok
    }
  }
  const removed = times(v.removed, now)
  for (const id of Object.keys(removed)) {
    if (!(id in items)) continue
    if (savedMs(items[id]) >= removed[id]) delete removed[id]
    else delete items[id]
  }
  return fitHeadlines({ v: 1, items: newest(items, MAX_ITEMS.headlines, savedMs), removed: dropOld(removed, now) })
}

/** Headlines carry long links: if the whole document is too heavy to send, the oldest give way. */
function fitHeadlines(doc: HeadlinesDoc): HeadlinesDoc {
  let n = Object.keys(doc.items).length
  while (n > 0 && canonical(doc).length > MAX_CHARS.headlines) {
    n = Math.floor(n * 0.9)
    doc = { ...doc, items: newest(doc.items, n, savedMs) }
  }
  return doc
}

const clampScore = (n: number) => Math.max(-20, Math.min(20, n))
function scores(v: unknown, max: number): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isObj(v)) return out
  for (const [k, n] of Object.entries(v)) if (okId(k) && typeof n === 'number' && Number.isFinite(n) && Math.abs(n) >= 0.05) out[k] = clampScore(n)
  return newest(out, max, Math.abs)
}

function cleanTuning(v: Record<string, unknown>, now: number): TuningDoc {
  const resetAt = time(v.resetAt, now)
  const set = Object.fromEntries(Object.entries(times(v.set, now)).filter(([, at]) => at >= resetAt))
  return { v: 1, desk: scores(v.desk, MAX_DESKS), outlet: scores(v.outlet, MAX_OUTLETS), at: time(v.at, now), set: newest(set, MAX_DESKS, (at) => at), resetAt }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const dayMs = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
const dayIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100_000, Math.floor(v))) : 0)

function cleanStreak(v: Record<string, unknown>, now: number): StreakDoc {
  const last = typeof v.last === 'string' && DAY.test(v.last) && dayIso(dayMs(v.last)) === v.last ? v.last : ''
  // A device's calendar can be a day ahead of ours (time zones), never more.
  const days = last && dayMs(last) <= now + 2 * 864e5 ? count(v.days) : 0
  if (!days) return { v: 1, days: 0, last: '', best: count(v.best) }
  return { v: 1, days, last, best: Math.max(count(v.best), days) }
}

/**
 * Turn anything (a request body, a stored value, an answer from the API) into a valid document of
 * this kind, or null when it is not one at all. Unknown fields are dropped, sizes are capped, times
 * ahead of `now` are pulled back to it, and removals older than 30 days are forgotten.
 */
export function cleanDoc<K extends Kind>(kind: K, value: unknown, now: number): Docs[K] | null {
  if (!isObj(value) || value.v !== 1) return null
  const doc = kind === 'saved' || kind === 'follows' ? cleanSet(value, now, MAX_ITEMS[kind as 'saved' | 'follows']) : kind === 'headlines' ? cleanHeadlines(value, now) : kind === 'tuning' ? cleanTuning(value, now) : cleanStreak(value, now)
  return doc as Docs[K]
}

/* ---------- Joining two copies ---------- */

function mergeSet(a: SetDoc, b: SetDoc, now: number, max: number): SetDoc {
  const items: Record<string, number> = {}
  const removed: Record<string, number> = {}
  for (const id of new Set([...Object.keys(a.items), ...Object.keys(b.items), ...Object.keys(a.removed), ...Object.keys(b.removed)])) {
    const added = Math.max(a.items[id] ?? 0, b.items[id] ?? 0)
    const gone = Math.max(a.removed[id] ?? 0, b.removed[id] ?? 0)
    // A tie keeps the item: when in doubt, nothing is lost.
    if (added && added >= gone) items[id] = added
    else if (gone) removed[id] = gone
  }
  return { v: 1, items: newest(items, max, (at) => at), removed: dropOld(removed, now) }
}

function mergeHeadlines(a: HeadlinesDoc, b: HeadlinesDoc, now: number): HeadlinesDoc {
  const items: Record<string, Headline> = {}
  const removed: Record<string, number> = {}
  for (const id of new Set([...Object.keys(a.items), ...Object.keys(b.items), ...Object.keys(a.removed), ...Object.keys(b.removed)])) {
    const x = a.items[id]
    const y = b.items[id]
    const kept = x && y ? (savedMs(y) > savedMs(x) ? y : x) : (x ?? y)
    const gone = Math.max(a.removed[id] ?? 0, b.removed[id] ?? 0)
    if (kept && savedMs(kept) >= gone) items[id] = kept
    else if (gone) removed[id] = gone
  }
  return fitHeadlines({ v: 1, items: newest(items, MAX_ITEMS.headlines, savedMs), removed: dropOld(removed, now) })
}

/** The stronger of two scores, whichever way it points. Equal strength: the kinder one. */
const stronger = (x: number, y: number) => (Math.abs(x) > Math.abs(y) ? x : Math.abs(y) > Math.abs(x) ? y : Math.max(x, y))

function mergeTuning(a: TuningDoc, b: TuningDoc): TuningDoc {
  const resetAt = Math.max(a.resetAt, b.resetAt)
  const at = Math.max(a.at, b.at, resetAt)
  // Scores fade by half every two weeks: bring both copies to the same moment before comparing.
  const faded = (d: TuningDoc) => {
    // A copy last written before the reset holds only what the reader asked to forget.
    if (d.at < resetAt) return { desk: {} as Record<string, number>, outlet: {} as Record<string, number>, set: {} as Record<string, number> }
    const f = Math.pow(0.5, (at - d.at) / HALF_LIFE_MS)
    const fade = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, n]) => [k, f === 1 ? n : n * f]))
    return { desk: fade(d.desk), outlet: fade(d.outlet), set: Object.fromEntries(Object.entries(d.set).filter(([, t]) => t >= resetAt)) }
  }
  const x = faded(a)
  const y = faded(b)
  const desk: Record<string, number> = {}
  const set: Record<string, number> = {}
  for (const k of new Set([...Object.keys(x.desk), ...Object.keys(y.desk), ...Object.keys(x.set), ...Object.keys(y.set)])) {
    const sx = x.set[k] ?? 0
    const sy = y.set[k] ?? 0
    // Set by hand on one side more recently than on the other: that choice stands as it is.
    desk[k] = sx > sy ? (x.desk[k] ?? 0) : sy > sx ? (y.desk[k] ?? 0) : stronger(x.desk[k] ?? 0, y.desk[k] ?? 0)
    if (sx || sy) set[k] = Math.max(sx, sy)
  }
  const outlet: Record<string, number> = {}
  for (const k of new Set([...Object.keys(x.outlet), ...Object.keys(y.outlet)])) outlet[k] = stronger(x.outlet[k] ?? 0, y.outlet[k] ?? 0)
  return { v: 1, desk: scores(desk, MAX_DESKS), outlet: scores(outlet, MAX_OUTLETS), at, set: newest(set, MAX_DESKS, (t) => t), resetAt }
}

function mergeStreak(a: StreakDoc, b: StreakDoc): StreakDoc {
  const best = Math.max(a.best, b.best)
  if (!a.days || !b.days) {
    const one = a.days ? a : b
    return { v: 1, days: one.days, last: one.days ? one.last : '', best: Math.max(best, one.days) }
  }
  const [late, early] = dayMs(a.last) >= dayMs(b.last) ? [a, b] : [b, a]
  const first = (s: StreakDoc) => dayMs(s.last) - (s.days - 1) * 864e5
  // The earlier run reaches the later one (its last day is inside it, or the day before it began):
  // together they are one run from the earliest first day. A day in both is one day.
  const joined = dayMs(early.last) >= first(late) - 864e5
  const days = joined ? Math.round((dayMs(late.last) - Math.min(first(late), first(early))) / 864e5) + 1 : late.days
  return { v: 1, days, last: late.last, best: Math.max(best, days) }
}

/** Join two copies of a document. The order of the two does not matter, and joining twice changes nothing. */
export function mergeDoc<K extends Kind>(kind: K, a: Docs[K], b: Docs[K], now: number): Docs[K] {
  const doc =
    kind === 'saved' || kind === 'follows'
      ? mergeSet(a as SetDoc, b as SetDoc, now, MAX_ITEMS[kind as 'saved' | 'follows'])
      : kind === 'headlines'
        ? mergeHeadlines(a as HeadlinesDoc, b as HeadlinesDoc, now)
        : kind === 'tuning'
          ? mergeTuning(a as TuningDoc, b as TuningDoc)
          : mergeStreak(a as StreakDoc, b as StreakDoc)
  return doc as Docs[K]
}

/* ---------- From and to the plain lists the pages use ---------- */

/**
 * Bring a document up to date with the plain list on this device: an id in the list and not in
 * the document was added (now), one in the document and not in the list was removed (now).
 */
export function observeSet(doc: SetDoc, ids: string[], now: number): SetDoc {
  const items = { ...doc.items }
  const removed = { ...doc.removed }
  const have = new Set(ids)
  for (const id of Object.keys(items)) {
    if (have.has(id)) continue
    delete items[id]
    removed[id] = now
  }
  // Several new at once keep the order they have in the list.
  let n = 0
  for (const id of ids) {
    if (!okId(id) || id in items) continue
    items[id] = Math.max(now + n++, (removed[id] ?? 0) + 1)
    delete removed[id]
  }
  return { v: 1, items: sorted(items), removed: sorted(removed) }
}

export function observeHeadlines(doc: HeadlinesDoc, list: Headline[], now: number): HeadlinesDoc {
  const items = { ...doc.items }
  const removed = { ...doc.removed }
  const have = new Set(list.map((h) => h.id))
  for (const id of Object.keys(items)) {
    if (have.has(id)) continue
    delete items[id]
    removed[id] = now
  }
  for (const h of list) {
    if (h.id in items) continue
    // Saved again after a removal: the save is the newer of the two.
    const ok = cleanHeadline(h.id, savedMs(h) > (removed[h.id] ?? 0) ? h : { ...h, savedAt: new Date(now).toISOString() }, now)
    if (!ok) continue
    items[h.id] = ok
    delete removed[h.id]
  }
  return { v: 1, items: sorted(items), removed: sorted(removed) }
}

/** The ids of a set, oldest first: the order the pages keep them in. */
export const listOfSet = (doc: SetDoc) => Object.keys(doc.items).sort((a, b) => doc.items[a] - doc.items[b] || (a < b ? -1 : 1))
/** Saved headlines, newest first. */
export const listOfHeadlines = (doc: HeadlinesDoc) => Object.values(doc.items).sort((a, b) => savedMs(b) - savedMs(a) || (a.id < b.id ? -1 : 1))
