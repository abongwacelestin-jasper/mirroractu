/**
 * The masthead's desks for this reader: the order they are shown in and how many headlines are new
 * on each (the rules are in src/lib/deskNav.ts). Kept in this browser only:
 *
 *   ma-desk-use    How much each desk is used (scores that fade by half every two weeks), the
 *                  order last shown, and the desks pinned to the front.
 *   ma-desk-seen   For each desk, the headlines the reader had in front of them when they last
 *                  opened it, so only later ones are counted as new.
 *
 * Neither is sent to the API, with an account or without, and nothing is counted about it, so it
 * needs no privacy choice. Both are listed on the Legal page and erased with the rest.
 *
 * The order is worked out when the page loads and again whenever the tab is put in the background,
 * never while the reader is looking at it; only their own Pin and Reset change it in front of them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CATEGORIES } from '@/data'
import { type DeskTops, loadedDeskIds, useDeskTops } from '@/live/headlines'
import { type Marker, type Recent, type Seen, type Use, complete, emptyUse, loadUse, markHeadline, markOpened, newCount, noteHeadline, noteOpen, rank, recentOf, sameOrder, seedSeen, togglePin, weights, withPins } from '@/lib/deskNav'
import { read, useHiddenOutlets, useStoredValue, writeStored } from '@/lib/store'

const USE = 'ma-desk-use'
const SEEN = 'ma-desk-seen'

const json = (raw: string): unknown => {
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
const defaults = () => CATEGORIES.map((c) => c.id as string)
const parseUse = (raw: string) => loadUse(json(raw), Date.now())
function parseSeen(raw: string): Seen {
  const v = json(raw)
  const out: Seen = {}
  if (!v || typeof v !== 'object') return out
  for (const [k, m] of Object.entries(v as Record<string, Partial<Marker>>)) {
    if (m && typeof m.at === 'number' && typeof m.floor === 'number' && Array.isArray(m.ids)) out[k] = { at: m.at, floor: m.floor, ids: m.ids.filter((x): x is string => typeof x === 'string'), opened: m.opened === true }
  }
  return out
}
const strings = (raw: string) => {
  const v = json(raw)
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}
/** The desks the reader follows (Follow on a desk's page). */
const followed = () => strings(read('ma-follow', '[]'))
/** What For you has learned about each desk (src/lib/affinity.ts), as it was last written. */
function tuning(): Record<string, number> {
  const v = json(read('ma-affinity', '')) as { desk?: Record<string, unknown> } | null
  const out: Record<string, number> = {}
  for (const [k, n] of Object.entries(v?.desk ?? {})) if (typeof n === 'number') out[k] = n
  return out
}

const ranked = (use: Use) => rank(defaults(), use.order, weights(defaults(), use, followed(), tuning()))

/** Work the order out again and keep it. Nothing is written for a reader whose order is the edition's own. */
function reorder() {
  const raw = read(USE, '')
  const use = parseUse(raw)
  const order = ranked(use)
  if (sameOrder(order, use.order) || (!raw && sameOrder(order, defaults()))) return
  writeStored(USE, JSON.stringify({ ...use, order }))
}

if (typeof window !== 'undefined') {
  reorder()
  document.addEventListener('visibilitychange', () => document.hidden && reorder())
}

/** A headline's page was opened: it is no longer new on its desks, and they count as a little more used. */
export function noteHeadlineOpened(id: string, desks: string[]) {
  const known = desks.filter((d) => defaults().includes(d))
  if (!known.length) return
  writeStored(USE, JSON.stringify(noteHeadline(parseUse(read(USE, '')), known)))
  const seen = parseSeen(read(SEEN, ''))
  const next = markHeadline(seen, id, known)
  if (next !== seen) writeStored(SEEN, JSON.stringify(next))
}

/** True once this page load has set its starting markers. */
let begun = false

export type DeskCount = { n: number; more: boolean }
const NONE: DeskCount = { n: 0, more: false }

export type DeskNav = {
  /** Every desk's id, in the order to show. */
  order: string[]
  count: (desk: string) => DeskCount
  /** Goes up each time a desk gets new headlines while the reader is on the site: one cue per arrival. 0: none yet. */
  cue: (desk: string) => number
  pins: string[]
  /** The order, or what it is built from, is this reader's own: there is something to reset. */
  personal: boolean
  pin: (desk: string) => void
  reset: () => void
  /** Each desk's newest headlines, as loaded for the counts. */
  tops: DeskTops | null
}

/** `active`: the desk whose page is open, if one is. */
export function useDeskNav(active: string | undefined): DeskNav {
  const [rawUse] = useStoredValue(USE, '')
  const [rawSeen] = useStoredValue(SEEN, '')
  const [hidden] = useHiddenOutlets()
  const tops = useDeskTops()
  const desks = defaults()
  const deskKey = desks.join(',')

  const use = useMemo(() => parseUse(rawUse), [rawUse])
  const order = useMemo(() => withPins(complete(desks, use.order), use.pins), [use, deskKey])
  const seen = useMemo(() => parseSeen(rawSeen), [rawSeen])

  const hiddenKey = hidden.join('|')
  const recents = useMemo(() => {
    if (!tops) return null
    const out: Record<string, Recent[]> = {}
    for (const d of desks) if (tops.desks[d]) out[d] = recentOf(tops.desks[d], hidden)
    return out
  }, [tops, hiddenKey, deskKey])
  const latest = useRef(recents)
  latest.current = recents

  const onDesk = active && desks.includes(active) ? active : undefined

  /** Everything the open desk shows is seen. Written only when that changes what is kept. */
  const see = useCallback((desk: string) => {
    const now = parseSeen(read(SEEN, ''))
    const next = markOpened(now, desk, latest.current?.[desk] ?? [], Date.now(), loadedDeskIds(desk))
    const a = now[desk]
    const b = next[desk]
    if (a && a.opened && a.floor === b.floor && sameOrder(a.ids, b.ids)) return
    writeStored(SEEN, JSON.stringify(next))
  }, [])

  // Opening a desk counts towards its place, and clears its count: now, as its headlines arrive, and on leaving.
  useEffect(() => {
    if (!onDesk) return
    writeStored(USE, JSON.stringify(noteOpen(parseUse(read(USE, '')), onDesk, Date.now())))
    see(onDesk)
    return () => see(onDesk)
  }, [onDesk, see])

  useEffect(() => {
    if (!recents) return
    const now = parseSeen(read(SEEN, ''))
    const next = seedSeen(now, recents, Date.now(), !begun, [...followed(), ...parseUse(read(USE, '')).pins])
    begun = true
    if (next !== now) writeStored(SEEN, JSON.stringify(next))
    if (onDesk) see(onDesk)
  }, [recents, onDesk, see])

  const counts = useMemo(() => {
    const out: Record<string, DeskCount> = {}
    if (!recents) return out
    for (const d of desks) if (d !== onDesk) out[d] = newCount(recents[d] ?? [], seen[d])
    return out
  }, [recents, seen, onDesk, deskKey])

  // A count that went up after the first answer of this visit is an arrival: cue that desk once.
  const [cues, setCues] = useState<Record<string, number>>({})
  const before = useRef<Record<string, DeskCount> | null>(null)
  useEffect(() => {
    if (!recents) return
    const was = before.current
    before.current = counts
    if (!was) return
    const up = Object.keys(counts).filter((d) => counts[d].n > (was[d]?.n ?? 0))
    if (up.length) setCues((c) => ({ ...c, ...Object.fromEntries(up.map((d) => [d, (c[d] ?? 0) + 1])) }))
  }, [counts, recents])

  const pin = useCallback((desk: string) => writeStored(USE, JSON.stringify(togglePin(parseUse(read(USE, '')), desk))), [])
  const reset = useCallback(() => {
    const clean = emptyUse(Date.now())
    writeStored(USE, JSON.stringify({ ...clean, order: ranked(clean) }))
  }, [])

  return {
    order,
    count: (d) => counts[d] ?? NONE,
    cue: (d) => cues[d] ?? 0,
    pins: use.pins,
    personal: use.pins.length > 0 || Object.keys(use.score).length > 0 || !sameOrder(order, desks),
    pin,
    reset,
    tops,
  }
}
