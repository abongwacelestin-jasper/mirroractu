import React from 'react'
import { ArrowUpRight } from 'lucide-react'

import { Container } from '@/components/ui'
import { ago } from '@/live/webTrends'
import { Headline, HeadlineList, useHeadlines } from '@/live/headlines'

/**
 * "Headlines from around the web": what other outlets are reporting, from GNews, for the reader's
 * edition (the front page) or a desk (section pages). These are not MirrorActu reporting and the
 * panel says so: every headline names its outlet, every link opens the original on another site,
 * and nothing here has been checked by us. Only headlines, outlets and times are shown; never the
 * articles' text or pictures. Hidden entirely when the API has no list for the page.
 *
 *   <Headlines />                 the front page: a full-width band
 *   <Headlines desk="business" compact />   a section page's side column
 *   <Headlines desk="business" lead />      the main column of a desk with no stories of ours yet
 */
export function Headlines({ desk, compact = false, lead = false }: { desk?: string; compact?: boolean; lead?: boolean }) {
  const list = useHeadlines(desk)
  if (!list || !list.configured || list.items.length === 0) return null

  if (lead) {
    return (
      <section aria-labelledby={`headlines-lead-${desk ?? 'edition'}`} data-reveal className="mt-10">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-signal">From other outlets</p>
        <h2 id={`headlines-lead-${desk ?? 'edition'}`} className="mb-3 mt-1 text-[26px] font-extrabold tracking-[-0.03em]">Headlines from around the web</h2>
        <Label />
        <div className="mt-3 sm:columns-2 sm:gap-x-8">
          <Items items={list.items.slice(0, 12)} />
        </div>
        <Credit list={list} />
      </section>
    )
  }

  if (compact) {
    return (
      <section aria-labelledby={`headlines-${desk ?? 'edition'}`} data-reveal className="mb-10">
        <h2 id={`headlines-${desk ?? 'edition'}`} className="mb-1.5 border-t-2 border-ink pt-3 text-base tracking-normal">Headlines from around the web</h2>
        <Label />
        <Items items={list.items.slice(0, 6)} />
        <Credit list={list} />
      </section>
    )
  }

  return (
    <section aria-labelledby="headlines-web" className="border-t border-rule">
      <Container className="py-10 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-signal">From other outlets{list.name ? ` · ${list.name}` : ''}</p>
            <h2 id="headlines-web" className="mt-1 text-[30px] font-extrabold tracking-[-0.035em]">Headlines from around the web</h2>
          </div>
          <div className="max-w-[46ch]"><Label /></div>
        </div>
        <div className="mt-6 sm:columns-2 sm:gap-x-8">
          <Items items={list.items.slice(0, 10)} />
        </div>
        <Credit list={list} />
      </Container>
    </section>
  )
}

function Label() {
  return (
    <p className="border-l-2 border-signal pl-4 text-[13.5px] text-muted">
      <b className="text-ink">Not MirrorActu reporting.</b> Headlines from other outlets, as they published them. We have not checked them, and every link opens the original on another site.
    </p>
  )
}

function Items({ items }: { items: Headline[] }) {
  return (
    <ul className="mt-2">
      {items.map((h) => (
        <li key={h.url} className="break-inside-avoid border-b border-rule py-2.5">
          <a href={h.url} target="_blank" rel="noopener noreferrer nofollow" data-track="headline:gnews" className="group inline text-[15.5px] font-semibold leading-snug decoration-signal decoration-2 underline-offset-4 hover:underline" translate="no" lang={h.lang ?? undefined}>
            {h.title}
            <ArrowUpRight className="ml-0.5 inline size-3.5 -translate-y-px text-muted transition-colors group-hover:text-ink" aria-label="(opens another site)" />
          </a>
          <p className="text-[12.5px] text-muted">
            {h.source.name && <span translate="no">{h.source.name}</span>}
            {h.source.name && h.publishedAt && ' · '}
            {h.publishedAt && <time dateTime={h.publishedAt}>{ago(h.publishedAt)}</time>}
          </p>
        </li>
      ))}
    </ul>
  )
}

function Credit({ list }: { list: HeadlineList }) {
  return (
    <p className="mt-2.5 text-[12px] text-muted">
      Headlines via <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]" translate="no">{list.credit.name}</a>
      {list.fetchedAt && <> · updated {ago(list.fetchedAt)}</>}
      {list.stale && <> · <b className="text-ink">may be out of date</b></>}
    </p>
  )
}
