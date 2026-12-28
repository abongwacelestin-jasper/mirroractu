import React from 'react'

import { HeadlineCard, NotOurs } from '@/components/feed/Headlines'
import { Container, LiveDot } from '@/components/ui'
import type { HeadlineList } from '@/live/headlines'
import { ago } from '@/live/webTrends'

/**
 * The newest headlines, straight under the stage: the newest with a picture large, the next four
 * beside it (two to a row on a phone, small). Other outlets' headlines, labelled as such. It shows
 * the first `count` of the edition's list and nothing else; the rest of the list follows further
 * down the page (`<Headlines skip={count} />`), so nothing is shown twice.
 */
export function Latest({ list, count = 5 }: { list: HeadlineList; count?: number }) {
  const items = list.items.slice(0, count)
  if (!list.configured || !items.length) return null
  const feature = items.find((h) => !!h.image) ?? items[0]
  const around = items.filter((h) => h !== feature)
  return (
    <section aria-labelledby="latest-headlines">
      <Container className="pb-7 pt-6 lg:pb-9 lg:pt-9">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id="latest-headlines" className="text-[clamp(24px,2.6vw,36px)] font-bold leading-[1.08] tracking-[-0.03em]">The latest headlines from around the web</h2>
            {list.fetchedAt && (
              <p className="mt-1.5 flex items-center gap-2 text-[12.5px] text-muted">
                <LiveDot live={!list.stale} />
                <span>Newest first. Updated <time dateTime={list.fetchedAt}>{ago(list.fetchedAt)}</time>{list.stale ? ', may be out of date' : ''}</span>
              </p>
            )}
          </div>
          {/* The short form on a phone, so the first picture is not pushed down by the notice. */}
          <NotOurs small className="sm:hidden" />
          <NotOurs className="max-w-[52ch] max-sm:hidden" />
        </div>
        {/* `tight` cards follow this container: small type while it is phone-wide. */}
        <div className="@container mt-4 lg:mt-5">
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-6 lg:grid-cols-4">
            <div className="col-span-2 min-w-0 lg:row-span-2"><HeadlineCard h={feature} size="feature" /></div>
            {around.map((h) => <HeadlineCard key={h.id} h={h} tight />)}
          </div>
        </div>
      </Container>
    </section>
  )
}
