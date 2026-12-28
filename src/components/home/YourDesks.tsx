import React, { useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'

import { HeadlineCard, HeadlineRow, NotOurs } from '@/components/feed/Headlines'
import { markShown } from '@/components/home/shown'
import { usePhone } from '@/components/home/usePhone'
import { Container } from '@/components/ui'
import { getCategory } from '@/data'
import { useSiteActions } from '@/lib/actions'
import { useFollowedSections } from '@/lib/store'
import { useDeskTops } from '@/live/headlines'
import { ago } from '@/live/webTrends'

/*
 * Your desks: what following a desk does on the front page. For each desk the reader follows, its
 * three newest headlines as picture cards (one request for every desk), the desk with the newest
 * headline first, each desk's name opening its page, and "Edit your desks" to change the choice.
 * Other outlets' headlines, labelled as such. Nothing while there is nothing to show; a reader who
 * follows no desk gets the one-line invitation instead (`FollowInvite`, set beside For you).
 */

const time = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0)
/** The most desks set out as cards (those with the newest headlines); any others followed are linked by name under them. */
const MOST = { phone: 3, wide: 6 }

export function YourDesks() {
  const [follows] = useFollowedSections()
  const ids = follows.filter((id) => !!getCategory(id))
  return ids.length ? <Followed ids={ids} /> : null
}

function Followed({ ids }: { ids: string[] }) {
  const tops = useDeskTops()
  const { openWelcome } = useSiteActions()
  const key = ids.join(',')
  const phone = usePhone()
  const every = useMemo(() => {
    if (!tops?.configured) return []
    return ids
      .map((id) => ({ desk: getCategory(id)!, items: [...(tops.desks[id]?.items ?? [])].sort((a, b) => time(b.publishedAt) - time(a.publishedAt)).slice(0, 3) }))
      .filter((g) => g.items.length)
      .sort((a, b) => time(b.items[0].publishedAt) - time(a.items[0].publishedAt))
  }, [tops, key])
  const most = phone ? MOST.phone : MOST.wide
  const groups = every.slice(0, most)
  const rest = every.slice(most)

  // The endless feed at the foot of the page leaves out what is shown here.
  const shown = groups.flatMap((g) => g.items.map((h) => h.id)).join(',')
  useEffect(() => markShown(shown.split(',')), [shown])
  if (!groups.length) return null
  const one = groups.length === 1

  return (
    <section aria-labelledby="your-desks" className="border-t border-rule">
      <Container className="py-7 lg:py-9">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-signal" />
            <h2 id="your-desks" className="text-[clamp(24px,2.6vw,36px)] font-bold leading-[1.08] tracking-[-0.03em]">Your desks</h2>
            <p className="mt-1.5 text-[14px] text-muted">
              {`The newest from the ${every.length === 1 ? 'desk' : `${every.length} desks`} you follow. `}
              <button type="button" onClick={openWelcome} data-track="yourdesks:edit" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current">Edit your desks</button>
            </p>
          </div>
          <NotOurs small className="max-w-[52ch]" />
        </div>

        <div className={`mt-5 grid gap-x-10 gap-y-7 ${one ? '' : 'xl:grid-cols-2'}`}>
          {groups.map(({ desk, items }) => {
            const [a, b, c] = items
            return (
              <section key={desk.id} aria-labelledby={`your-desk-${desk.id}`} className="min-w-0 border-t-2 border-ink pt-2.5">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 id={`your-desk-${desk.id}`} className="text-[19px] font-bold tracking-[-0.02em]">
                    <Link to={`/${desk.id}`} data-track="yourdesks:desk" className="decoration-signal decoration-2 underline-offset-4 hover:underline">{desk.name}</Link>
                  </h3>
                  <p className="flex min-w-0 items-baseline gap-3 text-[12.5px] text-muted">
                    {items[0].publishedAt && <span className="truncate">{`Newest ${ago(items[0].publishedAt)}`}</span>}
                    <Link to={`/${desk.id}`} data-track="yourdesks:all" className="flex-none font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current">
                      All <span className="sr-only">{desk.name} </span>headlines
                    </Link>
                  </p>
                </div>
                {/* Three cards from 640px; on a phone two cards, then the third as a row with its picture. `tight` cards follow this container. */}
                <div className="@container mt-3">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 sm:gap-x-5">
                    {[a, b].filter(Boolean).map((h) => (
                      <div key={h.id} data-card={h.id} className="min-w-0"><HeadlineCard h={h} as="div" size={one ? 'md' : 'sm'} tight={one} /></div>
                    ))}
                    {c && <div data-card={c.id} className="min-w-0 max-sm:hidden"><HeadlineCard h={c} as="div" size={one ? 'md' : 'sm'} tight={one} /></div>}
                    {c && <ul className="col-span-2 border-t border-rule sm:hidden"><HeadlineRow h={c} thumb dense /></ul>}
                  </div>
                </div>
              </section>
            )
          })}
        </div>
        {rest.length > 0 && (
          <p className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1.5 border-t border-rule pt-3.5 text-[14.5px]">
            <span className="text-muted">Also yours:</span>
            {rest.map(({ desk }) => (
              <Link key={desk.id} to={`/${desk.id}`} data-track="yourdesks:desk" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current">{desk.name}</Link>
            ))}
          </p>
        )}
      </Container>
    </section>
  )
}

/**
 * For a reader who follows no desk: one row, the same build as the For you row beside it, that
 * opens the desk picker. Not on the page once a desk is followed (the block above takes over).
 */
export function FollowInvite({ className = '' }: { className?: string }) {
  const [follows] = useFollowedSections()
  const { openWelcome } = useSiteActions()
  if (follows.some((id) => !!getCategory(id))) return null
  return (
    <button type="button" onClick={openWelcome} data-track="yourdesks:invite" className={`group flex w-full items-center gap-4 border-b border-rule bg-white px-[18px] py-3.5 text-left transition-colors duration-150 hover:bg-paper sm:px-6 lg:rounded-[6px] lg:border ${className}`}>
      <span aria-hidden="true" className="flex size-[30px] flex-none items-center justify-center rounded-full bg-signal-wash text-signal-deep"><Plus className="size-4" strokeWidth={2.4} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold leading-tight text-ink">Your desks</span>
        <span className="block truncate text-[14px] text-muted">Follow a desk and its newest headlines get a place here</span>
      </span>
      <span className="flex-none rounded-full px-4 py-2 text-[14px] font-semibold text-ink ring-1 ring-inset ring-rule-strong transition-colors duration-150 group-hover:ring-ink">Choose</span>
    </button>
  )
}
