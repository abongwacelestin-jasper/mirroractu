import React from 'react'
import { ArrowUpRight, Globe2, Newspaper, Search } from 'lucide-react'

import { Container, LiveDot } from '@/components/ui'
import { OtherMark } from '@/components/feed/Headlines'
import { WebLevel, WebList, ago, useWebTrends } from '@/live/webTrends'

const ICON = { google: Search, gdelt: Newspaper, wikimedia: Globe2 } as const

/**
 * "Trending on the web": what people are searching for, what the most outlets are reporting and
 * what is being read on Wikipedia, for the level the reader has picked on the Trends page.
 * These lists come from outside sources and are not MirrorActu reporting, and the section says
 * so: every list names its source, every link leaves the site, and nothing here is verified.
 */
export function WebTrends({ level }: { level: 'country' | 'region' | 'global' }) {
  const levels = useWebTrends()
  const current: WebLevel | undefined = levels.find((l) => l.level === level) ?? levels.at(-1)
  if (!current || current.lists.length === 0) return null
  const where = current.level === 'global' ? 'around the world' : current.level === 'region' ? `across ${current.name}` : `in ${current.name}`

  return (
    <section aria-labelledby="web-trends" className="border-y border-rule bg-paper">
      <Container className="py-8 lg:py-10">
        <div data-reveal="left" className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id="web-trends" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Trending on the web {where}</h2>
            <p className="mt-1.5 text-[14px] text-muted">What people search for, what the most outlets report and what is read on Wikipedia.</p>
          </div>
          <p className="flex max-w-[46ch] items-start gap-2.5 text-[13px] text-muted">
            <OtherMark className="mt-[3px]" />
            <span><b className="font-semibold text-ink">Not MirrorActu reporting.</b> These lists are produced by the sources named on each. We have not checked them, and every link opens another site.</span>
          </p>
        </div>
        <div className={`mt-5 grid gap-x-8 gap-y-8 ${current.lists.length >= 3 ? 'lg:grid-cols-3' : current.lists.length === 2 ? 'lg:grid-cols-2' : ''}`}>
          {current.lists.map((list) => <List key={list.source} list={list} />)}
        </div>
      </Container>
    </section>
  )
}

function List({ list }: { list: WebList }) {
  const Icon = ICON[list.source]
  return (
    <div data-reveal className="min-w-0">
      <div className="flex items-center gap-2.5 border-t border-ink pt-3.5">
        <span className="flex size-8 flex-none items-center justify-center rounded-full bg-ink text-white"><Icon className="size-4" /></span>
        <div className="min-w-0 leading-tight">
          <h3 className="text-[18px]">{list.label}</h3>
          <p className="truncate text-[12.5px] text-muted">{list.about}</p>
        </div>
      </div>
      <ol className="mt-3">
        {list.items.slice(0, 8).map((item, i) => (
          <li key={item.url + i} className="grid grid-cols-[26px_minmax(0,1fr)] gap-x-2 border-b border-rule py-2 motion-safe:transition-colors motion-safe:duration-150 hover:bg-white/60">
            <span className="text-[13px] font-bold leading-6 text-signal-deep tabular-nums" aria-hidden="true">{i + 1}</span>
            <div className="min-w-0">
              <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${list.source}`} className="group inline text-[15.5px] font-semibold leading-snug decoration-signal decoration-2 underline-offset-4 hover:underline" translate="no">
                {item.title}
                <ArrowUpRight className="ml-0.5 inline size-3.5 -translate-y-px text-muted transition-colors group-hover:text-ink" aria-label="(opens another site)" />
              </a>
              <p className="text-[12.5px] text-muted tabular-nums">{item.note}</p>
              {item.headline && (
                <p className="mt-0.5 truncate text-[12.5px] text-muted">
                  <a href={item.headline.url} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-rule underline-offset-2 hover:text-ink hover:decoration-signal" translate="no">{item.headline.title}</a>
                  {item.headline.publisher && <span translate="no"> · {item.headline.publisher}</span>}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-2.5 text-[12px] text-muted">
        Source: <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]" translate="no">{list.credit.name}</a>
        {list.fetchedAt && <>, updated {ago(list.fetchedAt)}</>}
      </p>
    </div>
  )
}

/**
 * A short list of what is being searched for, for a side column: Google Trends for the reader's
 * country (or region), each linking out. Nothing when there is no list.
 */
export function TrendingList({ max = 6 }: { max?: number }) {
  const levels = useWebTrends()
  const level = levels.find((l) => l.lists.some((x) => x.source === 'google' && x.items.length))
  const list = level?.lists.find((x) => x.source === 'google')
  if (!level || !list) return null
  return (
    <section aria-labelledby="side-trending" data-reveal className="mb-10">
      <span aria-hidden="true" className="mb-2.5 block h-[3px] w-8 bg-ink" />
      <h2 id="side-trending" className="flex items-center gap-2 text-[17px] tracking-[-0.01em]"><LiveDot /> Searched now {level.level === 'global' ? 'worldwide' : level.level === 'region' ? `across ${level.name}` : `in ${level.name}`}</h2>
      <ol className="mt-2">
        {list.items.slice(0, max).map((item, i) => (
          <li key={item.url + i} className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-2 border-b border-rule py-2.5 last:border-b-0">
            <span aria-hidden="true" className="text-[13px] font-bold leading-6 text-signal-deep tabular-nums">{i + 1}</span>
            <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:google" className="group min-w-0 text-[15.5px] font-semibold leading-snug first-letter:uppercase" translate="no">
              <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{item.title}</span>
              <span className="block truncate text-[12.5px] font-normal text-muted">{item.note}</span>
            </a>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[12px] text-muted">
        Source: <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]" translate="no">{list.credit.name}</a>
        {list.fetchedAt && <>, updated {ago(list.fetchedAt)}</>}. Not MirrorActu reporting.
      </p>
    </section>
  )
}

/**
 * Trends for a side column, compact: one list at a time (Google searches, Wikipedia reading, the
 * stories most outlets carry), switched by tabs, for the reader's country or else its region.
 * Each list names its source and age; none of it is MirrorActu reporting.
 */
export function TrendsRail({ max = 8, className }: { max?: number; className?: string }) {
  const levels = useWebTrends()
  const level = levels.find((l) => l.lists.some((x) => x.items.length))
  const lists = (level?.lists ?? []).filter((x) => x.items.length)
  const [pick, setPick] = React.useState<WebList['source'] | null>(null)
  if (!level || !lists.length) return null
  const list = lists.find((x) => x.source === pick) ?? lists[0]
  const where = level.level === 'global' ? 'worldwide' : level.level === 'region' ? `across ${level.name}` : `in ${level.name}`
  const TAB = { google: 'Searches', wikimedia: 'Wikipedia', gdelt: 'Most reported' } as const
  return (
    <section aria-labelledby="rail-trends" className={className}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="rail-trends" className="text-[15px] font-bold tracking-[-0.01em]">Trending {where}</h2>
        <OtherMark />
      </div>
      {lists.length > 1 && (
        <div role="tablist" aria-label="Trend source" className="mt-2 grid grid-flow-col gap-0.5 rounded-full bg-paper p-0.5">
          {lists.map((x) => {
            const Icon = ICON[x.source]
            const on = x === list
            return (
              <button key={x.source} type="button" role="tab" aria-selected={on} onClick={() => setPick(x.source)} className={`flex items-center justify-center gap-1.5 rounded-full px-2 py-1 text-[12.5px] font-semibold transition-colors ${on ? 'bg-white text-ink shadow-[0_0_0_1px_var(--color-rule)]' : 'text-muted hover:text-ink'}`}>
                <Icon className="size-3.5" aria-hidden="true" />
                {TAB[x.source]}
              </button>
            )
          })}
        </div>
      )}
      <ol role="tabpanel" className="mt-1.5">
        {list.items.slice(0, max).map((item, i) => (
          <li key={item.url + i} className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-2 border-b border-rule py-[7px] last:border-b-0">
            <span aria-hidden="true" className="text-[12px] font-bold leading-5 text-signal-deep tabular-nums">{i + 1}</span>
            <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${list.source}`} className="group min-w-0 text-[14px] font-semibold leading-snug first-letter:uppercase" translate="no">
              <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{item.title}</span>
              <ArrowUpRight className="ml-0.5 inline size-3 -translate-y-px text-muted" aria-label="(opens another site)" />
              <span className="block truncate text-[12px] font-normal text-muted">{item.headline?.title ?? item.note}</span>
            </a>
          </li>
        ))}
      </ol>
      <p className="mt-1.5 text-[11.5px] text-muted">
        Source: <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal underline-offset-[3px]" translate="no">{list.credit.name}</a>
        {list.fetchedAt && <>, updated {ago(list.fetchedAt)}</>}. Not MirrorActu reporting.
      </p>
    </section>
  )
}
