import { useEffect, useState } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'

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
export type DeskTops = { configured: boolean; images: boolean; credit: { name: string; url: string }; desks: Record<string, { fetchedAt: string | null; stale: boolean; items: Headline[] }> }
export type HeadlineItemAnswer = {
  configured: boolean
  images: boolean
  credit: { name: string; url: string }
  item: Headline & { firstSeen: string; lastSeen: string }
  from: { list: string; desk: string | null; country: string | null; name: string }
  desks: string[]
  related: Headline[]
  country: Headline[]
  coverage: Headline[]
}

/** A headline's page on MirrorActu. */
export const newsPath = (id: string) => `/news/${id}`

const cache = new Map<string, unknown>()

/** Load an API answer, again when the API says headlines changed (the 'headlines' nudge), and every 10 minutes. */
function useLive<T>(path: string | null): T | null {
  const [data, setData] = useState<T | null>(path ? ((cache.get(path) as T) ?? null) : null)
  useEffect(() => {
    if (!apiOnline || !path) return
    let alive = true
    setData((cache.get(path) as T) ?? null)
    const load = () =>
      api<T>(path)
        .then((d) => {
          cache.set(path, d)
          if (alive) setData(d)
        })
        .catch(() => {})
    load()
    const off = siteSocket.subscribe((m) => (m.t === 'headlines' || m.t === 'resync') && load())
    const t = window.setInterval(load, 600000)
    return () => {
      alive = false
      off()
      window.clearInterval(t)
    }
  }, [path])
  return data
}

/**
 * "Headlines from around the web" (GET /api/v1/headlines): other outlets' headlines from GNews,
 * for the reader's edition, or for a desk (`desk`). Readers never call GNews. `limit`: how many
 * (10 for a panel; a desk's feed asks for more). Null while loading, when the API is offline, or
 * when headlines are not configured: blocks then hide themselves.
 */
export function useHeadlines(desk?: string, limit = 10): HeadlineList | null {
  const [country] = useEdition()
  const p = new URLSearchParams({ country: country.code })
  if (desk) p.set('cat', desk)
  if (limit !== 10) p.set('limit', String(limit))
  return useLive<HeadlineList>(`/headlines?${p}`)
}

/** Each desk's newest headlines (GET /api/v1/headlines/desks): the front page's desk grid and The Brief. */
export const useDeskTops = () => useLive<DeskTops>('/headlines/desks')

/** One headline's page (GET /api/v1/headlines/item/:id). `undefined` while loading, null when there is no such headline (any more). */
export function useHeadlineItem(id: string | undefined): HeadlineItemAnswer | null | undefined {
  const path = id && /^[a-f0-9]{16}$/.test(id) ? `/headlines/item/${id}` : null
  const [state, setState] = useState<{ path: string | null; data: HeadlineItemAnswer | null } | null>(path && cache.has(path) ? { path, data: cache.get(path) as HeadlineItemAnswer } : null)
  useEffect(() => {
    if (!path) return setState({ path, data: null })
    if (!apiOnline) return setState({ path, data: null })
    let alive = true
    if (cache.has(path)) setState({ path, data: cache.get(path) as HeadlineItemAnswer })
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
