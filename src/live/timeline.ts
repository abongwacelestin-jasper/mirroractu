import { useCallback, useEffect, useRef, useState } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { deviceId, useHiddenOutlets } from '@/lib/store'
import type { Poll, PollsAnswer, TimelineHeadline, TimelinePage } from './timelineApi'

export type { Poll, TimelineHeadline } from './timelineApi'

const PAGE = 20
const pagePath = (country: string, before?: string | null) => {
  const p = new URLSearchParams({ country, limit: String(PAGE) })
  if (before) p.set('before', before)
  return `/timeline?${p}`
}

export type TimelineState = {
  status: 'loading' | 'ready' | 'off' | 'error'
  /** Pages as they arrived; each page is one array, so the page can rank each once. */
  pages: TimelineHeadline[][]
  images: boolean
  credit: { name: string; url: string } | null
  more: boolean
  loadingMore: boolean
  /** Newer headlines that arrived while reading, held back until the reader asks for them. */
  waiting: TimelineHeadline[]
}

/**
 * The endless timeline (GET /api/v1/timeline). Loads a page at a time as the reader nears the end
 * (`loadMore`). When the API says headlines changed, the newest page is asked for again and
 * anything new waits in `waiting`, shown as "N new posts" rather than pushed in above the reader.
 */
export function useTimeline(country: string) {
  const [state, setState] = useState<TimelineState>({ status: 'loading', pages: [], images: true, credit: null, more: false, loadingMore: false, waiting: [] })
  const cursor = useRef<string | null>(null)
  const busy = useRef(false)
  const known = useRef(new Set<string>())
  const [hidden] = useHiddenOutlets()

  useEffect(() => {
    if (!apiOnline) return setState((s) => ({ ...s, status: 'error' }))
    let alive = true
    known.current = new Set()
    cursor.current = null
    setState({ status: 'loading', pages: [], images: true, credit: null, more: false, loadingMore: false, waiting: [] })
    api<TimelinePage>(pagePath(country))
      .then((d) => {
        if (!alive) return
        if (!d.configured) return setState((s) => ({ ...s, status: 'off' }))
        d.items.forEach((h) => known.current.add(h.id))
        cursor.current = d.nextCursor
        setState({ status: 'ready', pages: [d.items], images: d.images, credit: d.credit, more: !!d.nextCursor, loadingMore: false, waiting: [] })
      })
      .catch(() => alive && setState((s) => ({ ...s, status: 'error' })))

    const refresh = () =>
      api<TimelinePage>(pagePath(country))
        .then((d) => {
          if (!alive) return
          const fresh = d.items.filter((h) => !known.current.has(h.id))
          if (!fresh.length) return
          fresh.forEach((h) => known.current.add(h.id))
          setState((s) => ({ ...s, waiting: [...fresh, ...s.waiting] }))
        })
        .catch(() => {})
    const off = siteSocket.subscribe((m) => (m.t === 'headlines' || m.t === 'resync') && refresh())
    // The socket can be blocked by a network; ask now and then as well.
    const t = window.setInterval(refresh, 180000)
    return () => {
      alive = false
      off()
      window.clearInterval(t)
    }
  }, [country])

  const loadMore = useCallback(() => {
    if (busy.current || !cursor.current) return
    busy.current = true
    setState((s) => ({ ...s, loadingMore: true }))
    api<TimelinePage>(pagePath(country, cursor.current))
      .then((d) => {
        cursor.current = d.nextCursor
        const items = d.items.filter((h) => !known.current.has(h.id))
        items.forEach((h) => known.current.add(h.id))
        setState((s) => ({ ...s, pages: items.length ? [...s.pages, items] : s.pages, more: !!d.nextCursor, loadingMore: false }))
      })
      .catch(() => setState((s) => ({ ...s, loadingMore: false })))
      .finally(() => (busy.current = false))
  }, [country])

  /** Put the waiting headlines at the top, as a page of their own. */
  const showWaiting = useCallback(() => setState((s) => (s.waiting.length ? { ...s, pages: [s.waiting, ...s.pages], waiting: [] } : s)), [])

  const visible = (list: TimelineHeadline[]) => (hidden.length ? list.filter((h) => !h.source.name || !hidden.includes(h.source.name)) : list)
  return { ...state, pages: state.pages.map(visible), waiting: visible(state.waiting), loadMore, showWaiting }
}

/* ---------- Polls ---------- */

const withDevice = { headers: { 'X-Device-Id': deviceId() } }

/** The polls open now for this edition (GET /api/v1/polls/current), kept current as votes come in. */
export function usePolls(country: string): [Poll[], (p: Poll) => void] {
  const [polls, setPolls] = useState<Poll[]>([])
  useEffect(() => {
    if (!apiOnline) return
    let alive = true
    const load = () =>
      api<PollsAnswer>(`/polls/current?country=${encodeURIComponent(country)}`, withDevice)
        .then((d) => alive && setPolls(d.polls ?? []))
        .catch(() => {})
    load()
    const off = siteSocket.subscribe((m) => {
      if (m.t !== 'poll') return
      const id = Number((m as { id?: unknown }).id ?? m.d?.id)
      // Fetch just the poll that changed; a new poll (unknown id) reloads the list.
      if (!id) return void load()
      api<Poll>(`/polls/${id}`, withDevice)
        .then((p) => alive && setPolls((list) => (list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : (load(), list))))
        .catch(() => {})
    })
    return () => {
      alive = false
      off()
    }
  }, [country])
  const replace = (p: Poll) => setPolls((list) => list.map((x) => (x.id === p.id ? p : x)))
  return [polls, replace]
}

export const votePoll = (id: number, option: number) => api<Poll>(`/polls/${id}/vote`, { body: { option, device: deviceId() } })
