import React from 'react'
import { RightRail } from '@/components/layout/Shell'
import { CountUp } from '@/components/ui/CountUp'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { AdSlot } from '@/components/ads/AdSlot'
import { StickyRail } from '@/components/layout/StickyRail'
import { TrendingList } from '@/components/feed/WebTrends'
import { MostLiked } from '@/components/news/NewsSections'
import { LiveWire } from '@/components/live/LiveFeed'
import { StoryImage } from '@/components/story/StoryImage'
import { Kicker } from '@/components/story/StoryParts'
import { ButtonLink, Container, Hl, PageHeader } from '@/components/ui'
import { Credit, HeadlineImage, NotOurs, OutLink, SourceLine } from '@/components/feed/Headlines'
import { BRIEF_IDS, BRIEF_MIN, BRIEF_MAX, EDITION_DATE, Story, categoryName, getStory, storyPath } from '@/data'
import { Headline, newsPath, useDeskTops, useHeadlines } from '@/live/headlines'
import { ago } from '@/live/webTrends'
import { useEdition } from '@/lib/edition'

const words = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w.length > 3))
const alike = (a: string, b: string) => {
  const x = words(a)
  const y = words(b)
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n >= 3
}

/**
 * The Brief from other outlets, for days with too few stories of ours: the edition's top three,
 * then the newest headline on each desk, one story each, newest first. Labelled as other outlets'
 * reporting; each opens its page here.
 */
function useWebBrief(on: boolean): { items: (Headline & { desk?: string })[]; fetchedAt: string | null; credit: { name: string; url: string } | null } {
  const edition = useHeadlines(undefined, 25)
  const tops = useDeskTops()
  if (!on) return { items: [], fetchedAt: null, credit: null }
  const picked: (Headline & { desk?: string })[] = []
  const add = (h: Headline, desk?: string) => {
    if (picked.length >= BRIEF_MAX || picked.some((p) => p.id === h.id || alike(p.title, h.title))) return
    picked.push({ ...h, desk })
  }
  for (const h of edition?.items.slice(0, 3) ?? []) add(h)
  for (const [desk, d] of Object.entries(tops?.desks ?? {})) if (d.items[0]) add(d.items[0], desk)
  for (const h of edition?.items.slice(3) ?? []) add(h)
  const times = [edition?.fetchedAt, ...Object.values(tops?.desks ?? {}).map((d) => d.fetchedAt)].filter((t): t is string => !!t).sort()
  return {
    items: picked.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')),
    fetchedAt: times[times.length - 1] ?? null,
    credit: edition?.credit ?? tops?.credit ?? null,
  }
}
import { useReadStories } from '@/lib/store'

export function BriefPage() {
  const stories = BRIEF_IDS.map(getStory).filter(Boolean) as Story[]
  // Fewer than three stories is not a brief.
  const empty = stories.length < BRIEF_MIN
  const [read] = useReadStories()
  const done = stories.filter((s) => read.includes(s.id)).length
  const next = stories.find((s) => !read.includes(s.id))
  const [country] = useEdition()
  const web = useWebBrief(empty)
  const webBrief = empty && web.items.length >= BRIEF_MIN

  return (
    <>
      <PageHeader
        title="The Brief"
        intro={webBrief ? `The latest from other outlets, in about two minutes. ${EDITION_DATE}.` : empty ? `The day’s most important stories, in about two minutes. ${EDITION_DATE}.` : `${stories.length} stories in about ${Math.max(1, Math.round(stories.length / 4))} minute${stories.length > 6 ? 's' : ''}. ${EDITION_DATE}.`}
        aside={
          webBrief ? (
            <div className="max-w-[34ch] border-l-2 border-signal pl-4 text-[14px] text-mirror-light xl:max-w-[62ch]">
              <b className="text-white">Not MirrorActu reporting.</b> We have too few stories of our own from the last two days for a brief, so this one is built from other outlets’ headlines{country.code === 'INT' ? '' : ` for ${country.name} and every desk`}.
              {web.fetchedAt && <span className="mt-1 block text-mirror">Updated <time dateTime={web.fetchedAt}>{ago(web.fetchedAt)}</time></span>}
            </div>
          ) : empty ? undefined : <div className="w-full lg:w-[300px] xl:w-full">
            <p className="text-[13px] text-mirror">Your progress</p>
            <p className="text-[26px] font-semibold tracking-[-0.02em] tabular-nums"><CountUp value={done} /> of {stories.length} read</p>
            <div role="progressbar" aria-valuemin={0} aria-valuemax={stories.length} aria-valuenow={done} aria-label="Brief stories read" className="mt-2 flex gap-1">
              {stories.map((s) => <i key={s.id} className={twMerge('block h-1.5 flex-1', read.includes(s.id) ? 'bg-signal' : 'bg-mirror/30')} />)}
            </div>
          </div>
        }
      />
      <Container className="grid gap-x-10 gap-y-8 pb-12 pt-4 lg:grid-cols-12 lg:pb-14">
        <ol className="min-w-0 lg:col-span-8 xl:col-span-12">
          {webBrief && (
            <>
              <li className="pb-1 pt-3"><NotOurs /></li>
              {web.items.map((h, i) => (
                <li key={h.id} data-reveal className="border-t border-rule first:border-t-0">
                  <div className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 py-4 sm:grid-cols-[40px_minmax(0,1fr)_176px] sm:gap-x-5 sm:py-5">
                    <span className="font-mono text-[13px] tabular-nums text-signal">{String(i + 1).padStart(2, '0')}</span>
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-[13px] font-semibold text-signal">{h.desk ? categoryName(h.desk as Story['cats'][number]) : 'Top headline'}</p>
                        <OutLink h={h} />
                      </div>
                      <h3 className="mb-1.5 mt-1 text-[21px] leading-[1.15] sm:text-[23px]" lang={h.lang ?? undefined}>
                        <Link to={newsPath(h.id)} className="group"><Hl>{h.title}</Hl></Link>
                      </h3>
                      {h.description && <p className="line-clamp-3 font-serif text-[17px] leading-[1.4] text-muted" lang={h.lang ?? undefined}>{h.description}</p>}
                      <div className="mt-1.5"><SourceLine h={h} /></div>
                    </div>
                    {h.image && (
                      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group col-start-2 mt-3 block sm:col-start-3 sm:mt-0">
                        <HeadlineImage h={h} ratio="aspect-[2/1] sm:aspect-[3/2]" />
                      </Link>
                    )}
                  </div>
                </li>
              ))}
              {web.credit && <li className="border-t border-rule"><Credit list={{ credit: web.credit, fetchedAt: web.fetchedAt, stale: false }} /></li>}
            </>
          )}
          {empty && !webBrief && (
            <li className="py-5 text-lg text-muted">
              <b className="mb-1.5 block text-2xl text-ink">No brief yet</b>
              The Brief appears once there are at least {BRIEF_MIN} important stories from the last two days. <Link to="/" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">Back to the front page</Link>
            </li>
          )}
          {!empty && stories.map((s, i) => {
            const isRead = read.includes(s.id)
            return (
              <React.Fragment key={s.id}>
                {i === 4 && <li className="border-t border-rule py-4 empty:hidden"><AdSlot format="infeed" slot={2} placement="The Brief, between stories four and five" /></li>}
                <li data-reveal className="border-t border-rule first:border-t-0">
                  <Link to={storyPath(s.id)} className="group grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 py-4 sm:grid-cols-[40px_minmax(0,1fr)_176px] sm:gap-x-5 sm:py-5">
                    <span className={twMerge('font-mono text-[13px] tabular-nums', isRead ? 'text-muted' : 'text-signal')}>{String(i + 1).padStart(2, '0')}</span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-3">
                        <Kicker story={s} />
                        {isRead && <span className="rounded-full bg-paper px-2 py-px text-[12px] font-semibold text-muted">Read</span>}
                      </div>
                      <h3 className={twMerge('mb-1.5 mt-1.5 text-[21px] leading-[1.15] sm:text-[23px]', isRead && 'text-muted')}><Hl>{s.h}</Hl></h3>
                      <p className="line-clamp-3 font-serif text-[17px] leading-[1.4] text-muted">{s.why}</p>
                    </div>
                    <StoryImage story={s} caption={false} ratio="aspect-[2/1] sm:aspect-[3/2]" className="col-start-2 mt-3 sm:col-start-3 sm:mt-0" />
                  </Link>
                </li>
              </React.Fragment>
            )
          })}
          {!empty && <li className="border-t-2 border-ink pt-5">
            {next ? (
              <ButtonLink to={storyPath(next.id)} className="max-w-full whitespace-normal text-left">{done ? 'Continue: ' : 'Start: '}{next.h.length > 48 ? next.h.slice(0, 46) + '…' : next.h}</ButtonLink>
            ) : (
              <p className="font-serif text-[24px] leading-tight">All {stories.length} read. You are up to date. <Link to="/" className="underline decoration-signal decoration-2 underline-offset-4">Back to your feed</Link></p>
            )}
          </li>}
        </ol>
        <RightRail className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8" wrap={(c) => <StickyRail>{c}</StickyRail>}>
          {/* Stays in view beside the list, and carries what is moving now, so the column is never an empty strip. */}
            <div className="mb-8 border-t-2 border-ink pt-3 empty:hidden"><LiveWire max={4} /></div>
            <AdSlot format="mpu" slot={1} placement="The Brief, right-hand column" className="mb-8" />
            <TrendingList max={6} />
            <MostLiked max={4} className="mb-0" />
        </RightRail>
      </Container>
    </>
  )
}
