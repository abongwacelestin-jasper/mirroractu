import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronUp, Headphones, Heart, Plus, Share2, Volume2, VolumeX } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OtherMark } from '@/components/feed/Headlines'
import { useToast } from '@/components/overlays/Toast'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { LiveBadge, type PlayerMode, YouTubeIcon, YouTubePlayer } from '@/components/video/YouTubePlayer'
import { CATEGORIES } from '@/data'
import { useAffinity } from '@/lib/affinity'
import { useEdition } from '@/lib/edition'
import { useShare } from '@/lib/share'
import { useFollowedSections } from '@/lib/store'
import { dock } from '@/live/miniPlayer'
import { type VideoAnswer, useVideo, useSportVideo } from '@/live/video'
import { clock, isVideoId } from '@/live/videoApi'
import { type WatchVideo, forYou, useFollowedChannels, useVideoLikes, useWatched, watchVideos, forgetLikes } from '@/live/watch'
import { ago } from '@/live/webTrends'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { Avatar } from '@/pages/VideoPage'

/*
 * Watch: the edition's news videos one to a screen. The reader swipes (or scrolls, or presses the
 * arrow keys) from one to the next, and each starts as it arrives, as videos among the headlines
 * do (components/video/YouTubePlayer: only for a reader who has allowed "Video by YouTube").
 *
 * It covers the whole window, over the masthead, on a ground of its own: ink, washed with the
 * colours of the video now on screen (its own picture, blurred). The phone's tab bar stays below
 * it. Each screen is the video in YouTube's own player, untouched and with nothing of ours drawn
 * over it, then whose it is, the broadcaster's title, its desks, and the ways to take part: like
 * (counted for everyone: live/watch.ts), follow the broadcaster, share, sound, open on YouTube.
 *
 * What comes first is made for the reader (forYou in live/watch.ts): their edition's own
 * broadcasters, the desks and broadcasters they follow or have been watching, and what they have
 * not watched yet. The filters give one desk, what is live, who they follow, or plain newest
 * first. An order is made once and then left alone: nothing moves under the reader's thumb.
 *
 * Never MirrorActu reporting, and said so on every screen. No adverts of ours here (Layout's
 * AD_FREE): the page is made of YouTube's data and player.
 */

const GROUND = '#070b16'
/** After this long on a video it counts as watched; after WATCHED_MS more it says something about the reader's interests. */
const SEEN_MS = 3500
const WATCHED_MS = 10000
/** How many of the newest sport-channel videos stand among everything; the Sport choice has them all. */
const SPORT_AMONG_ALL = 12

type Show = 'for-you' | 'latest' | 'live' | 'following' | string

export function WatchPage() {
  const { status, answer } = useVideo()
  // A refresh that comes back empty must not take the page from under a reader who is watching: the last answer is kept.
  const last = useRef(answer)
  if (answer) last.current = answer
  const held = answer ?? last.current
  if (held) return <Feed answer={held} />
  if (status === 'loading') return <Waiting />
  return <NotFoundPage />
}

/** The page's frame: over the whole window and the masthead; the phone's tab bar stays in reach below it. */
function Frame({ children, busy = false }: { children: React.ReactNode; busy?: boolean }) {
  // The page behind must not scroll: this page is the only thing that does.
  const frame = useRef<HTMLElement>(null)
  useEffect(() => {
    const before = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    // The masthead and the foot are under this page and cannot be seen: the Tab key must not land on them either.
    const under = [...document.querySelectorAll<HTMLElement>('body header, body footer')].filter((el) => !frame.current?.contains(el) && !el.inert)
    under.forEach((el) => (el.inert = true))
    return () => {
      document.documentElement.style.overflow = before
      under.forEach((el) => (el.inert = false))
    }
  }, [])
  return (
    <section
      ref={frame}
      aria-label="Watch: news videos"
      aria-busy={busy}
      style={{ background: GROUND }}
      className="fixed inset-x-0 top-0 z-[58] flex flex-col text-white max-lg:bottom-[calc(60px+env(safe-area-inset-bottom))] lg:bottom-0"
    >
      {children}
    </section>
  )
}

function Waiting() {
  return (
    <Frame busy>
      <div className="flex w-full flex-1 flex-col justify-center gap-5 px-[18px] sm:px-6 lg:px-8 2xl:px-12">
        <div className="shimmer-dark aspect-video w-full max-w-[900px] rounded-[14px]" />
        <div className="shimmer-dark h-7 w-2/3 max-w-[520px] rounded-[4px]" />
        <div className="shimmer-dark h-5 w-1/3 max-w-[260px] rounded-[4px]" />
      </div>
    </Frame>
  )
}

function Feed({ answer }: { answer: VideoAnswer }) {
  const [country] = useEdition()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const toast = useToast()
  const share = useShare()
  const aff = useAffinity()
  const [follows] = useFollowedSections()
  const [followed, toggleFollow] = useFollowedChannels()
  const watched = useWatched()

  // Every video the page has been given, also one that has since left the list: a video on screen is never taken away.
  const known = useRef(new Map<string, WatchVideo>())
  // Sport's own channels (competitions, clubs, sport broadcasters) join the feed under Sport. Among
  // everything ("For you", "Latest") only the newest few of them, so the news is not crowded out.
  const sport = useSportVideo().answer
  const allChannels = useMemo(() => [...answer.channels, ...(sport?.channels ?? []).filter((c) => !answer.channels.some((a) => a.id === c.id))], [answer, sport])
  const sportIds = useMemo(() => new Set((sport?.items ?? []).map((v) => v.id)), [sport])
  const sportFew = useMemo(() => new Set((sport?.items ?? []).slice(0, SPORT_AMONG_ALL).map((v) => v.id)), [sport])
  const all = useMemo(() => {
    const channels = new Map(allChannels.map((c) => [c.id, c]))
    const seen = new Set<string>()
    const items = [...answer.items, ...(sport?.items ?? [])].filter((v) => isVideoId(v.id) && channels.has(v.channelId) && !seen.has(v.id) && !!seen.add(v.id))
    return watchVideos(items.map((video) => ({ video, channel: channels.get(video.channelId)! }))).map((v) => (sportIds.has(v.video.id) && !v.desks.includes('sport') ? { ...v, desks: ['sport', ...v.desks.filter((d) => d !== 'world')] } : v))
  }, [answer, sport, allChannels, sportIds])
  for (const v of all) known.current.set(v.video.id, v)

  const show: Show = params.get('show') || 'for-you'
  const by = params.get('by') && allChannels.some((c) => c.id === params.get('by')) ? params.get('by')! : ''
  // The video the address names (a shared link, a card pressed elsewhere) opens the feed.
  const { videoId } = useParams()
  const location = useLocation()
  const likedOnce = useRef(new Set<string>())
  // Counts and the reader's own likes are asked afresh each time the feed opens.
  useState(forgetLikes)
  const first = useRef(videoId && isVideoId(videoId) ? videoId : params.get('v'))

  const deskCounts = useMemo(() => {
    const n: Record<string, number> = {}
    for (const v of all) for (const d of v.desks) n[d] = (n[d] ?? 0) + 1
    return n
  }, [all])
  const liveCount = all.filter((v) => v.video.live).length
  const followingCount = all.filter((v) => followed.includes(v.channel.id)).length
  const filters: { id: Show; label: string; n?: number; live?: boolean }[] = [
    { id: 'for-you', label: 'For you' },
    { id: 'latest', label: 'Latest' },
    // The choice on screen stays in the row even when it empties (the last broadcaster unfollowed, the last stream over): the reader is not thrown back to the top.
    ...(liveCount || show === 'live' ? [{ id: 'live', label: 'Live', n: liveCount, live: true }] : []),
    ...(followingCount || show === 'following' ? [{ id: 'following', label: 'Following', n: followingCount }] : []),
    ...CATEGORIES.filter((c) => deskCounts[c.id] || show === c.id).map((c) => ({ id: c.id, label: c.name, n: deskCounts[c.id] ?? 0 })),
  ]
  const active = filters.some((f) => f.id === show) ? show : 'for-you'

  // The order for this choice, made once; videos that arrive later join at the end.
  const orders = useRef(new Map<string, string[]>())
  const key = `${country.code}|${active}|${by}`
  const ids = useMemo(() => {
    const pool = all.filter((v) => (!by || v.channel.id === by) && (active === 'for-you' || active === 'latest' ? !sportIds.has(v.video.id) || sportFew.has(v.video.id) || v.video.id === first.current || !!by : active === 'live' ? v.video.live : active === 'following' ? followed.includes(v.channel.id) : v.desks.includes(active)))
    const held = orders.current.get(key)
    if (held) {
      const have = new Set(held)
      const next = [...held, ...pool.filter((v) => !have.has(v.video.id)).map((v) => v.video.id)]
      orders.current.set(key, next)
      return next
    }
    const ranked = active === 'latest' || active === 'live' ? pool : forYou(pool, { desk: aff.scores.desk, outlet: aff.scores.outlet, desks: follows as string[], channels: followed, seen: watched.seen() })
    let made = ranked.map((v) => v.video.id)
    if (first.current && known.current.has(first.current)) made = [first.current, ...made.filter((id) => id !== first.current)]
    orders.current.set(key, made)
    return made
    // The order is made when the choice or the list changes, not when the reader's scores do.
  }, [all, key])
  const list = ids.map((id) => known.current.get(id)).filter((v): v is WatchVideo => !!v)

  const likes = useVideoLikes(ids)
  const scroller = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(0)
  const [moved, setMoved] = useState(false)
  const calm = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const go = (i: number) => {
    const el = scroller.current?.children[Math.max(0, Math.min(list.length, i))] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
  }
  // Another choice starts at its first video.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
    setCurrent(0)
  }, [key])
  // Which screen is the one on screen.
  useEffect(() => {
    const root = scroller.current
    if (!root || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting || e.intersectionRatio < 0.6) continue
          const i = Number((e.target as HTMLElement).dataset.index)
          if (Number.isFinite(i)) {
            setCurrent(i)
            if (i > 0) setMoved(true)
          }
        }
      },
      { root, threshold: 0.6 }
    )
    for (const el of Array.from(root.children)) io.observe(el)
    return () => io.disconnect()
  }, [key, list.length])
  // The arrow keys, as a thumb would.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || document.querySelector('[aria-modal="true"]')) return
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'j') {
        e.preventDefault()
        go(current + 1)
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'k') {
        e.preventDefault()
        go(current - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // Staying on a video: it is watched, and a little later it says something about what the reader cares for.
  const now = list[current]
  const noted = useRef(new Set<string>())
  useEffect(() => {
    if (!now) return
    const id = now.video.id
    const a = window.setTimeout(() => watched.mark(id), SEEN_MS)
    const b = window.setTimeout(() => {
      if (noted.current.has(id)) return
      noted.current.add(id)
      aff.note('open', now.desks, now.channel.name)
    }, SEEN_MS + WATCHED_MS)
    return () => {
      window.clearTimeout(a)
      window.clearTimeout(b)
    }
  }, [now?.video.id])
  // The address and the tab's title are the video on screen, so a copied address opens this very
  // video. Written to the address bar directly, in place of the last one: to the site's router the
  // page has not changed, so nothing is drawn again and Back still leaves Watch in one step.
  useEffect(() => {
    if (!now) return
    const here = window.location
    const path = here.pathname.replace(/\/watch(\/[^/]*)?\/?$/, `/watch/${now.video.id}`)
    if (path !== here.pathname) window.history.replaceState(window.history.state, '', path + here.search + here.hash)
    document.title = `${now.video.title} (${now.channel.name}) | Watch | MirrorActu`
  }, [now?.video.id, key, params])

  const choose = (next: { show?: Show; by?: string }) => {
    const p = new URLSearchParams()
    const s = next.show ?? active
    const c = next.by ?? by
    if (s !== 'for-you') p.set('show', s)
    if (c) p.set('by', c)
    first.current = null
    setParams(p, { replace: true, preventScrollReset: true })
  }
  const like = async (v: WatchVideo) => {
    const on = !likes.liked(v.video.id)
    // Once for a video: liking, taking it back and liking again says nothing new about the reader.
    if (on && !likedOnce.current.has(v.video.id)) {
      likedOnce.current.add(v.video.id)
      aff.note('like', v.desks, v.channel.name)
    }
    const saved = await likes.toggle(v.video.id)
    if (saved === 'gone') toast('This video has left the desk, so it can no longer be liked.')
    else if (!saved) toast('Your like was not saved. Check your connection and try again.')
  }
  const follow = (v: WatchVideo) => {
    const on = !followed.includes(v.channel.id)
    toggleFollow(v.channel.id)
    toast(on ? `Following ${v.channel.name}: their videos come first` : `No longer following ${v.channel.name}`)
  }
  const send = (v: WatchVideo) => {
    aff.note('share', v.desks, v.channel.name)
    share(`${v.video.title} (${v.channel.name})`, `/watch/${v.video.id}`)
  }
  // Back, when the reader came from a page of ours; the front page when Watch was the first page opened.
  const back = () => (location.key !== 'default' ? navigate(-1) : navigate('/'))
  const label = filters.find((f) => f.id === active)?.label ?? 'For you'

  return (
    <Frame>
      {/* The bar: out, what this is, whose videos, and the choices. */}
      <header className="relative z-10 flex-none border-b border-white/10 pt-[var(--safe-top,0px)]" style={{ background: `${GROUND}e6` }}>
        {/* One bar where there is the width for it; on a narrower window the choices take a row of their own under it. */}
        <div className="flex w-full flex-wrap items-center gap-x-3 px-3 sm:px-6 lg:flex-nowrap lg:gap-x-5 lg:px-8 2xl:px-12">
          <div className="flex h-[52px] min-w-0 flex-none items-center gap-3 lg:h-[60px]">
          <button type="button" onClick={back} aria-label="Leave Watch" className="flex size-10 flex-none items-center justify-center rounded-full text-white transition-colors duration-150 hover:bg-white/10">
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <h1 className="flex min-w-0 items-baseline gap-2.5">
            <span className="text-[22px] font-bold leading-none tracking-[-0.03em]">Watch</span>
            <span className="truncate font-serif text-[15px] font-light italic text-mirror-light max-[419px]:hidden">{`${country.name} edition`}</span>
          </h1>
          </div>
          <p aria-live="polite" className="ml-auto flex-none text-[13px] tabular-nums text-mirror max-sm:hidden lg:order-4 lg:ml-0">
            {current < list.length ? <><b className="font-semibold text-white">{current + 1}</b>{` of ${list.length}`}</> : 'All watched'}
          </p>
          {allChannels.length > 1 && (
            <ChoiceMenu
              tone="dark"
              label="From"
              value={by}
              options={[{ value: '', label: 'Everyone' }, ...allChannels.map((c) => ({ value: c.id, label: c.name }))]}
              onChange={(id) => choose({ by: id })}
              className="h-10 w-auto max-w-[190px] flex-none rounded-full text-[14px] max-sm:ml-auto sm:max-w-[240px] lg:order-5"
            />
          )}
        <div role="group" aria-label="Show" className="no-scrollbar -mx-3 flex w-[calc(100%+24px)] flex-none gap-1.5 overflow-x-auto px-3 pb-2.5 sm:-mx-6 sm:w-[calc(100%+48px)] sm:px-6 lg:order-3 lg:mx-0 lg:w-auto lg:min-w-0 lg:flex-1 lg:px-0 lg:pb-0 [&::-webkit-scrollbar]:hidden">
          {filters.map((f) => {
            const on = f.id === active
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                onClick={() => choose({ show: f.id })}
                data-track={`watch:show-${f.id}`}
                className={twMerge(
                  'inline-flex h-9 flex-none items-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold transition-colors duration-150',
                  on ? 'bg-white text-ink' : 'bg-white/[0.07] text-mirror-light hover:bg-white/15 hover:text-white'
                )}
              >
                {f.live && <span aria-hidden="true" className="size-1.5 rounded-full bg-signal" />}
                {f.label}
                {f.n !== undefined && <span className={twMerge('text-[12px] font-medium tabular-nums', on ? 'text-muted' : 'text-mirror')}>{f.n}</span>}
              </button>
            )
          })}
        </div>
        </div>
        {/* How far through this choice the reader is. */}
        <span aria-hidden="true" className="absolute inset-x-0 -bottom-px block h-0.5 origin-left bg-signal transition-transform duration-300 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${list.length ? Math.min(1, (current + 1) / list.length) : 0})` }} />
      </header>

      <div ref={scroller} aria-label={`${label}: ${list.length} videos`} className="no-scrollbar min-h-0 flex-1 snap-y snap-mandatory overflow-y-auto overscroll-contain [&::-webkit-scrollbar]:hidden">
        {list.map((v, i) => (
          <Slide
            key={v.video.id}
            v={v}
            index={i}
            total={list.length}
            // The video on screen and its two neighbours are whole; the rest keep their place and weigh nothing.
            near={Math.abs(i - current) <= 1}
            here={i === current}
            hint={i === 0 && !moved && list.length > 1}
            likes={likes.count(v.video.id)}
            liked={likes.liked(v.video.id)}
            following={followed.includes(v.channel.id)}
            onLike={() => like(v)}
            onFollow={() => follow(v)}
            onShare={() => send(v)}
            onListen={(at) => {
              // The video goes on in the small docked player, and the reader back to reading.
              dock(v.video, v.channel, at)
              navigate('/')
            }}
            onDesk={(d) => choose({ show: d })}
            onNext={() => go(i + 1)}
            onPrev={i > 0 ? () => go(i - 1) : undefined}
          />
        ))}
        {/* After the last video: said plainly, with somewhere to go. */}
        <section data-index={list.length} className="flex h-full snap-start flex-col items-center justify-center px-6 text-center">
          <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-signal text-ink"><Check className="size-7" strokeWidth={2.6} /></span>
          <h2 className="mt-5 font-serif text-[30px] font-normal leading-tight sm:text-[38px]">You have seen them all.</h2>
          <p className="mt-2 max-w-[44ch] text-[15px] leading-snug text-mirror-light">
            {active === 'for-you' && !by ? `Every video in the ${country.name} edition right now. Broadcasters publish through the day, so there is more soon.` : `Every video under “${label}” right now. The rest of the edition’s videos are one press away.`}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            {(active !== 'for-you' || by) && (
              <button type="button" onClick={() => choose({ show: 'for-you', by: '' })} className="inline-flex min-h-11 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-ink transition-colors duration-150 hover:bg-mirror-light">Watch everything</button>
            )}
            <button type="button" onClick={() => go(0)} className="inline-flex min-h-11 items-center rounded-full border border-white/25 px-5 text-[15px] font-semibold transition-colors duration-150 hover:border-white">Back to the first</button>
            <Link to="/" className="inline-flex min-h-11 items-center rounded-full border border-white/25 px-5 text-[15px] font-semibold transition-colors duration-150 hover:border-white">Read the headlines</Link>
          </div>
        </section>
      </div>
    </Frame>
  )
}

/** One video's screen. */
function Slide({ v, index, total, near, here, hint, likes, liked, following, onLike, onFollow, onShare, onListen, onDesk, onNext, onPrev }: {
  v: WatchVideo
  index: number
  total: number
  near: boolean
  here: boolean
  hint: boolean
  likes: number
  liked: boolean
  following: boolean
  onLike: () => void
  onFollow: () => void
  onShare: () => void
  /** Keep listening while reading: called with the second the video has reached. */
  onListen: (at: number) => void
  onDesk: (desk: string) => void
  onNext: () => void
  onPrev?: () => void
}) {
  const { video, channel } = v
  const [mode, setMode] = useState<PlayerMode>('poster')
  const [auto, setAuto] = useState(false)
  const [silent, setSilent] = useState(false)
  const [sound, setSound] = useState(0)
  const [noPicture, setNoPicture] = useState(false)
  const reached = useRef<() => number>(() => 0)
  const desks = v.desks.map((d) => CATEGORIES.find((c) => c.id === d)).filter((c): c is (typeof CATEGORIES)[number] => !!c)

  return (
    <article data-index={index} data-watch={video.id} aria-label={`Video ${index + 1} of ${total}, from ${channel.name}`} className="relative h-full snap-start snap-always overflow-hidden">
      {/* The ground takes the colours of the video's own picture. Decoration only. */}
      {near && !noPicture && (
        <img
          src={video.thumb}
          alt=""
          aria-hidden="true"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setNoPicture(true)}
          className={twMerge('pointer-events-none absolute inset-0 size-full scale-125 object-cover blur-[56px] saturate-150 transition-opacity duration-700 motion-reduce:transition-none', here ? 'opacity-60' : 'opacity-0')}
        />
      )}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(180deg, ${GROUND}b3 0%, ${GROUND}59 34%, ${GROUND}e6 100%)` }} />

      {/*
        The video is as large as the window allows, whatever its shape. Under 640px it runs edge to
        edge with the words under it. From 640px it is as wide as its height leaves room for, the
        words still under it. From 1024px the words stand beside it, in a column that grows with
        the window, and the video takes everything else: no empty margins on a wide screen.
      */}
      <div className="relative flex h-full w-full flex-col justify-center gap-y-3 py-2 [@media(max-height:600px)]:gap-y-2 [@media(max-height:600px)]:py-1 sm:mx-auto sm:w-[min(calc(100%-48px),calc((100dvh-410px)*1.7778))] sm:min-w-[min(calc(100%-48px),356px)] lg:grid lg:w-full lg:min-w-0 lg:grid-cols-[minmax(0,1fr)_clamp(300px,26vw,460px)] lg:items-center lg:gap-x-8 lg:px-8 lg:py-4 2xl:gap-x-12 2xl:px-12">
        <div className="min-w-0 lg:w-[min(100%,calc((100dvh-108px)*1.7778))] lg:justify-self-center">
          {near ? (
            <YouTubePlayer
              video={video}
              channel={channel.name}
              inFeed
              autoplay
              sound={sound}
              onMode={(m, _byReader, byItself) => {
                setMode(m)
                setAuto(byItself)
              }}
              onSilent={setSilent}
              onEnded={here ? onNext : undefined}
              time={reached}
              className="shadow-[0_30px_80px_-30px_rgba(0,0,0,.9)] sm:rounded-[14px]"
            />
          ) : (
            <div className="aspect-video w-full bg-black sm:rounded-[14px]" />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-y-3 lg:gap-y-7">
          <div className="px-[18px] sm:px-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar channel={channel} size={30} dark />
              <a href={channel.url} target="_blank" rel="noopener noreferrer" translate="no" className="min-w-0 truncate text-[15px] font-semibold hover:underline">{channel.name}</a>
              <button
                type="button"
                aria-pressed={following}
                onClick={onFollow}
                data-track={`watch:${following ? 'unfollow' : 'follow'}`}
                className={twMerge('inline-flex h-8 flex-none items-center gap-1 rounded-full px-3 text-[13px] font-semibold transition-colors duration-150', following ? 'bg-white/10 text-mirror-light hover:bg-white/20' : 'bg-signal text-ink hover:bg-signal-hover')}
              >
                {following ? <Check className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
                {following ? 'Following' : 'Follow'}
                <span className="sr-only">{` ${channel.name}`}</span>
              </button>
              <span className="ml-auto flex-none text-[13px] tabular-nums text-mirror">
                {video.live ? <LiveBadge /> : <time dateTime={video.publishedAt}>{ago(video.publishedAt)}</time>}
              </span>
            </div>
            <h2 lang={channel.lang} dir="auto" className="mt-2.5 line-clamp-3 max-w-[32em] text-[20px] font-bold leading-[1.16] tracking-[-0.02em] [@media(max-height:800px)]:line-clamp-2 [@media(max-height:600px)]:line-clamp-1 sm:text-[26px] sm:[@media(max-height:700px)]:line-clamp-1 sm:[@media(max-height:700px)]:text-[20px] lg:mt-4 lg:line-clamp-6 lg:text-[clamp(24px,2.1vw,36px)] lg:leading-[1.12] lg:[@media(max-height:800px)]:line-clamp-4 lg:[@media(max-height:700px)]:text-[clamp(22px,2vw,30px)]">
              {video.title}
            </h2>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
              {desks.map((c) => (
                <button key={c.id} type="button" onClick={() => onDesk(c.id)} data-track="watch:desk" className="inline-flex h-7 items-center rounded-full border border-white/20 px-2.5 text-[12.5px] font-semibold text-mirror-light transition-colors duration-150 hover:border-white hover:text-white">
                  {c.name}<span className="sr-only">: show only these videos</span>
                </button>
              ))}
              {!video.live && video.durationS !== null && <span className="text-[12.5px] tabular-nums text-mirror"><span className="sr-only">Length </span>{clock(video.durationS)}</span>}
              <span className="flex items-center gap-1.5 text-[12.5px] text-mirror">
                <OtherMark dark />
                <span><b className="font-semibold text-mirror-light">Not MirrorActu reporting.</b><span className="[@media(max-height:700px)]:hidden"> Plays in YouTube’s player.</span></span>
              </span>
            </div>
          </div>

        {/* Taking part: a row under the words. */}
        <div className="flex flex-none items-start justify-around px-3 sm:justify-start sm:gap-5 sm:px-0 lg:flex-wrap lg:gap-x-3 lg:gap-y-4">
          <Act label={likes > 0 ? String(likes) : 'Like'} name={liked ? `Take back your like. ${likes} so far` : `Like this video. ${likes} so far`} pressed={liked} on={liked} onClick={onLike} track={`watch:${liked ? 'unlike' : 'like'}`}>
            <Heart key={String(liked)} className={twMerge('size-[22px]', liked && 'pop')} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
          </Act>
          <Act label="Share" name="Share this video" onClick={onShare} track="watch:share">
            <Share2 className="size-[21px]" aria-hidden="true" />
          </Act>
          {mode === 'playing' && auto && (
            <Act label={silent ? 'Sound on' : 'Mute'} name={silent ? 'Turn the sound on' : 'Mute this video, and the ones after it'} onClick={() => setSound((n) => n + 1)} track={`watch:${silent ? 'sound' : 'mute'}`} on={silent}>
              {silent ? <Volume2 className="size-[22px]" aria-hidden="true" /> : <VolumeX className="size-[22px]" aria-hidden="true" />}
            </Act>
          )}
          {mode === 'playing' && (
            <Act label="Listen" name="Keep listening while you read: the video moves to a small player and the headlines open" onClick={() => onListen(Math.floor(reached.current()))} track="watch:listen">
              <Headphones className="size-[21px]" aria-hidden="true" />
            </Act>
          )}
          <Act label="YouTube" name="Watch on YouTube (opens YouTube)" href={video.url} track="watch:youtube">
            <YouTubeIcon className="h-[15px]" />
            <ArrowUpRight className="absolute right-1.5 top-1.5 size-3 text-mirror" aria-hidden="true" />
          </Act>
          <div className="hidden lg:ml-auto lg:flex lg:gap-2">
            <Act label="" name="Previous video" onClick={onPrev} disabled={!onPrev} small><ChevronUp className="size-5" aria-hidden="true" /></Act>
            <Act label="" name="Next video" onClick={onNext} small><ChevronDown className="size-5" aria-hidden="true" /></Act>
          </div>
        </div>
        </div>
      </div>

      {/* Once, on the first video: how to move on. */}
      {hint && (
        <button type="button" onClick={onNext} className="absolute inset-x-0 bottom-2 mx-auto flex w-max [@media(max-height:680px)]:hidden items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-[12.5px] font-semibold text-mirror-light backdrop-blur transition-colors hover:bg-white/20 lg:bottom-4">
          <ChevronDown className="size-4 motion-safe:animate-bounce" aria-hidden="true" />
          <span className="lg:hidden">Swipe up for the next video</span>
          <span className="max-lg:hidden">Scroll, or press ↓, for the next video</span>
        </button>
      )}
    </article>
  )
}

/** One round control with its word under it. `on`: drawn filled (a like given, a video waiting for its sound). */
function Act({ label, name, children, onClick, href, pressed, on = false, disabled = false, small = false, track }: {
  label: string
  name: string
  children: React.ReactNode
  onClick?: () => void
  href?: string
  pressed?: boolean
  on?: boolean
  disabled?: boolean
  small?: boolean
  track?: string
}) {
  const ring = twMerge(
    'relative flex items-center justify-center rounded-full border transition-[background-color,border-color,scale] duration-150 group-active:scale-90 motion-reduce:group-active:scale-100',
    small ? 'size-10' : 'size-11 sm:size-12',
    on ? 'border-signal bg-signal text-ink' : 'border-white/15 bg-white/[0.08] text-white backdrop-blur group-hover:border-white/40 group-hover:bg-white/15'
  )
  const inner = (
    <>
      <span className={ring}>{children}</span>
      {label && <span className="text-[11.5px] font-semibold tabular-nums text-mirror-light">{label}</span>}
    </>
  )
  const cls = 'group flex w-14 flex-col items-center gap-1 disabled:opacity-35'
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" aria-label={name} data-track={track} className={cls}>{inner}</a>
  return <button type="button" onClick={onClick} disabled={disabled} aria-label={name} aria-pressed={pressed} data-track={track} className={cls}>{inner}</button>
}
