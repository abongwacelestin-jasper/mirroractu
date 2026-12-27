import { useEffect, useMemo, useState } from 'react'

import { siteSocket } from './socket'
import { ApiError, api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { deviceId, useHiddenOutlets } from '@/lib/store'

/**
 * One headline from another outlet (GNews). `description` is the outlet's own short summary as it
 * published it (trimmed by the API), never the article's text. `image` is a link to the outlet's
 * own picture, null when there is none or when pictures are switched off (HEADLINES_IMAGES).
 */
export type Headline = {
  id: string
  title: string
  url: string
  source: { name: string | null; url: string | null }
  publishedAt: string | null
  lang: string | null
  description: string | null
  image: string | null
  country: string | null
}
export type HeadlineList = {
  configured: boolean
  list: string | null
  name: string | null
  fetchedAt: string | null
  stale: boolean
  images: boolean
  credit: { name: string; url: string }
  items: Headline[]
}
/** `recent`: the desk's ten newest headlines in brief, [id, publication time in seconds, outlet]; absent from an API that does not send it yet. */
export type DeskTops = { configured: boolean; images: boolean; credit: { name: string; url: string }; desks: Record<string, { fetchedAt: string | null; stale: boolean; items: Headline[]; recent?: [string, number, string | null][] }> }
export type HeadlineItemAnswer = {
  configured: boolean
  images: boolean
  credit: { name: string; url: string }
  /**
   * `excerpt`: the opening of the outlet's article, cut short by the API (at most 800 characters
   * and never more than half the article; paragraphs separated by a blank line; ends with "…").
   * Only on a headline's own page; null when there is none or it would only repeat the description.
   */
  /**
   * `body`: the whole article, plain text with a blank line between paragraphs, exactly as the
   * outlet published it. Only for outlets that have given MirrorActu permission to show their
   * articles in full (the API's HEADLINES_FULL_TEXT_SOURCES); null or absent for every other
   * outlet, and the page then shows the summary and excerpt.
   */
  item: Headline & { excerpt?: string | null; body?: string | null; firstSeen: string; lastSeen: string }
  from: { list: string; desk: string | null; country: string | null; name: string }
  desks: string[]
  related: Headline[]
  country: Headline[]
  coverage: Headline[]
}

/** The publisher's own metadata about the article (never its text), when its page could be read. */
export type PublisherMeta = {
  status: 'ok' | 'none'
  authors: string[]
  section: string | null
  keywords: string[]
  siteName: string | null
  publishedAt: string | null
  modifiedAt: string | null
  image: string | null
  description: string | null
  canonical: string | null
  lang: string | null
  paywalled: boolean
  words: number | null
  readMinutes: number | null
  fetchedAt: string | null
}
export type Background = { title: string; extract: string; description: string | null; url: string; licence: { name: string; url: string } }
export type Signal = { source: string; label: string; title: string; url: string; note: string; place: string; credit: { name: string; url: string } }
export type HeadlineDetails = { publisher: PublisherMeta; background: Background[]; signals: Signal[]; reactions: { up: number; down: number } }
export type Reactions = { up: number; down: number; mine: -1 | 0 | 1 }

/** A headline's page on MirrorActu. */
export const newsPath = (id: string) => `/news/${id}`

const cache = new Map<string, unknown>()

/**
 * Answers asked for before the page that shows them was drawn (src/App.tsx asks for the arrival
 * page's while the edition loads), so the page is drawn with them rather than filling in, and
 * moving, a moment later. The parts that show one do not ask again straight away.
 */
const warmedAt = new Map<string, number>()
const WARM_MS = 20000
export function warm(path: string): Promise<void> {
  if (cache.has(path)) return Promise.resolve()
  warmedAt.set(path, Date.now())
  return api(path)
    .then((d) => void cache.set(path, d))
    .catch(() => void warmedAt.delete(path))
}
/** Just answered (warmed, or loaded by another block on the page): a block mounting now uses that answer. */
const justWarmed = (path: string) => cache.has(path) && Date.now() - (warmedAt.get(path) ?? 0) < WARM_MS

/** The address useHeadlines asks: the edition's headlines, or a desk's. */
export function headlinesPath(country: string, desk?: string, limit = 10) {
  const p = new URLSearchParams({ country })
  if (desk) p.set('cat', desk)
  if (limit !== 10) p.set('limit', String(limit))
  return `/headlines?${p}`
}
/** The address useHeadlineItem asks, or null for an id that cannot be one. */
export const headlineItemPath = (id: string | undefined) => (id && /^[a-f0-9]{16}$/.test(id) ? `/headlines/item/${id}` : null)

/**
 * Load an API answer, again when the API says headlines changed (the 'headlines' nudge), and every
 * 10 minutes. A tab nobody is looking at asks nothing: it catches up when the reader comes back to it.
 */
function useLive<T>(path: string | null): T | null {
  return useLiveState<T>(path).data
}
/**
 * The same, with whether the first answer is in. `settled` is false only while that first request
 * is still out; it is true once there is an answer, the request failed, or the API is offline. A
 * page uses it to tell "still loading" from "nothing to show".
 */
function useLiveState<T>(path: string | null): { data: T | null; settled: boolean } {
  const [data, setData] = useState<T | null>(path ? ((cache.get(path) as T) ?? null) : null)
  // The address whose first request has come back (answered or failed).
  const [tried, setTried] = useState<string | null>(null)
  useEffect(() => {
    if (!apiOnline || !path) return
    let alive = true
    let behind = false
    // A request that failed with nothing yet to show is asked again a few times, a little later
    // each time, so one slow or dropped answer does not leave the block empty until the next refresh.
    let retries = 0
    let again = 0
    setData((cache.get(path) as T) ?? null)
    const load = (): Promise<unknown> =>
      api<T>(path)
        .then((d) => {
          cache.set(path, d)
          warmedAt.set(path, Date.now())
          if (alive) setData(d)
        })
        .catch((e) => {
          // Only what may pass: no answer, or the server in trouble. A refusal (4xx) is final.
          const status = e instanceof ApiError ? e.status : 0
          if (!alive || cache.has(path) || retries >= 3 || (status > 0 && status < 500)) return
          retries++
          again = window.setTimeout(refresh, 6000 * retries)
        })
        .finally(() => alive && setTried(path))
    const refresh = () => {
      if (document.hidden) behind = true
      else load()
    }
    const back = () => {
      if (document.hidden || !behind) return
      behind = false
      load()
    }
    if (!justWarmed(path)) load()
    const off = siteSocket.subscribe((m) => (m.t === 'headlines' || m.t === 'resync') && refresh())
    const t = window.setInterval(refresh, 600000)
    document.addEventListener('visibilitychange', back)
    return () => {
      alive = false
      off()
      window.clearInterval(t)
      window.clearTimeout(again)
      document.removeEventListener('visibilitychange', back)
    }
  }, [path])
  return { data, settled: data !== null || !apiOnline || !path || tried === path }
}

/**
 * The ids of every headline a desk's own page has loaded in this visit (its list is asked for
 * with `cat`), so the masthead can count them as seen when the reader has been on that desk.
 */
export function loadedDeskIds(desk: string): string[] {
  const ids: string[] = []
  for (const [path, answer] of cache) {
    if (!path.startsWith('/headlines?') || new URLSearchParams(path.slice(11)).get('cat') !== desk) continue
    for (const h of (answer as HeadlineList | null)?.items ?? []) ids.push(h.id)
  }
  return ids
}

/**
 * "Headlines from around the web" (GET /api/v1/headlines): other outlets' headlines from GNews,
 * for the reader's edition, or for a desk (`desk`). Readers never call GNews. `limit`: how many
 * (10 for a panel; a desk's feed asks for more). Null while loading, when the API is offline, or
 * when headlines are not configured: blocks then hide themselves.
 */
export function useHeadlines(desk?: string, limit = 10): HeadlineList | null {
  return useHeadlinesState(desk, limit).list
}
/** The same list, with `settled`: false only while the first answer is still on its way (see useLiveState). */
export function useHeadlinesState(desk?: string, limit = 10): { list: HeadlineList | null; settled: boolean } {
  const [country] = useEdition()
  const { data: list, settled } = useLiveState<HeadlineList>(headlinesPath(country.code, desk, limit))
  const [hidden] = useHiddenOutlets()
  const key = hidden.join('|')
  const shown = useMemo(() => (list && hidden.length ? { ...list, items: withoutHidden(list.items, hidden) } : list), [list, key])
  return { list: shown, settled }
}

/** Leave out the outlets the reader hid (Hide this outlet). */
export const withoutHidden = <T extends Pick<Headline, 'source'>>(items: T[], hidden: string[]) => (hidden.length ? items.filter((h) => !h.source.name || !hidden.includes(h.source.name)) : items)
/** The same, as a hook, for any list of headlines. */
export function useVisibleHeadlines<T extends Pick<Headline, 'source'>>(items: T[]): T[] {
  const [hidden] = useHiddenOutlets()
  return withoutHidden(items, hidden)
}

/** Each desk's newest headlines (GET /api/v1/headlines/desks): the front page's desk grid and The Brief. */
export function useDeskTops(): DeskTops | null {
  const tops = useLive<DeskTops>('/headlines/desks')
  const [hidden] = useHiddenOutlets()
  const key = hidden.join('|')
  return useMemo(() => {
    if (!tops || !hidden.length) return tops
    const desks: DeskTops['desks'] = {}
    for (const [k, v] of Object.entries(tops.desks)) {
      const items = withoutHidden(v.items, hidden)
      if (items.length) desks[k] = { ...v, items }
    }
    return { ...tops, desks }
  }, [tops, key])
}

/** One headline's page (GET /api/v1/headlines/item/:id). `undefined` while loading, null when there is no such headline (any more). */
export function useHeadlineItem(id: string | undefined): HeadlineItemAnswer | null | undefined {
  const path = headlineItemPath(id)
  const [state, setState] = useState<{ path: string | null; data: HeadlineItemAnswer | null } | null>(path && cache.has(path) ? { path, data: cache.get(path) as HeadlineItemAnswer } : null)
  useEffect(() => {
    if (!path) return setState({ path, data: null })
    if (!apiOnline) return setState({ path, data: null })
    let alive = true
    if (cache.has(path)) setState({ path, data: cache.get(path) as HeadlineItemAnswer })
    if (justWarmed(path)) return
    api<HeadlineItemAnswer>(path)
      .then((d) => {
        cache.set(path, d)
        if (alive) setState({ path, data: d })
      })
      .catch(() => alive && setState({ path, data: null }))
    return () => {
      alive = false
    }
  }, [path])
  return state && state.path === path ? state.data : undefined
}

/** Headlines from the last week matching a search (GET /api/v1/headlines/search). Empty until two characters are typed. */
export function useHeadlineSearch(query: string): Headline[] {
  const q = query.trim()
  const [items, setItems] = useState<Headline[]>([])
  useEffect(() => {
    if (!apiOnline || q.length < 2) return setItems([])
    let alive = true
    const t = window.setTimeout(() => {
      api<{ items: Headline[] }>(`/headlines/search?${new URLSearchParams({ q })}`)
        .then((d) => alive && setItems(d.items ?? []))
        .catch(() => alive && setItems([]))
    }, 250)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [q])
  return items
}

/**
 * The rest of a headline's page (GET /api/v1/headlines/item/:id/details): the publisher's metadata,
 * Wikipedia background, matching trends and reaction counts. The first visit may wait a few
 * seconds while the API reads the publisher's page. `undefined` while loading, null when there is none.
 */
export function useHeadlineDetails(id: string | undefined): HeadlineDetails | null | undefined {
  const path = id && /^[a-f0-9]{16}$/.test(id) ? `/headlines/item/${id}/details` : null
  const [state, setState] = useState<{ path: string | null; data: HeadlineDetails | null } | null>(path && cache.has(path) ? { path, data: cache.get(path) as HeadlineDetails } : null)
  useEffect(() => {
    if (!path || !apiOnline) return setState({ path, data: null })
    let alive = true
    api<HeadlineDetails>(path, { timeoutMs: 15000 })
      .then((d) => {
        cache.set(path, d)
        if (alive) setState({ path, data: d })
      })
      .catch(() => alive && setState({ path, data: null }))
    return () => {
      alive = false
    }
  }, [path])
  return state && state.path === path ? state.data : undefined
}

/** Like and dislike counts and this reader's own (GET /api/v1/headlines/item/:id/reaction). Never shared. */
export const fetchReaction = (id: string) => api<Reactions>(`/headlines/item/${id}/reaction`, { headers: { 'X-Device-Id': deviceId() } })
/** Set this reader's reaction: 1 like, -1 dislike, 0 none. */
export const sendReaction = (id: string, value: -1 | 0 | 1) => api<Reactions>(`/headlines/item/${id}/reaction`, { body: { value, device: deviceId() } })
/** Report a problem with a headline's page, for staff. */
export const sendReport = (id: string, reason: string, note: string) => api<{ ok: true }>(`/headlines/item/${id}/report`, { body: { reason, note: note || undefined, device: deviceId() } })

/** "Most liked on MirrorActu" (GET /api/v1/headlines/most-liked): headlines readers liked most this week. */
export function useMostLiked(limit = 5): (Headline & { likes: number })[] {
  const data = useLive<{ items: (Headline & { likes: number })[] }>(`/headlines/most-liked?limit=${limit}`)
  return useVisibleHeadlines(data?.items ?? [])
}
