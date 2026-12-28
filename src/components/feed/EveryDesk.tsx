import React, { useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { LoadMore, NotOurs } from '@/components/feed/Headlines'
import { FootLinks } from '@/components/layout/FootLinks'
import { FeedVideoItem, useVideoSlots } from '@/components/video/FeedVideos'
import { STRIP_MOST } from '@/live/video'
import { markShown } from '@/components/home/shown'
import { HeadlineCard, OurCard, useCounts, useMinute } from '@/components/feed/PostCard'
import { Container, LiveDot, TextLink } from '@/components/ui'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { CATEGORIES, Category, Story, isFresh, sectionPath, storiesIn } from '@/data'
import { Headline, useDeskTops, useHeadlines, useVisibleHeadlines } from '@/live/headlines'
import { foldedOf, useDeskMore } from '@/live/timeline'
import { useEdition } from '@/lib/edition'
import { useHiddenOutlets } from '@/lib/store'
import { ago } from '@/live/webTrends'

/** How many cards a desk opens with here; older ones load as the reader scrolls. */
const SHOWN = 12
const HOUR = 3600_000

/**
 * Every desk, on the front page: the desks listed in a box on the left (a dropdown on phones),
 * and the chosen desk's newest reporting as a feed of cards on the right, two to a row wherever
 * the feed's column is wide enough for two (a container query, as in Keep reading). The feed keeps
 * going: the chosen desk's older headlines load by themselves as the reader nears the end, as far
 * back as a month. A card opens its summary ("More") and its discussion in place. One desk at a time;
 * the choice is kept in the address (?desk=) so it survives a reload and can be shared.
 * A desk with nothing is left out; with no desk at all the section is left out.
 */
export function EveryDesk() {
  const tops = useDeskTops()
  useMinute()
  const [params, setParams] = useSearchParams()
  const sectionRef = useRef<HTMLElement>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  const desks = CATEGORIES.map((c) => {
    const ours = storiesIn(c.id).find((s) => isFresh(s))
    const web = tops?.desks[c.id]
    const items = web?.items ?? []
    return { cat: c, ours, web, items, fresh: items.filter((h) => h.publishedAt && Date.now() - Date.parse(h.publishedAt) < HOUR).length }
  }).filter((d) => d.ours || d.items.length > 0)

  const asked = params.get('desk')
  const active = desks.find((d) => d.cat.id === asked) ?? desks[0]
  if (!active) return null

  const choose = (id: string) => {
    if (id === active.cat.id) return
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        next.set('desk', id)
        return next
      },
      { replace: true, preventScrollReset: true }
    )
    // Deep in a long feed, the new desk starts from its top.
    const el = sectionRef.current
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
  }

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const to = e.key === 'ArrowDown' ? (i + 1) % desks.length : e.key === 'ArrowUp' ? (i - 1 + desks.length) % desks.length : e.key === 'Home' ? 0 : e.key === 'End' ? desks.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    const id = desks[to].cat.id
    choose(id)
    tabRefs.current[id]?.focus()
  }

  return (
    <section ref={sectionRef} aria-labelledby="every-desk" className="scroll-mt-[calc(var(--safe-top)+90px)] lg:scroll-mt-[calc(var(--safe-top)+58px)] py-7 lg:py-9 xl:scroll-mt-[calc(var(--safe-top)+var(--head-h,58px))]">
      <Container className="grid gap-x-8 gap-y-4 md:grid-cols-[200px_minmax(0,1fr)] xl:gap-x-10 min-[90rem]:grid-cols-[232px_minmax(0,1fr)] min-[90rem]:gap-x-12">
        {/* The desks: a ruled box that stays in view under the header while the feed scrolls. */}
        <div className="min-w-0 md:sticky md:top-[calc(var(--safe-top)+106px)] lg:top-[calc(var(--safe-top)+74px)] md:self-start md:[--stick-gap:16px] xl:top-[calc(var(--safe-top)+var(--head-h,58px)+16px)]">
          {/* Never taller than the window under the header: on a short screen the desks scroll inside the box, so the last ones stay reachable. */}
          <div className="md:flex md:max-h-[calc(100dvh-var(--safe-top)-122px)] md:flex-col md:overflow-hidden md:rounded-[10px] md:border md:border-rule-strong md:bg-white lg:max-h-[calc(100dvh-var(--safe-top)-90px)] xl:max-h-[calc(100dvh-var(--safe-top)-var(--head-h,58px)-32px)]">
            <h2 id="every-desk" className="text-[26px] font-bold leading-none tracking-[-0.03em] md:flex-none md:border-b-2 md:border-ink md:px-4 md:pb-2.5 md:pt-3 md:text-[19px] md:tracking-[-0.02em]">Every desk</h2>
            <div role="tablist" aria-labelledby="every-desk" aria-orientation="vertical" className="hidden min-h-0 overflow-y-auto overscroll-contain md:block">
              {desks.map((d, i) => {
                const on = d.cat.id === active.cat.id
                return (
                  <button
                    key={d.cat.id}
                    ref={(el) => void (tabRefs.current[d.cat.id] = el)}
                    type="button"
                    role="tab"
                    id={`desk-tab-${d.cat.id}`}
                    aria-selected={on}
                    aria-controls="desk-panel"
                    tabIndex={on ? 0 : -1}
                    onClick={() => choose(d.cat.id)}
                    onKeyDown={(e) => onKey(e, i)}
                    data-track="everydesk:desk"
                    title={d.fresh > 0 ? `${d.fresh} new in the last hour` : undefined}
                    className={twMerge(
                      'relative flex h-[38px] w-full flex-none items-center justify-between gap-3 px-4 text-left text-[15px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal',
                      i > 0 && 'border-t border-rule',
                      on ? 'bg-ink font-semibold text-white' : 'font-medium text-ink hover:bg-paper'
                    )}
                  >
                    {on && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-signal" />}
                    <span>{d.cat.name}</span>
                    {d.fresh > 0 && (
                      <span className={twMerge('flex items-center gap-1.5 text-[12px] font-bold tabular-nums', on ? 'text-white' : 'text-signal-deep')}>
                        <LiveDot />
                        <span aria-hidden="true">{d.fresh}</span>
                        <span className="sr-only">{`${d.fresh} new in the last hour`}</span>
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
          {/* Phones: the same choice as a dropdown, never a row that scrolls sideways. */}
          <ChoiceMenu
            className="mt-3 md:hidden"
            label="Desk"
            value={active.cat.id}
            options={desks.map((d) => ({ value: d.cat.id, label: d.cat.name, note: d.fresh > 0 ? `${d.fresh} new` : undefined }))}
            onChange={choose}
          />
        </div>

        <DeskPanel key={active.cat.id} cat={active.cat} ours={active.ours} tops={active.items} fetchedAt={active.web?.fetchedAt ?? null} stale={!!active.web?.stale} fresh={active.fresh} />
      </Container>
    </section>
  )
}

/** The chosen desk: a few words about it, then its cards, then the way to the rest. */
function DeskPanel({ cat, ours, tops, fetchedAt, stale, fresh }: { cat: Category; ours?: Story; tops: Headline[]; fetchedAt: string | null; stale: boolean; fresh: number }) {
  // The front page's list has a desk's first few; the desk's own list fills the feed up to SHOWN.
  const more = useHeadlines(cat.id, SHOWN)
  const items = useMemo(() => {
    const seen = new Set<string>()
    // Strictly newest first, whichever list a headline came from: one that has just come in goes straight to the top.
    const at = (h: Headline) => (h.publishedAt ? Date.parse(h.publishedAt) || 0 : 0)
    return [...tops, ...(more?.items ?? [])]
      .filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true)))
      .sort((x, y) => at(y) - at(x))
      .slice(0, ours ? SHOWN - 1 : SHOWN)
  }, [tops, more, ours])
  const counts = useCounts(items, ours?.id)
  // Past the desk's own list: the same desk, further back, a page at a time for as long as the reader scrolls.
  const [edition] = useEdition()
  const further = useDeskMore(cat.id, edition.code, items)
  const older = useVisibleHeadlines(further.items)
  const [hidden] = useHiddenOutlets()
  // The edition's newest videos, one every few cards (general news, not this desk's: videos carry no desk). None when there are none.
  const videos = useVideoSlots({ skip: STRIP_MOST })
  // The feed at the foot of the front page leaves out what is shown here.
  const shownIds = [...items, ...older].map((h) => h.id).join(',')
  useEffect(() => markShown(shownIds.split(',')), [shownIds])
  const updated = more?.fetchedAt && (!fetchedAt || more.fetchedAt > fetchedAt) ? more.fetchedAt : fetchedAt

  return (
    <div role="tabpanel" id="desk-panel" aria-labelledby={`desk-tab-${cat.id}`} className="grid min-w-0 gap-x-8 xl:grid-cols-[minmax(0,1fr)_184px] min-[90rem]:grid-cols-[minmax(0,1fr)_248px] min-[90rem]:gap-x-12">
      {/* About the desk: above the feed, and beside it where the page is wide enough. */}
      <div className="min-w-0 border-b border-rule pb-3.5 xl:sticky xl:top-[calc(var(--safe-top)+var(--head-h,58px)+16px)] xl:col-start-2 xl:row-start-1 xl:self-start xl:border-b-0 xl:border-t-2 xl:border-ink xl:pb-0 xl:pt-3 xl:[--stick-gap:16px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 xl:block">
          <h3 className="text-[22px] font-bold leading-tight tracking-[-0.025em] max-md:sr-only xl:text-[19px]">{cat.name}</h3>
          {fresh > 0 && <p className="text-[13px] font-semibold text-signal-deep xl:mt-1">{`${fresh} new in the last hour`}</p>}
        </div>
        <p className="mt-1 text-[14.5px] leading-snug text-muted xl:mt-2">{cat.blurb}</p>
        <div className="hidden xl:block">
          <Updated at={updated} stale={stale} className="mt-3" />
          <p className="mt-3"><TextLink to={sectionPath(cat.id)} className="text-[14px]">{`All ${cat.name}`}</TextLink></p>
          {items.length > 0 && <NotOurs small className="mt-4 border-t border-rule pt-3" />}
        </div>
      </div>

      <div className="@container min-w-0 xl:col-start-1 xl:row-start-1">
        {/* Two to a row where the column allows (a card's row of actions then closes its gaps, so counts fit); our own story, when there is one, leads across both. */}
        <ol className="grid gap-x-8 @[44rem]:grid-cols-2 @[44rem]:[&_[data-actions]]:gap-x-0 @[44rem]:[&>li:has([data-open])]:col-span-2 xl:-mt-[18px]">
          {ours && <li className="@[44rem]:col-span-2 xl:mt-[18px]"><OurCard story={ours} comments={counts.comments[ours.id] ?? 0} inPlace /></li>}
          {items.map((h, i) => (
            <React.Fragment key={h.id}>
              <li><HeadlineCard h={h} dense inPlace likes={counts.likes[h.id]} comments={counts.comments[h.id] ?? 0} /></li>
              <FeedVideoItem slots={videos} after={i} dense track="everydesk-video" />
            </React.Fragment>
          ))}
          {older.map((h, i) => (
            <React.Fragment key={h.id}>
              {/* Every twenty cards, the footer's destinations on one quiet line: the feed never ends, so the footer never arrives. */}
              {i > 0 && i % 20 === 0 && <li className="col-span-full border-b border-rule py-3"><FootLinks /></li>}
              <li><HeadlineCard h={h} dense inPlace likes={h.reactions.up} comments={h.comments} folded={foldedOf(h, hidden)} /></li>
              <FeedVideoItem slots={videos} after={items.length + i} dense track="everydesk-video" />
            </React.Fragment>
          ))}
        </ol>
        {items.length > 0 && (
          <LoadMore more={further.more} loading={further.loading} auto={!further.failed} onMore={further.load} label={further.failed ? `Show more ${cat.name} headlines` : undefined} cols="@[44rem]:grid-cols-2 gap-x-8">
            <p className="border-t-2 border-ink pt-3 text-[15px] font-semibold text-ink">{`That is every ${cat.name} headline we hold, back to the oldest.`}</p>
          </LoadMore>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-4">
          <TextLink to={sectionPath(cat.id)} className="text-[15px]" data-track="everydesk:all">{`All ${cat.name}`}</TextLink>
          <Updated at={updated} stale={stale} className="xl:hidden" />
        </div>
        {items.length > 0 && <NotOurs small className="mt-4 max-w-[70ch] xl:hidden" />}
      </div>
    </div>
  )
}

function Updated({ at, stale, className }: { at: string | null; stale: boolean; className?: string }) {
  if (!at) return null
  return (
    <p className={twMerge('flex items-center gap-2 text-[12.5px] text-muted', className)}>
      <LiveDot live={!stale} />
      <time dateTime={at}>{`Updated ${ago(at)}`}</time>
    </p>
  )
}
