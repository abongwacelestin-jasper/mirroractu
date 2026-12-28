import { useCallback, useEffect, useRef, useState } from 'react'

import { CATEGORIES, getStory } from '@/data'
import { api } from '@/lib/api'
import { read } from '@/lib/store'
import type { SavedHeadline } from '@/lib/store'
import { headlineItemPath } from '@/live/headlines'
import type { Headline, HeadlineItemAnswer } from '@/live/headlines'
import type { TimelineHeadline, TimelinePage } from '@/live/timelineApi'

/*
 * "Because you saved": what to suggest, worked out in the reader's browser from what they saved.
 * Nothing about the reader is sent anywhere: the only requests are the public ones every page
 * makes (a headline's page, a desk's feed, the edition's timeline).
 *
 *   1. Other outlets on the same event, for the few most recently saved headlines (`coverage`).
 *   2. The desks those headlines were listed under, the most saved first: each desk's feed,
 *      newest first, a group at a time, turn by turn, as far back as each desk goes.
 *   3. The outlets the reader saves from, where the edition's newest headlines have any.
 *   4. When the desks have no more: the edition's own timeline, so the page never just stops.
 *
 * A headline is suggested once, and never when it is already saved.
 */

/** A suggested headline: a timeline one where it came from a feed, a plain one from a headline's page. */
export type Suggested = Headline & Partial<Pick<TimelineHeadline, 'desks' | 'comments' | 'reactions'>>

export type Group =
  | { kind: 'event'; key: string; seed: { id: string; title: string; outlet: string | null }; items: Suggested[] }
  | { kind: 'desk'; key: string; desk: string; name: string; /** 0: the first group from this desk. */ round: number; /** The desk the reader saves most (on what this browser can tell). */ most: boolean; items: Suggested[] }
  | { kind: 'outlets'; key: string; outlets: string[]; items: Suggested[] }
  | { kind: 'edition'; key: string; round: number; items: Suggested[] }

/** How many of the most recently saved headlines are looked up (one request each). */
const SEEDS = 4
/** How many desks take turns. */
const DESKS = 3
const GROUP = 6
const EVENT = 3
const PAGE = 20
/** A group thinned by what is saved or already shown is topped up from the next page, up to this many asks. */
const FILL_ASKS = 3
/** A desk with fewer than this to show, and more to come, waits for its next turn rather than showing a thin group. */
const THIN = 3
const KEEP_MS = 10 * 60_000
const KEEP_GROUPS = 12

const DESK_NAME = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))

/**
 * What the page has learned about saved headlines in this visit (a saved copy keeps neither the
 * outlet's summary nor the desk): from the few looked up, and from any feed that carried them.
 */
const learned = new Map<string, { description: string | null; desks: string[] }>()
const watchers = new Set<() => void>()
function learn(id: string, description: string | null, desks: string[]) {
  const had = learned.get(id)
  if (had && (had.description || !description) && (had.desks.length || !desks.length)) return
  learned.set(id, { description: description ?? had?.description ?? null, desks: desks.length ? desks : (had?.desks ?? []) })
  watchers.forEach((w) => w())
}
/** The summary and desks learned for saved headlines, kept current as feeds arrive. */
export function useLearned() {
  const [, set] = useState(0)
  useEffect(() => {
    const w = () => set((n) => n + 1)
    watchers.add(w)
    return () => void watchers.delete(w)
  }, [])
  return learned
}

type DeskFeed = { pool: Suggested[]; cursor: string | null; started: boolean; round: number }
type Plan = {
  /** Saved when the page was opened, and everything put in a group or a pool since. */
  taken: Set<string>
  savedIds: Set<string>
  desks: string[]
  most: string | null
  feeds: Map<string, DeskFeed>
  turn: number
  outlets: string[]
  edition: DeskFeed
}
type Kept = { key: string; at: number; plan: Plan; groups: Group[]; more: boolean }
let kept: Kept | null = null
const keptFor = (key: string) => (kept && kept.key === key && Date.now() - kept.at < KEEP_MS ? kept : null)
export const hasKept = (key: string) => !!keptFor(key)

const newest = (a: Suggested, b: Suggested) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')

export type Suggestions = { status: 'loading' | 'ready' | 'off'; groups: Group[]; more: boolean; loading: boolean; /** The last group did not arrive: the feed waits to be asked again. */ failed: boolean; load: () => void }

/**
 * `saved`, `stories`: what was saved when the page was opened (a card saved from the suggestions
 * does not rearrange them under the reader). `key` names that set and the edition.
 */
export function useSuggestions(key: string, country: string, saved: SavedHeadline[], stories: string[]): Suggestions {
  const [start] = useState(() => keptFor(key))
  const [state, setState] = useState<Omit<Suggestions, 'load'>>(start ? { status: 'ready', groups: start.groups, more: start.more, loading: false, failed: false } : { status: 'loading', groups: [], more: false, loading: true, failed: false })
  const plan = useRef<Plan>(start?.plan ?? { taken: new Set(saved.map((h) => h.id)), savedIds: new Set(saved.map((h) => h.id)), desks: [], most: null, feeds: new Map(), turn: 0, outlets: [], edition: { pool: [], cursor: null, started: false, round: 0 } })
  const busy = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])

  /** One page of a feed into its pool, minus what is saved or already taken. A saved headline it carries teaches the page its summary and desks. */
  const pull = useCallback(async (feed: DeskFeed, desk: string | null) => {
    const p = plan.current
    const q = new URLSearchParams(desk ? { country, cat: desk, limit: String(PAGE) } : { country, limit: String(PAGE) })
    if (feed.cursor) q.set('before', feed.cursor)
    const d = await api<TimelinePage>(`/timeline?${q}`)
    feed.started = true
    feed.cursor = d.configured ? d.nextCursor : null
    for (const h of d.items ?? []) {
      if (p.savedIds.has(h.id)) learn(h.id, h.description, h.desks)
      if (p.taken.has(h.id)) continue
      // Only this desk's own headlines (Africa's feed also carries the African editions').
      if (desk && !h.desks.includes(desk) && !(desk === 'africa' && !h.desks.length)) continue
      p.taken.add(h.id)
      feed.pool.push(h)
    }
  }, [country])

  const take = useCallback(async (feed: DeskFeed, desk: string | null, n: number) => {
    for (let asks = 0; feed.pool.length < n && (!feed.started || feed.cursor) && asks < FILL_ASKS; asks++) await pull(feed, desk)
    if (feed.pool.length < THIN && feed.cursor) return []
    return feed.pool.splice(0, n).sort(newest)
  }, [pull])

  /** The next group: the next desk in turn that still has something, then the edition's timeline. */
  const next = useCallback(async (): Promise<Group | null> => {
    const p = plan.current
    for (let tries = 0; tries < p.desks.length; tries++) {
      const desk = p.desks[p.turn++ % p.desks.length]!
      const feed = p.feeds.get(desk)!
      const items = await take(feed, desk, GROUP)
      if (items.length) return { kind: 'desk', key: `desk:${desk}:${feed.round}`, desk, name: DESK_NAME.get(desk) ?? desk, round: feed.round++, most: p.most === desk, items }
    }
    const items = await take(p.edition, null, GROUP)
    return items.length ? { kind: 'edition', key: `edition:${p.edition.round}`, round: p.edition.round++, items } : null
  }, [take])

  const canMore = () => {
    const p = plan.current
    const open = (f: DeskFeed) => f.pool.length > 0 || !f.started || !!f.cursor
    return open(p.edition) || p.desks.some((d) => open(p.feeds.get(d)!))
  }

  const load = useCallback(() => {
    if (busy.current) return
    busy.current = true
    setState((s) => ({ ...s, loading: true, failed: false }))
    next()
      .then((g) => alive.current && setState((s) => ({ ...s, status: 'ready', groups: g ? [...s.groups, g] : s.groups, more: !!g && canMore(), loading: false })))
      .catch(() => alive.current && setState((s) => ({ ...s, loading: false, failed: true })))
      .finally(() => (busy.current = false))
  }, [next])

  // The first groups: the saved headlines' own pages, then the first desk and the outlets together.
  const began = useRef(false)
  useEffect(() => {
    if (start || began.current) return
    began.current = true
    const p = plan.current
    busy.current = true
    ;(async () => {
      const seeds = saved.slice(0, SEEDS).filter((h) => headlineItemPath(h.id))
      const answers = await Promise.all(seeds.map((h) => api<HeadlineItemAnswer>(headlineItemPath(h.id)!).catch(() => null)))
      const groups: Group[] = []
      const score = new Map<string, number>()
      const add = (desk: string, n: number) => DESK_NAME.has(desk) && score.set(desk, (score.get(desk) ?? 0) + n)
      const related = new Map<string, Suggested[]>()
      answers.forEach((d, i) => {
        if (!d?.configured || !d.item) return
        const seed = seeds[i]!
        const desks = d.desks?.length ? d.desks : d.from?.desk ? [d.from.desk] : []
        learn(seed.id, d.item.description, desks)
        desks.forEach((x) => add(x, 1))
        const others = (d.coverage ?? []).filter((h) => !p.taken.has(h.id)).slice(0, EVENT)
        if (others.length) {
          others.forEach((h) => p.taken.add(h.id))
          groups.push({ kind: 'event', key: `event:${seed.id}`, seed: { id: seed.id, title: seed.title, outlet: seed.source.name }, items: others.sort(newest) })
        }
        // The headlines listed beside it are that desk's newest: a head start on its feed.
        if (d.from?.desk) related.set(d.from.desk, [...(related.get(d.from.desk) ?? []), ...(d.related ?? [])])
      })
      // Saved headlines a feed has already taught the page about, and MirrorActu stories saved.
      for (const h of saved.slice(SEEDS)) learned.get(h.id)?.desks.forEach((x) => add(x, 1))
      for (const id of stories) getStory(id)?.cats.forEach((c) => add(c, 1))
      const counted = [...score.values()].sort((a, b) => b - a)
      // What the reader opens and likes elsewhere on the site only settles a tie, or stands in when no saved headline could be looked up.
      try {
        const a = JSON.parse(read('ma-affinity', '') || '{}') as { desk?: Record<string, number> }
        for (const [desk, v] of Object.entries(a.desk ?? {})) if (v > 0) add(desk, Math.min(0.9, v / 25))
      } catch {
        /* nothing learned yet */
      }
      p.desks = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, DESKS).map(([d]) => d)
      // "Which you save most" only when at least two saves say so, and no other desk has as many.
      p.most = p.desks[0] && (counted[0] ?? 0) >= 2 && (counted[1] ?? 0) < counted[0]! && Math.floor(score.get(p.desks[0])!) === counted[0] ? p.desks[0] : null
      for (const desk of p.desks) {
        const pool: Suggested[] = []
        for (const h of related.get(desk) ?? []) {
          if (p.taken.has(h.id)) continue
          p.taken.add(h.id)
          pool.push(h)
        }
        p.feeds.set(desk, { pool: pool.sort(newest), cursor: null, started: false, round: 0 })
      }
      const by = new Map<string, number>()
      for (const h of saved) if (h.source.name) by.set(h.source.name, (by.get(h.source.name) ?? 0) + 1)
      p.outlets = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n]) => n)

      const [first, edition] = await Promise.allSettled([p.desks.length ? next() : Promise.resolve(null), p.outlets.length ? pull(p.edition, null) : Promise.resolve()])
      if (first.status === 'fulfilled' && first.value) groups.push(first.value)
      if (edition.status === 'fulfilled') {
        const from = p.edition.pool.filter((h) => h.source.name && p.outlets.includes(h.source.name)).slice(0, GROUP)
        if (from.length) {
          p.edition.pool = p.edition.pool.filter((h) => !from.includes(h))
          groups.push({ kind: 'outlets', key: 'outlets', outlets: p.outlets.filter((n) => from.some((h) => h.source.name === n)), items: from.sort(newest) })
        }
      }
      // Nothing from the desks or the outlets: the edition's newest, so a reader with saves is never left with nothing.
      if (!groups.length) {
        const g = await next().catch(() => null)
        if (g) groups.push(g)
      }
      if (!alive.current) return
      setState(groups.length ? { status: 'ready', groups, more: canMore(), loading: false, failed: false } : { status: 'off', groups: [], more: false, loading: false, failed: false })
    })()
      .catch(() => alive.current && setState({ status: 'off', groups: [], more: false, loading: false, failed: false }))
      .finally(() => (busy.current = false))
  }, [])

  useEffect(() => {
    if (state.status !== 'ready' || !state.groups.length || state.groups.length > KEEP_GROUPS) return
    kept = { key, at: Date.now(), plan: plan.current, groups: state.groups, more: state.more }
  }, [state.groups, state.more, state.status, key])

  return { ...state, load }
}
