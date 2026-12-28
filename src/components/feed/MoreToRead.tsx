import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { FootLinks } from '@/components/layout/FootLinks'

import { NotOurs } from '@/components/feed/Headlines'
import { HeadlineCard, cardClass, useMinute } from '@/components/feed/PostCard'
import { Container, LiveDot } from '@/components/ui'
import { FeedVideoItem, useVideoSlots } from '@/components/video/FeedVideos'
import { CATEGORIES } from '@/data'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { useHiddenOutlets } from '@/lib/store'
import { foldedOf } from '@/live/timeline'
import type { TimelineHeadline, TimelinePage } from '@/live/timelineApi'
import { ago } from '@/live/webTrends'

/*
 * More to read: the foot of a headline's page (/news/:id) and of a story's page (/story/:id), and
 * the part that does not end. The newest headlines across the edition and every desk, as the same
 * picture cards as the front page's "Keep reading", minus the article being read and what the
 * page's own lists already show.
 *
 * Nothing is asked for until the reader has moved down the page and is close to it, so the first
 * load of an article is no heavier. From there it loads by itself, batch after batch, as far back
 * as the timeline goes; only a batch that fails to arrive waits for a press of "Show more". With
 * nothing to show (the API is off, or has nothing) it is not there at all. The feed as it stands
 * is kept for a few minutes, so coming Back from a card lands on a page as long as it was.
 */

const PAGE = 20
/** A batch thinned by what the page already shows is topped up from the next page, up to this many asks. */
const FILL_ASKS = 3
const FILL_MIN = 9
/** How far ahead of the reader the feed is put on the page, and the next batch asked for. */
const AHEAD = '900px 0px'
/** The feed is kept for the way back up to this many batches, for this long. */
const KEEP_BATCHES = 8
const KEEP_MS = 10 * 60_000

const DESK = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))

type Kept = { key: string; batches: TimelineHeadline[][]; cursor: string | null; more: boolean; at: number }
/** The last page's feed, for the way back to it (this tab only, until the page is reloaded). */
let kept: Kept | null = null
const keptFor = (key: string) => (kept && kept.key === key && Date.now() - kept.at < KEEP_MS ? kept : null)

type Feed = { status: 'loading' | 'ready' | 'off'; batches: TimelineHeadline[][]; more: boolean; loading: boolean; /** The last batch did not arrive: the feed waits to be asked again. */ failed?: boolean }

function useFeed(key: string, country: string, exclude: string[]) {
  const [start] = useState(() => keptFor(key))
  const [feed, setFeed] = useState<Feed>(start ? { status: 'ready', batches: start.batches, more: start.more, loading: false } : { status: 'loading', batches: [], more: false, loading: true })
  const cursor = useRef<string | null>(start?.cursor ?? null)
  const known = useRef(new Set<string>(start?.batches.flat().map((h) => h.id) ?? []))
  const busy = useRef(false)
  const left = useRef(new Set(exclude))
  left.current = new Set(exclude)

  /** One batch: a page, and the next ones too while what is left after leaving out the already-shown is thin. */
  const ask = useCallback(async (): Promise<{ items: TimelineHeadline[]; off: boolean }> => {
    const items: TimelineHeadline[] = []
    for (let n = 0; n < FILL_ASKS; n++) {
      const p = new URLSearchParams({ country, limit: String(PAGE) })
      if (cursor.current) p.set('before', cursor.current)
      const d = await api<TimelinePage>(`/timeline?${p}`)
      if (!d.configured) return { items, off: true }
      cursor.current = d.nextCursor
      for (const h of d.items ?? []) {
        if (known.current.has(h.id) || left.current.has(h.id)) continue
        known.current.add(h.id)
        items.push(h)
      }
      if (items.length >= FILL_MIN || !cursor.current) break
    }
    return { items, off: false }
  }, [country])

  const load = useCallback(() => {
    if (busy.current) return
    busy.current = true
    setFeed((f) => ({ ...f, loading: true, failed: false }))
    ask()
      .then(({ items, off }) => setFeed((f) => (off && !f.batches.length ? { status: 'off', batches: [], more: false, loading: false } : { status: 'ready', batches: items.length ? [...f.batches, items] : f.batches, more: !!cursor.current, loading: false })))
      .catch(() => setFeed((f) => (f.batches.length ? { ...f, loading: false, failed: true } : { status: 'off', batches: [], more: false, loading: false })))
      .finally(() => (busy.current = false))
  }, [ask])

  useEffect(() => {
    if (!start) load()
  }, [])

  useEffect(() => {
    if (feed.status !== 'ready' || !feed.batches.length || feed.batches.length > KEEP_BATCHES) return
    kept = { key, batches: feed.batches, cursor: cursor.current, more: feed.more, at: Date.now() }
  }, [feed.batches, feed.more, feed.status, key])

  return { ...feed, load }
}

/**
 * `id`: what the page is about (the feed starts again for another one). `exclude`: the ids of the
 * headlines the page already shows, the one being read among them.
 */
export function MoreToRead({ id, exclude = [], className, width }: { id: string; exclude?: string[]; className?: string; /** The page's own column width, where it is narrower than the site's (a max-width class). */ width?: string }) {
  const [country] = useEdition()
  const key = `${id}:${country.code}`
  const [near, setNear] = useState(() => !!keptFor(key))
  const mark = useRef<HTMLDivElement>(null)

  // Put on the page only once the reader has moved and is close to the foot: an article that is
  // opened and left costs no request here.
  useEffect(() => {
    if (near) return
    const el = mark.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    let io: IntersectionObserver | null = null
    const events = ['scroll', 'wheel', 'touchmove', 'keydown'] as const
    const watch = () => {
      if (io) return
      events.forEach((e) => window.removeEventListener(e, watch))
      io = new IntersectionObserver((e) => e[0]?.isIntersecting && setNear(true), { rootMargin: AHEAD })
      io.observe(el)
    }
    if (window.scrollY > 0) watch()
    else events.forEach((e) => window.addEventListener(e, watch, { passive: true }))
    return () => {
      events.forEach((e) => window.removeEventListener(e, watch))
      io?.disconnect()
    }
  }, [near, key])

  if (!apiOnline) return null
  if (!near) return <div ref={mark} aria-hidden="true" className="h-px" />
  return <Feed key={key} feedKey={key} country={country.code} exclude={exclude} className={className} width={width} />
}

function Feed({ feedKey, country, exclude, className, width }: { feedKey: string; country: string; exclude: string[]; className?: string; width?: string }) {
  const feed = useFeed(feedKey, country, exclude)
  const [hidden] = useHiddenOutlets()
  useMinute()
  const listRef = useRef<HTMLOListElement>(null)
  const [said, setSaid] = useState('')
  const focusFrom = useRef<number | null>(null)
  // Broadcasters' videos among the headlines (none when the edition has no video).
  const videos = useVideoSlots()

  const batches = feed.batches.map((b) => (hidden.length ? b.filter((h) => !h.source.name || !hidden.includes(h.source.name)) : b))
  const total = batches.reduce((n, b) => n + b.length, 0)
  const count = feed.batches.length

  // Each batch after the first is said once, politely; after "Show more" the keyboard goes to its first card.
  const before = useRef(count)
  useEffect(() => {
    if (count > before.current && before.current > 0) {
      const added = batches[count - 1]?.length ?? 0
      setSaid(`${added} more headlines loaded. ${total} shown.`)
      if (focusFrom.current !== null) {
        listRef.current?.querySelectorAll<HTMLElement>(':scope > li[data-card]')[focusFrom.current]?.querySelector<HTMLElement>('h3 a')?.focus({ preventScroll: true })
        focusFrom.current = null
      }
    }
    before.current = count
  }, [count])

  if (feed.status === 'off' || (feed.status === 'ready' && total === 0)) return null
  const newest = batches[0]?.[0]?.publishedAt ?? null

  return (
    <section aria-labelledby="more-to-read" className={twMerge('border-t border-rule pb-10 pt-7 lg:pb-12 lg:pt-8', className)}>
      <Container className={width}>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 border-b-2 border-ink pb-3">
          <div className="min-w-0">
            <h2 id="more-to-read" className="text-[clamp(24px,2.4vw,32px)] font-bold leading-[1.05] tracking-[-0.03em]">More to read</h2>
            <p className="mt-1.5 max-w-[60ch] text-[14.5px] leading-snug text-muted">The newest headlines from every desk, newest first. It keeps going for as long as you do.</p>
          </div>
          {newest && (
            <p className="flex flex-none items-center gap-2 text-[12.5px] tabular-nums text-muted">
              <LiveDot />
              <span>{`Newest ${ago(newest)}`}</span>
              {total > 0 && <span className="border-l border-rule-strong pl-2">{`${total} shown`}</span>}
            </p>
          )}
        </div>
        <NotOurs small className="mt-2.5 max-w-[80ch]" />

        {feed.status === 'loading' ? (
          <Skeleton rows={2} />
        ) : (
          <ol ref={listRef} className={twMerge(gridClass, '[&>li:has([data-open])]:col-span-full')}>
            {batches.flat().map((h, i) => (
              <React.Fragment key={h.id}>
              <li data-card={h.id} className="min-w-0">
                <HeadlineCard
                  h={h}
                  as="h3"
                  dense
                  inPlace
                  likes={h.reactions.up}
                  comments={h.comments}
                  desk={h.desks[0] && DESK.has(h.desks[0]) ? { id: h.desks[0], name: DESK.get(h.desks[0])! } : undefined}
                  track="moretoread"
                  folded={foldedOf(h, hidden)}
                />
              </li>
              <FeedVideoItem slots={videos} after={i} dense track="moretoread-video" />
              {/* Every twenty cards, the footer's destinations on one quiet line: the feed never ends, so the footer never arrives. */}
              {i > 0 && i % 20 === 19 && <li className="col-span-full border-b border-rule py-3"><FootLinks /></li>}
              </React.Fragment>
            ))}
          </ol>
        )}
        {feed.status === 'ready' && (
          <More
            more={feed.more}
            loading={feed.loading}
            auto={!feed.failed}
            onMore={(byHand) => {
              if (byHand) focusFrom.current = total
              feed.load()
            }}
          />
        )}
        <p className="sr-only" role="status" aria-live="polite">{said}</p>
      </Container>
      <BackToTop show={count >= 2} listRef={listRef} />
    </section>
  )
}

/** One card to a row on phones, two from tablets, three where the page is widest. */
const gridClass = 'grid grid-cols-1 gap-x-7 sm:grid-cols-2 xl:grid-cols-3 xl:gap-x-8'

/** The end of what is loaded: more by itself, batch after batch (on request after one that failed); at the very end, the desks. */
function More({ more, loading, auto, onMore }: { more: boolean; loading: boolean; auto: boolean; onMore: (byHand: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !more || loading || !auto || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && onMore(false), { rootMargin: AHEAD })
    io.observe(el)
    return () => io.disconnect()
  }, [more, loading, auto, onMore])
  return (
    <div ref={ref}>
      {!more ? (
        <div className="mt-6 border-t-2 border-ink pt-4">
          <p className="text-[17px] font-bold text-ink">You have reached the oldest headline we hold.</p>
          <p className="mt-1 text-[15px] text-muted">Each desk goes further back.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => <Link key={c.id} to={`/${c.id}`} className="rounded-full bg-paper-2 px-3 py-1.5 text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-white">{c.name}</Link>)}
          </div>
        </div>
      ) : loading || auto ? (
        <Skeleton rows={1} />
      ) : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-6">
          <button type="button" onClick={() => onMore(true)} data-track="moretoread:more" className="rounded-full bg-ink px-6 py-3 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">Show more headlines</button>
          <p className="text-[13.5px] text-muted">The last ones did not load. Press to try again.</p>
        </div>
      )}
    </div>
  )
}

/** The shape of a card while it loads. Still for readers who asked for less motion (the shimmer is off for them). */
function Skeleton({ rows }: { rows: number }) {
  return (
    <div aria-hidden="true" className={gridClass}>
      {Array.from({ length: rows * 3 }, (_, i) => (
        <div key={i} className={twMerge(cardClass, 'py-4 md:py-[18px]', i % 3 === 1 && 'max-sm:hidden', i % 3 === 2 && 'max-xl:hidden')}>
          <div className="shimmer aspect-[16/9] w-full rounded-[var(--radius-media)] bg-paper" />
          <div className="mt-3 space-y-2.5">
            <div className="shimmer h-3.5 w-40 rounded bg-paper" />
            <div className="shimmer h-5 w-11/12 rounded bg-paper" />
            <div className="shimmer h-4 w-3/4 rounded bg-paper" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** A small control at the corner once the feed is two batches deep and the reader is inside it. */
function BackToTop({ show, listRef }: { show: boolean; listRef: React.RefObject<HTMLOListElement | null> }) {
  const [inFeed, setInFeed] = useState(false)
  useEffect(() => {
    if (!show) return
    let raf = 0
    const look = () => {
      raf = 0
      const r = listRef.current?.getBoundingClientRect()
      setInFeed(!!r && r.top < -window.innerHeight && r.bottom > window.innerHeight * 0.4)
    }
    const on = () => (raf ||= window.requestAnimationFrame(look))
    look()
    window.addEventListener('scroll', on, { passive: true })
    return () => {
      window.removeEventListener('scroll', on)
      window.cancelAnimationFrame(raf)
    }
  }, [show])
  if (!show || !inFeed) return null
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <button
      type="button"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' })
        document.getElementById('content')?.focus({ preventScroll: true })
      }}
      data-track="moretoread:top"
      className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] right-4 z-20 inline-flex h-11 items-center gap-1.5 rounded-full bg-ink pl-3.5 pr-4 text-[14px] font-semibold text-white shadow-[0_8px_24px_-8px_rgba(14,20,36,.55)] ring-1 ring-white/20 transition-colors duration-150 hover:bg-ink-3 lg:bottom-6 lg:right-6"
    >
      <ArrowUp className="size-4" aria-hidden="true" />
      Back to top
    </button>
  )
}
