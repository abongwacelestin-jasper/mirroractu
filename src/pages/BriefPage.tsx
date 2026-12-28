import React from 'react'
import { Link } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { ComingUp, Numbers, Searches, SearchesNote } from '@/components/brief/BriefFigures'
import { BriefSkeleton, DeskByDesk, OurStories, TopNews } from '@/components/brief/BriefNews'
import { CaughtUp, Chapter, Contents, ListenBrief } from '@/components/brief/parts'
import { Credit, NotOurs } from '@/components/feed/Headlines'
import { MoreToRead } from '@/components/feed/MoreToRead'
import { useMinute } from '@/components/feed/PostCard'
import { Container, LiveDot, PageHeader } from '@/components/ui'
import { EDITION_DATE } from '@/data'
import { BriefPart, newSince, useBrief, useLastBrief } from '@/live/brief'
import { useEdition } from '@/lib/edition'
import { ago } from '@/live/webTrends'

/*
 * The Brief: the day in a few numbered parts, each made of things the site already has and each
 * credited to where it came from. See src/live/brief.ts for what goes in it. The page is the full
 * width of the site, picture-led, and ends by leading on into the endless feed.
 */
export function BriefPage() {
  useMinute()
  const brief = useBrief()
  const { news, figures, ours, parts, headlines, minutes, asOf } = brief
  const [country] = useEdition()
  const last = useLastBrief()
  const fresh = newSince(headlines, last.at)
  const of = parts.length
  const n = (part: BriefPart) => parts.indexOf(part) + 1
  const has = (part: BriefPart) => parts.includes(part)
  const outlets = new Set(headlines.map((h) => h.source.name ?? h.url)).size
  const time = asOf ? new Date(asOf).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null
  const loading = !news.settled && !has('top') && !has('ours')
  const list = news.credit ? { credit: news.credit, fetchedAt: news.fetchedAt, stale: news.stale } : null

  return (
    <>
      <PageHeader
        title="The Brief"
        intro={of ? `${of} ${of === 1 ? 'thing' : 'things'}, about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}. ${EDITION_DATE}.` : `The day in about two minutes. ${EDITION_DATE}.`}
        aside={
          of ? (
            <div className="w-full min-w-0 lg:w-[440px]">
              <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                {time && asOf && (
                  <p className="flex items-center gap-2 text-[13.5px] text-mirror-light">
                    <LiveDot live={!news.stale} />
                    <span>As of <time dateTime={asOf} className="font-semibold text-white tabular-nums">{time}</time>{country.code === 'INT' ? '' : `, ${country.name} edition`}</span>
                  </p>
                )}
                <ListenBrief items={headlines} className="lg:ml-auto" />
              </div>
              <Contents parts={parts} />
              {last.at && fresh > 0 && (
                <p className="mt-2.5 text-[13px] text-mirror-light">
                  <b className="font-semibold text-white tabular-nums">{fresh}</b>{` new ${fresh === 1 ? 'headline' : 'headlines'} since you last finished it, ${ago(last.at)}.`}
                </p>
              )}
            </div>
          ) : undefined
        }
      />
      <Container className="pb-4 pt-5 lg:pt-7">
        {loading && <BriefSkeleton />}

        {has('ours') && (
          <Chapter part="ours" n={n('ours')} of={of} note="Reported and checked by MirrorActu">
            <OurStories stories={ours} />
          </Chapter>
        )}

        {has('top') && (
          <Chapter part="top" n={n('top')} of={of} note={news.fetchedAt ? <>Updated <time dateTime={news.fetchedAt}>{ago(news.fetchedAt)}</time></> : undefined}>
            <NotOurs small className="mb-4" />
            <TopNews items={news.top} />
          </Chapter>
        )}

        {has('desks') && (
          <Chapter part="desks" n={n('desks')} of={of} note="The newest on each desk, newest first">
            {!has('top') && <NotOurs small className="mb-2" />}
            <DeskByDesk items={news.desks} images={news.images} />
            {list && <Credit list={list} className="mt-3" />}
          </Chapter>
        )}

        {(has('top') || has('desks')) && <div className="pb-6 empty:hidden"><AdSlot format="infeed" slot={2} placement="The Brief, after the headlines" /></div>}

        {figures.searches && (
          <Chapter part="searches" n={n('searches')} of={of} note={<SearchesNote searches={figures.searches} />} to="/trends" linkLabel="Every trend">
            <Searches searches={figures.searches} />
          </Chapter>
        )}

        {has('numbers') && (
          <Chapter part="numbers" n={n('numbers')} of={of} note="Live figures, each from the source named under it" to="/live" linkLabel="Live data">
            <Numbers figures={figures} />
          </Chapter>
        )}

        {/* The advert that sat in the old right-hand column, now in the flow between the figures and what is next. */}
        {(has('numbers') || figures.searches) && <div className="flex justify-center pb-6 empty:hidden"><AdSlot format="mpu" slot={1} placement="The Brief, between the numbers and what is coming up" /></div>}

        {has('next') && (
          <Chapter part="next" n={n('next')} of={of} note="Soonest first, in your own time zone" to="/coming-up" linkLabel="Everything coming up">
            <ComingUp items={figures.next} />
          </Chapter>
        )}

        {of > 0 && !loading && <CaughtUp parts={of} headlines={headlines.length} outlets={outlets} asOf={asOf} />}

        {!of && !loading && (
          <p className="border-t-2 border-ink py-6 font-serif text-[22px] leading-snug">
            Today’s Brief is being put together: its sources have not answered yet.{' '}
            <Link to="/" className="underline decoration-signal decoration-2 underline-offset-4">The front page has what is in so far</Link>.
          </p>
        )}
      </Container>
      {of > 0 && !loading && <MoreToRead id="brief" exclude={headlines.map((h) => h.id)} />}
    </>
  )
}
