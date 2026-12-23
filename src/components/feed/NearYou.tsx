import React from 'react'
import { MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'

import { StoryImage } from '@/components/story/StoryImage'
import { Hl, MonoDate } from '@/components/ui'
import { storiesNear } from '@/data/countries'
import { categoryName, storyDate, storyPath } from '@/data'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'

/**
 * Stories about the reader's country, then their region, as a grid of cards above the feed
 * (a strip that scrolls sideways only between 1024 and 1279px). Hidden for the international edition or when nothing is near.
 */
export function NearYou() {
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
  const near = storiesNear(country.code, 8)
  if (near.scope === 'none') return null

  return (
    <section aria-label={near.label} className="mb-5 border-y-2 border-ink py-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[19px]">
          <MapPin className="size-[18px] text-signal" />
          {near.label}
          <span className="hidden text-[13px] font-normal text-muted lg:inline">{near.stories.length} {near.stories.length === 1 ? 'story' : 'stories'}</span>
        </h2>
        <button type="button" onClick={openEdition} className="-my-2.5 whitespace-nowrap py-2.5 text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
          Change edition
        </button>
      </div>
      {near.scope === 'region' && <p className="-mt-1.5 mb-3 text-[13.5px] text-muted">Nothing filed from {country.name} today, so here is your region.</p>}
      {/* Phones and tablets: a grid of whole cards (four, then six), never a row cut off at the edge. */}
      <ul className="no-scrollbar grid grid-cols-2 gap-x-4 gap-y-5 max-sm:[&>li:nth-child(n+5)]:hidden sm:grid-cols-3 max-lg:[&>li:nth-child(n+7)]:hidden lg:flex lg:snap-x lg:gap-y-0 lg:overflow-x-auto xl:grid xl:grid-cols-3 xl:gap-x-4 xl:gap-y-5 xl:overflow-visible xl:[&>li:nth-child(n+7)]:hidden">
        {near.stories.map((s) => (
          <li key={s.id} className={near.stories.length < 3 ? 'min-w-0 flex-1' : 'min-w-0 snap-start lg:w-[calc((100%-3rem)/4)] lg:flex-none xl:w-auto'}>
            <Link to={storyPath(s.id)} className="group block">
              <StoryImage story={s} caption={false} ratio="aspect-[3/2]" />
              <p className="mt-2.5 flex items-baseline gap-2.5 text-[12.5px] font-semibold">
                {categoryName(s.cats[0])}
                <MonoDate className="font-normal text-muted">{storyDate(s)}</MonoDate>
              </p>
              <h3 className="mt-1 text-[15px] leading-[1.22] sm:text-[16.5px] sm:leading-[1.2]"><Hl>{s.h}</Hl></h3>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
