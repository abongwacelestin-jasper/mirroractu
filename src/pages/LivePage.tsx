import React, { useEffect, useState } from 'react'

import { AdSlot } from '@/components/ads/AdSlot'
import { TrendsRail } from '@/components/feed/WebTrends'
import { StickyRail } from '@/components/layout/StickyRail'
import { LiveHeader, RatesPanel, SourceState, SportNow, WeatherNow, useSportLive } from '@/components/live/LiveBoard'
import { LiveStream, NewsroomWire, WIRE_FRESH_MS, useLiveStream } from '@/components/live/LiveStream'
import { Container, TextLink } from '@/components/ui'
import { useEdition } from '@/lib/edition'
import { useMoney } from '@/lib/money'
import { useLiveStatus, useWire } from '@/live/feed'
import { useSport } from '@/live/sport'
import { useWeather } from '@/live/weather'
import { useWebTrends } from '@/live/webTrends'

const newest = (list: (string | null | undefined)[]) => list.filter((x): x is string => !!x).sort().at(-1) ?? null

/**
 * The live page: everything happening now, on one screen. Headlines from every desk stream down
 * the main column, newest first; the newsroom wire leads it only while it is fresh. Beside it the
 * edition city's weather, exchange rates and what is trending; sport below the stream (above it
 * while a match is in play). The header names every source and how old its figures are.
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
  const sportLive = useSportLive()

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

  return (
    <>
      <LiveHeader sources={sources} arrived={arrived} />
      <section className="bg-paper pb-12 pt-5 lg:pb-16 lg:pt-6">
        <Container className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8">
            {sportLive && <SportNow className="mb-8" />}
            <div className="-mx-[18px] border-y border-rule bg-white px-[18px] pb-4 pt-4 sm:mx-0 sm:rounded-[var(--radius-media)] sm:border-x sm:px-6">
              <NewsroomWire />
              <LiveStream stream={stream} />
            </div>
            {!sportLive && <SportNow className="mt-8" />}
          </div>
          <aside aria-label="Live figures" className="min-w-0 lg:col-span-4">
            <StickyRail className="flex flex-col gap-4">
              <WeatherNow />
              <RatesPanel />
              <TrendsRail className="rounded-[var(--radius-media)] border border-rule bg-white px-4 py-3.5" />
              <AdSlot format="mpu" slot={2} placement="the live page, beside the stream" />
              <p className="text-[12.5px] text-muted">
                <TextLink to="/how-we-work#live-data">How freshness labels work</TextLink>
              </p>
            </StickyRail>
          </aside>
        </Container>
        <Container>
          <AdSlot format="leaderboard" slot={1} placement="the foot of the live page" className="mt-10" />
        </Container>
      </section>
    </>
  )
}
