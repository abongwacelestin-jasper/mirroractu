import React from 'react'
import { ArrowRight, Bookmark } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { NotOurs } from '@/components/feed/Headlines'
import { HeadlineCard, useCounts, useMinute } from '@/components/feed/PostCard'
import { OursMark, StoryRows } from '@/components/story/StoryParts'
import { BRIEF_IDS, CATEGORIES, STORIES, Story, getStory, newestFirst } from '@/data'
import { useReader } from '@/lib/reader'
import { useHeadlinesState } from '@/live/headlines'

/*
 * /saved before anything is saved: how saving works, in three steps, beside the newest headlines
 * of the reader's edition as full cards, each with its own Save button, so the first thing to keep
 * is one press away. As cards are saved the steps count them and offer the list. The page keeps
 * this shape until the reader asks for the list, so nothing moves under a finger that just pressed Save.
 */

const START = 8
const DESK_LINKS = CATEGORIES.slice(0, 8)

export function FirstVisit({ count, onShow }: { /** Saved since the page was opened. */ count: number; onShow: () => void }) {
  const { list, settled } = useHeadlinesState(undefined, 25)
  const { loaded, reader } = useReader()
  useMinute()
  // The cards on show stay the ones first shown: a refresh of the edition does not reshuffle them under the reader.
  const first = React.useRef<string[] | null>(null)
  if (!first.current && list?.items.length) first.current = list.items.slice(0, START).map((h) => h.id)
  const fresh = (list?.items ?? []).filter((h) => first.current?.includes(h.id)).slice(0, START)
  const counts = useCounts(fresh)
  const ours = (BRIEF_IDS.length ? (BRIEF_IDS.map(getStory).filter(Boolean) as Story[]) : newestFirst(STORIES)).slice(0, 4)
  const loading = !settled && !fresh.length
  const beside = loading || fresh.length > 0

  return (
    <div className={twMerge('grid gap-x-10 gap-y-9', beside && 'lg:grid-cols-12')}>
      <section aria-labelledby="saved-how" className={twMerge('min-w-0', beside && 'lg:col-span-4')}>
        <div className={beside ? 'lg:sticky lg:top-[108px]' : undefined}>
          <span aria-hidden="true" className="mb-2 block h-[3px] w-10 bg-signal" />
          <h2 id="saved-how" className="max-w-[18ch] text-[clamp(26px,2.6vw,36px)] font-bold leading-[1.05] tracking-[-0.03em]">Keep what you want to come back to</h2>
          <ol className={twMerge('mt-5 border-t-2 border-ink', !beside && 'md:grid md:grid-cols-3 md:gap-x-8')}>
            <Step n={1} title="Press Save on a headline or a story">
              It is on every card and every article.
              <span aria-hidden="true" className="mt-2.5 flex items-center gap-2 text-[13.5px] font-semibold">
                <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-rule-strong px-3 text-muted"><Bookmark className="size-[17px]" />Save</span>
                <ArrowRight className="size-4 text-faint" />
                <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink px-3 text-ink"><Bookmark className="size-[17px]" fill="currentColor" />Saved</span>
              </span>
            </Step>
            <Step n={2} title="It is kept here">
              {loaded && reader ? 'In this browser and with your account, so your list follows you to your other devices.' : <>In this browser. <Link to="/account" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">Sign in</Link> and your list follows you to your other devices.</>}
            </Step>
            <Step n={3} title="We find more like it" last>
              Under your list: the newest from the desks and outlets you save, and other outlets on the same events.
            </Step>
          </ol>

          {/* Beside the cards on a wide screen. On a phone it sits under them, so a card just pressed does not move. */}
          <Tally count={count} onShow={onShow} className={beside ? 'max-lg:hidden' : undefined} />

          {ours.length > 0 && (
            <div className="mt-8">
              <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold"><OursMark label /></h3>
              <StoryRows stories={ours} />
            </div>
          )}
          {!beside && (
            <div className="mt-8">
              <h3 className="text-[17px] font-bold tracking-[-0.01em]">Find something to keep</h3>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Link to="/" className="rounded-full bg-ink px-3.5 py-1.5 text-[14px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">Front page</Link>
                {DESK_LINKS.map((c) => <Link key={c.id} to={`/${c.id}`} className="rounded-full bg-paper-2 px-3 py-1.5 text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-white">{c.name}</Link>)}
              </div>
            </div>
          )}
        </div>
      </section>

      {beside && (
        <section aria-labelledby="saved-start" className="min-w-0 lg:col-span-8 lg:border-l lg:border-rule lg:pl-10">
          <span aria-hidden="true" className="mb-2 block h-[3px] w-10 bg-ink" />
          <h2 id="saved-start" className="text-[clamp(26px,2.6vw,36px)] font-bold leading-[1.05] tracking-[-0.03em]">Start with these</h2>
          <p className="mt-1.5 max-w-[60ch] text-[14.5px] leading-snug text-muted">The newest in your edition right now. Press Save on any you want to keep.</p>
          <NotOurs small className="mt-2.5 max-w-[70ch]" />
          {loading ? (
            <div role="status" aria-label="Loading headlines" className="mt-3 grid gap-x-7 border-t border-rule sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className={twMerge('border-b border-rule py-4', i > 1 && 'max-sm:hidden')}>
                  <div className="shimmer aspect-[16/9] w-full rounded-[var(--radius-media)] bg-paper" />
                  <div className="mt-3 space-y-2.5">
                    <div className="shimmer h-3.5 w-40 rounded bg-paper" />
                    <div className="shimmer h-5 w-11/12 rounded bg-paper" />
                    <div className="shimmer h-4 w-3/4 rounded bg-paper" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <ul className="mt-3 grid gap-x-7 border-t border-rule sm:grid-cols-2 [&>li:has([data-open])]:col-span-full">
              {fresh.map((h, i) => (
                <li key={h.id} className="min-w-0">
                  <HeadlineCard h={h} as="h3" dense inPlace eager={i < 2} likes={counts.likes[h.id]} comments={counts.comments[h.id] ?? 0} images={list?.images !== false} track="savedstart" />
                </li>
              ))}
            </ul>
          )}
          <Tally count={count} onShow={onShow} className="lg:hidden" />
          <p className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14.5px]">
            <Link to="/for-you" className="font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current">More in For you</Link>
            <Link to="/" className="font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current">The front page</Link>
          </p>
        </section>
      )}
    </div>
  )
}

/** How many have been saved since the page was opened, and the way to the list. */
function Tally({ count, onShow, className }: { count: number; onShow: () => void; className?: string }) {
  return (
    <div aria-live="polite" className={className}>
      {count > 0 && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 bg-ink px-4 py-3.5 text-white">
          <p className="flex items-center gap-2.5 text-[15.5px] font-semibold">
            <Bookmark className="size-[18px] flex-none text-signal" fill="currentColor" aria-hidden="true" />
            <span><span className="tabular-nums">{count}</span> saved</span>
          </p>
          <button type="button" onClick={onShow} data-track="saved:showlist" className="rounded-full bg-signal px-4 py-2 text-[14.5px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover">Show my list</button>
        </div>
      )}
    </div>
  )
}

function Step({ n, title, last = false, children }: { n: number; title: string; last?: boolean; children: React.ReactNode }) {
  return (
    <li className={twMerge('grid grid-cols-[34px_minmax(0,1fr)] gap-x-2 py-4', !last && 'border-b border-rule')}>
      <span aria-hidden="true" className="text-[26px] font-bold leading-none tracking-[-0.04em] text-signal-deep tabular-nums">{n}</span>
      <div className="min-w-0">
        <p className="text-[17px] font-bold leading-snug tracking-[-0.01em] text-ink">{title}</p>
        <div className="mt-0.5 max-w-[46ch] text-[14.5px] leading-snug text-muted">{children}</div>
      </div>
    </li>
  )
}
