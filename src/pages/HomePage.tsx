import React from 'react'
import { WebTrends } from '@/components/feed/WebTrends'
import { ForYouStrip } from '@/components/feed/ForYouStrip'
import { HeadlineImage, HeadlineMenu, Headlines, HeadlinesStage, NotOurs, OutLink, SourceLine, TimelineRow } from '@/components/feed/Headlines'
import { Link } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { Feed } from '@/components/feed/Feed'
import { NearYou } from '@/components/feed/NearYou'
import { DeskStrip, HappeningRail } from '@/components/feed/Rails'
import { RightRail } from '@/components/layout/Shell'
import { LiveWire, MarketTicker } from '@/components/live/LiveFeed'
import { useMarkets } from '@/live/feed'
import { LiveHub } from '@/components/live/LiveHub'
import { Pulse } from '@/components/live/Pulse'
import { StoryImage, hasPhoto } from '@/components/story/StoryImage'
import { Kicker, Ledger, OursMark } from '@/components/story/StoryParts'
import { Container, DeskHeading, Hl, LiveDot, TextLink } from '@/components/ui'
import { CountUp } from '@/components/ui/CountUp'
import { StickyRail } from '@/components/ui/StickyRail'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
import { CATEGORIES, EDITION_DATE, STORIES, Story, frontPage, isFresh, longDate, newestStory, sectionPath, storiesIn, storyDate, storyPath } from '@/data'
import { Headline, newsPath, useDeskTops, useHeadlines } from '@/live/headlines'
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
      {/* Stage: the dateline, then the lead split down the mirror axis */}
      <section className="bg-ink text-white">
        <Container>
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-b border-rule-dark py-3.5 text-[13px] text-mirror lg:py-4">
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="font-serif text-[19px] italic font-light text-white lg:text-[21px]">Today, reflected.</span>
              <span>{EDITION_DATE}</span>
              <button type="button" onClick={openEdition} className="font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-4 hover:text-white">
                {country.name} edition
              </button>
            </p>
            <p className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {/* The counts only while our stories are current; an empty or older edition shows just the date. */}
              {fresh && STORIES.length > 0 && (
                <span>
                  <b className="font-semibold text-white"><CountUp value={STORIES.length} /> stories</b> tracked,{' '}
                  <b className="font-semibold text-white"><CountUp value={totals.ok} /> facts confirmed</b>,{' '}
                  <b className="font-semibold text-signal"><CountUp value={totals.open} /> still open</b>
                </span>
              )}
              {edition?.fetchedAt && (
                <span className="flex items-center gap-2"><LiveDot live={!edition.stale} /> Updated <time dateTime={edition.fetchedAt}>{ago(edition.fetchedAt)}</time></span>
              )}
            </p>
          </div>
        </Container>
        {webLead ? (
          <HeadlinesStage list={edition!} count={STAGE_HEADLINES} />
        ) : !lead ? (
          <Container className="grid gap-y-7 pb-10 pt-8 lg:grid-cols-12 lg:gap-x-8 lg:pb-14 lg:pt-10 xl:grid-cols-1 xl:pb-7 xl:pt-6">
            <div className="lg:col-span-7 xl:col-span-1">
              <h1 className="text-[clamp(30px,3.4vw,48px)] leading-none tracking-[-0.035em] xl:text-[38px]">No stories yet</h1>
              <p className="mt-4 max-w-[34em] font-serif text-[20px] leading-[1.25] text-mirror-light sm:text-[23px]">
                The newsroom has not published anything in this edition yet. Stories appear here as soon as editors publish them.
              </p>
            </div>
            <LiveWire dark max={3} className="border-t border-rule-dark pt-5 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0 xl:col-span-1 xl:border-l-0 xl:border-t xl:pl-0 xl:pt-5" />
          </Container>
        ) : (
        <Container className="grid gap-y-7 pb-8 pt-6 lg:grid-cols-12 lg:gap-x-8 lg:pb-14 lg:pt-10 xl:gap-y-6 xl:pb-7 xl:pt-6">
          <div className="min-w-0 lg:col-span-5 xl:col-span-12">
            {!fresh && <p className="mb-2 kicker text-signal">Earlier from MirrorActu, {longDate(lead.d)}</p>}
            <Kicker story={lead} dark className="text-sm" />
            <h1 className="mb-4 mt-3 text-[clamp(32px,3.9vw,60px)] leading-none tracking-[-0.035em] lg:my-[18px] lg:mb-[22px] xl:my-3 xl:mb-4 xl:text-[38px] xl:leading-[1.04]">
              <Link to={storyPath(lead.id)} className="decoration-signal decoration-[3px] underline-offset-8 hover:underline">
                {lead.h}
              </Link>
            </h1>
            <p className="max-w-[34em] font-serif text-[20px] leading-[1.25] text-mirror-light sm:text-[25px] xl:max-w-none xl:text-[21px] xl:leading-[1.3]">{lead.st}</p>
            <Link to={storyPath(lead.id)} className="group mt-5 block lg:mt-8 xl:mt-5">
              <StoryImage story={lead} eager linkCredit={false} className="[&_figcaption]:text-mirror" />
            </Link>
          </div>
          {/* Phones get the count and a link; the full ledger is one tap away on the story. */}
          <Link to={storyPath(lead.id)} className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-rule-dark py-3 text-[14px] lg:hidden">
            <span className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block size-2.5 bg-white" />{lead.ok.length} confirmed</span>
            <span className="flex items-center gap-1.5 text-mirror"><i aria-hidden="true" className="hatch inline-block size-2.5" />{lead.un.length} still open</span>
            <span className="ml-auto font-semibold text-signal underline decoration-2 underline-offset-4">See both sides</span>
          </Link>
          <div className="hidden min-w-0 lg:col-span-4 lg:block lg:border-l lg:border-rule-dark lg:pl-8 xl:col-span-12 xl:border-l-0 xl:border-t xl:pl-0 xl:pt-5">
            <Ledger confirmed={lead.ok.slice(0, 3)} open={lead.un} dark stacked />
          </div>
          <aside aria-label="Also leading" className="min-w-0 lg:col-span-3 lg:border-l lg:border-rule-dark lg:pl-8 xl:col-span-12 xl:border-l-0 xl:border-t xl:pl-0 xl:pt-5">
            <p className="mb-1.5 text-sm text-mirror xl:mb-1">{fresh ? 'Also leading today' : 'Also from MirrorActu'}</p>
            {rail.map((s, i) => (
              <Link key={s.id} to={storyPath(s.id)} className={`group grid grid-cols-[116px_minmax(0,1fr)] items-start gap-x-3.5 py-4 lg:block lg:py-5 xl:grid xl:grid-cols-[minmax(0,30%)_minmax(0,1fr)] xl:gap-x-5 xl:py-4 ${i === 0 ? 'pt-2.5 xl:pt-3' : 'border-t border-rule-dark'} ${i === rail.length - 1 ? 'xl:pb-0' : ''}`}>
                <StoryImage story={s} caption={false} ratio="aspect-[4/3] lg:aspect-[2/1] xl:aspect-[16/9]" className="lg:mb-3.5 xl:mb-0" />
                <div>
                  <Kicker story={s} dark />
                  <h3 className="mt-1.5 text-[18px] leading-[1.16] lg:mt-2 lg:text-[21px] xl:text-[20px]"><Hl>{s.h}</Hl></h3>
                </div>
              </Link>
            ))}
            <LiveWire dark max={3} className="hidden border-t border-rule-dark pt-5 lg:block xl:hidden" />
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
        <Pulse />
      </section>

      {edition && edition.items.length >= 3 && (
        <Container className="max-lg:px-0 lg:pt-6">
          <ForYouStrip items={edition.items} />
        </Container>
      )}
      <Container>
        <AdSlot format="leaderboard" slot={0} placement="the front page, under the lead story" className="mt-5 lg:mt-8" />
      </Container>

      {/* Other outlets' headlines for the reader's edition (GNews), labelled as not our reporting. High on the page so
          the front page is current between our own stories. Hidden until the API has a list. */}
      <Headlines skip={webLead ? STAGE_HEADLINES : 0} />

      {/* The feed: your corner on the left, the stories in the middle, what is happening on the right.
          Left out while nothing is published: the stage above already says so, and live data comes next. */}
      {/* Our stories, once they are no longer the newest thing on the page: under a dated heading. */}
      {STORIES.length > 0 && !fresh && newest && (
        <Container className="pt-8 lg:pt-10">
          <DeskHeading
            title="Earlier from MirrorActu"
            note={<>Our own reporting, newest first. Our newest story is from {longDate(newest.d)}; each story is dated, and its facts and figures are as of that date.</>}
            className="mb-0 lg:mb-0"
          />
        </Container>
      )}
      {STORIES.length > 0 && <Container className="grid gap-x-10 pb-10 pt-4 lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-1">
        <div className="min-w-0">
          <NearYou />
          <div className="xl:hidden"><DeskStrip /></div>
          <Feed />
        </div>
        <RightRail aria-label="Happening now" className="mt-10 lg:mt-0" defaults="first" wrap={(c) => <StickyRail offset={92} from={1024}>{c}</StickyRail>}>
          <HappeningRail />
        </RightRail>
      </Container>}

      <section className="bg-paper py-9 lg:py-12">
        <Container>
          <DeskHeading title="Live data" to="/live" linkLabel="Open live data" />
          <LiveHub />
        </Container>
      </section>

      {/* Every desk, one row each: our newest story while it is current, otherwise the desk's newest headlines
          from other outlets (labelled), with our last story on the desk and its date. A desk with nothing is left out. */}
      {(STORIES.length > 0 || (tops && Object.keys(tops.desks).length > 0)) && <section aria-labelledby="every-desk" className="py-9 lg:py-12">
        <Container>
          <DeskHeading id="every-desk" title="Every desk" note="The newest on each desk, ours marked with the MirrorActu sign and other outlets’ with the scan-line sign." />
          <ul className="border-b border-rule">
            {CATEGORIES.map((c) => {
              const list = storiesIn(c.id)
              const web = tops?.desks[c.id]
              const ours = isFresh(list[0]) ? list[0] : undefined
              const items = web?.items ?? []
              if (!ours && !items.length && !list.length) return null
              const head = (
                <div className="min-w-0 lg:col-span-3 xl:col-span-12">
                  <span aria-hidden="true" className="mb-2 block h-[3px] w-6 bg-ink motion-safe:transition-[width,background-color] motion-safe:duration-300 group-hover/desk:w-12 group-hover/desk:bg-signal" />
                  <Link to={sectionPath(c.id)} className="group inline-block">
                    <h3 className="text-[clamp(26px,2.3vw,34px)] font-bold leading-[0.95] tracking-[-0.04em] xl:text-[28px] transition-colors duration-150 group-hover:text-signal-deep">{c.name}</h3>
                  </Link>
                  <p className="mt-1.5 max-w-[30ch] text-[14px] leading-snug text-muted xl:max-w-none">{c.blurb}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
                    {web?.fetchedAt && <span className="flex items-center gap-1.5"><LiveDot live={!web.stale} /> Updated {ago(web.fetchedAt)}</span>}
                    <TextLink to={sectionPath(c.id)} className="text-[13.5px] text-ink">All {c.name}</TextLink>
                  </div>
                </div>
              )
              const listed = items.slice(ours ? 0 : 1, ours ? 3 : 5)
              return (
                <li data-reveal key={c.id} className="group/desk grid gap-x-8 gap-y-4 border-t border-rule py-5 lg:grid-cols-12 lg:py-6">
                  {head}
                  <div className="grid min-w-0 gap-x-8 gap-y-3 md:grid-cols-2 lg:col-span-9 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] xl:col-span-12 xl:grid-cols-1 xl:gap-y-4">
                    {ours ? (
                      <OurStoryCard story={ours} image={list.find((s) => s.cats[0] === c.id) ?? ours} />
                    ) : (
                      items[0] && <DeskLead h={items[0]} />
                    )}
                    <div className="flex min-w-0 flex-col">
                      {listed.length > 0 && (
                        <ol className="border-t border-rule md:-mt-3.5 md:border-t-0 xl:mt-0 xl:border-t">
                          {listed.map((h) => <TimelineRow key={h.id} h={h} />)}
                        </ol>
                      )}
                      {!ours && list[0] && (
                        <Link to={storyPath(list[0].id)} className="group mt-2 block rounded-[var(--radius-media)] bg-paper px-3.5 py-3 transition-colors duration-150 hover:bg-paper-2">
                          <span className="flex items-center gap-2 text-[12.5px] text-muted">
                            <OursMark label className="font-semibold text-ink" />
                            <span>Our last {c.name} story, {storyDate(list[0], true)}</span>
                          </span>
                          <span className="mt-1 block text-[15.5px] font-semibold leading-[1.3] tracking-[-0.01em]"><Hl>{list[0].h}</Hl></span>
                        </Link>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          {tops && Object.keys(tops.desks).length > 0 && <div className="mt-4 max-w-[70ch]"><NotOurs small /></div>}
        </Container>
      </section>}

      {/* Live from outside sources, for the reader's country. Shown only once the API has lists. */}
      <WebTrends level="country" />

      <section className="bg-paper py-9 lg:py-12">
        <Container className="grid gap-7 lg:grid-cols-12 lg:gap-x-8">
          <h2 data-reveal="left" className="font-serif text-[clamp(28px,3vw,42px)] font-normal leading-[1.08] tracking-[-0.015em] lg:col-span-6 xl:col-span-12 xl:max-w-none xl:text-[30px]">
            Every story shows what is confirmed, what is still open, and where it came from.
          </h2>
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3 lg:col-span-6 lg:grid-cols-1 xl:col-span-12">
            {[
              ['Sources you can open', 'Up to three per story, each labelled with the part it plays.'],
              ['Editors decide sensitive stories', 'Elections, conflict, health and money claims need a named editor.'],
              ['Corrections stay visible', 'Stories keep their version history. Nothing is quietly rewritten.'],
            ].map(([t, d]) => (
              <div data-reveal key={t}>
                <dt className="border-t border-ink pt-3 text-[17px] font-semibold">{t}</dt>
                <dd className="mt-1 text-muted">{d}</dd>
              </div>
            ))}
            <p className="sm:col-span-3 lg:col-span-1"><TextLink to="/how-we-work">How we work</TextLink></p>
          </dl>
        </Container>
      </section>
    </>
  )
}

/** One of our own stories, compact: its picture beside our mark, the desk and date, the headline. */
function OurStoryCard({ story, image }: { story: Story; image: Story }) {
  const pic = hasPhoto(image)
  return (
    <Link to={storyPath(story.id)} className={`group grid min-w-0 items-start gap-x-4 ${pic ? 'grid-cols-[120px_minmax(0,1fr)] sm:grid-cols-[150px_minmax(0,1fr)]' : ''}`}>
      {pic && <StoryImage story={image} caption={false} ratio="aspect-[4/3]" />}
      <span className="min-w-0">
        <Kicker story={story} />
        <span className="mt-1.5 block text-[18px] font-bold leading-[1.2] tracking-[-0.02em]"><Hl>{story.h}</Hl></span>
        <span className="mt-1.5 line-clamp-2 block text-[14.5px] text-muted">{story.st}</span>
      </span>
    </Link>
  )
}

/** A desk's newest headline from another outlet, compact: the outlet's picture beside its headline and a line of its summary. */
function DeskLead({ h }: { h: Headline }) {
  return (
    <article className="grid min-w-0 grid-cols-[120px_minmax(0,1fr)] items-start gap-x-4 sm:grid-cols-[150px_minmax(0,1fr)]">
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block">
        <HeadlineImage h={h} ratio="aspect-[4/3]" />
      </Link>
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-2">
          <SourceLine h={h} icon />
          <span className="-my-1 flex flex-none items-center gap-0.5"><OutLink h={h} /><HeadlineMenu h={h} /></span>
        </div>
        <h4 className="mt-1.5 text-[18px] font-bold leading-[1.2] tracking-[-0.02em]">
          <Link to={newsPath(h.id)} className="group" data-track="headline:open" lang={h.lang ?? undefined}>
            <Hl>{h.title}</Hl>
            <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
          </Link>
        </h4>
        {h.description && <p className="mt-1 line-clamp-2 font-serif text-[15px] leading-[1.4] text-muted" lang={h.lang ?? undefined}>{h.description}</p>}
      </div>
    </article>
  )
}
