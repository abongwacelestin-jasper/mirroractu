import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { NotOurs } from '@/components/feed/Headlines'
import { HeadlineCard, cardClass, useCounts, useMinute } from '@/components/feed/PostCard'
import { LiveDot } from '@/components/ui'
import { CATEGORIES } from '@/data'
import { apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { useHiddenOutlets } from '@/lib/store'
import type { SavedHeadline } from '@/lib/store'
import { newsPath, withoutHidden } from '@/live/headlines'
import { ago } from '@/live/webTrends'

import { Group, Suggested, hasKept, useSuggestions } from './suggest'

/*
 * "Because you saved": fresh headlines chosen from what the reader saved, under the saved list on
 * /saved. Each group says in plain words why it is there. Nothing is asked for until the reader
 * has moved down the page and is close to it; from there it keeps going, a group at a time, for
 * as long as the reader does. With nothing to suggest, or the API off, it is not there at all.
 */

const AHEAD = '900px 0px'
/** One card to a row on phones, two from tablets, three where the page is widest (the saved list's own grid). */
export const gridClass = 'grid gap-x-7 sm:grid-cols-2 xl:grid-cols-3 xl:gap-x-8 [&>li:has([data-open])]:col-span-full'
const DESK = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))

export function BecauseYouSaved({ saved, stories }: { saved: SavedHeadline[]; stories: string[] }) {
  const [country] = useEdition()
  // What was saved when the page was opened: saving a suggestion does not start the suggestions again under the reader.
  const [from] = useState(() => ({ saved, stories }))
  const key = `${country.code}:${from.saved.slice(0, 4).map((h) => h.id).join(',')}:${from.saved.length}:${from.stories.length}`
  const [near, setNear] = useState(() => hasKept(key))
  const mark = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (near) return
    const el = mark.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setNear(true), { rootMargin: AHEAD })
    io.observe(el)
    return () => io.disconnect()
  }, [near])

  if (!apiOnline || (!from.saved.length && !from.stories.length)) return null
  if (!near) return <div ref={mark} aria-hidden="true" className="h-px" />
  return <Feed key={key} feedKey={key} country={country.code} saved={from.saved} stories={from.stories} />
}

function Feed({ feedKey, country, saved, stories }: { feedKey: string; country: string; saved: SavedHeadline[]; stories: string[] }) {
  const feed = useSuggestions(feedKey, country, saved, stories)
  const [hidden] = useHiddenOutlets()
  useMinute()
  const [said, setSaid] = useState('')
  const wrap = useRef<HTMLDivElement>(null)
  const focusNext = useRef(false)

  const groups = feed.groups.map((g) => ({ ...g, items: withoutHidden(g.items, hidden) }) as Group).filter((g) => g.items.length)
  const total = groups.reduce((n, g) => n + g.items.length, 0)
  const count = feed.groups.length

  // Each group after the first ones is said once, politely; after "Show more" the keyboard goes to its heading.
  const before = useRef(count)
  useEffect(() => {
    if (count > before.current && before.current > 0) {
      const g = feed.groups[count - 1]
      if (g) setSaid(`${g.items.length} more headlines loaded: ${plain(g)}.`)
      if (focusNext.current) {
        wrap.current?.querySelector<HTMLElement>(':scope > section:last-of-type h3')?.focus({ preventScroll: true })
        focusNext.current = false
      }
    }
    before.current = count
  }, [count])

  if (feed.status === 'off' || (feed.status === 'ready' && total === 0 && !feed.more)) return null
  const newest = groups.flatMap((g) => g.items.map((h) => h.publishedAt ?? '')).sort().pop() || null

  return (
    <section aria-labelledby="because-you-saved" className="mt-12 lg:mt-16">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 border-b-2 border-ink pb-3">
        <div className="min-w-0">
          <span aria-hidden="true" className="mb-2 block h-[3px] w-10 bg-signal" />
          <h2 id="because-you-saved" className="text-[clamp(26px,2.6vw,36px)] font-bold leading-[1.05] tracking-[-0.03em]">Because you saved</h2>
          <p className="mt-1.5 max-w-[62ch] text-[14.5px] leading-snug text-muted">Fresh headlines chosen from what you keep: the same desks, the same outlets, other outlets on the same events. Worked out in this browser, newest first.</p>
        </div>
        {newest && (
          <p className="flex flex-none items-center gap-2 text-[12.5px] tabular-nums text-muted">
            <LiveDot />
            <span>{`Newest ${ago(newest)}`}</span>
          </p>
        )}
      </div>
      <NotOurs small className="mt-2.5 max-w-[80ch]" />

      {feed.status === 'loading' ? (
        <Skeleton rows={2} heading />
      ) : (
        <div ref={wrap}>
          {groups.map((g, i) => <GroupBlock key={g.key} g={g} first={i === 0} />)}
        </div>
      )}
      {feed.status === 'ready' && (
        <More
          more={feed.more}
          loading={feed.loading}
          auto={!feed.failed}
          onMore={(byHand) => {
            if (byHand) focusNext.current = true
            feed.load()
          }}
        />
      )}
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </section>
  )
}

/** The reason for a group, as one plain sentence (for the screen reader's announcement). */
function plain(g: Group) {
  if (g.kind === 'event') return `other outlets on ${g.seed.title}`
  if (g.kind === 'desk') return `more from ${g.name}`
  if (g.kind === 'outlets') return `more from ${list(g.outlets)}`
  return 'the newest from every desk'
}
const list = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function GroupBlock({ g, first }: { g: Group; first: boolean }) {
  // Headlines taken from a headline's own page come without their counts: asked once for the group.
  const bare = g.items.filter((h) => h.reactions === undefined)
  const counts = useCounts(bare)
  const id = `because-${g.key.replace(/[^a-z0-9]+/gi, '-')}`
  const link = 'underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current'
  let title: React.ReactNode
  let why: React.ReactNode
  if (g.kind === 'event') {
    title = <>Other outlets on <Link to={newsPath(g.seed.id)} className={link}>“{g.seed.title}”</Link></>
    why = <>You saved {g.seed.outlet ? <span translate="no">{g.seed.outlet}</span> : 'one outlet'}’s report. The same event, as {g.items.length === 1 ? 'another outlet' : `${g.items.length} other outlets`} published it.</>
  } else if (g.kind === 'desk') {
    title = <>More from <Link to={`/${g.desk}`} className={link}>{g.name}</Link>{g.round > 0 ? ', further back' : g.most ? ', which you save most' : ''}</>
    why = g.round > 0 ? `Earlier headlines from ${g.name}, newest first.` : g.most ? `Most of what you saved lately was listed under ${g.name}. Its newest headlines, newest first.` : `Headlines you saved were listed under ${g.name}. Its newest, newest first.`
  } else if (g.kind === 'outlets') {
    title = <>More from <span translate="no">{list(g.outlets)}</span></>
    why = g.outlets.length === 1 ? 'An outlet you saved from. Its newest headlines in your edition.' : 'Outlets you saved from. Their newest headlines in your edition.'
  } else {
    title = g.round > 0 ? 'The newest from every desk, further back' : 'The newest from every desk'
    why = 'Past what your saved desks hold: everything else in your edition, newest first.'
  }
  return (
    <section aria-labelledby={id} className={first ? 'mt-6' : 'mt-9 lg:mt-11'}>
      <div className="border-l-2 border-signal pl-3.5">
        <h3 id={id} tabIndex={-1} className="max-w-[46ch] text-pretty text-[19px] font-bold leading-[1.2] tracking-[-0.015em] text-ink focus:outline-none sm:text-[21px]">{title}</h3>
        <p className="mt-1 max-w-[70ch] text-[13.5px] leading-snug text-muted">{why}</p>
      </div>
      <ol className={twMerge(gridClass, 'mt-1.5 border-t border-rule')}>
        {g.items.map((h) => <SuggestedCard key={h.id} h={h} likes={h.reactions?.up ?? counts.likes[h.id]} comments={h.comments ?? counts.comments[h.id] ?? 0} hideDesk={g.kind === 'desk' ? g.desk : undefined} />)}
      </ol>
    </section>
  )
}

function SuggestedCard({ h, likes, comments, hideDesk }: { h: Suggested; likes?: number; comments: number; hideDesk?: string }) {
  const desk = h.desks?.find((d) => DESK.has(d))
  return (
    <li data-card={h.id} className="min-w-0">
      <HeadlineCard h={h} as="h4" dense inPlace likes={likes} comments={comments} desk={desk && desk !== hideDesk ? { id: desk, name: DESK.get(desk)! } : undefined} track="savedmore" />
    </li>
  )
}

/** The end of what is loaded: the next group by itself (on request after one that failed); at the very end, the desks. */
function More({ more, loading, auto, onMore }: { more: boolean; loading: boolean; auto: boolean; onMore: (byHand: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !more || loading || !auto || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && onMore(false), { rootMargin: AHEAD })
    io.observe(el)
    return () => io.disconnect()
  }, [more, loading, auto, onMore])
  return (
    <div ref={ref}>
      {!more ? (
        <div className="mt-8 border-t-2 border-ink pt-4">
          <p className="text-[17px] font-bold text-ink">That is everything we hold, back to the oldest headline.</p>
          <p className="mt-1 text-[15px] text-muted">Each desk keeps its own feed.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => <Link key={c.id} to={`/${c.id}`} className="rounded-full bg-paper-2 px-3 py-1.5 text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-white">{c.name}</Link>)}
          </div>
        </div>
      ) : loading || auto ? (
        <Skeleton rows={1} heading />
      ) : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-6">
          <button type="button" onClick={() => onMore(true)} data-track="savedmore:more" className="rounded-full bg-ink px-6 py-3 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">Show more headlines</button>
          <p className="text-[13.5px] text-muted">The last ones did not load. Press to try again.</p>
        </div>
      )}
    </div>
  )
}

/** The shape of a group while it loads. Still for readers who asked for less motion (the shimmer is off for them). */
export function Skeleton({ rows, heading = false }: { rows: number; heading?: boolean }) {
  return (
    <div role="status" aria-label="Loading headlines" className={heading ? 'mt-8' : undefined}>
      {heading && (
        <div className="mb-2 space-y-2 border-l-2 border-rule pl-3.5">
          <div className="shimmer h-5 w-64 max-w-full rounded bg-paper" />
          <div className="shimmer h-3.5 w-80 max-w-full rounded bg-paper" />
        </div>
      )}
      <div aria-hidden="true" className={gridClass}>
        {Array.from({ length: rows * 3 }, (_, i) => (
          <div key={i} className={twMerge(cardClass, 'py-4 md:py-[18px]', i % 3 === 1 && 'max-sm:hidden', i % 3 === 2 && 'max-xl:hidden')}>
            <div className="shimmer aspect-[16/9] w-full rounded-[var(--radius-media)] bg-paper" />
            <div className="mt-3 space-y-2.5">
              <div className="shimmer h-3.5 w-40 rounded bg-paper" />
              <div className="shimmer h-5 w-11/12 rounded bg-paper" />
              <div className="shimmer h-4 w-3/4 rounded bg-paper" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
