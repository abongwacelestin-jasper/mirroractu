import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'
import { ArrowUp, Bookmark, Flame, MessageCircle, Minus, Plus, RotateCcw, Share2, TrendingDown, TrendingUp } from 'lucide-react'

import { AnimatePresence, m as motion, useReducedMotion } from 'framer-motion'
import { TrendsRail } from '@/components/feed/WebTrends'
import { HeadlineImage, NotOurs, OutLink, OutletIcon, isNew, shortAgo } from '@/components/feed/Headlines'
import { Reactions, useSaveHeadline } from '@/components/news/NewsActions'
import { useDiscussions } from '@/components/comments/Discussions'
import { timeAgo } from '@/components/comments/timeAgo'
import { StoryMedia } from '@/components/story/StoryImage'
import { OursMark } from '@/components/story/StoryParts'
import { TeamBadge } from '@/components/sport/TeamBadge'
import { MatchState } from '@/components/sport/live'
import { Container, LiveDot } from '@/components/ui'
import { CATEGORIES, STORIES, Story, categoryName, getCategory, isFresh, newestFirst, storyPath, type CategoryId } from '@/data'
import { rankPage, useAffinity, useSeen, useStreak, type SignalKind } from '@/lib/affinity'
import { useEdition } from '@/lib/edition'
import { useShare } from '@/lib/share'
import { newsPath } from '@/live/headlines'
import { Match, hasScore, inPlay, useSport } from '@/live/sport'
import { Poll, TimelineHeadline, usePolls, useTimeline, votePoll } from '@/live/timeline'
import { useTrendLevels } from '@/live/trends'
import { useToast } from '@/components/overlays/Toast'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'

/*
 * For you: one endless column of what is happening, newest first, bent a little towards what this
 * reader cares about. A time spine runs down the left; the reader's place from last time is marked
 * across it ("You're up to date"). Between headlines from other outlets sit our own stories, polls,
 * live scores, what is trending and where readers are talking. Everything it learns stays in the
 * browser, and with the reader's account while signed in (src/lib/affinity.ts, src/lib/sync.ts).
 */

type Mode = 'for-you' | 'latest' | CategoryId
const EXTRA_EVERY = 5

type Post =
  | { kind: 'headline'; key: string; h: TimelineHeadline }
  | { kind: 'story'; key: string; s: Story }
  | { kind: 'poll'; key: string; poll: Poll }
  | { kind: 'scores'; key: string }
  | { kind: 'trends'; key: string }
  | { kind: 'talk'; key: string }
  | { kind: 'caught-up'; key: string; since: number }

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

  // Where the reader was last time, fixed for this visit so the marker does not move as they read.
  const since = useRef(seen)
  useEffect(() => visit(), [])

  // Rank each page once, with the scores as they were when it arrived: nothing reorders under the reader.
  const ranked = useRef(new Map<TimelineHeadline[], TimelineHeadline[]>())
  const headlines = useMemo(() => {
    if (mode === 'latest') return tl.pages.flat()
    if (mode !== 'for-you') return tl.pages.flat().filter((h) => h.desks.includes(mode))
    return tl.pages.flatMap((page) => {
      let r = ranked.current.get(page)
      if (!r) ranked.current.set(page, (r = rankPage(page, aff.scores, (h) => h.desks, (h) => h.source.name)))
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

  const posts = useMemo(() => {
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
    })
    // A short timeline still shows what it has to offer.
    if (headlines.length && headlines.length < EXTRA_EVERY * 3) out.push(...extras)
    return out
  }, [headlines, polls, ours, sportNow.length, !!trend, talk?.length, mode])

  const note = (kind: SignalKind, h: TimelineHeadline) => aff.note(kind, h.desks, h.source.name)
  // The pulse line: how much has come in over the last hour, from how many outlets. Real counts only.
  const all = useMemo(() => tl.pages.flat(), [tl.pages])
  const reduce = useReducedMotion()
  const hourAgo = Date.now() - 3600_000
  const lastHour = all.filter((h) => h.publishedAt && Date.parse(h.publishedAt) > hourAgo).length
  const outlets = new Set(all.map((h) => h.source.name).filter(Boolean)).size

  return (
    <div className="bg-paper">
      <Container className="grid gap-x-10 pb-16 pt-6 sm:pt-8 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[208px_minmax(0,1fr)_300px]">
        {/* Left: where to look, and how the timeline is moving. Wide screens only. */}
        <aside className="hidden xl:block" aria-label="Desks">
          <div className="sticky top-[82px] xl:top-[calc(82px+var(--head-x))] space-y-4">
            <DeskNav mode={mode} setMode={setMode} aff={aff} />
            <Pulse items={all} />
          </div>
        </aside>

        <div className="min-w-0">
          <Header streak={streak.days} newSince={newSince} firstVisit={!since.current} country={country.name} lastHour={lastHour} outlets={outlets} />
          <ModeBar mode={mode} setMode={setMode} />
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
              <ol className="relative" aria-label="Timeline">
                <AnimatePresence initial={false}>
                  {posts.map((p) => (
                    <motion.li
                      key={p.key}
                      layout={reduce ? false : 'position'}
                      initial={reduce ? false : { opacity: 0, y: -12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                      className="relative"
                    >
                      {p.kind === 'headline' && <HeadlinePost h={p.h} images={tl.images} note={note} />}
                      {p.kind === 'story' && <StoryPost s={p.s} />}
                      {p.kind === 'poll' && <PollPost poll={p.poll} onVoted={replacePoll} />}
                      {p.kind === 'scores' && <ScoresPost matches={sportNow} />}
                      {p.kind === 'trends' && trend && <TrendsPost name={trend.name} trends={trend.trends.slice(0, 4)} />}
                      {p.kind === 'talk' && talk && <TalkPost list={talk} />}
                      {p.kind === 'caught-up' && <CaughtUp since={p.since} />}
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ol>
              {!headlines.length && (
                <Notice title={`Nothing in ${mode === 'for-you' || mode === 'latest' ? 'the timeline' : categoryName(mode as CategoryId)} yet`} body="Headlines arrive through the day. Try another desk, or come back in a few minutes." />
              )}
              <More more={tl.more} loading={tl.loadingMore} onMore={tl.loadMore} />
              {tl.credit && <p className="mt-6 text-[12.5px] text-muted">Headlines from other outlets via <a href={tl.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{tl.credit.name}</a>. Each links to its original.</p>}
            </>
          )}
        </div>

        {/* Right: what is moving on the web, and the reader's say over the mix. */}
        <aside className="hidden lg:block" aria-label="Your timeline">
          <div className="sticky top-[82px] xl:top-[calc(82px+var(--head-x))] space-y-4">
            <StreakCard days={streak.days} best={streak.best} />
            <TrendsRail max={5} className="rounded-[10px] bg-white p-4 ring-1 ring-rule" />
            <div className="xl:hidden"><InterestsCard aff={aff} /></div>
            <div className="hidden xl:block"><NotOurs small /></div>
          </div>
        </aside>
      </Container>
    </div>
  )
}

/* ---------- Top of the page ---------- */

function Header({ streak, newSince, firstVisit, country, lastHour, outlets }: { streak: number; newSince: number; firstVisit: boolean; country: string; lastHour: number; outlets: number }) {
  const line = firstVisit
    ? `The newest from the ${country} edition and every desk. It leans towards what you read.`
    : newSince > 0
      ? `${newSince} new ${newSince === 1 ? 'post' : 'posts'} since your last visit. Your place is marked.`
      : 'You are up to date. New posts appear at the top as they come in.'
  return (
    <header>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <h1 className="font-display text-[clamp(34px,5vw,46px)] font-extrabold leading-none tracking-[-0.045em] text-ink">For you</h1>
        {lastHour > 0 && (
          <p className="flex items-center gap-2 pb-1 text-[13.5px] font-semibold text-ink xl:hidden">
            <LiveDot />
            {`${lastHour} in the last hour${outlets > 1 ? `, from ${outlets} outlets` : ''}`}
          </p>
        )}
      </div>
      <p className="mt-2 max-w-[56ch] text-[15px] leading-snug text-muted">{line}</p>
      {streak > 1 && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-signal-wash px-3 py-1 text-[13.5px] font-semibold text-signal-deep lg:hidden">
          <Flame className="size-4" aria-hidden="true" /> {`${streak} days in a row`}
        </p>
      )}
    </header>
  )
}

const MODES: { id: Mode; label: string }[] = [
  { id: 'for-you', label: 'For you' },
  { id: 'latest', label: 'Latest' },
  ...CATEGORIES.map((c) => ({ id: c.id as Mode, label: c.name })),
]

function ModeBar({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  return (
    <div className="sticky top-[calc(90px+var(--safe-top))] z-20 lg:top-[58px] -mx-[18px] mt-4 border-b border-rule xl:hidden bg-paper/95 px-[18px] backdrop-blur supports-[backdrop-filter]:bg-paper/80 sm:mx-0 sm:px-0">
      {/* Phones and tablets: one menu, since eleven tabs do not fit across. */}
      <div className="py-2 lg:hidden">
        <ChoiceMenu
          className="sm:max-w-[340px]"
          label="Show"
          value={mode}
          options={MODES.map((m) => ({ value: m.id, label: m.label }))}
          onChange={(id) => {
            setMode(id as Mode)
            window.scrollTo({ top: 0 })
          }}
        />
      </div>
      <div role="tablist" aria-label="Show" className="no-scrollbar hidden snap-x gap-1 overflow-x-auto py-2 pr-10 [mask-image:linear-gradient(to_right,#000_calc(100%-48px),transparent)] lg:flex">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            onClick={() => {
              setMode(m.id)
              window.scrollTo({ top: 0 })
            }}
            className={twMerge(
              'flex min-h-10 flex-none snap-start items-center rounded-full px-3.5 text-[14px] font-semibold transition-colors sm:min-h-9 duration-150',
              mode === m.id ? 'bg-ink text-white' : 'text-muted hover:bg-paper-2 hover:text-ink',
              m.id === 'latest' && 'relative mr-3 after:absolute after:-right-2 after:top-1/2 after:h-4 after:w-px after:-translate-y-1/2 after:bg-rule-strong after:content-[""]'
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function NewPosts({ count, onShow }: { count: number; onShow: () => void }) {
  if (!count) return null
  return (
    <div className="pointer-events-none sticky top-[calc(150px+var(--safe-top))] z-30 lg:top-[120px] xl:top-[calc(120px+var(--head-x))] flex justify-center">
      <button type="button" onClick={onShow} className="pop pointer-events-auto mt-2 inline-flex items-center gap-2 rounded-full bg-signal px-4 py-2 text-[14px] font-bold text-ink shadow-[0_6px_20px_rgb(14_20_36/0.25)] hover:bg-signal-hover">
        <ArrowUp className="size-4" aria-hidden="true" /> {count} new {count === 1 ? 'post' : 'posts'}
      </button>
    </div>
  )
}

/* ---------- Posts ---------- */

/** A post's age: orange while it is new, and kept current while the page is open. */
function Stamp({ at }: { at: string | null }) {
  useMinute()
  if (!at) return null
  const fresh = isNew(at)
  return (
    <time dateTime={at} className={twMerge('inline-flex flex-none items-center gap-1.5 text-[13px] font-semibold tabular-nums', fresh ? 'text-signal-deep' : 'text-muted')}>
      {fresh && <span aria-hidden="true" className="size-1.5 rounded-full bg-signal motion-safe:animate-pulse" />}
      {shortAgo(at)}
    </time>
  )
}

/** Re-render once a minute, so ages stay true. */
function useMinute() {
  const [, set] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), 60_000)
    return () => window.clearInterval(t)
  }, [])
}

function Row({ children, className }: { children: React.ReactNode; className?: string }) {
  return <article className={twMerge('py-5', className)}>{children}</article>
}

function HeadlinePost({ h, images, note }: { h: TimelineHeadline; images: boolean; note: (k: SignalKind, h: TimelineHeadline) => void }) {
  const [noPic, setNoPic] = useState(false)
  const save = useSaveHeadline(h)
  const share = useShare()
  const desk = h.desks.map((d) => getCategory(d)).find(Boolean)
  const pic = images && !!h.image && !noPic
  return (
    <Row className="border-b border-rule py-4 sm:py-5">
      <div className="flex min-w-0 items-center gap-2 text-[13.5px]">
        <OutletIcon h={h} size={20} />
        <span className="truncate font-semibold text-ink" translate="no">{h.source.name ?? 'Another outlet'}</span>
        {desk && (
          <>
            <span aria-hidden="true" className="text-faint">in</span>
            <Link to={`/${desk.id}`} className="flex-none text-muted hover:text-ink hover:underline">{desk.name}</Link>
          </>
        )}
        <span className="ml-auto pl-2"><Stamp at={h.publishedAt} /></span>
      </div>
      <h2 className="mt-2 text-[20px] font-bold leading-[1.2] tracking-[-0.018em] text-ink sm:text-[22px]">
        <Link to={newsPath(h.id)} onClick={() => note('open', h)} data-track="foryou:open" lang={h.lang ?? undefined} className="hover:underline hover:decoration-signal hover:decoration-2 hover:underline-offset-4">
          {h.title}
          <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
        </Link>
      </h2>
      {h.description && <p className="mt-1.5 line-clamp-2 font-serif text-[16.5px] leading-[1.5] text-muted" lang={h.lang ?? undefined}>{h.description}</p>}
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" onClick={() => note('open', h)} className="mt-3 block overflow-hidden rounded-[10px]">
          <HeadlineImage h={h} ratio="aspect-[2/1]" onFail={() => setNoPic(true)} />
        </Link>
      )}
      <div className="mt-3 flex items-center gap-x-0.5 sm:gap-x-1">
        <Reactions id={h.id} initial={h.reactions} quiet onReact={(v) => v && note(v === 1 ? 'like' : 'dislike', h)} className="mr-1 sm:mr-2 [&_button]:h-9 [&_button]:px-3 [&_button]:text-[13.5px]" />
        <Link to={`${newsPath(h.id)}#comments`} onClick={() => note('comment', h)} className={actionClass} data-track="foryou:comments">
          <MessageCircle className="size-[17px]" aria-hidden="true" />
          {h.comments ? <span aria-hidden="true">{h.comments}</span> : <span aria-hidden="true" className="hidden sm:inline">Discuss</span>}
          <span className="sr-only">{h.comments ? `${h.comments} comments` : 'Start the discussion'}</span>
        </Link>
        <button type="button" aria-pressed={save.isSaved} onClick={() => (save.toggle(), !save.isSaved && note('save', h))} className={actionClass} title={save.isSaved ? 'Remove from Saved' : 'Save for later'}>
          <Bookmark className="size-[17px]" fill={save.isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
          <span className="sr-only">{save.isSaved ? 'Remove from Saved' : 'Save for later'}</span>
        </button>
        <button type="button" onClick={() => (share(h.title, newsPath(h.id)), note('share', h))} className={actionClass} title="Share">
          <Share2 className="size-[17px]" aria-hidden="true" />
          <span className="sr-only">Share</span>
        </button>
        <span className="ml-auto"><OutLink h={h} /></span>
      </div>
    </Row>
  )
}
const actionClass = 'inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[13.5px] font-semibold tabular-nums text-muted transition-colors duration-150 hover:bg-paper-2 hover:text-ink'

/** Our own reporting: set apart on ink, with the MirrorActu mark on the spine. */
function StoryPost({ s }: { s: Story }) {
  return (
    <Row className="border-b border-rule">
      <Link to={storyPath(s.id)} data-track="foryou:story" className="group block overflow-hidden rounded-[6px] bg-ink text-white">
        <StoryMedia story={s} vizTone="dark" ratio="aspect-[16/9]" className="rounded-none" />
        <div className="p-5 sm:p-6">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-mirror-light"><OursMark dark label /> <span className="text-mirror">{categoryName(s.cats[0])}</span></p>
          <h2 className="mt-2 text-[24px] font-bold leading-[1.12] tracking-[-0.025em] group-hover:underline group-hover:decoration-signal group-hover:decoration-2 group-hover:underline-offset-4 sm:text-[28px]">{s.h}</h2>
          <p className="mt-2 font-serif text-[17px] leading-[1.45] text-mirror-light">{s.st}</p>
        </div>
      </Link>
    </Row>
  )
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

function More({ more, loading, onMore }: { more: boolean; loading: boolean; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !more) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && onMore(), { rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, onMore])
  return (
    <div ref={ref} className="pt-6" aria-live="polite">
      {more ? (
        loading ? <Skeleton rows={1} /> : <button type="button" onClick={onMore} className="rounded-full border border-rule-strong px-5 py-2.5 text-[15px] font-semibold text-ink hover:border-ink">Show more</button>
      ) : (
        <div className="border-t-2 border-ink pt-4">
          <p className="text-[17px] font-bold text-ink">That’s the last three days.</p>
          <p className="mt-1 text-[15px] text-muted">Each desk keeps going further back.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => <Link key={c.id} to={`/${c.id}`} className="rounded-full bg-paper-2 px-3 py-1.5 text-[14px] font-semibold text-ink hover:bg-ink hover:text-white">{c.name}</Link>)}
          </div>
        </div>
      )}
    </div>
  )
}

function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="border-b border-rule py-5">
          <div className="space-y-2.5">
            <div className="shimmer h-4 w-40 rounded" />
            <div className="shimmer h-6 w-11/12 rounded" />
            <div className="shimmer h-6 w-3/4 rounded" />
            <div className="shimmer aspect-[16/9] w-full rounded-[4px]" />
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

/**
 * The desks as a list, for wide screens: all in view, no scrolling. Each desk also carries the
 * reader's say over the mix (more of it, less of it, or as they read), so there is one list, not two.
 */
function DeskNav({ mode, setMode, aff }: { mode: Mode; setMode: (m: Mode) => void; aff: ReturnType<typeof useAffinity> }) {
  const level = (d: string) => aff.scores.desk[d] ?? 0
  return (
    <nav aria-label="Show">
      <ul role="tablist" className="space-y-px">
        {MODES.map((m) => {
          const on = mode === m.id
          const desk = m.id !== 'for-you' && m.id !== 'latest'
          const v = desk ? level(m.id) : 0
          const tune = v >= 2 ? 'more' : v <= -2 ? 'less' : 'auto'
          return (
            <li key={m.id} className={twMerge('group relative flex items-center', m.id === 'latest' && 'mb-1.5 border-b border-rule pb-1.5')}>
              <button
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setMode(m.id)
                  window.scrollTo({ top: 0 })
                }}
                className={twMerge(
                  'flex h-8 w-full items-center rounded-full px-3 text-left text-[14px] font-semibold transition-colors duration-150',
                  on ? 'bg-ink text-white' : 'text-muted hover:bg-paper-2 hover:text-ink',
                  tune === 'less' && !on && 'text-faint'
                )}
              >
                {m.label}
              </button>
              {desk && (
                <button
                  type="button"
                  onClick={() => aff.setDesk(m.id, tune === 'more' ? -6 : tune === 'less' ? 0 : 6)}
                  title={tune === 'more' ? `Showing more ${m.label}. Tap for less.` : tune === 'less' ? `Showing less ${m.label}. Tap to reset.` : `More ${m.label}`}
                  aria-label={`${m.label}: ${tune === 'more' ? 'more of it' : tune === 'less' ? 'less of it' : 'as you read'}. Change`}
                  className={twMerge(
                    'absolute right-1 flex size-6 items-center justify-center rounded-full text-[12px] transition-[opacity,background-color] duration-150',
                    tune === 'auto' ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100' : 'opacity-100',
                    tune === 'more' ? 'bg-signal text-ink' : on ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-paper-2 text-muted hover:bg-ink hover:text-white'
                  )}
                >
                  {tune === 'less' ? <Minus className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-2 px-3 text-[12px] leading-snug text-faint">Use + on a desk to see more of it.</p>
      {aff.learned && (
        <button type="button" onClick={aff.reset} className="mt-1 inline-flex items-center gap-1.5 px-3 text-[12px] font-semibold text-muted hover:text-ink">
          <RotateCcw className="size-3" aria-hidden="true" /> Start again
        </button>
      )}
    </nav>
  )
}

/* ---------- The side columns ---------- */


/**
 * How fast the timeline is moving: posts per hour over the last twelve hours, from the headlines
 * already loaded. The newest hour is lit. Real counts only; hidden until there are some.
 */
function Pulse({ items }: { items: TimelineHeadline[] }) {
  useMinute()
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
    <section aria-labelledby="ft-pulse" className="rounded-[10px] bg-white p-3.5 ring-1 ring-rule">
      <h2 id="ft-pulse" className="flex items-center gap-2 text-[13.5px] font-bold text-ink"><LiveDot /> {hours[11] ? `${hours[11]} in the last hour` : `${total} in the last 12 hours`}</h2>
      <div className="mt-2.5 flex h-10 items-end gap-[3px]" role="img" aria-label={`Posts per hour over the last 12 hours: ${hours.join(', ')}`}>
        {hours.map((n, i) => (
          <span key={i} className={twMerge('flex-1 rounded-t-[2px] transition-[height] duration-500', i === 11 ? 'bg-signal' : 'bg-ink/15')} style={{ height: `${Math.max(6, (n / top) * 100)}%` }} />
        ))}
      </div>
      <p className="mt-1.5 flex justify-between text-[11.5px] font-semibold text-faint"><span>12 hours ago</span><span>Now</span></p>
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
    <section aria-labelledby="ft-streak" className="rounded-[10px] bg-ink p-4 text-white">
      <div className="flex items-center justify-between gap-3">
        <h2 id="ft-streak" className="flex items-baseline gap-2">
          <Flame className="size-5 self-center text-signal" aria-hidden="true" />
          <span className="font-display text-[28px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">{days}</span>
          <span className="text-[14.5px] font-semibold text-mirror-light">{days === 1 ? 'day reading' : 'days in a row'}</span>
        </h2>
        {best > days && <span className="text-[12.5px] text-mirror">{`Best ${best}`}</span>}
      </div>
      <ol className="mt-3 grid grid-cols-7 gap-1.5" aria-label="This week">
        {week.map((d, i) => (
          <li key={i} className="flex flex-col items-center gap-1.5">
            <span className={twMerge('h-2 w-full rounded-full', d.on ? 'bg-signal' : 'bg-white/12', d.today && !d.on && 'ring-1 ring-signal')} />
            <span className={twMerge('text-[11.5px] font-semibold', d.today ? 'text-white' : 'text-mirror')}>{d.label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2.5 text-[13px] leading-snug text-mirror-light">{days <= 1 ? 'Read again tomorrow and this becomes a run.' : 'Open For you tomorrow to keep it going.'}</p>
    </section>
  )
}

/**
 * The reader's say over the mix. Each desk is a chip: tap once for more of it, again for less,
 * again to leave it to what they read. What the timeline has learned shows as the chip's fill.
 */
function InterestsCard({ aff }: { aff: ReturnType<typeof useAffinity> }) {
  const level = (d: string) => aff.scores.desk[d] ?? 0
  const leaning = CATEGORIES.filter((c) => level(c.id) >= 2).sort((a, b) => level(b.id) - level(a.id)).slice(0, 2)
  const cycle = (id: string, v: number) => aff.setDesk(id, v >= 2 ? -6 : v <= -2 ? 0 : 6)
  return (
    <section aria-labelledby="ft-interests" className="rounded-[10px] bg-white p-4 ring-1 ring-rule">
      <h2 id="ft-interests" className="text-[16.5px] font-bold tracking-[-0.01em] text-ink">Tune your timeline</h2>
      <p className="mt-1 text-[13.5px] leading-snug text-muted">
        {leaning.length ? `Leaning towards ${leaning.map((c) => c.name).join(' and ')}. Tap a desk to change it.` : 'Tap a desk for more of it, twice for less.'}
      </p>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => {
          const v = level(c.id)
          const state = v >= 2 ? 'more' : v <= -2 ? 'less' : 'auto'
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => cycle(c.id, v)}
                aria-label={`${c.name}: ${state === 'more' ? 'more of it' : state === 'less' ? 'less of it' : 'as you read'}`}
                className={twMerge(
                  'inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-semibold transition-colors duration-150',
                  state === 'more' && 'bg-ink text-white hover:bg-ink-3',
                  state === 'less' && 'bg-paper text-faint line-through decoration-faint hover:text-muted',
                  state === 'auto' && 'text-ink ring-1 ring-rule-strong hover:ring-ink'
                )}
              >
                {state === 'more' ? <Plus className="size-3.5" aria-hidden="true" /> : state === 'less' ? <Minus className="size-3.5" aria-hidden="true" /> : null}
                {c.name}
              </button>
            </li>
          )
        })}
      </ul>
      {aff.learned && (
        <button type="button" onClick={aff.reset} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
          <RotateCcw className="size-3.5" aria-hidden="true" /> Start again
        </button>
      )}
      <div className="mt-4 border-t border-rule pt-3.5"><NotOurs small /></div>
    </section>
  )
}
