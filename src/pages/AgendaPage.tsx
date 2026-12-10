import React from 'react'
import { Link } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { LiveWire } from '@/components/live/LiveFeed'
import { StoryImage } from '@/components/story/StoryImage'
import { Container, Hl, PageHeader } from '@/components/ui'
import { categoryName, getStory, storyPath, upcomingAgenda } from '@/data'
import { Chip } from '@/pages/SectionPage'
import { Headlines } from '@/components/feed/Headlines'
import { TvTonight } from '@/components/tv/TvTonight'

export function AgendaPage() {
  // Dates that have passed drop off by themselves.
  const agenda = upcomingAgenda()
  const [, nextLabel, nextTitle, , nextId] = agenda[0] ?? []
  const nextStory = getStory(nextId)
  return (
    <>
      <PageHeader title="Coming up" intro="Dates worth knowing, taken from the stories we are following. Each links to the story behind it." />
      <Container className="grid gap-x-10 gap-y-10 pb-12 pt-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
        {/* No dates on our calendar: what is on tonight and the latest headlines instead of an empty list. */}
        {agenda.length === 0 && (
          <>
            <TvTonight />
            <Headlines lead title="The latest, from other outlets" />
          </>
        )}
        {agenda.length > 0 && <ul>
          {agenda.map(([, label, title, cats, id]) => (
            <li data-reveal="left" key={title} className="border-t border-rule first:border-t-0">
              <Link to={id ? storyPath(id) : '/coming-up'} className="group grid items-baseline gap-1 py-[22px] sm:grid-cols-[130px_1fr_auto] sm:gap-6">
                <b className="text-[26px] font-semibold tracking-[-0.02em]">{label}</b>
                <strong className="text-[19px] font-semibold tracking-[-0.01em]"><Hl>{title}</Hl></strong>
                {cats[0] && <Chip>{categoryName(cats[0])}</Chip>}
              </Link>
            </li>
          ))}
        </ul>}
        </div>
        <aside className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
          <div className="space-y-8 lg:sticky lg:top-[92px]">
            {nextStory && <Link to={storyPath(nextStory.id)} className="group block bg-ink p-5 text-white">
              <p className="text-[13px] font-semibold text-signal">Next up · {nextLabel}</p>
              <h2 className="mt-2 text-[24px] leading-[1.12]"><Hl>{nextTitle}</Hl></h2>
              <StoryImage story={nextStory} caption={false} ratio="aspect-[2/1]" className="mt-4" />
              <p className="mt-3 text-[14.5px] text-mirror-light">{nextStory.st}</p>
            </Link>}
            <div className="border-t-2 border-ink pt-3 empty:hidden"><LiveWire max={3} /></div>
            <AdSlot format="mpu" slot={0} placement="the Coming up page, right-hand column" />
          </div>
        </aside>
      </Container>
      <Container className="pb-[72px]">
        <AdSlot format="leaderboard" slot={3} placement="the foot of the Coming up page" />
      </Container>
    </>
  )
}
