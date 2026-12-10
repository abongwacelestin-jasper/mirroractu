import React from 'react'
import { WebTrends } from '@/components/feed/WebTrends'
import { HeadlineImage, Headlines, HeadlinesStage, NotOurs, SourceLine } from '@/components/feed/Headlines'
import { Link } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { Feed } from '@/components/feed/Feed'
import { NearYou } from '@/components/feed/NearYou'
import { DeskStrip, HappeningRail, YourRail } from '@/components/feed/Rails'
import { LiveWire, MarketTicker } from '@/components/live/LiveFeed'
import { useMarkets } from '@/live/feed'
import { LiveHub } from '@/components/live/LiveHub'
import { StoryImage } from '@/components/story/StoryImage'
import { Kicker, Ledger } from '@/components/story/StoryParts'
import { Container, DeskHeading, Hl, MonoDate, TextLink } from '@/components/ui'
import { CountUp } from '@/components/ui/CountUp'
import { StickyRail } from '@/components/ui/StickyRail'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
import { CATEGORIES, EDITION_DATE, STORIES, frontPage, isFresh, longDate, newestStory, sectionPath, storiesIn, storyDate, storyPath } from '@/data'
import { newsPath, useDeskTops, useHeadlines } from '@/live/headlines'
import { ago } from '@/live/webTrends'

/** How many of the edition's headlines lead the front page when our own stories are old. */
const STAGE_HEADLINES = 7

export function HomePage() {
  // The lead and the stories beside it: the editor's choice (Edition, in the dashboard), otherwise the newest.
  const { lead, rail } = frontPage()
  const hasQuotes = useMarkets().length > 0
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
  const totals = STORIES.reduce((t, s) => ({ ok: t.ok + s.ok.length, open: t.open + s.un.length }), { ok: 0, open: 0 })
  // Newest first, nothing old presented as current: when our newest story is older than
  // STALE_AFTER_HOURS, the freshest headlines from other outlets lead, and our stories follow
  // under a dated heading, without their counts.
  const newest = newestStory()
  const fresh = isFresh(newest)
  const edition = useHeadlines(undefined, 25)
  const webLead = !fresh && !!edition?.configured && edition.items.length > 0
  const tops = useDeskTops()

  return (
    <>
      {/* Stage: the lead story split down the mirror axis */}
      <section className="bg-ink text-white">
        <Container className="pt-6 lg:pt-14">
          <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3 border-b border-rule-dark pb-5 lg:gap-y-5 lg:pb-8">
            <p className="font-serif text-[clamp(46px,10.5vw,160px)] leading-[0.88] tracking-[-0.03em]">
              <span className="rise inline-block">Today,</span>{' '}
              <em style={{ '--rise-delay': '140ms' } as React.CSSProperties} className="rise inline-block text-mirror">reflected</em>
              <span style={{ '--rise-delay': '320ms' } as React.CSSProperties} className="rise inline-block text-signal">.</span>
            </p>
            <p className="text-[14px] text-mirror-light lg:max-w-[26ch] lg:pb-2 lg:text-[15px]">
              {/* The counts only while our stories are current; an empty or older edition shows just the date. */}
              {fresh && STORIES.length > 0 && (
                <>
                  <b className="font-semibold text-white"><CountUp value={STORIES.length} /> stories</b> tracked, with{' '}
                  <b className="font-semibold text-white"><CountUp value={totals.ok} /> facts confirmed</b> and{' '}
                  <b className="font-semibold text-signal"><CountUp value={totals.open} /> still open</b>.{' '}
                </>
              )}
              {EDITION_DATE}.{' '}
              <button type="button" onClick={openEdition} className="whitespace-nowrap font-semibold text-white underline decoration-signal decoration-2 underline-offset-4">
                {country.name} edition
              </button>
            </p>
          </div>
        </Container>
        {webLead ? (
          <HeadlinesStage list={edition!} count={STAGE_HEADLINES} />
        ) : !lead ? (
          <Container className="grid gap-y-7 pb-10 pt-8 lg:grid-cols-12 lg:gap-x-8 lg:pb-14 lg:pt-10">
            <div className="lg:col-span-7">
              <h1 className="text-[clamp(30px,3.4vw,48px)] leading-none tracking-[-0.035em]">No stories yet</h1>
              <p className="mt-4 max-w-[34em] font-serif text-[20px] leading-[1.25] text-mirror-light sm:text-[23px]">
                The newsroom has not published anything in this edition yet. Stories appear here as soon as editors publish them.
              </p>
            </div>
            <LiveWire dark max={3} className="border-t border-rule-dark pt-5 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0" />
          </Container>
        ) : (
        <Container className="grid gap-y-7 pb-8 pt-6 lg:grid-cols-12 lg:gap-x-8 lg:pb-14 lg:pt-10">
          <div className="min-w-0 lg:col-span-5">
            {!fresh && <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-signal">Earlier from MirrorActu · {longDate(lead.d)}</p>}
            <Kicker story={lead} dark className="text-sm" />
            <h1 className="mb-4 mt-3 text-[clamp(32px,3.9vw,60px)] leading-none tracking-[-0.035em] lg:my-[18px] lg:mb-[22px]">
              <Link to={storyPath(lead.id)} className="decoration-signal decoration-[3px] underline-offset-8 hover:underline">
                {lead.h}
              </Link>
            </h1>
            <p className="max-w-[34em] font-serif text-[20px] leading-[1.25] text-mirror-light sm:text-[25px]">{lead.st}</p>
            <Link to={storyPath(lead.id)} className="group mt-5 block lg:mt-8">
              <StoryImage story={lead} eager linkCredit={false} className="[&_figcaption]:text-mirror" />
            </Link>
          </div>
          {/* Phones get the count and a link; the full ledger is one tap away on the story. */}
          <Link to={storyPath(lead.id)} className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-rule-dark py-3 text-[14px] lg:hidden">
            <span className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block size-2.5 bg-white" />{lead.ok.length} confirmed</span>
            <span className="flex items-center gap-1.5 text-mirror"><i aria-hidden="true" className="hatch inline-block size-2.5" />{lead.un.length} still open</span>
            <span className="ml-auto font-semibold text-signal">See both sides →</span>
          </Link>
          <div className="hidden min-w-0 lg:col-span-4 lg:block lg:border-l lg:border-rule-dark lg:pl-8">
            <Ledger confirmed={lead.ok.slice(0, 3)} open={lead.un} dark stacked />
          </div>
          <aside aria-label="Also leading" className="min-w-0 lg:col-span-3 lg:border-l lg:border-rule-dark lg:pl-8">
            <p className="mb-1.5 text-sm text-mirror">{fresh ? 'Also leading today' : 'Also from MirrorActu'}</p>
            {rail.map((s, i) => (
              <Link key={s.id} to={storyPath(s.id)} className={`group grid grid-cols-[116px_minmax(0,1fr)] items-start gap-x-3.5 py-4 lg:block lg:py-5 ${i === 0 ? 'pt-2.5' : 'border-t border-rule-dark'}`}>
                <StoryImage story={s} caption={false} ratio="aspect-[4/3] lg:aspect-[2/1]" className="lg:mb-3.5" />
                <div>
                  <Kicker story={s} dark />
                  <h3 className="mt-1.5 text-[18px] leading-[1.16] lg:mt-2 lg:text-[21px]"><Hl>{s.h}</Hl></h3>
                </div>
              </Link>
            ))}
            <LiveWire dark max={3} className="hidden border-t border-rule-dark pt-5 lg:block" />
          </aside>
        </Container>
        )}
        {hasQuotes && (
          <div className="border-t border-rule-dark">
            <Container>
              <MarketTicker />
            </Container>
          </div>
        )}
      </section>

      <Container className="pt-5 lg:pt-8">
        <AdSlot format="leaderboard" slot={0} placement="the front page, under the lead story" />
      </Container>

      {/* Other outlets' headlines for the reader's edition (GNews), labelled as not our reporting. High on the page so
          the front page is current between our own stories. Hidden until the API has a list. */}
      <Headlines skip={webLead ? STAGE_HEADLINES : 0} />

      {/* The feed: your corner on the left, the stories in the middle, what is happening on the right.
          Left out while nothing is published: the stage above already says so, and live data comes next. */}
      {/* Our stories, once they are no longer the newest thing on the page: under a dated heading. */}
      {STORIES.length > 0 && !fresh && newest && (
        <Container className="pt-10">
          <div className="border-t-2 border-ink pt-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">Our newest story is from {longDate(newest.d)}</p>
            <h2 className="mt-1 text-[clamp(26px,3vw,34px)] font-extrabold tracking-[-0.035em]">Earlier from MirrorActu</h2>
            <p className="mt-1 max-w-[60ch] text-[14.5px] text-muted">Our own reporting, newest first. Each story is dated; its facts and figures are as of that date.</p>
          </div>
        </Container>
      )}
      {STORIES.length > 0 && <Container className="grid gap-x-10 pb-14 pt-5 lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[260px_minmax(0,1fr)_340px]">
        <aside aria-label="Your edition" className="hidden xl:block">
          <StickyRail offset={92}><YourRail /></StickyRail>
        </aside>
        <div className="min-w-0">
          <NearYou />
          <div className="xl:hidden"><DeskStrip /></div>
          <Feed />
        </div>
        <aside aria-label="Happening now" className="mt-10 lg:mt-0">
          <StickyRail offset={92} from={1024}><HappeningRail /></StickyRail>
        </aside>
      </Container>}

      <section className="bg-paper py-[52px] lg:py-[72px]">
        <Container>
          <DeskHeading title="Live data" to="/live" linkLabel="Open live data" />
          <LiveHub />
        </Container>
      </section>

      {/* Every desk: our newest story while it is current, otherwise the desk's newest headline from other
          outlets (labelled), otherwise our last story with its date. A desk with nothing at all is left out. */}
      {(STORIES.length > 0 || (tops && Object.keys(tops.desks).length > 0)) && <section className="py-[52px] lg:py-[72px]">
        <Container>
          <DeskHeading title="Every desk" />
          <ul className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {CATEGORIES.map((c) => {
              const list = storiesIn(c.id)
              const web = tops?.desks[c.id]
              const top = web?.items[0]
              const name = (
                <span className="text-[40px] font-extrabold leading-[0.95] tracking-[-0.04em] transition-colors duration-150 group-hover:text-signal">{c.name}</span>
              )
              if (!isFresh(list[0]) && top) {
                return (
                  <li data-reveal key={c.id} className="flex min-w-0 flex-col">
                    <Link to={newsPath(top.id)} tabIndex={-1} aria-hidden="true" className="group block">
                      <HeadlineImage h={top} ratio="aspect-[3/2]" />
                    </Link>
                    <Link to={sectionPath(c.id)} className="group mt-4 border-t border-ink pt-3">{name}</Link>
                    <p className="mb-4 mt-2 text-[15px] text-muted">{c.blurb}</p>
                    <div className="mt-auto border-t border-rule pt-3.5">
                      <MonoDate className="text-signal">From other outlets{web?.fetchedAt ? ` · updated ${ago(web.fetchedAt)}` : ''}</MonoDate>
                      <Link to={newsPath(top.id)} className="group mt-1.5 block text-[17px] font-semibold leading-[1.25] tracking-[-0.01em]" lang={top.lang ?? undefined}><Hl>{top.title}</Hl></Link>
                      <div className="mt-1"><SourceLine h={top} small /></div>
                      {list[0] && <Link to={storyPath(list[0].id)} className="mt-2 block text-[13px] text-muted underline decoration-rule underline-offset-4 hover:text-ink">Our last {c.name} story: {storyDate(list[0], true)}</Link>}
                    </div>
                  </li>
                )
              }
              if (!list.length) return null
              return (
                <li data-reveal key={c.id} className="flex min-w-0 flex-col">
                  <Link to={storyPath(list[0].id)} className="group block">
                    <StoryImage story={list.find((s) => s.cats[0] === c.id) ?? list[0]} caption={false} ratio="aspect-[3/2]" />
                  </Link>
                  <Link to={sectionPath(c.id)} className="group mt-4 border-t border-ink pt-3">{name}</Link>
                  <p className="mb-4 mt-2 text-[15px] text-muted">{c.blurb}</p>
                  <Link to={storyPath(list[0].id)} className="group mt-auto border-t border-rule pt-3.5">
                    <MonoDate className={isFresh(list[0]) ? 'text-signal' : 'text-muted'}>{isFresh(list[0]) ? 'Latest' : 'Earlier'} · {storyDate(list[0], true)}</MonoDate>
                    <span className="mt-1.5 block text-[17px] font-semibold leading-[1.25] tracking-[-0.01em]"><Hl>{list[0].h}</Hl></span>
                  </Link>
                </li>
              )
            })}
          </ul>
          {tops && Object.keys(tops.desks).length > 0 && <div className="mt-8 max-w-[70ch]"><NotOurs small /></div>}
        </Container>
      </section>}

      {/* Live from outside sources, for the reader's country. Shown only once the API has lists. */}
      <WebTrends level="country" />

      <section className="bg-paper py-[52px] lg:py-[72px]">
        <Container className="grid gap-10 lg:grid-cols-12 lg:gap-x-8">
          <h2 className="font-serif text-[clamp(34px,3.8vw,52px)] font-normal leading-[1.05] tracking-[-0.015em] lg:col-span-6">
            Every story shows what is confirmed, what is still open, and where it came from.
          </h2>
          <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-3 lg:col-span-6 lg:grid-cols-1 xl:grid-cols-3">
            {[
              ['Sources you can open', 'Up to three per story, each labelled with the part it plays.'],
              ['Editors decide sensitive stories', 'Elections, conflict, health and money claims need a named editor.'],
              ['Corrections stay visible', 'Stories keep their version history. Nothing is quietly rewritten.'],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="border-t border-ink pt-3.5 text-lg font-semibold">{t}</dt>
                <dd className="mt-1 text-muted">{d}</dd>
              </div>
            ))}
            <p className="sm:col-span-3 lg:col-span-1 xl:col-span-3"><TextLink to="/how-we-work">How we work</TextLink></p>
          </dl>
        </Container>
      </section>
    </>
  )
}
