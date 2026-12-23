import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RightRail, useWide } from '@/components/layout/Shell'

import { AdSlot } from '@/components/ads/AdSlot'
import { TrendsRail } from '@/components/feed/WebTrends'
import { StickyRail } from '@/components/layout/StickyRail'
import { LiveHeader, RatesPanel, SourceState, WeatherNow, useSportNow } from '@/components/live/LiveBoard'
import { LiveStream, NewsroomWire, WIRE_FRESH_MS, useLiveStream } from '@/components/live/LiveStream'
import { Container, TextLink } from '@/components/ui'
import { twMerge } from 'tailwind-merge'
import { useEdition } from '@/lib/edition'
import { useMoney } from '@/lib/money'
import { useLiveStatus, useWire } from '@/live/feed'
import { useSport } from '@/live/sport'
import { useWeather } from '@/live/weather'
import { useWebTrends } from '@/live/webTrends'

const newest = (list: (string | null | undefined)[]) => list.filter((x): x is string => !!x).sort().at(-1) ?? null

/** From this many headlines the stream is taller than the side column, so it gets a column of its own. */
const LONG_STREAM = 12

/** A panel on a board. `loose`: it has no place in reading order, so the board may move it to even out the columns. */
type Block = { key: string; node: React.ReactNode; loose?: boolean }

/** Rows of this many pixels: each panel spans as many as its height needs. */
const ROW = 4

/**
 * Panels of different heights in balanced columns (one on phones, two on tablets, three on wide
 * screens; fewer when there are fewer panels). Each panel spans as many thin grid rows as it is
 * tall, so the grid places every panel in the column that ends highest. Panels in reading order
 * (the stream, then sport: the freshest first, top left) keep it; loose panels follow, tallest
 * first, which leaves the columns ending nearly level. On phones everything stays in order. No
 * panel is remounted when another grows.
 */
function Board({ blocks, className }: { blocks: Block[]; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<{ spans: Record<string, number>; order: Record<string, number> }>({ spans: {}, order: {} })
  const keys = blocks.map((b) => `${b.key}${b.loose ? '~' : ''}`).join('|')
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const spans: Record<string, number> = {}
      const items = [...(el.children as HTMLCollectionOf<HTMLElement>)].map((child, i) => {
        const inner = child.firstElementChild as HTMLElement | null
        // offsetHeight: the panel's own height, whatever transform an entrance animation applies.
        const span = inner ? Math.ceil(inner.offsetHeight / ROW) : 0
        spans[child.dataset.key!] = span
        return { key: child.dataset.key!, loose: child.dataset.loose === '1', span, i }
      })
      const cols = getComputedStyle(el).gridTemplateColumns.split(' ').length
      // Of the panels' own order and tallest-loose-first, keep whichever ends the columns more level.
      const spread = (list: typeof items) => {
        const ends = Array<number>(cols).fill(0)
        for (const x of list) ends[ends.indexOf(Math.min(...ends))] += x.span
        return Math.max(...ends) - Math.min(...ends)
      }
      const tallest = [...items.filter((x) => !x.loose), ...items.filter((x) => x.loose).sort((p, q) => q.span - p.span || p.i - q.i)]
      const sorted = cols > 1 && spread(tallest) < spread(items) ? tallest : items
      const order = Object.fromEntries(sorted.map((x, n) => [x.key, n]))
      const same = (p: Record<string, number>, q: Record<string, number>) => Object.keys(p).length === Object.keys(q).length && Object.entries(p).every(([k, v]) => q[k] === v)
      setLayout((was) => (same(spans, was.spans) && same(order, was.order) ? was : { spans, order }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    for (const child of el.children) if (child.firstElementChild) ro.observe(child.firstElementChild)
    return () => ro.disconnect()
  }, [keys])
  if (!blocks.length) return null
  // In the shell's middle column (from xl) a panel gets the whole column, so no team name wraps.
  const cols = blocks.length === 1 ? '' : blocks.length === 2 ? 'md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)]' : 'md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[minmax(0,1fr)]'
  return (
    <div ref={box} className={twMerge('grid grid-cols-[minmax(0,1fr)] gap-x-4', cols, className)} style={{ gridAutoRows: `${ROW}px` }}>
      {blocks.map((b) => (
        <div key={b.key} data-key={b.key} data-loose={b.loose ? '1' : undefined} className="min-w-0" style={{ gridRowEnd: `span ${Math.max(1, layout.spans[b.key] ?? 75)}`, order: layout.order[b.key] }}>
          {/* A panel that renders nothing spans no rows and leaves no gap. */}
          <div className="flow-root pb-4 empty:pb-0">{b.node}</div>
        </div>
      ))}
    </div>
  )
}

function SportHeading({ live }: { live: boolean }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 id="live-sport" className="text-[22px] font-bold tracking-[-0.025em]">{live ? 'Sport, in play' : 'Sport now'}</h2>
      <TextLink to="/sport" className="text-[13.5px] pointer-coarse:inline-flex pointer-coarse:min-h-10 pointer-coarse:items-center">Scores and tables</TextLink>
    </div>
  )
}

/**
 * The live page: everything happening now, on one screen. Headlines from every desk stream down
 * the main column, newest first; the newsroom wire leads it only while it is fresh. Beside it the
 * edition city's weather, exchange rates, what is trending and an advert; sport below the stream
 * (above it while a match is in play), its panels flowed in balanced columns. While there are few
 * headlines or none, the stream would be shorter than the side column, so everything (stream
 * first) flows in one set of balanced columns instead. The header names every source and how old
 * its figures are.
 */
export function LivePage() {
  const stream = useLiveStream()
  const [edition] = useEdition()
  const sport = useSport()
  const weather = useWeather(edition.code)
  const money = useMoney()
  const trends = useWebTrends()
  const wire = useWire({ max: 1 })
  const wireStatus = useLiveStatus()
  const sportNow = useSportNow()
  const wide = useWide()

  // When this page last received anything: the "Updated" in the header.
  const [arrived, setArrived] = useState(() => Date.now())
  useEffect(() => setArrived(Date.now()), [stream.lists, sport.board, weather.weather, trends, wire.items, money.asOf])

  const sources: SourceState[] = []
  if (stream.configured) {
    sources.push({ name: 'Headlines', at: newest(stream.lists.map((l) => l.fetchedAt)), stale: stream.lists.every((l) => l.stale) })
  }
  const wireAt = wire.items[0]?.at
  if (wireStatus === 'offline') sources.push({ name: 'Newsroom wire', at: null })
  else if (wire.items[0]) sources.push({ name: 'Newsroom wire', at: wireAt ?? new Date().toISOString(), stale: !!wireAt && Date.now() - new Date(wireAt).getTime() > WIRE_FRESH_MS })
  if (sport.status === 'ready' && sport.board?.competitions.length) {
    const comps = sport.board.competitions
    sources.push({ name: 'Sport', at: newest(comps.map((c) => c.fetchedAt)), stale: !!sport.board.sample || comps.every((c) => c.stale) })
  }
  const w = weather.status === 'ready' ? weather.weather : null
  if (w?.now) sources.push({ name: 'Weather', at: w.fetchedAt, stale: w.stale || !!w.sample })
  sources.push({ name: 'Rates', at: money.source === 'live' ? money.asOf ?? new Date().toISOString() : null, note: 'daily' })
  const trendAt = newest(trends.flatMap((l) => l.lists.map((x) => x.fetchedAt)))
  if (trendAt) sources.push({ name: 'Trends', at: trendAt })

  // The stream gets its own column while it loads (so the page does not jump) and once it is long.
  const long = !stream.ready || stream.items.length >= LONG_STREAM
  const streamCard = (stream.ready && !stream.items.length && !wire.items[0]) ? null : (
    <div className={twMerge('border-y border-rule bg-white px-[18px] pb-4 pt-4', long ? '-mx-[18px] sm:mx-0 sm:rounded-[var(--radius-media)] sm:border-x sm:px-6' : 'rounded-[var(--radius-media)] border-x px-4')}>
      <NewsroomWire />
      <LiveStream stream={stream} />
    </div>
  )
  const figures: Block[] = [
    { key: 'weather', node: <WeatherNow /> },
    { key: 'rates', node: <RatesPanel /> },
    { key: 'trends', node: <TrendsRail className="rounded-[var(--radius-media)] border border-rule bg-white px-4 py-3.5" /> },
    { key: 'ad', node: <AdSlot format="mpu" slot={2} placement="the live page, beside the stream" /> },
  ]
    .map((b) => ({ ...b, loose: true }))
    .filter((b) => (b.key === 'weather' ? !!w?.now : b.key === 'trends' ? trends.some((l) => l.lists.some((x) => x.items.length)) : true))
  const sportBoard = sportNow.panels.length > 0 && (
    <section aria-labelledby="live-sport">
      <SportHeading live={sportNow.live} />
      <Board blocks={sportNow.panels} />
    </section>
  )

  return (
    <>
      <LiveHeader sources={sources} arrived={arrived} />
      <section className="bg-paper pb-12 pt-5 lg:pb-16 lg:pt-6">
        {long ? (
          <>
            {sportNow.live && <Container className="mb-4">{sportBoard}</Container>}
            <Container className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-8 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-8 xl:col-span-12">{streamCard}</div>
              <RightRail aria-label="Live figures" defaults className="min-w-0 lg:col-span-4" wrap={(c) => <StickyRail className="gap-4 md:columns-2 lg:columns-1 [&>*]:mb-4 [&>*]:break-inside-avoid lg:[&>*:last-child]:mb-0">{c}</StickyRail>}>
                  {figures.map((b) => <React.Fragment key={b.key}>{b.node}</React.Fragment>)}
              </RightRail>
            </Container>
            {!sportNow.live && sportBoard && <Container className="mt-8">{sportBoard}</Container>}
          </>
        ) : (
          <Container>
            {sportNow.live && sportBoard && <div className="mb-4">{sportBoard}</div>}
            {/* In the shell the figures move to the right rail, as they do beside a long stream. */}
            {/* In the shell the stream takes the whole column, sport follows it. */}
            {wide && streamCard && <div className="mb-4">{streamCard}</div>}
            <Board blocks={[...(streamCard && !wide ? [{ key: 'stream', node: streamCard }] : []), ...(sportNow.live ? [] : sportNow.panels), ...(wide ? [] : figures)]} />
            {wide && <RightRail aria-label="Live figures" defaults>{figures.map((b) => <React.Fragment key={b.key}>{b.node}</React.Fragment>)}</RightRail>}
          </Container>
        )}
        <Container>
          <p className="mt-2 text-[12.5px] text-muted">
            <TextLink to="/how-we-work#live-data" className="pointer-coarse:inline-flex pointer-coarse:min-h-10 pointer-coarse:items-center">How freshness labels work</TextLink>
          </p>
          <AdSlot format="leaderboard" slot={1} placement="the foot of the live page" className="mt-8" />
        </Container>
      </section>
    </>
  )
}
