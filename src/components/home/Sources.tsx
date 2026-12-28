import React from 'react'

import { Container, TextLink } from '@/components/ui'
import { useSiteActions } from '@/lib/actions'
import { useWebTrends } from '@/live/webTrends'

/**
 * The foot of the front page while editors have published no stories of their own: where what is
 * on the page comes from, how other outlets' reporting is labelled, and how to report a problem.
 * Each sentence describes something the page does (the notices and credits on its blocks); the
 * claims about MirrorActu's own stories are kept for when there are some.
 */
export function Sources({ headlinesVia }: { /** The service the headlines are gathered through, as the headlines' own credit names it. */ headlinesVia?: string }) {
  const { openCorrection } = useSiteActions()
  const levels = useWebTrends()
  // The trend lists' sources, as each list credits itself.
  const trendSources = [...new Set(levels.flatMap((l) => l.lists.filter((x) => x.items.length).map((x) => x.credit.name)))]
  const facts: [string, React.ReactNode][] = [
    [
      'Headlines',
      <>Published by other outlets{headlinesVia ? <>, gathered through <span translate="no">{headlinesVia}</span></> : ''}. Each block is marked “Not MirrorActu reporting”. A headline opens a page here with the outlet’s own summary and picture, credited, and a link to the original. We have not checked them.</>,
    ],
    [
      'Trends',
      <>{trendSources.length ? <>Lists made by <span translate="no">{trendSources.join(' and ')}</span></> : 'Lists made by the sources named on them'}, in their order and with their figures. We do not rank or check them.</>,
    ],
    [
      'Scores and figures',
      'Scores, tables, weather and exchange rates come from the data providers named on each block. Exchange rates are daily reference rates, not for trading.',
    ],
  ]
  return (
    <section aria-labelledby="page-sources" className="bg-paper py-7 lg:py-9">
      <Container className="grid gap-7 lg:grid-cols-12 lg:gap-x-8">
        <div className="lg:col-span-5">
          <h2 id="page-sources" data-reveal="left" className="font-serif text-[clamp(28px,3vw,42px)] font-normal leading-[1.08] tracking-[-0.015em]">
            Where this page comes from.
          </h2>
          <p className="mt-3 max-w-[40ch] text-muted">This page gathers what other outlets report and what live sources measure, and says whose each is.</p>
          <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px]">
            <button type="button" onClick={() => openCorrection()} data-track="home:report" className="rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">Report a problem</button>
            <TextLink to="/how-we-work">How we work</TextLink>
          </p>
        </div>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3 lg:col-span-7 lg:grid-cols-1 xl:grid-cols-3">
          {facts.map(([t, d]) => (
            <div data-reveal key={t}>
              <dt className="border-t border-ink pt-3 text-[17px] font-semibold">{t}</dt>
              <dd className="mt-1 text-muted">{d}</dd>
            </div>
          ))}
        </dl>
      </Container>
    </section>
  )
}
