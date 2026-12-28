import { useCallback, useEffect, useRef, useState } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { deviceId, useHiddenOutlets } from '@/lib/store'
import type { FoldedReport, MostReported, Poll, PollsAnswer, TimelineHeadline, TimelinePage } from './timelineApi'

export type { FoldedReport, Poll, TimelineHeadline } from './timelineApi'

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

/**
 * A desk's feed past the list its page opened with: the same desk, further back, a page at a time
 * (GET /api/v1/timeline?cat=…). `after` is the list already on the page: nothing in it is shown
 * twice. Asks nothing until `load` is first called. `failed`: the last page did not arrive, so the
 * feed stops asking by itself until the reader asks again.
 */
export function useDeskMore(desk: string | null, country: string, after: { id: string }[]) {
  const [state, setState] = useState<{ items: TimelineHeadline[]; more: boolean; loading: boolean; failed: boolean }>({ items: [], more: !!desk && apiOnline, loading: false, failed: false })
  const cursor = useRef<string | null>(null)
  const started = useRef(false)
  const busy = useRef(false)
  const known = useRef(new Set<string>())
  const run = useRef(0)
  const afterRef = useRef(after)
  afterRef.current = after

  // Another desk or edition: the feed starts again, and an answer still on its way is dropped.
  useEffect(() => {
    run.current++
    cursor.current = null
    started.current = false
    busy.current = false
    known.current = new Set()
    setState({ items: [], more: !!desk && apiOnline, loading: false, failed: false })
  }, [desk, country])

  const load = useCallback(() => {
    if (!desk || !apiOnline || busy.current || (started.current && !cursor.current)) return
    const mine = run.current
    busy.current = true
    for (const h of afterRef.current) known.current.add(h.id)
    setState((s) => ({ ...s, loading: true, failed: false }))
    const p = new URLSearchParams({ country, cat: desk, limit: String(PAGE) })
    if (cursor.current) p.set('before', cursor.current)
    api<TimelinePage>(`/timeline?${p}`)
      .then((d) => {
        if (mine !== run.current) return
        started.current = true
        cursor.current = d.configured ? d.nextCursor : null
        // Only this desk's own headlines (Africa's feed also carries the African editions').
        const items = (d.items ?? []).filter((h) => !known.current.has(h.id) && (desk === 'africa' || h.desks.includes(desk)))
        items.forEach((h) => known.current.add(h.id))
        setState((s) => ({ items: items.length ? [...s.items, ...items] : s.items, more: !!cursor.current, loading: false, failed: false }))
      })
      .catch(() => mine === run.current && setState((s) => ({ ...s, loading: false, failed: true })))
      .finally(() => mine === run.current && (busy.current = false))
  }, [desk, country])

  return { ...state, load }
}

/* ---------- One card per event ---------- */

/** The other reports folded under a card, as the card shows them. `more`: outlets counted but not listed. */
export type Folded = { also: FoldedReport[]; outlets: number; more: number }

const outletOf = (r: { source: { name: string | null; url: string | null } }) => (r.source.name ?? r.source.url ?? '').trim().toLowerCase()

/**
 * What a card says about the other outlets reporting its event: the folded reports the API sent
 * with it (`also`, `outlets`), without the outlets the reader has hidden. Undefined when there are
 * none, and against an API that does not send them: the card is then a plain card.
 */
export function foldedOf(h: Pick<TimelineHeadline, 'source' | 'also' | 'outlets'>, hidden: string[] = []): Folded | undefined {
  if (!Array.isArray(h.also) || !h.also.length) return undefined
  const also = hidden.length ? h.also.filter((r) => !r.source.name || !hidden.includes(r.source.name)) : h.also
  if (!also.length) return undefined
  const own = outletOf(h)
  const names = (list: FoldedReport[]) => new Set(list.map(outletOf).filter((n) => n !== own))
  const listed = names(also).size
  // The API's count covers outlets it did not list; the reader's hidden ones come off it.
  const outlets = Math.max(listed + 1, (typeof h.outlets === 'number' ? h.outlets : names(h.also).size + 1) - (names(h.also).size - listed))
  return { also, outlets, more: Math.max(0, outlets - 1 - listed) }
}

/**
 * Most reported now (GET /api/v1/timeline/most-reported): the events the most separate outlets
 * carry in the last hours, for this edition. Null until it answers, and for good when it does not
 * (an API that does not know the endpoint answers 404): the block is then not on the page.
 */
export function useMostReported(country: string): MostReported | null {
  const [state, setState] = useState<{ country: string; data: MostReported } | null>(null)
  useEffect(() => {
    if (!apiOnline) return
    let alive = true
    let gone = false
    const load = () =>
      !gone &&
      api<MostReported>(`/timeline/most-reported?country=${encodeURIComponent(country)}`)
        .then((d) => alive && setState(d?.configured && Array.isArray(d.events) ? { country, data: d } : null))
        .catch((e: { status?: number }) => {
          if (e?.status === 404) gone = true
          if (alive) setState(null)
        })
    load()
    // The count moves as outlets file: asked again every few minutes while the page is open.
    const t = window.setInterval(() => document.visibilityState === 'visible' && load(), 300000)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [country])
  return state?.country === country ? state.data : null
}
