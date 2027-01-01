import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'
import { ArrowUp, Flame, MessageCircle, Minus, Plus, RotateCcw, TrendingDown, TrendingUp } from 'lucide-react'

import { AnimatePresence, m as motion, useReducedMotion } from 'framer-motion'
import { TrendsRail } from '@/components/feed/WebTrends'
import { NotOurs } from '@/components/feed/Headlines'
import { HeadlineCard, OurCard, cardClass, useCounts, useMinute } from '@/components/feed/PostCard'
import { useDiscussions } from '@/components/comments/Discussions'
import { timeAgo } from '@/components/comments/timeAgo'
import { OursMark } from '@/components/story/StoryParts'
import { TeamBadge } from '@/components/sport/TeamBadge'
import { MatchState } from '@/components/sport/live'
import { Container, LiveDot } from '@/components/ui'
import { CATEGORIES, STORIES, Story, categoryName, getCategory, isFresh, newestFirst, type CategoryId } from '@/data'
import { countOpen, rankPage, useAffinity, useSeen, useStreak, type SignalKind } from '@/lib/affinity'
import { useFollowedSections } from '@/lib/store'
import { useEdition } from '@/lib/edition'
import { Match, hasScore, inPlay, useSport } from '@/live/sport'
import { Poll, TimelineHeadline, usePolls, useTimeline, votePoll } from '@/live/timeline'
import { useTrendLevels } from '@/live/trends'
import { type FeedVideo, useFeedVideos } from '@/live/video'
import { VideoCard } from '@/components/video/VideoCard'
import { useToast } from '@/components/overlays/Toast'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'

/*
 * For you: one endless column of what is happening, newest first, bent a little towards what this
 * reader cares about. Laid out as the owner drew it for "Every desk" on the front page: on the left
 * one ruled box listing what to show (For you, Latest, then each desk, with the reader's say over
 * the mix on each desk's row); on the right the feed, one card under another, picture first.
 * Between headlines from other outlets sit our own stories, polls, live scores, what is trending
 * and where readers are talking, and the reader's place from last time is marked across the feed.
 * Everything it learns stays in the browser, and with the reader's account while signed in
 * (src/lib/affinity.ts, src/lib/sync.ts).
 */

type Mode = 'for-you' | 'latest' | CategoryId
type Aff = ReturnType<typeof useAffinity>
const EXTRA_EVERY = 5

type Post =
  | { kind: 'headline'; key: string; h: TimelineHeadline }
  | { kind: 'story'; key: string; s: Story }
  | { kind: 'poll'; key: string; poll: Poll }
  | { kind: 'scores'; key: string }
  | { kind: 'trends'; key: string }
  | { kind: 'talk'; key: string }
  | { kind: 'caught-up'; key: string; since: number }
  | { kind: 'video'; key: string; v: FeedVideo }

/** A broadcaster's video after the 3rd headline, then one every 6 (none when the edition has no video). */
const VIDEO_FIRST = 3
const VIDEO_EVERY = 6

/** Where the left list and the right column stick: under the masthead, or under the whole fixed top block from 1280px. */
const stick =
  'md:sticky md:self-start md:[--top:calc(var(--safe-top)+106px)] lg:[--top:calc(var(--safe-top)+74px)] xl:[--top:calc(var(--safe-top)+var(--head-h,58px)+16px)] md:top-[var(--top)] md:max-h-[calc(100dvh-var(--top)-12px)] md:overflow-y-auto no-scrollbar'

export function ForYouPage() {
  const [country] = useEdition()
  const tl = useTimeline(country.code)
  const [polls, replacePoll] = usePolls(country.code)
  const aff = useAffinity()
  const [streak, visit] = useStreak()
  const [seen, setSeen] = useSeen()
  const [mode, setMode] = useState<Mode>('for-you')
  const sport = useSport()
  const levels = useTrendLevels()
  const talk = useDiscussions('active', 4)
  useMinute()

  // Where the reader was last time, fixed for this visit so the marker does not move as they read.
  const since = useRef(seen)
  useEffect(() => visit(), [])

  // A desk the reader follows is a standing interest: it counts in the order like a desk set to
  // "more", a little stronger, on top of what their reading has taught (a desk set to "less" and
  // followed comes out about even). Kept out of the stored scores: unfollowing takes it away at once.
  const [follows] = useFollowedSections()
  const followed = MODES.filter((m) => (follows as string[]).includes(m.id)).map((m) => m.label)
  const scores = () => (follows.length ? { ...aff.scores, desk: { ...aff.scores.desk, ...Object.fromEntries(follows.map((d) => [d, Math.min(20, (aff.scores.desk[d] ?? 0) + FOLLOW_BOOST)])) } } : aff.scores)
  // Rank each page once, with the scores as they were when it arrived: nothing reorders under the reader.
  const ranked = useRef(new Map<TimelineHeadline[], TimelineHeadline[]>())
  const headlines = useMemo(() => {
    if (mode === 'latest') return tl.pages.flat()
    if (mode !== 'for-you') return tl.pages.flat().filter((h) => h.desks.includes(mode))
    return tl.pages.flatMap((page) => {
      let r = ranked.current.get(page)
      if (!r) ranked.current.set(page, (r = rankPage(page, scores(), (h) => h.desks, (h) => h.source.name)))
      return r
    })
  }, [tl.pages, mode])

  const newest = useMemo(() => Math.max(0, ...tl.pages.flat().map((h) => (h.publishedAt ? Date.parse(h.publishedAt) : 0))), [tl.pages])
  // Remember the newest the reader has had in front of them, for next time.
  useEffect(() => {
    if (!newest) return
    const save = () => setSeen(newest)
    const t = window.setTimeout(save, 15000)
    window.addEventListener('pagehide', save)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('pagehide', save)
    }
  }, [newest])
  const newSince = since.current ? headlines.filter((h) => h.publishedAt && Date.parse(h.publishedAt) > since.current).length : 0

  const sportNow = useMemo(() => sportMoments(sport.board?.competitions ?? []), [sport.board])
  const trend = levels.find((l) => l.trends.length >= 3) ?? null
  const ours = useMemo(() => newestFirst(STORIES.filter((s) => isFresh(s) && (mode === 'for-you' || mode === 'latest' || s.cats.includes(mode as CategoryId)))).slice(0, 4), [mode, STORIES.length])
  const ourCounts = useCounts(NONE, ours.map((s) => s.id).join(',') || undefined)

  // Broadcasters' videos among the posts. A video stays after the headline it was first placed
  // after, so posts arriving at the top never move a video the reader is watching to another place.
  const videos = useFeedVideos()
  const placed = useRef<{ mode: string; after: Map<string, FeedVideo> }>({ mode, after: new Map() })
  if (placed.current.mode !== mode) placed.current = { mode, after: new Map() }

  const posts = useMemo(() => {
    const { after } = placed.current
    const used = new Set([...after.values()].map((v) => v.video.id))
    let sinceVideo = 0
    let anyVideo = false
    const extras: Post[] = []
    const openPolls = polls.filter((p) => !p.closed)
    // Our own reporting first among the extras; then a poll, the scores, trends, the conversation.
    const queue: (Post | null)[] = [
      ours[0] ? { kind: 'story', key: `s-${ours[0].id}`, s: ours[0] } : null,
      openPolls[0] ? { kind: 'poll', key: `p-${openPolls[0].id}`, poll: openPolls[0] } : null,
      sportNow.length && (mode === 'for-you' || mode === 'latest' || mode === 'sport') ? { kind: 'scores', key: 'scores' } : null,
      ours[1] ? { kind: 'story', key: `s-${ours[1].id}`, s: ours[1] } : null,
      trend && (mode === 'for-you' || mode === 'latest') ? { kind: 'trends', key: 'trends' } : null,
      talk && talk.length >= 2 && (mode === 'for-you' || mode === 'latest') ? { kind: 'talk', key: 'talk' } : null,
      openPolls[1] ? { kind: 'poll', key: `p-${openPolls[1].id}`, poll: openPolls[1] } : null,
      ...ours.slice(2).map((s): Post => ({ kind: 'story', key: `s-${s.id}`, s })),
      ...openPolls.slice(2).map((p): Post => ({ kind: 'poll', key: `p-${p.id}`, poll: p })),
    ]
    for (const q of queue) if (q) extras.push(q)

    const out: Post[] = []
    let marked = false
    headlines.forEach((h, i) => {
      const at = h.publishedAt ? Date.parse(h.publishedAt) : 0
      // The reader's place from last time: before the first post they had already been shown.
      if (!marked && since.current && i > 0 && at && at <= since.current) {
        out.push({ kind: 'caught-up', key: 'caught-up', since: since.current })
        marked = true
      }
      out.push({ kind: 'headline', key: h.id, h })
      if ((i + 1) % EXTRA_EVERY === 0 && extras.length) out.push(extras.shift()!)
      sinceVideo += 1
      let v = after.get(h.id)
      // A new place: far enough from the last video, and not just above one already placed.
      if (!v && sinceVideo >= (anyVideo ? VIDEO_EVERY : VIDEO_FIRST) && !headlines.slice(i + 1, i + 4).some((n) => after.has(n.id))) {
        v = videos.find((c) => !used.has(c.video.id))
        if (v) {
          after.set(h.id, v)
          used.add(v.video.id)
        }
      }
      if (v) {
        // The same video, with what the newest answer says of it (a stream that has ended).
        out.push({ kind: 'video', key: `v-${v.video.id}`, v: videos.find((c) => c.video.id === v!.video.id) ?? v })
        sinceVideo = 0
        anyVideo = true
      }
    })
    // A short timeline still shows what it has to offer.
    if (headlines.length && headlines.length < EXTRA_EVERY * 3) out.push(...extras)
    return out
  }, [headlines, polls, ours, sportNow.length, !!trend, talk?.length, mode, videos])

  const note = (kind: SignalKind, h: TimelineHeadline) => {
    // Counted here: the headline's own page will not count the same open again.
    if (kind === 'open') countOpen(h.id)
    aff.note(kind, h.desks, h.source.name)
  }
  // The pulse line: how much has come in over the last hour, from how many outlets. Real counts only.
  const all = useMemo(() => tl.pages.flat(), [tl.pages])
  const reduce = useReducedMotion()
  const hourAgo = Date.now() - 3600_000
  const lastHour = all.filter((h) => h.publishedAt && Date.parse(h.publishedAt) > hourAgo).length
  const outlets = new Set(all.map((h) => h.source.name).filter(Boolean)).size

  const choose = (m: Mode) => {
    setMode(m)
    window.scrollTo({ top: 0 })
  }
  const line = !since.current
    ? `Newest first, from the ${country.name} edition and every desk.`
    : newSince > 0
      ? `${newSince} new ${newSince === 1 ? 'post' : 'posts'} since your last visit. Your place is marked.`
      : 'You are up to date. New posts appear at the top.'
  const desk = mode !== 'for-you' && mode !== 'latest' ? mode : null

  return (
    <Container className="grid gap-x-8 pb-16 pt-5 md:grid-cols-[212px_minmax(0,1fr)] md:pt-6 lg:gap-x-10 xl:grid-cols-[212px_minmax(0,1fr)_264px] min-[90rem]:grid-cols-[232px_minmax(0,1fr)_280px] min-[90rem]:gap-x-12">
      {/* Left: what to show, as one ruled box that stays in view while the feed scrolls. */}
      <div className={twMerge('min-w-0', stick)}>
        <div className="md:overflow-hidden md:rounded-[10px] md:border md:border-rule-strong md:bg-white">
          <header className="md:border-b-2 md:border-ink md:px-4 md:pb-3 md:pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h1 className="text-[28px] font-bold leading-none tracking-[-0.03em] md:text-[19px] md:tracking-[-0.02em]">For you</h1>
              {streak.days > 1 && (
                <p className="inline-flex items-center gap-1.5 rounded-full bg-signal-wash px-2.5 py-1 text-[13px] font-semibold text-signal-deep md:hidden">
                  <Flame className="size-4" aria-hidden="true" />
                  {`${streak.days} days in a row`}
                </p>
              )}
            </div>
            <p className="mt-1.5 text-[14px] leading-snug text-muted md:text-[12.5px]">{line}</p>
            {/* Why this order: said only when it is so (the For you mix, with at least one followed desk). */}
            {mode === 'for-you' && followed.length > 0 && (
              <p className="mt-1 text-[14px] leading-snug text-muted md:text-[12.5px]">
                {`Desks you follow move up: ${followed.slice(0, 3).join(', ')}${followed.length > 3 ? ` and ${followed.length - 3} more` : ''}.`}
              </p>
            )}
          </header>
          <ShowList mode={mode} choose={choose} aff={aff} lastHour={lastHour} />
        </div>
        {/* Between 768 and 1279px there is no right column: the pulse and the streak sit under the list (the streak only where the window is tall enough to show it whole). */}
        <div className="mt-3 hidden space-y-3 md:block xl:hidden">
          <Pulse items={all} outlets={outlets} />
          <div className="[@media(max-height:900px)]:hidden"><StreakCard days={streak.days} best={streak.best} /></div>
        </div>
      </div>

      <div className="min-w-0">
        {/* Phones: the same choices as dropdowns, never a row that scrolls sideways. */}
        <div className="sticky top-[calc(90px+var(--safe-top))] z-20 -mx-[18px] mt-3 grid gap-2 border-b border-rule bg-white/95 px-[18px] py-2 backdrop-blur supports-[backdrop-filter]:bg-white/85 sm:-mx-6 sm:px-6 min-[380px]:grid-cols-[minmax(0,1fr)_auto] md:hidden">
          <ChoiceMenu label="Show" value={mode} options={MODES.map((m) => ({ value: m.id, label: m.label }))} onChange={(id) => choose(id as Mode)} />
          {desk && (
            <ChoiceMenu
              className="min-[380px]:w-[136px]"
              label="Mix"
              value={tuneOf(aff, desk)}
              options={[{ value: 'auto', label: 'Auto' }, { value: 'more', label: 'More' }, { value: 'less', label: 'Less' }]}
              onChange={(v) => aff.setDesk(desk, v === 'more' ? 6 : v === 'less' ? -6 : 0)}
            />
          )}
        </div>
        {lastHour > 0 && (
          <p className="flex items-center gap-2 border-b border-rule py-2.5 text-[13px] font-semibold text-ink md:hidden">
            <LiveDot />
            {`${lastHour} in the last hour${outlets > 1 ? `, from ${outlets} outlets` : ''}`}
          </p>
        )}
        <NewPosts count={tl.waiting.length} onShow={() => {
          tl.showWaiting()
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }} />

        {tl.status === 'loading' && <Skeleton />}
        {tl.status === 'error' && (
          <Notice title="The timeline did not load" body="Check your connection, then try again.">
            <button type="button" onClick={() => location.reload()} className="mt-4 rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-ink-3">Try again</button>
          </Notice>
        )}
        {tl.status === 'off' && (
          <Notice title="Headlines are switched off here" body="The front page has today’s stories from our newsroom.">
            <Link to="/" className="mt-4 inline-block rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-ink-3">Go to the front page</Link>
          </Notice>
        )}

        {tl.status === 'ready' && (
          <>
            <ol className="relative md:[&>li:first-child>article]:pt-0" aria-label="Timeline">
              <AnimatePresence initial={false}>
                {posts.map((p, i) => (
                  <motion.li
                    key={p.key}
                    layout={reduce ? false : 'position'}
                    initial={reduce ? false : { opacity: 0, y: -12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    className="relative"
                  >
                    {p.kind === 'headline' && (
                      <HeadlineCard
                        h={p.h}
                        as="h2"
                        images={tl.images}
                        eager={i === 0}
                        likes={p.h.reactions?.up}
                        comments={p.h.comments ?? 0}
                        desk={desk ? undefined : deskOf(p.h)}
                        onSignal={(k) => note(k, p.h)}
                        lessOfThis
                        inPlace
                        track="foryou"
                      />
                    )}
                    {p.kind === 'story' && <OurCard story={p.s} as="h2" first={false} comments={ourCounts.comments[p.s.id] ?? 0} track="foryou:story" />}
                    {p.kind === 'poll' && <PollPost poll={p.poll} onVoted={replacePoll} />}
                    {p.kind === 'scores' && <ScoresPost matches={sportNow} />}
                    {p.kind === 'trends' && trend && <TrendsPost name={trend.name} trends={trend.trends.slice(0, 4)} />}
                    {p.kind === 'talk' && talk && <TalkPost list={talk} />}
                    {p.kind === 'caught-up' && <CaughtUp since={p.since} />}
                    {p.kind === 'video' && <VideoCard video={p.v.video} channel={p.v.channel} as="h2" track="foryou-video" />}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ol>
            {!headlines.length && !tl.more && (
              <Notice title={`Nothing in ${desk ? categoryName(desk) : 'the timeline'} yet`} body="Headlines arrive through the day. Try another desk, or come back in a few minutes." />
            )}
            <More more={tl.more} loading={tl.loadingMore} onMore={tl.loadMore} short={headlines.length < 4} />
            {tl.credit && <p className="mt-6 text-[12.5px] text-muted">Headlines from other outlets via <a href={tl.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{tl.credit.name}</a>. Each links to its original.</p>}
            <NotOurs small className="mt-4 max-w-[70ch]" />
          </>
        )}
      </div>

      {/* Right, where there is the width: the streak, how fast it is moving, what the web is looking at. */}
      <aside className={twMerge('hidden min-w-0 space-y-3 xl:block', stick)} aria-label="Your timeline">
        <StreakCard days={streak.days} best={streak.best} />
        <Pulse items={all} outlets={outlets} />
        <TrendsRail max={4} className="rounded-[10px] border border-rule bg-white px-4 py-3.5" />
      </aside>
    </Container>
  )
}

const NONE: TimelineHeadline[] = []
/** What following a desk is worth in the For you order (pressing + on a desk sets 6; scores run from -20 to 20). */
const FOLLOW_BOOST = 8
const deskOf = (h: TimelineHeadline) => {
  const c = h.desks.map((d) => getCategory(d)).find(Boolean)
  return c ? { id: c.id, name: c.name } : undefined
}

const MODES: { id: Mode; label: string }[] = [
  { id: 'for-you', label: 'For you' },
  { id: 'latest', label: 'Latest' },
  ...CATEGORIES.map((c) => ({ id: c.id as Mode, label: c.name })),
]

/** The reader's say over a desk: more of it, less of it, or left to what they read. */
type Tune = 'more' | 'less' | 'auto'
const tuneOf = (aff: Aff, desk: string): Tune => {
  const v = aff.scores.desk[desk] ?? 0
  return v >= 2 ? 'more' : v <= -2 ? 'less' : 'auto'
}

/**
 * What to show, as the rows of the box: For you and Latest, a heavier rule, then the desks. Each
 * desk's row also carries the reader's say over the mix (press for more of it, again for less,
 * again to leave it to what they read), so there is one list, not two. From 768px; phones get menus.
 */
function ShowList({ mode, choose, aff, lastHour }: { mode: Mode; choose: (m: Mode) => void; aff: Aff; lastHour: number }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = MODES.length
    const to = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (to < 0) return
    e.preventDefault()
    refs.current[MODES[to].id]?.focus()
  }
  return (
    <nav aria-label="Show" className="hidden md:block">
      <ul>
        {MODES.map((m, i) => {
          const on = mode === m.id
          const isDesk = i > 1
          const tune = isDesk ? tuneOf(aff, m.id) : 'auto'
          return (
            <li key={m.id} className={twMerge('relative flex items-stretch', i > 0 && 'border-t border-rule', i === 2 && 'border-t-2 border-rule-strong', on ? 'bg-ink text-white' : 'text-ink hover:bg-paper')}>
              {on && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-signal" />}
              <button
                ref={(el) => void (refs.current[m.id] = el)}
                type="button"
                aria-current={on ? 'true' : undefined}
                onClick={() => choose(m.id)}
                onKeyDown={(e) => onKey(e, i)}
                data-track="foryou:show"
                className={twMerge(
                  'flex h-[38px] min-w-0 flex-1 items-center justify-between gap-3 pl-4 pr-3 text-left text-[15px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal',
                  on ? 'font-semibold' : 'font-medium',
                  tune === 'less' && !on && 'text-faint'
                )}
              >
                <span className="truncate">{m.label}</span>
                {m.id === 'latest' && lastHour > 0 && (
                  <span className={twMerge('flex flex-none items-center gap-1.5 text-[12px] font-bold tabular-nums', on ? 'text-white' : 'text-signal-deep')}>
                    <LiveDot />
                    <span aria-hidden="true">{lastHour}</span>
                    <span className="sr-only">{`${lastHour} in the last hour`}</span>
                  </span>
                )}
              </button>
              {isDesk && (
                <button
                  type="button"
                  onClick={() => aff.setDesk(m.id, tune === 'auto' ? 6 : tune === 'more' ? -6 : 0)}
                  title={tune === 'more' ? `Showing more ${m.label}. Press for less.` : tune === 'less' ? `Showing less ${m.label}. Press to reset.` : `Show more ${m.label}`}
                  aria-label={`${m.label} in your mix: ${tune === 'more' ? 'more of it' : tune === 'less' ? 'less of it' : 'as you read'}. Change`}
                  data-track="foryou:tune"
                  className="group/t flex w-10 flex-none items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal"
                >
                  <span
                    className={twMerge(
                      'flex size-[22px] items-center justify-center rounded-full transition-colors duration-150',
                      tune === 'more' ? 'bg-signal text-ink' : tune === 'less' ? (on ? 'bg-white/20 text-white' : 'bg-ink/10 text-ink') : on ? 'text-mirror-light ring-1 ring-inset ring-white/30 group-hover/t:bg-white/15' : 'text-faint ring-1 ring-inset ring-rule-strong group-hover/t:bg-ink group-hover/t:text-white group-hover/t:ring-ink'
                    )}
                  >
                    {tune === 'less' ? <Minus className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
                  </span>
                </button>
              )}
            </li>
          )
        })}
      </ul>
      <p className="flex min-h-[34px] items-center border-t border-rule bg-paper px-4 py-1.5 text-[12px] leading-snug text-muted">
        {aff.learned ? (
          <button type="button" onClick={aff.reset} className="inline-flex items-center gap-1.5 font-semibold hover:text-ink">
            <RotateCcw className="size-3" aria-hidden="true" /> Start the mix again
          </button>
        ) : (
          'Press + for more of a desk.'
        )}
      </p>
    </nav>
  )
}

function NewPosts({ count, onShow }: { count: number; onShow: () => void }) {
  if (!count) return null
  return (
    <div className="pointer-events-none sticky top-[calc(152px+var(--safe-top))] z-30 flex h-0 justify-center md:top-[calc(102px+var(--safe-top))] lg:top-[70px] xl:top-[calc(70px+var(--head-x))]">
      <button type="button" onClick={onShow} className="pop pointer-events-auto mt-2 inline-flex h-10 flex-none items-center gap-2 rounded-full bg-signal px-4 text-[14px] font-bold text-ink shadow-[0_6px_20px_rgb(14_20_36/0.25)] hover:bg-signal-hover">
        <ArrowUp className="size-4" aria-hidden="true" />
        {`${count} new ${count === 1 ? 'post' : 'posts'}`}
      </button>
    </div>
  )
}

/* ---------- Posts that are not a headline: their own body, in the same card frame ---------- */

function Row({ children, className }: { children: React.ReactNode; className?: string }) {
  return <article className={twMerge(cardClass, className)}>{children}</article>
}

function PollPost({ poll, onVoted }: { poll: Poll; onVoted: (p: Poll) => void }) {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const voted = poll.mine !== null || poll.closed
  const vote = async (i: number) => {
    if (busy || poll.closed) return
    setBusy(true)
    try {
      onVoted(await votePoll(poll.id, i))
    } catch (e) {
      toast((e as Error).message || 'Your vote did not save. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const pct = (n: number) => (poll.total ? Math.round((n / poll.total) * 100) : 0)
  const leading = Math.max(...poll.counts)
  return (
    <Row className="border-b border-rule">
      <section aria-labelledby={`poll-${poll.id}`} className="rounded-[6px] border-2 border-ink bg-white p-5 sm:p-6">
        <p className="text-[13px] font-semibold text-muted">{poll.kind === 'pulse' ? 'Readers’ pulse' : 'Poll'}{poll.about && <> on <Link to={poll.about.path} className="text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink">{clipTitle(poll.about.title)}</Link></>}</p>
        <h2 id={`poll-${poll.id}`} className="mt-2 font-serif text-[25px] leading-[1.18] tracking-[-0.01em] text-ink">{poll.question}</h2>
        <ul className="mt-4 space-y-2">
          {poll.options.map((o, i) => (
            <li key={i}>
              {voted ? (
                <div className={twMerge('relative overflow-hidden rounded-[4px] border px-3.5 py-2.5', poll.mine === i ? 'border-ink' : 'border-rule')}>
                  <span aria-hidden="true" className={twMerge('absolute inset-y-0 left-0 transition-[width] duration-700 ease-[var(--ease-out-strong)]', poll.counts[i] === leading && leading > 0 ? 'bg-signal/30' : 'bg-paper-2')} style={{ width: `${pct(poll.counts[i])}%` }} />
                  <span className="relative flex items-center justify-between gap-3 text-[15.5px]">
                    <span className={twMerge(poll.mine === i ? 'font-bold text-ink' : 'text-ink')}>{o}{poll.mine === i && <span className="ml-2 text-[12.5px] font-semibold text-muted">Your vote</span>}</span>
                    <span className="font-semibold tabular-nums text-ink">{pct(poll.counts[i])}%</span>
                  </span>
                </div>
              ) : (
                <button type="button" disabled={busy} onClick={() => vote(i)} data-track="foryou:vote" className="w-full rounded-[4px] border border-rule-strong px-3.5 py-2.5 text-left text-[15.5px] font-semibold text-ink transition-colors duration-150 hover:border-ink hover:bg-paper disabled:opacity-60">
                  {o}
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
          <span className="tabular-nums">{poll.total.toLocaleString('en-GB')} {poll.total === 1 ? 'vote' : 'votes'}</span>
          <span>{poll.closed ? 'Closed' : `Closes ${untilLabel(poll.closesAt)}`}</span>
          {voted && !poll.closed && <button type="button" className="font-semibold text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink" onClick={() => onVoted({ ...poll, mine: null })}>Change my vote</button>}
        </p>
      </section>
    </Row>
  )
}
const clipTitle = (t: string) => (t.length > 70 ? `${t.slice(0, 68).trimEnd()}…` : t)
function untilLabel(iso: string) {
  const h = Math.round((Date.parse(iso) - Date.now()) / 3600000)
  if (h < 1) return 'within the hour'
  if (h < 24) return `in ${h} ${h === 1 ? 'hour' : 'hours'}`
  return `in ${Math.round(h / 24)} days`
}

/** In play first; otherwise results from the last few hours; otherwise what kicks off soon. */
function sportMoments(comps: { name: string; matches: { rows: Match[] } }[]): (Match & { compName: string })[] {
  const all = comps.flatMap((c) => c.matches.rows.map((m) => ({ ...m, compName: c.name })))
  const now = Date.now()
  const live = all.filter(inPlay)
  if (live.length) return live.slice(0, 4)
  const recent = all.filter((m) => m.status === 'ft' && hasScore(m) && now - Date.parse(m.kickoff) < 8 * 3600000).sort((a, b) => b.kickoff.localeCompare(a.kickoff))
  if (recent.length) return recent.slice(0, 4)
  return all.filter((m) => m.status === 'scheduled' && Date.parse(m.kickoff) - now < 6 * 3600000 && Date.parse(m.kickoff) > now).sort((a, b) => a.kickoff.localeCompare(b.kickoff)).slice(0, 4)
}

function ScoresPost({ matches }: { matches: (Match & { compName: string })[] }) {
  const live = matches.some(inPlay)
  return (
    <Row className="border-b border-rule">
      <section aria-label={live ? 'Live scores' : 'Scores'} className="rounded-[6px] bg-ink p-5 text-white sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-[17px] font-bold">{live ? <><LiveDot /> Playing now</> : matches[0]?.status === 'ft' ? 'Full time' : 'Kicking off soon'}</h2>
          <Link to="/sport" className="text-[13.5px] font-semibold text-mirror-light hover:text-white">All scores</Link>
        </div>
        <ul className="mt-3 divide-y divide-rule-dark">
          {matches.map((m) => (
            <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 py-3">
              <span className="flex min-w-0 items-center justify-end gap-2 text-right text-[15px] font-semibold"><span className="truncate">{m.home}</span><TeamBadge team={m.home} logo={m.homeLogo} size={22} plate /></span>
              <span className="flex min-w-[76px] flex-col items-center">
                <span className="text-[20px] font-extrabold tabular-nums tracking-[-0.02em]">{hasScore(m) ? `${m.hs} – ${m.as}` : new Date(m.kickoff).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <MatchState m={m} className="text-mirror" />
              </span>
              <span className="flex min-w-0 items-center gap-2 text-[15px] font-semibold"><TeamBadge team={m.away} logo={m.awayLogo} size={22} plate /><span className="truncate">{m.away}</span></span>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-[12.5px] text-mirror">{[...new Set(matches.map((m) => m.compName))].join(', ')}</p>
      </section>
    </Row>
  )
}

function TrendsPost({ name, trends }: { name: string; trends: { id: string; label: string; rank: number; moved: number; query: string }[] }) {
  return (
    <Row className="border-b border-rule">
      <section aria-labelledby="ft-trends" className="rounded-[6px] bg-paper-2 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="ft-trends" className="text-[17px] font-bold text-ink">Trending in {name}</h2>
          <Link to="/trends" className="text-[13.5px] font-semibold text-muted hover:text-ink">All trends</Link>
        </div>
        <ol className="mt-2">
          {trends.map((t) => (
            <li key={t.id} className="border-b border-rule last:border-0">
              <Link to={`/search?q=${encodeURIComponent(t.query)}`} className="group flex items-baseline gap-4 py-3">
                <span className="w-6 flex-none font-display text-[26px] font-extrabold tabular-nums leading-none text-signal-deep">{t.rank}</span>
                <span className="min-w-0 flex-1 text-[17px] font-semibold leading-tight text-ink group-hover:underline">{t.label}</span>
                {t.moved !== 0 && (
                  <span className={twMerge('flex flex-none items-center gap-0.5 text-[12.5px] font-semibold tabular-nums', t.moved > 0 ? 'text-signal-deep' : 'text-muted')}>
                    {t.moved > 0 ? <TrendingUp className="size-3.5" aria-hidden="true" /> : <TrendingDown className="size-3.5" aria-hidden="true" />}
                    <span className="sr-only">{t.moved > 0 ? 'Up' : 'Down'}</span>{Math.abs(t.moved)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </Row>
  )
}

function TalkPost({ list }: { list: { kind: string; id: string; title: string; path: string; outlet: string | null; comments: number; lastAt: string }[] }) {
  return (
    <Row className="border-b border-rule">
      <section aria-labelledby="ft-talk">
        <h2 id="ft-talk" className="flex items-center gap-2 text-[17px] font-bold text-ink"><MessageCircle className="size-[18px]" aria-hidden="true" /> Where readers are talking</h2>
        <ul className="mt-2 space-y-2">
          {list.slice(0, 3).map((d) => (
            <li key={`${d.kind}-${d.id}`}>
              <Link to={`${d.path}#comments`} className="group block rounded-[6px] border border-rule bg-white px-4 py-3 transition-colors duration-150 hover:border-ink">
                <span className="line-clamp-2 text-[16px] font-semibold leading-snug text-ink">{d.title}</span>
                <span className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-muted">
                  <span className="font-semibold text-ink tabular-nums">{d.comments} {d.comments === 1 ? 'comment' : 'comments'}</span>
                  <span>last {timeAgo(d.lastAt)}</span>
                  {d.outlet ? <span translate="no">{d.outlet}</span> : <OursMark label />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Row>
  )
}

/** Across the spine where the reader left off last time. */
function CaughtUp({ since }: { since: number }) {
  return (
    <div className="relative flex items-center gap-3 py-4">
      <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 bg-signal" />
      <span className="relative rounded-full bg-signal px-3.5 py-1 text-[13.5px] font-bold text-ink">
        You’re up to date
      </span>
      <span className="relative rounded-full bg-paper px-2 text-[13px] font-semibold text-muted">Seen at {new Date(since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{Date.now() - since > 864e5 ? `, ${new Date(since).toLocaleDateString([], { day: 'numeric', month: 'short' })}` : ''}</span>
    </div>
  )
}

/* ---------- Paging and states ---------- */

function More({ more, loading, onMore, short }: { more: boolean; loading: boolean; onMore: () => void; short: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  // Watched again after each page, so a desk with little in the pages so far keeps filling by itself.
  useEffect(() => {
    const el = ref.current
    if (!el || !more || loading) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && onMore(), { rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, loading, onMore])
  return (
    <div ref={ref} className="pt-6" aria-live="polite">
      {more ? (
        loading || short ? <Skeleton rows={1} /> : <button type="button" onClick={onMore} className="rounded-full border border-rule-strong px-5 py-2.5 text-[15px] font-semibold text-ink hover:border-ink">Show more</button>
      ) : (
        <div className="border-t-2 border-ink pt-4">
          <p className="text-[17px] font-bold text-ink">You’ve reached the oldest headline we hold.</p>
          <p className="mt-1 text-[15px] text-muted">Each desk keeps going further back.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => <Link key={c.id} to={`/${c.id}`} className="rounded-full bg-paper-2 px-3 py-1.5 text-[14px] font-semibold text-ink hover:bg-ink hover:text-white">{c.name}</Link>)}
          </div>
        </div>
      )}
    </div>
  )
}

/** The shape of a card while it loads: picture, outlet line, headline, details. */
function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={twMerge(cardClass, i === 0 && 'md:pt-0')}>
          <div className="shimmer aspect-[16/9] w-full rounded-[var(--radius-media)]" />
          <div className="mt-3.5 space-y-2.5">
            <div className="shimmer h-3.5 w-40 rounded" />
            <div className="shimmer h-6 w-11/12 rounded" />
            <div className="shimmer h-4 w-3/4 rounded" />
          </div>
        </div>
      ))}
    </div>
  )
}

function Notice({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="mt-6 border-t-2 border-ink pt-4">
      <p className="text-[20px] font-bold text-ink">{title}</p>
      <p className="mt-1 text-[16px] text-muted">{body}</p>
      {children}
    </div>
  )
}

/* ---------- The compact blocks beside the feed ---------- */

/**
 * How fast the timeline is moving: posts per hour over the last twelve hours, from the headlines
 * already loaded. The newest hour is lit. Real counts only; hidden until there are some.
 */
function Pulse({ items, outlets }: { items: TimelineHeadline[]; outlets: number }) {
  const now = Date.now()
  const hours = Array.from({ length: 12 }, () => 0)
  for (const h of items) {
    const t = h.publishedAt ? Date.parse(h.publishedAt) : NaN
    const ago = Math.floor((now - t) / 3600_000)
    if (ago >= 0 && ago < 12) hours[11 - ago]++
  }
  const total = hours.reduce((a, b) => a + b, 0)
  if (total < 3) return null
  const top = Math.max(...hours)
  return (
    <section aria-labelledby="ft-pulse" className="rounded-[10px] border border-rule bg-white px-4 py-3">
      <h2 id="ft-pulse" className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
        <LiveDot />
        {hours[11] ? `${hours[11]} in the last hour` : `${total} in the last 12 hours`}
      </h2>
      <div className="mt-2.5 flex h-9 items-end gap-[3px]" role="img" aria-label={`Posts per hour over the last 12 hours: ${hours.join(', ')}`}>
        {hours.map((n, i) => (
          <span key={i} className={twMerge('flex-1 rounded-t-[2px] transition-[height] duration-500', i === 11 ? 'bg-signal' : 'bg-ink/15')} style={{ height: `${Math.max(6, (n / top) * 100)}%` }} />
        ))}
      </div>
      <p className="mt-1.5 flex justify-between text-[11.5px] font-semibold text-faint"><span>12 hours ago</span><span>Now</span></p>
      {outlets > 1 && <p className="mt-2 border-t border-rule pt-2 text-[12.5px] text-muted [@media(max-height:820px)]:hidden">{`${total} posts from ${outlets} outlets so far`}</p>}
    </section>
  )
}

function StreakCard({ days, best }: { days: number; best: number }) {
  // The last seven days, today last: lit for each day of the current run.
  const today = new Date()
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today)
    d.setDate(today.getDate() - (6 - i))
    return { on: 6 - i < days, today: i === 6, label: new Intl.DateTimeFormat('en', { weekday: 'narrow' }).format(d) }
  })
  return (
    <section aria-labelledby="ft-streak" className="rounded-[10px] bg-ink px-4 py-3 text-white">
      <div className="flex items-center justify-between gap-3">
        <h2 id="ft-streak" className="flex items-baseline gap-2">
          <Flame className="size-[18px] self-center text-signal" aria-hidden="true" />
          <span className="text-[24px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">{days}</span>
          <span className="text-[13.5px] font-semibold text-mirror-light">{days === 1 ? 'day reading' : 'days in a row'}</span>
        </h2>
        {best > days && <span className="text-[12.5px] text-mirror">{`Best ${best}`}</span>}
      </div>
      <ol className="mt-2.5 grid grid-cols-7 gap-1.5" aria-label="This week">
        {week.map((d, i) => (
          <li key={i} className="flex flex-col items-center gap-1">
            <span className={twMerge('h-1.5 w-full rounded-full', d.on ? 'bg-signal' : 'bg-white/12', d.today && !d.on && 'ring-1 ring-signal')} />
            <span className={twMerge('text-[11px] font-semibold', d.today ? 'text-white' : 'text-mirror')}>{d.label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[12.5px] leading-snug text-mirror-light [@media(max-height:820px)]:hidden">{days <= 1 ? 'Read again tomorrow and this becomes a run.' : 'Open For you tomorrow to keep it going.'}</p>
    </section>
  )
}
