import React from 'react'
import { RightRail } from '@/components/layout/Shell'
import { Link } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { StickyRail } from '@/components/layout/StickyRail'
import { TrendingList } from '@/components/feed/WebTrends'
import { MostLiked } from '@/components/news/NewsSections'
import { LiveWire } from '@/components/live/LiveFeed'
import { StoryImage } from '@/components/story/StoryImage'
import { Container, Hl, PageHeader } from '@/components/ui'
import { categoryName, getStory, storyPath, upcomingAgenda } from '@/data'
import { Chip } from '@/components/layout/SideBlock'
import { Headlines } from '@/components/feed/Headlines'
import { TvTonight } from '@/components/tv/TvTonight'

export function AgendaPage() {
  // Dates that have passed drop off by themselves.
  const agenda = upcomingAgenda()
  const [, nextLabel, nextTitle, , nextId] = agenda[0] ?? []
  const nextStory = getStory(nextId)
  // The next date as a card with its picture: at the head of the list on phones and tablets,
  // in the right-hand column from 1024px.
  const nextCard = (className: string) =>
    nextStory && (
      <Link to={storyPath(nextStory.id)} className={`group block bg-ink p-5 text-white ${className}`}>
        <p className="text-[13px] font-semibold text-signal">Next up · {nextLabel}</p>
        <h2 className="mt-2 text-[24px] leading-[1.12]"><Hl>{nextTitle}</Hl></h2>
        <StoryImage story={nextStory} caption={false} ratio="aspect-[2/1]" className="mt-4" />
        <p className="mt-3 text-[14.5px] text-mirror-light">{nextStory.st}</p>
      </Link>
    )
  return (
    <>
      <PageHeader
        title="Coming up"
        intro={agenda.length ? 'Dates worth knowing, taken from the stories we are following. Each links to the story behind it.' : 'Dates worth knowing appear here once our stories set them. Until then: what is on tonight and the latest from other outlets.'}
      />
      <Container className="grid gap-x-10 gap-y-8 pb-10 pt-5 lg:grid-cols-12 xl:pt-4">
        <div className="min-w-0 lg:col-span-8 xl:col-span-12">
        {/* No dates on our calendar: what is on tonight and the latest headlines instead of an empty list. */}
        {agenda.length === 0 && (
          <>
            <TvTonight />
            <Headlines lead title="The latest, from other outlets" />
          </>
        )}
        {agenda.length > 0 && nextCard('mb-2 lg:hidden')}
        {agenda.length > 0 && <ul>
          {agenda.map(([, label, title, cats, id], i) => (
            <li data-reveal="left" key={title} className={`border-t border-rule first:border-t-0 ${i === 0 && nextStory ? 'max-lg:hidden' : ''} ${i === 1 && nextStory ? 'max-lg:border-t-0' : ''}`}>
              <Link to={getStory(id) ? storyPath(id) : '/coming-up'} className="group grid items-baseline gap-1 py-4 sm:grid-cols-[120px_1fr_auto] sm:gap-6">
                <b className="text-[22px] font-semibold tracking-[-0.02em] transition-colors duration-150 group-hover:text-signal-deep">{label}</b>
                <strong className="text-[19px] font-semibold tracking-[-0.01em]"><Hl>{title}</Hl></strong>
                {cats[0] && <Chip>{categoryName(cats[0])}</Chip>}
              </Link>
            </li>
          ))}
        </ul>}
        {/* A short calendar leaves room: fill it with tonight's TV and the latest from other outlets. */}
        {agenda.length > 0 && agenda.length < 4 && (
          <div className="mt-8">
            <TvTonight />
            <Headlines lead title="Meanwhile, from other outlets" />
          </div>
        )}
        </div>
        <RightRail className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8" wrap={(c) => <StickyRail>{c}</StickyRail>}>
          <div className="rail-flat space-y-8">
            {nextCard('hidden lg:block')}
            <div className="border-t-2 border-ink pt-3 empty:hidden"><LiveWire max={3} /></div>
            <AdSlot format="mpu" slot={0} placement="the Coming up page, right-hand column" />
            <TrendingList max={6} />
            <MostLiked max={4} className="mb-0" />
          </div>
        </RightRail>
      </Container>
      <Container>
        <AdSlot format="leaderboard" slot={3} placement="the foot of the Coming up page" className="mb-12" />
      </Container>
    </>
  )
}
