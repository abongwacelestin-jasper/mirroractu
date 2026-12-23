import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import React, { useEffect, useState } from 'react'
import { RightRail } from '@/components/layout/Shell'
import { WebTrends } from '@/components/feed/WebTrends'
import { Headlines } from '@/components/feed/Headlines'
import { CountUp } from '@/components/ui/CountUp'
import { ArrowDown, ArrowUp, Globe, Map, MapPin, Minus, Play } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { AdSlot } from '@/components/ads/AdSlot'
import { NearYou } from '@/components/feed/NearYou'
import { LiveBadge } from '@/components/live/LiveFeed'
import { VideoPlayer } from '@/components/media/VideoPlayer'
import { StoryImage } from '@/components/story/StoryImage'
import { Container, Hl, PageHeader, TextLink } from '@/components/ui'
import { EDITION_DATE, categoryName, getStory, storyPath } from '@/data'
import { formatSeconds, trendVideos } from '@/data/trends'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
import { Trend, TrendLevel, levelTitle, useTrendLevels } from '@/live/trends'

export function TrendsPage() {
  const levels = useTrendLevels()
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
  const { hash } = useLocation()
  // Start at the nearest level; the reader can widen it to the region or the world.
  const [picked, setPicked] = useState<TrendLevel['level'] | null>(null)
  const level = levels.find((l) => l.level === picked) ?? levels[0]
  const trends = level.trends
  const [top, ...rest] = trends
  // Our own lists are built from published stories, the wire and readers. Until there are any,
  // the page leads with what is trending on the web instead of three empty lists.
  const ownTrends = levels.some((l) => l.trends.length > 0)
  const activeNow = trends.filter((t) => t.activeNow).slice(0, 4)

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' })
  }, [hash])

  return (
    <>
      <PageHeader
        title="Trends"
        intro={ownTrends ? `What matters where you are, then wider. ${EDITION_DATE}.` : `What people search for, read and report, ${country.code === 'INT' ? 'around the world' : `from ${country.name} outwards`}. ${EDITION_DATE}.`}
        aside={
          <div className="max-w-[34ch] border-l-2 border-signal pl-4 text-[14px] text-mirror-light xl:max-w-[62ch]">
            <LiveBadge dark note={false} />
            {ownTrends ? (
              <p className="mt-2">Three lists: your country, your region, the world. Each is ranked by stories about that place, the wire, and what measured readers there open.</p>
            ) : (
              <p className="mt-2">
                Searches rising on Google, the most-read Wikipedia articles and what outlets report, refreshed through the day.{' '}
                <Link to="/search" className="font-semibold text-white underline decoration-signal decoration-2 underline-offset-4">Search the headlines</Link>
              </p>
            )}
          </div>
        }
      />

      {/* The ladder: your country, your region, the world */}
      {ownTrends && <div className="sticky top-[calc(90px+var(--safe-top))] z-[5] border-b border-rule bg-white lg:top-[calc(68px+var(--safe-top))] xl:z-10 xl:shadow-[0_-20px_0_0_#fff]">
        <Container className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-2.5">
          <ChoiceMenu
            className="w-auto flex-1 basis-[150px] px-3 sm:hidden"
            label="Where"
            value={level.level}
            options={levels.map((l) => ({ value: l.level, label: l.level === 'global' ? 'Global' : l.name }))}
            onChange={(v) => setPicked(v as typeof level.level)}
          />
          <div role="tablist" aria-label="Where" className="hidden min-w-0 flex-wrap gap-2 sm:flex">
            {levels.map((l) => (
              <button
                key={l.level}
                role="tab"
                type="button"
                aria-selected={l.level === level.level}
                onClick={() => setPicked(l.level)}
                className="flex flex-none items-center gap-2 whitespace-nowrap min-h-10 rounded-full border border-rule px-4 py-2 text-[14.5px] font-semibold transition-colors duration-150 hover:border-ink aria-selected:border-ink aria-selected:bg-ink aria-selected:text-white"
              >
                {l.level === 'country' ? <MapPin className="size-4" /> : l.level === 'region' ? <Map className="size-4" /> : <Globe className="size-4" />}
                {l.level === 'global' ? 'Global' : l.name}
              </button>
            ))}
          </div>
          <button type="button" onClick={openEdition} aria-label={country.code === 'INT' ? 'Choose your country' : `Not in ${country.name}? Change`} className="min-h-10 flex-none whitespace-nowrap text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
            {/* Phones: the short form, so the dropdown beside it keeps room for the place's name. */}
            <span className="sm:hidden">{country.code === 'INT' ? 'Choose' : 'Change'}</span>
            <span className="hidden sm:inline">{country.code === 'INT' ? 'Choose your country' : `Not in ${country.name}? Change`}</span>
          </button>
        </Container>
      </div>}

      {ownTrends && <Container className="grid gap-x-10 gap-y-8 pb-10 pt-6 lg:grid-cols-12 xl:pb-2">
        <div className="min-w-0 lg:col-span-8 xl:col-span-12">
          <div className="mb-5">
            <h2 className="text-[30px] font-extrabold tracking-[-0.035em]">{levelTitle(level)}</h2>
            <p className="mt-1 text-[14.5px] text-muted">
              {level.level === 'country' && `Led by stories about ${level.name} and what readers there are opening. `}
              {level.level === 'region' && `Led by stories from ${level.name} and what readers across it are opening. `}
              {level.level === 'global' && 'Every reader, every desk. '}
              {level.measuredReaders > 0
                ? `Based on ${level.measuredReaders} measured ${level.measuredReaders === 1 ? 'reader' : 'readers'} in the last 24 hours, plus our coverage.`
                : 'No measured readers here yet, so this is ranked by our coverage and the wire.'}
            </p>
          </div>
          {!top && (
            <p className="border-t-2 border-ink py-6 text-lg text-muted">
              <b className="mb-1.5 block text-2xl text-ink">No trends yet</b>
              Trends appear once there are published stories on the subjects the newsroom is following.
            </p>
          )}
          {top && <TopTrend key={level.level} trend={top} place={level.level === 'global' ? undefined : level.name} />}
          <ol className="mt-8 border-t-2 border-ink">
            {rest.map((t) => <TrendRow key={`${level.level}-${t.id}`} trend={t} place={level.level === 'global' ? undefined : level.name} />)}
          </ol>
        </div>
        <RightRail className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8" defaults wrap={(c) => <div className="grid gap-8 md:grid-cols-2 md:items-start lg:sticky lg:top-[92px] lg:block lg:space-y-8">{c}</div>}>
            {activeNow.length > 0 && <div className="border-t-2 border-ink pt-3">
              <h2 className="mb-2 text-base tracking-normal">Active on the wire now</h2>
              <ul>
                {activeNow.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 border-b border-rule py-2.5 text-[15px]">
                    <a href={`#trend-${t.id}`} className="-my-2.5 py-2.5 font-semibold decoration-signal decoration-2 underline-offset-4 hover:underline">{t.label}</a>
                    <span className="text-[12.5px] text-muted tabular-nums"><CountUp value={t.wireCount} /> {t.wireCount === 1 ? 'update' : 'updates'}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3"><TextLink to="/live" className="text-[14.5px]">Open the wire</TextLink></p>
            </div>}
            <AdSlot format="mpu" slot={1} placement="the Trends page, right-hand column" />
        </RightRail>
      </Container>}

      <WebTrends level={level.level} />

      {/* What other outlets are reporting for the reader's edition, labelled; each opens its page here. */}
      <Headlines title="In the news, from other outlets" />

      <VideoTrends />

      <Container className="py-8 empty:hidden">
        <NearYou />
        <AdSlot format="leaderboard" slot={2} placement="the foot of the Trends page" className="mt-6" />
      </Container>
    </>
  )
}

function Moved({ n }: { n: number }) {
  if (n > 0) return <span className="flex items-center gap-0.5 text-[12.5px] font-semibold text-signal"><ArrowUp className="size-3.5" strokeWidth={3} />{n}<span className="sr-only"> places up</span></span>
  if (n < 0) return <span className="flex items-center gap-0.5 text-[12.5px] font-semibold text-muted"><ArrowDown className="size-3.5" strokeWidth={3} />{-n}<span className="sr-only"> places down</span></span>
  return <span className="text-muted"><Minus className="size-3.5" /><span className="sr-only">No change</span></span>
}

function TrendMeta({ trend, dark = false, place }: { trend: Trend; dark?: boolean; place?: string }) {
  return (
    <p className={twMerge('flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]', dark ? 'text-mirror' : 'text-muted')}>
      {place && trend.basis === 'local' && <span className={twMerge('flex items-center gap-1 font-semibold', dark ? 'text-white' : 'text-ink')}><MapPin className="size-3.5 text-signal" />About {place}</span>}
      {place && trend.basis === 'read-here' && <span className={twMerge('font-semibold', dark ? 'text-white' : 'text-ink')}>Read in {place}</span>}
      <span>{categoryName(trend.cat)}</span>
      <span><CountUp value={trend.stories.length} /> {trend.stories.length > 1 ? 'stories' : 'story'}</span>
      {trend.activeNow && (
        <span className="flex items-center gap-1.5 font-semibold text-signal">
          <span className="relative flex size-2"><span className="absolute inset-0 rounded-full bg-signal opacity-60 motion-safe:animate-ping" /><span className="relative size-2 rounded-full bg-signal" /></span>
          Active now
        </span>
      )}
    </p>
  )
}

function TopTrend({ trend, place }: { trend: Trend; place?: string }) {
  const { openSearch } = useSiteActions()
  const lead = trend.stories[0]
  return (
    <section id={`trend-${trend.id}`} aria-label={`Number 1: ${trend.label}`} className="scroll-mt-28 bg-ink text-white">
      <div className="grid sm:grid-cols-2 xl:grid-cols-1">
        <Link to={storyPath(lead.id)} className="group block"><StoryImage story={lead} caption={false} ratio="aspect-[3/2] sm:aspect-auto sm:h-full xl:aspect-[2/1] xl:h-auto" className="h-full [&>div]:h-full" eager /></Link>
        <div className="p-5 sm:p-7">
          <p className="flex items-center gap-3">
            <span className="text-[64px] font-extrabold leading-[0.8] tracking-[-0.05em] text-signal">1</span>
            <Moved n={trend.moved} />
          </p>
          <h2 className="mt-3 text-[34px] font-extrabold leading-none tracking-[-0.035em] sm:text-[42px] xl:text-[36px]">{trend.label}</h2>
          <div className="mt-2"><TrendMeta trend={trend} dark place={place} /></div>
          <ul className="mt-4">
            {trend.stories.slice(0, 3).map((s) => (
              <li key={s.id} className="border-t border-rule-dark">
                <Link to={storyPath(s.id)} className="group block py-2.5 text-[15.5px] font-semibold leading-snug"><Hl>{s.h}</Hl></Link>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => openSearch(trend.query)} className="mt-3 border-b-2 border-signal pb-px text-[14.5px] font-semibold">
            All stories on {trend.label}
          </button>
        </div>
      </div>
    </section>
  )
}

function TrendRow({ trend, place }: { trend: Trend; place?: string }) {
  const { openSearch } = useSiteActions()
  const lead = trend.stories[0]
  return (
    <li id={`trend-${trend.id}`} data-reveal className="grid scroll-mt-28 grid-cols-[36px_minmax(0,1fr)_80px] items-start gap-x-3 min-[400px]:grid-cols-[44px_minmax(0,1fr)_96px] border-b border-rule py-4 sm:grid-cols-[64px_minmax(0,1fr)_150px] sm:gap-x-5">
      <div>
        <span className="block text-[34px] font-extrabold leading-[0.85] min-[400px]:text-[38px] tracking-[-0.05em] tabular-nums sm:text-[50px]">{trend.rank}</span>
        <span className="mt-1.5 block"><Moved n={trend.moved} /></span>
      </div>
      <div className="min-w-0">
        <h2 className="text-[21px] leading-tight min-[400px]:text-[22px] sm:text-[26px]">
          <button type="button" onClick={() => openSearch(trend.query)} className="text-left decoration-signal decoration-2 underline-offset-[5px] hover:underline">{trend.label}</button>
        </h2>
        <div className="mt-1"><TrendMeta trend={trend} place={place} /></div>
        <Link to={storyPath(lead.id)} className="group mt-2 block text-[15.5px] leading-snug text-muted"><span className="text-ink"><Hl>{lead.h}</Hl></span></Link>
      </div>
      <Link to={storyPath(lead.id)} className="group block" aria-label={lead.h}><StoryImage story={lead} caption={false} ratio="aspect-[4/3]" /></Link>
    </li>
  )
}

/** The video band: one large player and a playlist. Picking from the playlist plays it. */
export function VideoTrends() {
  // /trends?v=new-glenn-launch#video opens on that video.
  const [params] = useSearchParams()
  const videos = trendVideos()
  const wanted = videos.findIndex((v) => v.id === params.get('v'))
  const [current, setCurrent] = useState(Math.max(0, wanted))
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (wanted >= 0) setCurrent(wanted)
  }, [wanted])
  const video = videos[current] ?? videos[0]
  if (!video) return null
  const story = getStory(video.storyId)

  return (
    <section id="video" aria-label="Video trends" className="scroll-mt-24 bg-ink py-9 text-white lg:py-12">
      <Container>
        <div className="mb-5 flex items-end justify-between gap-5 border-t-2 border-white pt-3">
          <h2 className="text-[30px] font-extrabold tracking-[-0.035em]">Video trends</h2>
          <p className="hidden text-[13.5px] text-mirror sm:block">{videos.length} {videos.length === 1 ? 'video' : 'videos'} · public domain and Creative Commons footage</p>
        </div>
        <div className="grid gap-x-8 gap-y-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8 xl:col-span-12">
            {/* The key remounts the player for each video, so the pre-roll and poster reset. */}
            <VideoPlayer key={video.id} video={video} autoStart={started} dark />
            <h3 className="mt-4 text-[26px] leading-tight sm:text-[30px]">{video.title}</h3>
            {story && (
              <p className="mt-2 text-mirror-light">
                From the story: <Link to={storyPath(story.id)} className="border-b-2 border-signal pb-px font-semibold text-white">{story.h}</Link>
              </p>
            )}
          </div>
          <ol className="min-w-0 lg:col-span-4 xl:col-span-12">
            {videos.map((v, i) => (
              <li key={v.id} className="border-t border-rule-dark first:border-t-0 lg:first:border-t">
                <button
                  type="button"
                  aria-current={i === current ? 'true' : undefined}
                  onClick={() => {
                    setCurrent(i)
                    setStarted(true)
                  }}
                  className="group grid w-full grid-cols-[120px_minmax(0,1fr)] items-center gap-3.5 py-3 text-left transition-colors duration-150 hover:bg-white/5 aria-[current]:bg-white/10 sm:grid-cols-[140px_minmax(0,1fr)] xl:gap-4"
                >
                  <span className="relative block aspect-video overflow-hidden bg-ink-2">
                    <img src={v.poster} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                    <span className="absolute bottom-1 right-1 bg-ink/85 px-1 font-mono text-[10.5px] tabular-nums">{formatSeconds(v.seconds)}</span>
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className={twMerge('flex size-8 items-center justify-center rounded-full', i === current ? 'bg-signal text-ink' : 'bg-ink/70 text-white')}><Play className="ml-0.5 size-3.5" fill="currentColor" /></span>
                    </span>
                  </span>
                  <span className="min-w-0 pr-2">
                    <span className="block kicker text-mirror">{i === current ? 'Now showing' : `Video ${i + 1}`}</span>
                    <span className="mt-0.5 block text-[15px] font-semibold leading-snug">{v.title}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  )
}

