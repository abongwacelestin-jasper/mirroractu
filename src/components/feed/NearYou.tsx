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
 * Stories about the reader's country, then their region, as a sideways-scrolling strip above
 * the feed. Hidden for the international edition or when nothing is near.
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
          <span className="text-[13px] font-normal text-muted">{near.stories.length} {near.stories.length === 1 ? 'story' : 'stories'}</span>
        </h2>
        <button type="button" onClick={openEdition} className="-my-2.5 whitespace-nowrap py-2.5 text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
          Change edition
        </button>
      </div>
      {near.scope === 'region' && <p className="-mt-1.5 mb-3 text-[13.5px] text-muted">Nothing filed from {country.name} today, so here is your region.</p>}
      <ul className="no-scrollbar -mx-[18px] flex snap-x scroll-px-[18px] gap-4 overflow-x-auto px-[18px] sm:mx-0 sm:scroll-px-0 sm:px-0 xl:grid xl:grid-cols-3 xl:gap-x-4 xl:gap-y-5 xl:overflow-visible xl:[&>li:nth-child(n+7)]:hidden">
        {near.stories.map((s) => (
          <li key={s.id} className={near.stories.length < 3 ? 'min-w-0 flex-1' : 'w-[230px] flex-none snap-start sm:w-[calc((100%-2rem)/3)] lg:w-[calc((100%-3rem)/4)] xl:w-auto xl:min-w-0'}>
            <Link to={storyPath(s.id)} className="group block">
              <StoryImage story={s} caption={false} ratio="aspect-[3/2]" />
              <p className="mt-2.5 flex items-baseline gap-2.5 text-[12.5px] font-semibold">
                {categoryName(s.cats[0])}
                <MonoDate className="font-normal text-muted">{storyDate(s)}</MonoDate>
              </p>
              <h3 className="mt-1 text-[16.5px] leading-[1.2]"><Hl>{s.h}</Hl></h3>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
