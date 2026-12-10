import React from 'react'

import { WebTrends } from '@/components/feed/WebTrends'
import { AdSlot } from '@/components/ads/AdSlot'
import { LiveBadge, LiveWire } from '@/components/live/LiveFeed'
import { Headlines } from '@/components/feed/Headlines'
import { useWire } from '@/live/feed'
import { LiveHub } from '@/components/live/LiveHub'
import { StoryVideo } from '@/components/story/StoryImage'
import { Container, PageHeader, TextLink } from '@/components/ui'
import { getStory, storyPath } from '@/data'
import { DEMO } from '@/lib/demo'

export function LivePage() {
  const wire = useWire({ max: 10 })
  const wireEmpty = wire.status !== 'connecting' && wire.items.length === 0
  return (
    <>
      <PageHeader title="Live data" intro="Every figure names its provider and says how old it is. Old data is flagged, never hidden." />
      <section className="bg-paper py-[52px] lg:py-[72px]">
        <Container>
          <div className="mb-10 grid gap-8 lg:grid-cols-12 lg:gap-x-8">
            <div className="rounded-[var(--radius-media)] bg-white px-6 py-6 sm:px-7 lg:col-span-8">
              <LiveWire max={10} />
              {/* Nothing on our wire yet: the newest headlines from other outlets instead, labelled. */}
              {wireEmpty && <Headlines compact title="The latest, from other outlets" />}
            </div>
            <div className="flex flex-col gap-6 lg:col-span-4">
              <div className="rounded-[var(--radius-media)] bg-ink p-7 text-white">
                <LiveBadge dark note={false} />
                <p className="mt-3 font-serif text-[26px] leading-[1.15]">Updates arrive here as desks file them.</p>
                <p className="mt-3 text-[14.5px] text-mirror-light">
                  {DEMO
                    ? 'Sample data: in development the wire and figures are simulated so the live states can be seen. None of it is real.'
                    : 'Editors file each update in the newsroom and it reaches every open page at once. A feed that is not connected says so instead of showing figures.'}
                </p>
              </div>
              <AdSlot format="mpu" slot={2} placement="the live data page, beside the wire" />
            </div>
          </div>
          <LiveHub />
          {/* Sample edition only: this block quotes a figure from the sample COP31 story. */}
          {DEMO && getStory('s-cop31') && <div className="mt-10 grid items-center gap-8 bg-ink p-7 text-white lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 className="font-serif text-[34px] font-normal leading-[1.05]">The long view</h2>
              <p className="mt-3 text-mirror-light">October 2026 was 1.75°C above the pre-industrial estimate. NASA’s map shows how the world got here, year by year since 1880.</p>
              <p className="mt-4"><TextLink to={storyPath('s-cop31')} className="text-white">Read the COP31 story</TextLink></p>
            </div>
            <StoryVideo storyId="s-cop31" dark className="lg:col-span-8" />
          </div>}
          <p className="mt-6"><TextLink to="/how-we-work#live-data">How freshness labels work</TextLink></p>
          <AdSlot format="leaderboard" slot={1} placement="the foot of the live data page" className="mt-12" />
        </Container>
      </section>
      {/* Live from outside sources: searches, news and Wikipedia, for the reader's country. */}
      <WebTrends level="country" />
    </>
  )
}
