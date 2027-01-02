import React, { useMemo, useState } from 'react'
import { WatchStrip } from '@/components/video/WatchStrip'
import { Link, useParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { AdSlot } from '@/components/ads/AdSlot'
import { LiveWire } from '@/components/live/LiveFeed'
import { SportHub } from '@/components/sport/SportHub'
import { MatchStrip, SportHero, SportNews } from '@/components/sport/SportFront'
import { DeskHeader } from '@/components/layout/DeskHeader'
import { StickyRail } from '@/components/layout/StickyRail'
import { Chip, SideBlock } from '@/components/layout/SideBlock'
import { MostLiked } from '@/components/news/NewsSections'
import { useToast } from '@/components/overlays/Toast'
import { Commodities, DeskLive, Freshness, LeagueTable } from '@/components/live/LiveHub'
import { TrendingList, WebTrends } from '@/components/feed/WebTrends'
import { PulseList } from '@/components/live/Pulse'
import { DeskFeed } from '@/components/feed/Headlines'
import { OursMark, StoryCard } from '@/components/story/StoryParts'
import { HotelSearch } from '@/components/hotels/HotelSearch'
import { TravelTools } from '@/components/travel/TravelTools'
import { StyleDesk } from '@/components/style/StyleDesk'
import { TvTonight } from '@/components/tv/TvTonight'
import { Bone } from '@/components/loading/Loading'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { CountUp } from '@/components/ui/CountUp'
import { Container, Hl, MonoDate, Pill, TextLink } from '@/components/ui'
import { EPL_TABLE, KEY_FIGURES, Tier, getCategory, getStory, isFresh, longDate, sectionPath, storiesIn, storyDate, storyPath, upcomingAgenda } from '@/data'
import { isLivingDesk } from '@/data/desks'
import { useHeadlinesState } from '@/live/headlines'
import { DEMO } from '@/lib/demo'
import { useFollowedSections } from '@/lib/store'
import { NotFoundPage } from '@/pages/NotFoundPage'

export function SectionPage() {
  const { sectionId } = useParams()
  const cat = getCategory(sectionId)
  // Reset the topic filter when moving between sections.
  return cat ? <SectionView key={cat.id} id={cat.id} /> : <NotFoundPage />
}

function SectionView({ id }: { id: NonNullable<ReturnType<typeof getCategory>>['id'] }) {
  const cat = getCategory(id)!
  const [topic, setTopic] = useState('All')
  const [order, setOrder] = useState<'new' | 'old'>('new')
  const [follows, toggleFollow] = useFollowedSections()
  const following = follows.includes(id)
  const toast = useToast()

  const all = storiesIn(id)
  const topics = ['All', ...new Set(all.map((s) => s.sub))]
  let list = topic === 'All' ? all : all.filter((s) => s.sub === topic)
  if (order === 'old') list = [...list].reverse()

  // Lead with stories this desk owns, then cross-filed ones.
  const featured = [...list.filter((s) => s.cats[0] === id), ...list.filter((s) => s.cats[0] !== id)].slice(0, 3)
  const [lead, ...second] = featured
  const more = list.filter((s) => !featured.includes(s))

  const agenda = upcomingAgenda().filter((a) => a[3].includes(id))
  const figures = KEY_FIGURES[id] ?? []
  const sources = [...new Set(all.flatMap((s) => s.src.map((x) => x[1].split(',')[0])))]
  const mix = (['high', 'medium', 'low'] as Tier[]).map((t) => [t, all.filter((s) => s.tier === t).length] as const).filter(([, n]) => n)

  // Newest first, nothing old presented as current: while the desk's newest story is recent, it leads with
  // its counts, figures and charts; otherwise the desk's headlines from other outlets lead, and our stories
  // follow under a dated heading without figures or charts.
  const deskFresh = isFresh(all[0])
  // Topic filters and the order, in a bar that sticks under the masthead: only with current stories to filter.
  const topicBar = deskFresh && all.length > 0
  // The desk's feed from other outlets: its own list (Africa: with every African edition's), newest first.
  // `settled`: the first answer is in (or will not come), so the page can tell loading from empty.
  const { list: web, settled } = useHeadlinesState(id, id === 'africa' ? 80 : 25)
  const hasWeb = !!web?.configured && web.items.length > 0
  // The newest headline leads the header; the feed below starts from the next one.
  const deskList = useMemo(() => (web ? { ...web, items: web.items.slice(1) } : null), [web])

  const confirmed = all.reduce((n, s) => n + s.ok.length, 0)
  const unresolved = all.reduce((n, s) => n + s.un.length, 0)

  // Our stories on this desk. `viz`: with their charts (only while they are current).
  const ours = (viz: boolean) => (
    <>
          {lead && <StoryCard story={lead} size="xl" withViz={viz} />}
          {second.length > 0 && (
            <div className="mt-10 grid gap-8 border-t border-rule pt-9 sm:grid-cols-2">
              {second.map((s) => <div key={s.id} className="min-w-0"><StoryCard story={s} withViz={viz} /></div>)}
            </div>
          )}
          {more.length > 0 && (
            <>
              <h2 className="mt-[52px] border-b border-ink pb-3.5 text-[22px]">More in {topic === 'All' ? cat.name : topic}</h2>
              <ul>
                {more.map((s, i) => (
                  <React.Fragment key={s.id}>
                  {i === 3 && <li className="border-b border-rule py-6"><AdSlot format="infeed" slot={3} placement={`the ${cat.name} story list`} /></li>}
                  <li data-reveal className="border-b border-rule">
                    <Link to={storyPath(s.id)} className="group grid items-baseline gap-1.5 py-[22px] sm:grid-cols-[86px_1fr_auto] sm:gap-5">
                      <MonoDate className="text-muted">{storyDate(s)}</MonoDate>
                      <div>
                        <h3 className="text-[21px] leading-[1.2]"><Hl>{s.h}</Hl></h3>
                        <p className="mt-1.5 max-w-[60ch] text-[15.5px] text-muted">{s.st}</p>
                      </div>
                      <Chip>{s.sub}</Chip>
                    </Link>
                  </li>
                  </React.Fragment>
                ))}
              </ul>
            </>
          )}
    </>
  )

  return (
    <>
      <DeskHeader
        cat={cat}
        web={hasWeb ? web : null}
        following={following}
        onFollow={() => {
          toggleFollow(id)
          toast(following ? `Stopped following ${cat.name}` : `Following ${cat.name}. Its newest headlines are now under Your desks on the front page, and move up in For you.`)
        }}
        lastStory={all.length > 0 && !deskFresh ? storyDate(all[0], true) : undefined}
        stats={all.length > 0 && deskFresh ? [['Stories', all.length], ['Confirmed', confirmed], ['Still open', unresolved], ['Latest', all[0] ? storyDate(all[0]) : '—']] : undefined}
        hero={id === 'sport' ? <SportHero top={hasWeb ? web!.items[0] : undefined} /> : undefined}
        strip={id === 'sport' ? <MatchStrip /> : undefined}
      />
      {/* The living desks' own tools, each absent when it has nothing real to show: the flight boards
          and hotel search on Travel; the hotel search (when a provider is configured) on Hotels. */}
      {id === 'travel' && <TravelTools />}
      {id === 'hotels' && <HotelSearch />}
      {/* Lifestyle, Fashion, Beauty: the desk's open-data sections (nothing on other desks). */}
      <StyleDesk desk={id} slot="top" />
      <Container>

      {deskFresh && figures.length > 0 && (
      <div className="grid grid-cols-2 gap-x-4 border-b border-b-rule sm:grid-cols-4">
        {figures.map(([value, caption, storyId]) => (
          <Link
            key={value + caption}
            to={getStory(storyId) ? storyPath(storyId) : sectionPath(id)}
            className="group block border-b border-rule pb-4 pt-4 sm:border-b-0 lg:mr-6 lg:border-r lg:pb-6 lg:pr-6 lg:pt-[22px] lg:last:mr-0 lg:last:border-r-0"
          >
            <b className="block text-[28px] font-extrabold leading-none tracking-[-0.04em] tabular-nums transition-colors duration-150 group-hover:text-signal lg:text-[40px]">
              <CountUp value={value} />
            </b>
            <span className="mt-2 block max-w-[26ch] text-sm text-muted">{caption}</span>
          </Link>
        ))}
      </div>
      )}

      {id === 'sport' && <SportHub between={hasWeb ? <SportNews list={web!} /> : undefined} />}

      {/* Topic filters and order only when there are stories to filter. */}
      {topicBar && <div className="sticky top-[calc(90px+var(--safe-top))] z-[5] -mx-[18px] flex items-center justify-between gap-2 border-b border-rule bg-white px-[18px] py-2 sm:-mx-6 sm:px-6 lg:top-[58px] xl:top-[calc(58px+var(--head-x))] lg:mx-0 lg:flex-wrap lg:gap-5 lg:px-0 lg:py-[22px]">
        {/* Phones and tablets: the topics and the order are two menus side by side. */}
        <ChoiceMenu
          className="min-w-0 flex-1 sm:max-w-[320px] lg:hidden [&>span:first-child]:max-[389px]:hidden"
          label="Topic"
          value={topic}
          options={topics.map((t) => (t === 'All' ? { value: t, label: 'All topics', note: all.length } : { value: t, label: t, note: all.filter((s) => s.sub === t).length }))}
          onChange={setTopic}
        />
        <ChoiceMenu
          className="w-auto flex-none lg:hidden [&>span:first-child]:hidden"
          label="Order"
          value={order}
          options={[{ value: 'new', label: 'Newest' }, { value: 'old', label: 'Oldest' }]}
          onChange={(v) => setOrder(v as 'new' | 'old')}
        />
        <div role="tablist" aria-label={`Topics in ${cat.name}`} className="hidden min-w-0 flex-wrap gap-2 lg:flex">
          {topics.map((t) => (
            <Pill key={t} role="tab" selected={topic === t} onClick={() => setTopic(t)}>
              {t}
              {t !== 'All' && <span className="ml-1 opacity-70">{all.filter((s) => s.sub === t).length}</span>}
            </Pill>
          ))}
        </div>
        <label className="hidden flex-none items-center gap-2.5 text-sm text-muted lg:flex">
          <span>Order</span>
          <select
            value={order}
            onChange={(e) => setOrder(e.target.value as 'new' | 'old')}
            className="rounded-full border border-rule bg-white px-3.5 py-[7px] text-sm text-ink"
          >
            <option value="new">Newest first</option>
            <option value="old">Oldest first</option>
          </select>
        </label>
      </div>}

      <div className="grid gap-8 pb-10 pt-6 lg:grid-cols-12 lg:gap-x-8 lg:pt-8">
        <div className="min-w-0 lg:col-span-8">
          {/* A living desk is fed by other outlets' headlines, not by our editors: between two refreshes with
              nothing fit to show it says so, and only once the answer is in (never while it loads). */}
          {!lead && !hasWeb && isLivingDesk(id) && web && (
            <div className="border-t-2 border-ink pt-4">
              <h2 className="text-[24px]">The next {cat.name} headlines are on their way</h2>
              <p className="mt-2 max-w-[52ch] text-[16px] text-muted">This desk gathers {cat.name.toLowerCase()} headlines from outlets around the web and refreshes through the day. The newest ones appear here as soon as they are in.</p>
            </div>
          )}
          {/* Still loading (a slow connection): the shape of the feed, never a claim that the desk is empty. */}
          {!lead && !settled && (
            <div role="status" aria-label={`Loading ${cat.name} headlines`} className="border-t-2 border-ink pt-5">
              <Bone className="h-8 w-2/3 max-w-[420px]" />
              <Bone className="mt-3 h-4 w-48" />
              <Bone className="mt-7 aspect-[16/10] w-full sm:aspect-[16/9]" />
              <Bone className="mt-5 h-7 w-11/12" />
              <Bone className="mt-2.5 h-7 w-3/5" />
              <Bone className="mt-4 h-4 w-full" />
              <Bone className="mt-2 h-4 w-4/5" />
            </div>
          )}
          {/* The request failed or the API is away: say that, and that the page fills in by itself. */}
          {!lead && settled && !web && (
            <div className="border-t-2 border-ink pt-4">
              <h2 className="text-[24px]">The {cat.name} headlines did not load</h2>
              <p className="mt-2 max-w-[52ch] text-[16px] text-muted">We could not reach the headlines just now. Check your connection; this page fills in by itself as soon as they arrive.</p>
            </div>
          )}
          {!lead && !hasWeb && !isLivingDesk(id) && web && (
            <div className="border-t-2 border-ink pt-4">
              <h2 className="text-[24px]">No stories yet</h2>
              <p className="mt-2 max-w-[48ch] text-[16px] text-muted">Nothing has been published on the {cat.name} desk yet. Stories appear here as soon as editors publish them.</p>
            </div>
          )}
          {deskFresh && ours(true)}
          {/* What other outlets are reporting on this desk, newest first: each opens its own page here. */}
          {hasWeb && id !== 'sport' && web!.items.length > 1 && <div id="desk-feed" className={twMerge('scroll-mt-28', deskFresh ? 'mt-16' : '')}><DeskFeed list={deskList!} deskName={cat.name} above={web!.items.slice(0, 1)} /></div>}
          {/* The live data that belongs to the desk (rates, weather), each with its source. */}
          {!all.length && <DeskLive desk={id} />}
          {!deskFresh && lead && (
            <section aria-labelledby="earlier" className={hasWeb && id !== 'sport' ? 'mt-12' : ''}>
              <div className="mb-6 rounded-[var(--radius-media)] bg-paper px-5 py-4 sm:px-6">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-ink"><OursMark label /> <span className="font-normal text-muted">Our own reporting</span></p>
                <h2 id="earlier" className="mt-2 text-[clamp(24px,2.6vw,32px)] font-bold tracking-[-0.03em]">Earlier from MirrorActu</h2>
                <p className="mt-1.5 max-w-[60ch] text-[14.5px] text-muted">Newest first. Our last {cat.name} story is from {longDate(all[0].d)}; each story is dated, and its facts and figures are as of that date.</p>
              </div>
              {ours(false)}
            </section>
          )}
        </div>

        <aside className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
          {/* Stays in view beside the feed, which has no end, so the column is never an empty strip;
              under the topic bar where the desk has one (it sticks too). */}
          <StickyRail offset={topicBar ? 164 : undefined}>
          {agenda.length > 0 && (
            <SideBlock title={`Coming up in ${cat.name}`}>
              <ul>
                {agenda.map(([, label, title, , storyId]) => (
                  <li key={title} className="border-b border-rule">
                    <Link to={getStory(storyId) ? storyPath(storyId) : '/coming-up'} className="group grid grid-cols-[78px_1fr] items-baseline gap-3.5 py-[13px] text-[15.5px] leading-[1.35]">
                      <MonoDate className="font-medium text-ink">{label}</MonoDate>
                      <Hl>{title}</Hl>
                    </Link>
                  </li>
                ))}
              </ul>
            </SideBlock>
          )}

          {/* Live figures that belong to the desk (rates, weather), each with its source and age. */}
          {id !== 'sport' && (
            <PulseList kinds={id === 'business' ? ['fx'] : id === 'climate' ? ['weather'] : id === 'africa' ? ['fx', 'weather'] : ['weather', 'fx']} title={`Live on ${cat.name}`} />
          )}

          {/* TV listings from TVmaze: hidden when switched off or empty. */}
          {id === 'culture' && <TvTonight />}

          {/* Sample figures, demo mode only: there is no commodities or temperature feed yet. */}
          {DEMO && id === 'business' && (
            <SideBlock title="Commodities (sample data)">
              <div className="mb-3.5 mt-2.5"><Freshness state="stale">Stale: last updated 6 November</Freshness></div>
              <Commodities compact />
              <p className="mt-3.5"><TextLink to="/live">All live data</TextLink></p>
            </SideBlock>
          )}
          {DEMO && id === 'climate' && (
            <SideBlock title="Global temperature (sample data)">
              <div className="mt-2.5 text-[60px] font-extrabold leading-[0.95] tracking-[-0.045em]"><CountUp value={'+1.75°C'} /></div>
              <p className="mt-1.5 text-[14.5px] text-muted">October 2026 against the pre-industrial estimate. Copernicus, via RMetS.</p>
            </SideBlock>
          )}

          {id !== 'sport' && (
            <div className="mb-8 empty:hidden">
              <LiveWire cat={id} max={4} title={`${cat.name} wire`} />
            </div>
          )}

          {/* Other outlets' headlines for this desk are in the main column (DeskFeed). */}

          <AdSlot format="mpu" slot={1} placement={`the ${cat.name} section, right-hand column`} className="mb-8" />

          {id !== 'sport' && <TrendingList max={6} />}

          {id !== 'sport' && <MostLiked max={5} className="mb-8" />}

          {mix.length > 0 && (
          <SideBlock title="How this desk publishes">
            <div role="img" aria-label="Share of stories by risk tier" className="mb-2.5 mt-3.5 flex h-2.5 gap-0.5 text-ink">
              {mix.map(([t, n]) => (
                <i
                  key={t}
                  style={{ flex: n }}
                  className={twMerge('block', t === 'high' && 'bg-ink', t === 'medium' && 'hatch-x', t === 'low' && 'ring-1 ring-inset ring-ink')}
                />
              ))}
            </div>
            <p className="text-sm text-muted">
              {mix.map(([t, n]) => `${n} ${t} risk`).join(', ')}. The tier is the editor's label for how sensitive a story's subject is.
            </p>
          </SideBlock>
          )}

          {sources.length > 0 && (
          <SideBlock title="Sources used here">
            <ul className="pt-2 text-[14.5px] text-muted">
              {sources.map((s) => <li key={s} className="py-1">{s}</li>)}
            </ul>
          </SideBlock>
          )}
          </StickyRail>
        </aside>
      </div>
      <AdSlot format="leaderboard" slot={2} placement={`the foot of the ${cat.name} section`} className="mb-14" />
      </Container>
      {/* Broadcasters' videos filed under this desk (by their titles' words); not there with fewer than four. */}
      <WatchStrip desk={id} name={cat.name} sport={id === 'sport'} />
      <StyleDesk desk={id} slot="foot" />
      {/* An empty desk also shows what is trending on the web for the reader's country (labelled, not our reporting). */}
      {!all.length && <WebTrends level={id === 'world' ? 'global' : id === 'africa' ? 'region' : 'country'} />}
    </>
  )
}

