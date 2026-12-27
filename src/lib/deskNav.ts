/**
 * The desks in the masthead, for one reader: how many headlines are new on each since they last
 * opened it, and the order the desks are shown in. Everything here is worked out in the reader's
 * browser from what the site already shows them; nothing about it is sent anywhere, so it does not
 * depend on any privacy choice (the same footing as saved stories and followed desks).
 *
 * This file is the rules only: no browser, no React, so the check script can run it as it is
 * (server/src/headlines/check-desknav.ts). The storage and the hooks are in src/lib/useDeskNav.ts.
 *
 * New headlines
 *   A desk's marker is what the reader had in front of them when they last opened the desk: the
 *   ids of its newest headlines then, and the publication time of the oldest of those (the floor).
 *   A headline is new when it is among the desk's newest now, was not in the marker, and was
 *   published after the floor (so an older headline that only moved up the list is never counted).
 *   A desk the reader has never opened, does not follow and has not pinned starts again from "now"
 *   on every visit: it shows a count only for headlines that arrive while they are on the site. So
 *   a first visit shows no numbers at all, and a returning reader sees numbers on their own desks.
 *
 * Order
 *   Each desk has a score: 3 for opening the desk (once per half hour), 1 for opening a headline
 *   (shared between its desks). Scores fade by half every two weeks. Following a desk adds 8 for as
 *   long as it is followed, and what For you has learned adds or takes away a little.
 *   A desk moves ahead of the one before it only when its score is at least 6 and clearly higher
 *   (a fifth and one more), so two desks never swap back and forth; a desk whose score has faded
 *   below 1 goes back to its place in the edition's order. Pinned desks come first, as pinned.
 */

/** One of a desk's newest headlines: id, publication time (ms, 0 when unknown), outlet. */
export type Recent = { id: string; at: number; src: string | null }
/** What the reader had seen of a desk when they last opened it (or, never opened, when this visit began). */
export type Marker = { at: number; ids: string[]; floor: number; opened: boolean }
export type Seen = Record<string, Marker>
/** `opens`: when each desk was last counted as opened. `order`: the order last applied, before pins. */
export type Use = { v: 1; score: Record<string, number>; at: number; opens: Record<string, number>; order: string[]; pins: string[] }

export const HALF_LIFE_MS = 14 * 864e5
export const OPEN_POINTS = 3
export const OPEN_EVERY_MS = 30 * 60_000
export const HEADLINE_POINTS = 1
export const FOLLOW_POINTS = 8
export const TUNING_SHARE = 0.3
/** A desk moves forward only from this score. */
export const QUALIFY = 6
/** Below this a desk's score counts as nothing: it returns to its place in the edition's order. */
export const FADED = 1
export const MAX_SCORE = 30
export const MAX_PINS = 4
const MARKER_IDS = 60
/** The largest count shown: more reads "9+". */
export const COUNT_MAX = 9

/* ---------- New headlines ---------- */

type DeskAnswer = { items?: { id: string; publishedAt: string | null; source: { name: string | null } }[]; recent?: unknown }

/**
 * A desk's newest headlines, newest first, without the outlets the reader hid. From the API's
 * compact `recent` list ([id, seconds, outlet]) when it sends one, otherwise from the few
 * headlines it has always sent, so the site works with an API from before or after this change.
 */
export function recentOf(desk: DeskAnswer | undefined, hidden: string[] = []): Recent[] {
  if (!desk) return []
  let out: Recent[] = []
  if (Array.isArray(desk.recent) && desk.recent.length) {
    for (const r of desk.recent) {
      if (!Array.isArray(r) || typeof r[0] !== 'string') continue
      out.push({ id: r[0], at: typeof r[1] === 'number' && r[1] > 0 ? r[1] * 1000 : 0, src: typeof r[2] === 'string' ? r[2] : null })
    }
  } else {
    out = (desk.items ?? []).map((i) => ({ id: i.id, at: i.publishedAt ? Date.parse(i.publishedAt) || 0 : 0, src: i.source?.name ?? null }))
  }
  return out.filter((r) => !r.src || !hidden.includes(r.src)).sort((a, b) => b.at - a.at)
}

/** The marker for a desk as it stands now. `also`: other ids the reader has had in front of them (the desk's page, an earlier marker). */
export function markerFor(recent: Recent[], opened: boolean, now: number, also: string[] = []): Marker {
  const ids = [...new Set([...recent.map((r) => r.id), ...also])].slice(0, MARKER_IDS)
  const times = recent.map((r) => r.at).filter((t) => t > 0)
  // With nothing to go by, the floor is now: nothing already published can count as new.
  return { at: now, ids, floor: times.length ? Math.min(...times) : now, opened }
}

/**
 * How many of a desk's newest headlines are new to this reader. `more`: every headline in view is
 * new, so there may be others behind them (shown as "3+").
 */
export function newCount(recent: Recent[], marker: Marker | undefined): { n: number; more: boolean } {
  if (!marker || !recent.length) return { n: 0, more: false }
  const n = recent.filter((r) => r.at > marker.floor && !marker.ids.includes(r.id)).length
  return { n, more: n > 0 && n === recent.length }
}

/** The count as shown: "3", "3+" when there may be more, never past "9+". Empty for none. */
export const countText = ({ n, more }: { n: number; more: boolean }) => (n <= 0 ? '' : n > COUNT_MAX ? `${COUNT_MAX}+` : more ? `${n}+` : String(n))
/** The count as read out after the desk's name. */
export const countWords = ({ n, more }: { n: number; more: boolean }) => (n <= 0 ? '' : `${n > COUNT_MAX ? `more than ${COUNT_MAX}` : more ? `${n} or more` : n} new ${n === 1 && !more ? 'headline' : 'headlines'}`)

/**
 * Markers for desks that have none, and, when a visit begins (`fresh`), new ones for the desks the
 * reader has no tie to (`mine`: followed, pinned). Returns the same object when nothing changed.
 */
export function seedSeen(seen: Seen, recents: Record<string, Recent[]>, now: number, fresh: boolean, mine: string[] = []): Seen {
  let out = seen
  for (const [desk, recent] of Object.entries(recents)) {
    const m = seen[desk]
    if (m && (m.opened || mine.includes(desk) || !fresh)) continue
    if (!recent.length) continue
    if (out === seen) out = { ...seen }
    out[desk] = markerFor(recent, false, now)
  }
  return out
}

/** The reader opened the desk (or is still on it as headlines arrive): everything in view is seen. */
export function markOpened(seen: Seen, desk: string, recent: Recent[], now: number, also: string[] = []): Seen {
  return { ...seen, [desk]: markerFor(recent, true, now, [...also, ...(seen[desk]?.ids ?? [])]) }
}

/** The reader opened one headline: it is no longer new on its desks. */
export function markHeadline(seen: Seen, id: string, desks: string[]): Seen {
  let out = seen
  for (const d of desks) {
    const m = seen[d]
    if (!m || m.ids.includes(id)) continue
    if (out === seen) out = { ...seen }
    out[d] = { ...m, ids: [id, ...m.ids].slice(0, MARKER_IDS) }
  }
  return out
}

/* ---------- Order ---------- */

export const emptyUse = (now: number): Use => ({ v: 1, score: {}, at: now, opens: {}, order: [], pins: [] })

/** Anything stored, as a valid record with its scores faded to `now`. */
export function loadUse(raw: unknown, now: number): Use {
  const u = raw as Partial<Use> | null
  if (!u || typeof u !== 'object' || u.v !== 1 || !u.score || typeof u.score !== 'object') return emptyUse(now)
  const f = Math.pow(0.5, Math.max(0, now - (typeof u.at === 'number' ? u.at : now)) / HALF_LIFE_MS)
  const score: Record<string, number> = {}
  for (const [k, v] of Object.entries(u.score)) if (typeof v === 'number' && v * f >= 0.05) score[k] = Math.min(MAX_SCORE, v * f)
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [])
  const opens: Record<string, number> = {}
  for (const [k, v] of Object.entries(u.opens ?? {})) if (typeof v === 'number' && now - v < OPEN_EVERY_MS) opens[k] = v
  return { v: 1, score, at: now, opens, order: strings(u.order), pins: strings(u.pins).slice(0, MAX_PINS) }
}

/** A desk's page was opened. Counted once per half hour, so paging about one desk is one visit. */
export function noteOpen(use: Use, desk: string, now: number): Use {
  if (now - (use.opens[desk] ?? 0) < OPEN_EVERY_MS) return use
  return { ...use, score: { ...use.score, [desk]: Math.min(MAX_SCORE, (use.score[desk] ?? 0) + OPEN_POINTS) }, opens: { ...use.opens, [desk]: now } }
}

/** A headline was opened: its point is shared between its desks. */
export function noteHeadline(use: Use, desks: string[]): Use {
  if (!desks.length) return use
  const score = { ...use.score }
  for (const d of desks) score[d] = Math.min(MAX_SCORE, (score[d] ?? 0) + HEADLINE_POINTS / desks.length)
  return { ...use, score }
}

/** Each desk's weight: its own score, following, and a share of what For you has learned. Never below zero. */
export function weights(desks: string[], use: Use, follows: string[], tuning: Record<string, number> = {}): Record<string, number> {
  const out: Record<string, number> = {}
  for (const d of desks) out[d] = Math.max(0, (use.score[d] ?? 0) + (follows.includes(d) ? FOLLOW_POINTS : 0) + TUNING_SHARE * (tuning[d] ?? 0))
  return out
}

/**
 * The order to show, from the order shown before (`before`, empty for a new reader: the edition's
 * own order). `defaults` is the edition's order and the full list of desks: a desk added since
 * takes its place after the desk it follows there.
 */
export function rank(defaults: string[], before: string[], weight: Record<string, number>): string[] {
  const order = complete(defaults, before)
  const w = (d: string) => weight[d] ?? 0
  const place = (d: string) => defaults.indexOf(d)
  // Ahead of the desk before it: clearly more used; or that desk has faded and comes later in the edition's order.
  const passes = (a: string, b: string) => (w(b) >= QUALIFY && w(b) > w(a) * 1.2 + 1) || (w(a) < FADED && place(b) < place(a))
  // Neighbours change places until none should. Every change puts the pair in their final order, so it ends.
  for (let moved = true, guard = 0; moved && guard < order.length * order.length; guard++) {
    moved = false
    for (let i = 0; i + 1 < order.length; i++) {
      if (passes(order[i], order[i + 1])) {
        ;[order[i], order[i + 1]] = [order[i + 1], order[i]]
        moved = true
      }
    }
  }
  return order
}

/** A kept order with every desk of today in it: desks that have gone are dropped, a new one follows the desk it follows in the edition's order. */
export function complete(defaults: string[], before: string[]): string[] {
  const order = before.filter((d, i) => defaults.includes(d) && before.indexOf(d) === i)
  for (const [i, d] of defaults.entries()) {
    if (order.includes(d)) continue
    const lead = defaults.slice(0, i).reverse().find((x) => order.includes(x))
    order.splice(lead ? order.indexOf(lead) + 1 : 0, 0, d)
  }
  return order
}

/** The order with the pinned desks in front, as pinned. */
export function withPins(order: string[], pins: string[]): string[] {
  const front = pins.filter((p) => order.includes(p))
  return [...front, ...order.filter((d) => !front.includes(d))]
}

export function togglePin(use: Use, desk: string): Use {
  return { ...use, pins: use.pins.includes(desk) ? use.pins.filter((p) => p !== desk) : [...use.pins, desk].slice(-MAX_PINS) }
}

export const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
