import React, { useEffect, useMemo } from 'react'
import { EveryDesk } from '@/components/feed/EveryDesk'
import { WebTrends } from '@/components/feed/WebTrends'
import { ForYouStrip } from '@/components/feed/ForYouStrip'
import { Headlines, HeadlinesStage } from '@/components/feed/Headlines'
import { Link } from 'react-router-dom'

import { FromOutlets } from '@/components/home/FromOutlets'
import { InPictures } from '@/components/home/InPictures'
import { JustIn } from '@/components/home/JustIn'
import { MostReported } from '@/components/feed/MostReported'
import { Latest } from '@/components/home/Latest'
import { KeepReading } from '@/components/home/KeepReading'
import { HomeRestore, Late } from '@/components/home/restore'
import { markShown } from '@/components/home/shown'
import { Sources } from '@/components/home/Sources'
import { TodaysQuestion } from '@/components/home/TodaysQuestion'
import { StageWait, TrendingStage, stageTrends, useTrendingNow } from '@/components/home/TrendingStage'
import { usePhone } from '@/components/home/usePhone'
import { FollowInvite, YourDesks } from '@/components/home/YourDesks'

import { AdSlot } from '@/components/ads/AdSlot'
import { Feed } from '@/components/feed/Feed'
import { NearYou } from '@/components/feed/NearYou'
import { DeskStrip, HappeningRail, YourRail } from '@/components/feed/Rails'
import { LiveWire, MarketTicker } from '@/components/live/LiveFeed'
import { useMarkets } from '@/live/feed'
import { LiveHub } from '@/components/live/LiveHub'
import { Pulse } from '@/components/live/Pulse'
import { StoryImage } from '@/components/story/StoryImage'
import { Kicker, Ledger } from '@/components/story/StoryParts'
import { Container, DeskHeading, Hl, LiveDot, TextLink } from '@/components/ui'
import { CountUp } from '@/components/ui/CountUp'
import { StickyRail } from '@/components/ui/StickyRail'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
import { EDITION_DATE, STORIES, frontPage, isFresh, longDate, newestStory, storyPath } from '@/data'
import { useHeadlinesState } from '@/live/headlines'
import { ago } from '@/live/webTrends'
import { ReviewStrip } from '@/components/reviews/ReviewStrip'
import { WatchStrip } from '@/components/video/WatchStrip'
import { useVideoReady } from '@/live/video'

/** How many of the edition's headlines lead the front page when our own stories are old. */
const STAGE_HEADLINES = 7
/** How many of the newest headlines stand straight under the stage when it leads with trends; the rest follow under the trends. */
const LATEST = 5

export function HomePage() {
  return <HomeRestore><Front /></HomeRestore>
}

function Front() {
  // The lead and the stories beside it: the editor's choice (Edition, in the dashboard), otherwise the newest.
  const { lead, rail } = frontPage()
  const hasQuotes = useMarkets().length > 0
  // The Watch strip is on the page only while the API has videos for this edition.
  const hasVideo = useVideoReady()
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
  const totals = STORIES.reduce((t, s) => ({ ok: t.ok + s.ok.length, open: t.open + s.un.length }), { ok: 0, open: 0 })
  // Newest first, nothing old presented as current: when our newest story is older than
  // STALE_AFTER_HOURS, the freshest headlines from other outlets lead, and our stories follow
  // under a dated heading, without their counts.
  const newest = newestStory()
  const fresh = isFresh(newest)
  // `settled`: the first answer is in (or will not come), so the stage can tell loading from empty.
  const { list: edition, settled } = useHeadlinesState(undefined, 25)
  const webLead = !fresh && !!edition?.configured && edition.items.length > 0
  // The page opens with what is trending now; without a list from any source, with the newest headlines.
  const now = useTrendingNow()
  const trending = !fresh && now !== null
  // What the stage and the band under the trends show is not repeated by the feed at the foot of the page.
  const shownAbove = webLead ? (trending ? 13 : STAGE_HEADLINES + 13) : 0
  const stageIds = edition?.items.slice(0, shownAbove).map((h) => h.id).join(',') ?? ''
  useEffect(() => markShown(stageIds.split(',')), [stageIds])
  // Every headline the edition's own list put on the page: the wire under the band (JustIn) adds to them, never repeats them.
  const editionIds = useMemo(() => edition?.items.map((h) => h.id) ?? [], [edition])
  // Under a stage of trends the newest headlines come next (Latest), and the trends block after them starts where the stage stopped.
  const latestUp = trending && webLead
  const stageTitles = now && now !== 'wait' ? stageTrends(now.list).map((t) => t.title).join('\n') : null
  const onStage = useMemo(() => (trending && stageTitles !== null ? stageTitles.split('\n') : undefined), [trending, stageTitles])
  // On a phone the live figures (rates, weather, scores) follow those headlines instead of closing the stage, so the first headline is within two screens.
  const phone = usePhone()
  const figuresBelow = phone && latestUp
  const figures = (
    <>
      {hasQuotes && (
        <div className="border-t border-rule-dark">
          <Container>
            <MarketTicker />
          </Container>
        </div>
      )}
      <Pulse />
    </>
  )

  return (
    <>
      {/* Stage: the dateline, then the lead split down the mirror axis */}
      <section className="bg-ink text-white">
        <Container>
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-b border-rule-dark py-3.5 text-[13px] text-mirror lg:py-4">
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="font-serif text-[19px] italic font-light text-white lg:text-[21px]">Today, reflected.</span>
              <span>{EDITION_DATE}</span>
              <button type="button" onClick={openEdition} className="font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-4 hover:text-white max-sm:hidden">
                {country.name} edition
              </button>
            </p>
            <p className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {/* On a phone the edition shares the line with "Updated", one line less above the lead. */}
              <button type="button" onClick={openEdition} className="font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-4 hover:text-white sm:hidden">
                {country.name} edition
              </button>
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
        {trending ? (
          now === 'wait' ? <StageWait /> : <TrendingStage now={now!} />
        ) : webLead ? (
          <HeadlinesStage list={edition!} count={STAGE_HEADLINES} />
        ) : !lead && !settled ? (
          // Still loading on a slow connection: the stage's ground, never a claim that there is nothing.
          <StageWait />
        ) : !lead ? (
          <Container className="grid gap-y-7 pb-10 pt-8 lg:grid-cols-12 lg:gap-x-8 lg:pb-14 lg:pt-10">
            <div className="lg:col-span-7">
              {/* No answer (offline, or the request failed) is not the same as nothing published. */}
              <h1 className="text-[clamp(30px,3.4vw,48px)] leading-none tracking-[-0.035em]">{edition ? 'No stories yet' : 'The latest headlines did not load'}</h1>
              <p className="mt-4 max-w-[34em] font-serif text-[20px] leading-[1.25] text-mirror-light sm:text-[23px]">
                {edition
                  ? 'The newsroom has not published anything in this edition yet. Stories appear here as soon as editors publish them.'
                  : 'We could not reach MirrorActu just now. Check your connection; we keep trying, and the front page fills in as soon as it answers.'}
              </p>
            </div>
            <LiveWire dark max={3} className="border-t border-rule-dark pt-5 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0" />
          </Container>
        ) : (
        <Container className="grid gap-y-7 pb-8 pt-6 lg:grid-cols-12 lg:gap-x-8 lg:pb-14 lg:pt-10">
          <div className="min-w-0 lg:col-span-5">
            {!fresh && <p className="mb-2 kicker text-signal">Earlier from MirrorActu, {longDate(lead.d)}</p>}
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
            <span className="ml-auto font-semibold text-signal underline decoration-2 underline-offset-4">See both sides</span>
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
        {!figuresBelow && figures}
      </section>

      {/* Under a stage of trends, the newest headlines straight away: the first five, pictures first. */}
      {latestUp && <Latest list={edition!} count={LATEST} />}
      {figuresBelow && <section aria-label="Live figures" className="bg-ink text-white">{figures}</section>}

      {/* What following a desk does here: each followed desk's newest headlines. Not there for a reader who follows none. */}
      <YourDesks />

      {/* Two ways on, one row each: the For you timeline and, for a reader who follows no desk yet, the desk picker. */}
      <Container className="grid grid-cols-1 max-lg:border-t max-lg:border-rule max-lg:px-0 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none lg:gap-x-6 lg:pb-7 lg:pt-1">
        {edition && edition.items.length >= 3 && <ForYouStrip items={edition.items} />}
        <FollowInvite />
      </Container>

      {/* The trends in full: the sources' own lists. Under a stage of trends they start after the ones it shows. */}
      <WebTrends level="country" onStage={onStage} />

      <Container>
        <AdSlot format="leaderboard" slot={0} placement="the front page, under the trends" className="mt-4 lg:mt-6" />
      </Container>

      {/* Other outlets' headlines for the reader's edition (GNews), labelled as not our reporting: all of the
          newest when the stage leads with trends, otherwise those after the ones on the stage. */}
      {trending ? (latestUp ? <Headlines skip={LATEST} limit={25} /> : <Headlines limit={25} title="The latest headlines from around the web" />) : <Headlines skip={webLead ? STAGE_HEADLINES : 0} />}

      {/* An edition whose own list is short is topped up with the newest from every desk, so the top of the
          page carries about as many headlines whichever edition is read. Not there when the list is full. */}
      {/* The events the most separate outlets are carrying in the last twelve hours: a count, not a judgement. Absent when none reaches three outlets. */}
      {settled && <MostReported />}
      {settled && <JustIn above={editionIds} />}

      {/* The feed: your corner on the left, the stories in the middle, what is happening on the right.
          Left out while nothing is published: the stage above already says so, and live data comes next. */}
      {/* Our stories, once they are no longer the newest thing on the page: under a dated heading. */}
      {STORIES.length > 0 && !fresh && newest && (
        <Container className="pt-6 lg:pt-8">
          <DeskHeading
            title="Earlier from MirrorActu"
            note={<>Our own reporting, newest first. Our newest story is from {longDate(newest.d)}; each story is dated, and its facts and figures are as of that date.</>}
            className="mb-0 lg:mb-0"
          />
        </Container>
      )}
      {STORIES.length > 0 && <Container className="grid gap-x-10 pb-8 pt-4 lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[260px_minmax(0,1fr)_340px]">
        <aside aria-label="Your edition" className="hidden xl:block">
          <StickyRail offset={92}><YourRail /></StickyRail>
        </aside>
        <div className="min-w-0">
          <NearYou />
          <div className="xl:hidden"><DeskStrip /></div>
          <Feed />
        </div>
        <aside aria-label="Happening now" className="mt-8 lg:mt-0">
          <StickyRail offset={92} from={1024}><HappeningRail /></StickyRail>
        </aside>
      </Container>}

      {/* Everything below is mounted as the reader nears it (Late), so the first load asks only for the top of the page. */}
      <Late id="live">
        <section className="bg-paper py-7 lg:py-9">
          <Container>
            <DeskHeading title="Live data" to="/live" linkLabel="Open live data" />
            <LiveHub />
          </Container>
        </section>
      </Late>

      {/* Picture-led, on ink, between the figures above and the desks below. */}
      <Late id="pictures"><InPictures /></Late>

      {/* Every desk: the desks listed on the left, the chosen desk's feed of cards on the right. */}
      <Late id="desks"><EveryDesk /></Late>

      {/* Watch: the newest videos from the edition's broadcasters, linking to the Video desk. Not there without videos. */}
      {hasVideo && <Late id="watch"><WatchStrip /></Late>}

      {/* The open poll, answered in place. */}
      <Late id="question"><TodaysQuestion /></Late>

      {/* Rate MirrorActu: low on the page, with the poll, after the news. (The footer carries the same row on every page.) */}
      <Late id="rate"><ReviewStrip /></Late>

      {/* Who is filing most: type only, in columns. */}
      <Late id="outlets"><FromOutlets /></Late>

      {/* The feed that keeps going, last before the foot of the page. */}
      <Late id="feed"><KeepReading /></Late>

      {/* The foot of the page says what is true of it: with no stories of our own, where everything on it comes from; with them, how they are made. */}
      {STORIES.length === 0 ? (
        <Sources headlinesVia={edition?.configured ? edition.credit.name : undefined} />
      ) : (
    <section className="bg-paper py-7 lg:py-9">
          <Container className="grid gap-7 lg:grid-cols-12 lg:gap-x-8">
            <h2 data-reveal="left" className="font-serif text-[clamp(28px,3vw,42px)] font-normal leading-[1.08] tracking-[-0.015em] lg:col-span-6">
              Every story shows what is confirmed, what is still open, and where it came from.
            </h2>
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3 lg:col-span-6 lg:grid-cols-1 xl:grid-cols-3">
              {[
                ['Sources you can open', 'Up to three per story, each labelled with the part it plays.'],
                ['Editors write and publish', 'A story under our mark is written and published by an editor, never by a program.'],
                ['Corrections stay visible', 'Stories keep their version history. Nothing is quietly rewritten.'],
              ].map(([t, d]) => (
                <div data-reveal key={t}>
                  <dt className="border-t border-ink pt-3 text-[17px] font-semibold">{t}</dt>
                  <dd className="mt-1 text-muted">{d}</dd>
                </div>
              ))}
              <p className="sm:col-span-3 lg:col-span-1 xl:col-span-3"><TextLink to="/how-we-work">How we work</TextLink></p>
            </dl>
          </Container>
        </section>
      )}
    </>
  )
}
