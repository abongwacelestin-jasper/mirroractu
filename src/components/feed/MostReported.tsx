import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, NotOurs, OutLink, OutletIcon, isNew } from '@/components/feed/Headlines'
import { ReportedBy, useMinute } from '@/components/feed/PostCard'
import { markShown } from '@/components/home/shown'
import { Container, Hl, LiveDot } from '@/components/ui'
import { useEdition } from '@/lib/edition'
import { useHiddenOutlets } from '@/lib/store'
import { newsPath } from '@/live/headlines'
import { type Folded, foldedOf, useMostReported } from '@/live/timeline'
import type { TimelineHeadline } from '@/live/timelineApi'
import { ago } from '@/live/webTrends'

/*
 * Most reported now: the events the most separate outlets carry, for the reader's edition and the
 * desks, in the last hours (GET /api/v1/timeline/most-reported). The order is the count of outlets
 * and nothing else, and the block says so: the figure leads every entry, the outlets are named
 * under it, and their reports open in place for the reader to check, since the grouping is by the
 * wording of the headlines.
 *
 * The event the most outlets carry is set large with its picture; the others are rows beside it
 * (under it on phones). Not on the page when no event reaches the minimum, when the reader has
 * hidden the outlets, or when the API does not know the endpoint.
 */

type Entry = { h: TimelineHeadline; folded: Folded }

/** The outlets carrying it, the card's own first: "Le Jour, Actu Cameroun, RFI and 4 more". */
function names(e: Entry, most: number): { shown: string[]; more: number } {
  const all = [e.h.source.name, ...e.folded.also.map((r) => r.source.name)].filter((n): n is string => !!n)
  const distinct = all.filter((n, i) => all.indexOf(n) === i)
  const shown = distinct.slice(0, most)
  return { shown, more: Math.max(0, e.folded.outlets - shown.length) }
}

export function MostReported({ className }: { className?: string }) {
  const [country] = useEdition()
  const data = useMostReported(country.code)
  const [hidden] = useHiddenOutlets()
  useMinute()

  const min = data?.minOutlets ?? 3
  const entries: Entry[] = (data?.events ?? [])
    .filter((h) => !h.source.name || !hidden.includes(h.source.name))
    .map((h) => ({ h, folded: foldedOf(h, hidden) }))
    .filter((e): e is Entry => !!e.folded && e.folded.outlets >= min)
    .sort((a, b) => b.folded.outlets - a.folded.outlets)

  // The feed at the foot of the front page leaves out what is shown here.
  const ids = entries.map((e) => e.h.id).join(',')
  useEffect(() => markShown(ids.split(',')), [ids])

  if (!data || !entries.length) return null
  const [lead, ...rest] = entries
  const hours = data.hours

  return (
    <section aria-labelledby="most-reported" className={twMerge('border-t border-rule', className)}>
      <Container className="py-6 lg:py-8">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id="most-reported" className="text-[clamp(24px,2.3vw,32px)] font-bold leading-[1.08] tracking-[-0.03em]">Most reported now</h2>
            <p className="mt-1.5 max-w-[62ch] text-[14.5px] leading-snug text-muted">
              {`Ranked by one thing: how many separate outlets have reported it in the last ${hours} hours. A count, not our view of what matters.`}
            </p>
          </div>
          <NotOurs small className="max-w-[52ch]" />
        </div>

        <div className={twMerge('mt-4 grid gap-x-10 border-t-2 border-ink', rest.length > 0 && 'lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]')}>
          <LeadEvent e={lead} images={data.images} wide={rest.length === 0} />
          {rest.length > 0 && (
            <ol start={2} className="min-w-0 max-lg:border-t max-lg:border-rule">
              {rest.map((e) => <EventRow key={e.h.id} e={e} images={data.images} />)}
            </ol>
          )}
        </div>
        <p className="mt-3 text-[12px] leading-snug text-muted">
          Headlines via <a href={data.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">{data.credit.name}</a>. Reports are grouped by the wording of their headlines, so a group can be wrong: open one to see every report in it.
        </p>
      </Container>
    </section>
  )
}

/** The figure itself: the number of outlets, set as the first thing read. */
function Count({ n, big = false, className }: { n: number; big?: boolean; className?: string }) {
  return (
    <p className={twMerge('flex flex-none flex-col leading-none text-ink', className)}>
      <span className={twMerge('font-bold tabular-nums tracking-[-0.04em]', big ? 'text-[44px] sm:text-[52px]' : 'text-[30px]')}>{n}</span>
      <span className={twMerge('font-semibold uppercase tracking-[0.08em] text-muted', big ? 'mt-1.5 text-[11.5px]' : 'mt-1 text-[10.5px]')}>outlets</span>
    </p>
  )
}

function Outlets({ e, most, className }: { e: Entry; most: number; className?: string }) {
  const { shown, more } = names(e, most)
  if (!shown.length) return null
  return (
    <p className={twMerge('text-[13px] leading-snug text-muted', className)}>
      <span translate="no" className="font-medium text-ink">{shown.join(', ')}</span>
      {more > 0 && ` and ${more} more`}
    </p>
  )
}

function Byline({ h }: { h: TimelineHeadline }) {
  const fresh = isNew(h.publishedAt)
  return (
    <p className="flex min-w-0 items-center gap-2 text-[12.5px] leading-none text-muted">
      <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
        <OutletIcon h={h} size={14} />
        <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
      </span>
      {h.publishedAt && (
        <time dateTime={h.publishedAt} className={twMerge('flex flex-none items-center gap-1.5 tabular-nums', fresh && 'font-semibold text-signal-deep')}>
          {fresh ? <LiveDot live={false} className="[&>span]:bg-signal" /> : <span aria-hidden="true" className="text-faint">·</span>}
          {ago(h.publishedAt)}
        </time>
      )}
      <span className="-my-2 flex-none"><OutLink h={h} /></span>
    </p>
  )
}

function LeadEvent({ e, images, wide }: { e: Entry; images: boolean; wide: boolean }) {
  const { h, folded } = e
  const [noPic, setNoPic] = useState(false)
  const pic = images && !!h.image && !noPic
  return (
    <article className={twMerge('min-w-0 py-4 lg:py-5', wide && pic && 'grid gap-x-8 gap-y-4 md:grid-cols-2 md:items-start')}>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group relative block" data-track="mostreported:open">
          <HeadlineImage h={h} ratio="aspect-[16/9]" eager onFail={() => setNoPic(true)} />
          <span className="absolute left-0 top-0 rounded-br-[var(--radius-media)] rounded-tl-[var(--radius-media)] bg-ink px-2.5 py-1.5 text-[13px] font-bold tabular-nums text-white">{`${folded.outlets} outlets`}</span>
        </Link>
      )}
      {/* With a picture the figure is on it; without one it stands beside the headline, as in the rows. */}
      <div className={twMerge('min-w-0', pic ? !wide && 'mt-3.5' : 'grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 sm:gap-x-5')}>
        {!pic && <Count n={folded.outlets} big className="border-r border-rule-strong pr-4 sm:pr-5" />}
        <div className="min-w-0">
          <Byline h={h} />
          <h3 className="mt-2 text-pretty text-[21px] font-bold leading-[1.18] tracking-[-0.02em] text-ink sm:text-[25px]" lang={h.lang ?? undefined}>
            <Link to={newsPath(h.id)} className="group" data-track="mostreported:open">
              <Hl>{h.title}</Hl>
              <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'}; reported by ${folded.outlets} outlets)`}</span>
            </Link>
          </h3>
          <Outlets e={e} most={5} className="mt-2" />
          <ReportedBy folded={folded} track="mostreported" className="mt-3" />
        </div>
      </div>
    </article>
  )
}

function EventRow({ e, images }: { e: Entry; images: boolean }) {
  const { h, folded } = e
  const [noPic, setNoPic] = useState(false)
  const pic = images && !!h.image && !noPic
  return (
    <li className={twMerge('grid gap-x-4 border-b border-rule py-3.5 last:border-b-0', pic ? 'grid-cols-[52px_minmax(0,1fr)_76px] sm:grid-cols-[56px_minmax(0,1fr)_104px]' : 'grid-cols-[52px_minmax(0,1fr)] sm:grid-cols-[56px_minmax(0,1fr)]')}>
      <Count n={folded.outlets} className="pt-0.5" />
      <div className="min-w-0">
        <Byline h={h} />
        <h3 className="mt-1.5 text-pretty text-[16.5px] font-semibold leading-[1.26] tracking-[-0.01em] text-ink" lang={h.lang ?? undefined}>
          <Link to={newsPath(h.id)} className="group" data-track="mostreported:open">
            <Hl>{h.title}</Hl>
            <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'}; reported by ${folded.outlets} outlets)`}</span>
          </Link>
        </h3>
        <Outlets e={e} most={3} className="mt-1.5" />
        <ReportedBy folded={folded} track="mostreported" className="mt-2" />
      </div>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block self-start">
          <HeadlineImage h={h} ratio="aspect-[4/3]" small credit={false} onFail={() => setNoPic(true)} />
        </Link>
      )}
    </li>
  )
}
