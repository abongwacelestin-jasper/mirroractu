import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { NotOurs } from '@/components/feed/Headlines'
import { HeadlineCard, cardClass, useMinute } from '@/components/feed/PostCard'
import { TrendsRail } from '@/components/feed/WebTrends'
import { BriefEntry } from '@/components/home/BriefEntry'
import { FootLinks } from '@/components/layout/FootLinks'
import { FeedSaved, saveFeed, useSaved } from '@/components/home/restore'
import { isShown } from '@/components/home/shown'
import { MostLiked } from '@/components/news/NewsSections'
import { Container, LiveDot } from '@/components/ui'
import { StickyRail } from '@/components/ui/StickyRail'
import { FeedVideoItem, useVideoSlots } from '@/components/video/FeedVideos'
import { CATEGORIES } from '@/data'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { useHiddenOutlets } from '@/lib/store'
import { foldedOf } from '@/live/timeline'
import { STRIP_MOST } from '@/live/video'
import type { TimelineHeadline, TimelinePage } from '@/live/timelineApi'
import { ago } from '@/live/webTrends'

/*
 * Keep reading: the front page's last section, and the one that does not end. The newest
 * headlines across the edition and every desk, as the same picture cards as "Every desk", minus
 * what the page has already shown higher up.
 *
 * It keeps loading by itself as the reader nears the end, batch after batch, as far back as the
 * timeline goes (the oldest headline kept): news does not finish, so neither does the feed. Only a batch that
 * fails to arrive waits for a press of "Show more", which also moves the keyboard to the first
 * new card. New cards are announced to screen readers and "Back to top" appears from the second
 * batch. The feed as it stands is kept for the way back from a story (restore.tsx), so Back lands
 * on the card the reader left.
 *
 * The cards sit two to a row wherever the feed's own column is wide enough for two (TWO_UP, a
 * container query: about 350px a card, which is what a card's row of actions needs), so a screen
 * holds twice the headlines. The page's layout gives the feed that width at tablets and from
 * 1024px up: the lists beside it come in from 1280px, the words about it move beside it at 1440px.
 */

const PAGE = 20
/** A batch thinned by what the page already showed is topped up from the next page, up to this many asks. */
const FILL_ASKS = 3
const FILL_MIN = 8
/** The feed is kept for the way back up to this many batches; a longer one comes back with these and loads on from there. */
const KEEP_BATCHES = 10

/**
 * Two cards to a row once the feed's column is this wide; the first row then starts at the column's top.
 * Side by side, a card's row of actions (its last block) closes its gaps, so counts ("12 likes") still fit.
 */
const TWO_UP = '@[44rem]:grid-cols-2 @[44rem]:[&_[data-actions]]:gap-x-0'
const FEED_GRID = `grid grid-cols-1 gap-x-8 -mt-4 md:-mt-[18px] ${TWO_UP}`

const DESK = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))

type Feed = { status: 'loading' | 'ready' | 'off'; batches: TimelineHeadline[][]; more: boolean; loading: boolean; /** The last batch did not arrive: the feed waits to be asked again. */ failed?: boolean }

function useFeed(country: string) {
  const saved = useSaved()
  const kept = saved?.feed && saved.feed.country === country && saved.feed.batches.length ? saved.feed : null
  const [feed, setFeed] = useState<Feed>(kept ? { status: 'ready', batches: kept.batches, more: kept.more, loading: false } : { status: 'loading', batches: [], more: false, loading: true })
  const cursor = useRef<string | null>(kept?.cursor ?? null)
  const known = useRef(new Set<string>(kept?.batches.flat().map((h) => h.id) ?? []))
  const busy = useRef(false)
  /** The first batch is asked for again (twice, a little later each time) before the section gives up: one dropped answer should not cost the page its feed. */
  const tries = useRef(0)
  const retry = useRef(0)
  /** The edition the feed on show was loaded for (on the way back from a story: the one it was kept for). */
  const loadedFor = useRef<string | null>(kept ? country : null)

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
        if (known.current.has(h.id) || isShown(h.id)) continue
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
      .catch(() => {
        if (!known.current.size && tries.current < 2) {
          tries.current++
          retry.current = window.setTimeout(load, 5000 * tries.current)
          return
        }
        setFeed((f) => (f.batches.length ? { ...f, loading: false, failed: true } : { status: 'off', batches: [], more: false, loading: false }))
      })
      .finally(() => (busy.current = false))
  }, [ask])

  useEffect(() => {
    if (!apiOnline) return setFeed({ status: 'off', batches: [], more: false, loading: false })
    // Back from a story: the feed is as it was left. Another edition: it starts again.
    if (loadedFor.current === country) return
    loadedFor.current = country
    cursor.current = null
    known.current = new Set()
    tries.current = 0
    setFeed({ status: 'loading', batches: [], more: false, loading: true })
    busy.current = false
    load()
    return () => window.clearTimeout(retry.current)
  }, [country])

  useEffect(() => {
    if (feed.status !== 'ready' || !feed.batches.length || feed.batches.length > KEEP_BATCHES) return
    const keep: FeedSaved = { country, batches: feed.batches, cursor: cursor.current, more: feed.more }
    saveFeed(keep)
  }, [feed.batches, feed.more, feed.status, country])

  return { ...feed, load }
}

export function KeepReading() {
  const [country] = useEdition()
  const feed = useFeed(country.code)
  const [hidden] = useHiddenOutlets()
  useMinute()
  const listRef = useRef<HTMLOListElement>(null)
  const [said, setSaid] = useState('')
  const focusFrom = useRef<number | null>(null)
  // Broadcasters' videos among the headlines (none when the edition has no video): the ones after those the Watch row shows higher on this page.
  const videos = useVideoSlots({ skip: STRIP_MOST })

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
  const auto = !feed.failed
  const newest = batches[0]?.[0]?.publishedAt ?? null

  return (
    <section aria-labelledby="keep-reading" className="border-t border-rule py-7 lg:py-9">
      <Container className="grid gap-x-10 gap-y-5 xl:grid-cols-[minmax(0,1fr)_300px] min-[90rem]:grid-cols-[212px_minmax(0,1fr)_300px]">
        {/* What this is: above the feed, and beside it (staying in view) where the page is wide. */}
        <div className="min-w-0 max-xl:order-1 xl:col-span-2 min-[90rem]:sticky min-[90rem]:top-[calc(var(--safe-top)+var(--head-h,58px)+16px)] min-[90rem]:col-span-1 min-[90rem]:self-start min-[90rem]:[--stick-gap:16px]">
          <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
          <h2 id="keep-reading" className="text-[clamp(26px,2.6vw,36px)] font-bold leading-[1.05] tracking-[-0.03em] min-[90rem]:text-[28px]">Keep reading</h2>
          <p className="mt-2 max-w-[60ch] text-[14.5px] leading-snug text-muted">The newest headlines from every desk, newest first, without the ones already higher on this page.</p>
          {newest && (
            <p className="mt-3 flex items-center gap-2 text-[12.5px] text-muted">
              <LiveDot />
              <span>{`Newest ${ago(newest)}`}</span>
            </p>
          )}
          <div className="hidden min-[90rem]:block">
            {total > 0 && <p className="mt-3 border-t border-rule pt-3 text-[13px] tabular-nums text-muted">{`${total} headlines shown`}</p>}
            <NotOurs small className="mt-3" />
          </div>
        </div>

        <div className="@container min-w-0 max-xl:order-3 xl:col-start-1 xl:row-start-2 min-[90rem]:col-start-2 min-[90rem]:row-start-1">
          {feed.status === 'loading' ? (
            <Skeleton rows={2} />
          ) : (
            <ol ref={listRef} className={twMerge(FEED_GRID, '[&>li:has([data-open])]:col-span-full')}>
              {batches.flat().map((h, i) => (
                <React.Fragment key={h.id}>
                <li data-card={h.id}>
                  <HeadlineCard
                    h={h}
                    as="h3"
                    dense
                    inPlace
                    likes={h.reactions.up}
                    comments={h.comments}
                    desk={h.desks[0] && DESK.has(h.desks[0]) ? { id: h.desks[0], name: DESK.get(h.desks[0])! } : undefined}
                    track="keepreading"
                    folded={foldedOf(h, hidden)}
                  />
                </li>
                <FeedVideoItem slots={videos} after={i} dense track="keepreading-video" />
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
              auto={auto}
              onMore={(byHand) => {
                if (byHand) focusFrom.current = total
                feed.load()
              }}
            />
          )}
          <p className="sr-only" role="status" aria-live="polite">{said}</p>
          <NotOurs small className="mt-5 max-w-[70ch] min-[90rem]:hidden" />
        </div>

        {/* Beside the feed, staying in view: the Brief, what is trending, what readers liked. Below 1280px only the Brief, above the feed. */}
        <aside aria-label="Beside the feed" className="min-w-0 max-xl:order-2 xl:col-start-2 xl:row-start-2 min-[90rem]:col-start-3 min-[90rem]:row-start-1">
          <StickyRail offset={74} from={1280}>
            <div className="space-y-5">
              <BriefEntry />
              <TrendsRail max={5} className="max-xl:hidden rounded-[10px] border border-rule-strong p-4" />
              <MostLiked max={4} className="mb-0 max-xl:hidden" />
            </div>
          </StickyRail>
        </aside>
      </Container>
      <BackToTop show={count >= 2} listRef={listRef} />
    </section>
  )
}

/** The end of what is loaded: more by itself, batch after batch (on request after one that failed); at the very end, the desks. */
function More({ more, loading, auto, onMore }: { more: boolean; loading: boolean; auto: boolean; onMore: (byHand: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !more || loading || !auto || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && onMore(false), { rootMargin: '900px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, loading, auto, onMore])
  return (
    <div ref={ref} className="@container pt-6">
      {!more ? (
        <div className="border-t-2 border-ink pt-4">
          <p className="text-[17px] font-bold text-ink">You have reached the oldest headline we hold.</p>
          <p className="mt-1 text-[15px] text-muted">Each desk goes further back.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => <Link key={c.id} to={`/${c.id}`} className="rounded-full bg-paper-2 px-3 py-1.5 text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-white">{c.name}</Link>)}
          </div>
        </div>
      ) : loading || auto ? (
        <Skeleton rows={1} more />
      ) : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button type="button" onClick={() => onMore(true)} data-track="keepreading:more" className="rounded-full bg-ink px-6 py-3 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">Show more headlines</button>
          <p className="text-[13.5px] text-muted">The last ones did not load. Press to try again.</p>
        </div>
      )}
    </div>
  )
}

/** The shape of a card while it loads. Still for readers who asked for less motion (the shimmer is off for them). */
function Skeleton({ rows, more = false }: { rows: number; /** Under cards already on show, not at the top of the column. */ more?: boolean }) {
  return (
    <div aria-hidden="true" className={twMerge(FEED_GRID, more && 'mt-0 md:mt-0')}>
      {Array.from({ length: rows * 2 }, (_, i) => (
        <div key={i} className={twMerge(cardClass, 'py-4 md:py-[18px]', i % 2 === 1 && '@max-[44rem]:hidden')}>
          <div className="shimmer aspect-[16/9] w-full rounded-[var(--radius-media)] bg-paper" />
          <div className="mt-3.5 space-y-2.5">
            <div className="shimmer h-3.5 w-40 rounded bg-paper" />
            <div className="shimmer h-6 w-11/12 rounded bg-paper" />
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
      data-track="keepreading:top"
      className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] right-4 z-20 inline-flex h-11 items-center gap-1.5 rounded-full bg-ink pl-3.5 pr-4 text-[14px] font-semibold text-white shadow-[0_8px_24px_-8px_rgba(14,20,36,.55)] ring-1 ring-white/20 transition-colors duration-150 hover:bg-ink-3 lg:bottom-6 lg:right-6"
    >
      <ArrowUp className="size-4" aria-hidden="true" />
      Back to top
    </button>
  )
}
