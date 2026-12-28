import React from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineCard as SmallCard, HeadlineImage, HeadlineRow, OutLink, SourceLine } from '@/components/feed/Headlines'
import { HeadlineCard, OurCard, useCounts } from '@/components/feed/PostCard'
import { Hl } from '@/components/ui'
import { CATEGORIES, Story } from '@/data'
import { BriefHeadline, DESK_CARDS } from '@/live/brief'
import { Headline, newsPath } from '@/live/headlines'

/*
 * The Brief's headlines. Other outlets' reporting throughout, set with the site's own headline
 * pieces: the outlet named on every one, its picture credited, its own words for the summary.
 */

const DESK = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))

/** Our own stories, on days editors have published enough for a brief. */
export function OurStories({ stories }: { stories: Story[] }) {
  return (
    <ol className="grid gap-x-7 sm:grid-cols-2 xl:grid-cols-3 xl:gap-x-8">
      {stories.map((s) => (
        <li key={s.id} className="min-w-0"><OurCard story={s} comments={0} as="h3" first={false} track="brief" inPlace /></li>
      ))}
    </ol>
  )
}

/**
 * The top of the news: the lead with its picture large, two more with pictures beside it, the rest
 * as rows. Three columns where the page is widest, two on a laptop, one on a phone.
 */
export function TopNews({ items }: { items: Headline[] }) {
  const [lead, ...rest] = items
  if (!lead) return null
  const cards = rest.slice(0, 2)
  const rows = rest.slice(2)
  return (
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-12">
      <article className={twMerge('min-w-0', rest.length ? 'lg:col-span-7 xl:col-span-6' : 'lg:col-span-12 lg:grid lg:grid-cols-2 lg:gap-x-8')}>
        <Link to={newsPath(lead.id)} tabIndex={-1} aria-hidden="true" className="group block">
          <HeadlineImage h={lead} ratio="aspect-[16/9]" eager />
        </Link>
        <div className="min-w-0">
          <div className="mt-3.5 flex items-start justify-between gap-3">
            <SourceLine h={lead} icon />
            <OutLink h={lead} />
          </div>
          <h3 className="mt-2 text-[clamp(25px,2.7vw,38px)] font-bold leading-[1.04] tracking-[-0.032em]" lang={lead.lang ?? undefined}>
            <Link to={newsPath(lead.id)} data-track="brief:lead" className="group block">
              <Hl>{lead.title}</Hl>
              <span className="sr-only"> (from {lead.source.name ?? 'another outlet'})</span>
            </Link>
          </h3>
          {lead.description && <p className="mt-2.5 line-clamp-3 max-w-[40em] font-serif text-[17px] leading-[1.42] text-muted sm:text-[18px]" lang={lead.lang ?? undefined}>{lead.description}</p>}
        </div>
      </article>
      {rest.length > 0 && (
        <div className="grid min-w-0 content-start gap-x-8 gap-y-5 lg:col-span-5 xl:col-span-6 xl:grid-cols-2">
          {cards.length > 0 && (
            <div className={twMerge('grid content-start gap-x-5 gap-y-6 xl:grid-cols-1', cards.length > 1 && 'grid-cols-2')}>
              {cards.map((h) => <SmallCard key={h.id} h={h} size="sm" />)}
            </div>
          )}
          {rows.length > 0 && (
            <ol className="min-w-0 border-t border-rule xl:border-t-0 [&>li:last-child]:border-b-0 xl:[&>li:first-child]:pt-0">
              {rows.map((h) => <HeadlineRow key={h.id} h={h} thumb dense />)}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Desk by desk: the newest on each desk, newest first. The first eight as picture cards that can
 * be read and discussed in place; the desks after them as rows. On a phone only the first four are
 * cards, so the page stays a brief.
 */
export function DeskByDesk({ items, images }: { items: BriefHeadline[]; images: boolean }) {
  const cards = items.slice(0, DESK_CARDS)
  const counts = useCounts(cards)
  const desk = (h: BriefHeadline) => (h.desk && DESK.has(h.desk) ? { id: h.desk, name: DESK.get(h.desk)! } : undefined)
  return (
    <>
      <ol className="grid gap-x-7 sm:grid-cols-2 xl:grid-cols-4 xl:gap-x-8 [&>li:has([data-open])]:col-span-full">
        {cards.map((h, i) => (
          <li key={h.id} className={twMerge('min-w-0', i >= 4 && 'max-sm:hidden')}>
            <HeadlineCard h={h} as="h3" dense inPlace images={images} desk={desk(h)} likes={counts.likes[h.id]} comments={counts.comments[h.id] ?? 0} track="brief" />
          </li>
        ))}
      </ol>
      {items.length > 4 && (
        <ol className={twMerge('grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3', items.length <= DESK_CARDS && 'sm:hidden')}>
          {items.slice(4).map((h, i) => <DeskRow key={h.id} h={h} desk={desk(h)?.name} className={i < DESK_CARDS - 4 ? 'sm:hidden' : undefined} />)}
        </ol>
      )}
    </>
  )
}

/** A desk's newest as a row: the desk, the headline, the outlet and its age, a small picture. */
function DeskRow({ h, desk, className }: { h: BriefHeadline; desk?: string; className?: string }) {
  return (
    <li className={twMerge('grid grid-cols-[minmax(0,1fr)_88px] gap-x-4 border-b border-rule py-3.5', className)}>
      <div className="min-w-0">
        {desk && <p className="text-[12.5px] font-semibold text-signal-deep">{desk}</p>}
        <h3 className="mt-0.5 text-pretty text-[16px] font-semibold leading-[1.26] tracking-[-0.008em]" lang={h.lang ?? undefined}>
          <Link to={newsPath(h.id)} data-track="brief:desk" className="group block">
            <Hl>{h.title}</Hl>
            <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
          </Link>
        </h3>
        <div className="mt-1 flex items-center gap-2"><SourceLine h={h} small icon /><OutLink h={h} /></div>
      </div>
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block self-start">
        <HeadlineImage h={h} ratio="aspect-[4/3]" small />
      </Link>
    </li>
  )
}

/** The Brief's shape while its headlines are on their way. Still for readers who asked for less motion. */
export function BriefSkeleton() {
  return (
    <div aria-hidden="true" className="border-t-2 border-ink pb-10 pt-4">
      <div className="shimmer mb-4 h-6 w-56 rounded bg-paper" />
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-12">
        <div className="lg:col-span-7 xl:col-span-6">
          <div className="shimmer aspect-[16/9] w-full rounded-[var(--radius-media)] bg-paper" />
          <div className="mt-4 space-y-3">
            <div className="shimmer h-3.5 w-44 rounded bg-paper" />
            <div className="shimmer h-8 w-11/12 rounded bg-paper" />
            <div className="shimmer h-8 w-2/3 rounded bg-paper" />
          </div>
        </div>
        <div className="grid content-start gap-x-8 gap-y-5 lg:col-span-5 xl:col-span-6 xl:grid-cols-2">
          {[0, 1].map((c) => (
            <div key={c} className="space-y-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_72px] gap-x-3.5 border-b border-rule pb-4">
                  <div className="space-y-2.5">
                    <div className="shimmer h-4 w-11/12 rounded bg-paper" />
                    <div className="shimmer h-4 w-2/3 rounded bg-paper" />
                    <div className="shimmer h-3 w-28 rounded bg-paper" />
                  </div>
                  <div className="shimmer aspect-square rounded-[var(--radius-media)] bg-paper" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
