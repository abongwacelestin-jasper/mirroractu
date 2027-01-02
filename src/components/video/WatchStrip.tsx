import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OtherMark } from '@/components/feed/Headlines'
import { Container, TextLink } from '@/components/ui'
import { STRIP_MOST, useVideo, clubWords, useSportVideo } from '@/live/video'
import { isVideoId, videoDesks } from '@/live/videoApi'
import { ago } from '@/live/webTrends'
import { Avatar, FromYouTube, Thumb } from '@/pages/VideoPage'

/*
 * Watch: a row of the newest videos from the edition's broadcasters: on the front page, on each
 * desk's page (`desk`: only the videos filed under it, by the words of their titles), and at the
 * foot of Trends, stories and headline pages. Each is a link into the Watch feed (pages/WatchPage),
 * which opens at that video and goes on to the next. No player is loaded here, so nothing but the
 * videos' pictures comes from YouTube on this page.
 *
 * A row that scrolls sideways, one card snapping at a time; arrows from 640px. Labelled as not our
 * reporting. With fewer than four videos, or no Video desk at all, the section is not there.
 */
const MOST = STRIP_MOST

export function WatchStrip({ desk, name, sport = false, club, className }: {
  /** Only the videos filed under this desk (a desk page). With fewer than four of them the row is not there. */
  desk?: string
  /** The desk's name, for the heading: "Watch: Sport". */
  name?: string
  /** The sport channels' videos (competitions, clubs, sport broadcasters) in place of the news broadcasters'. */
  sport?: boolean
  /** Only videos about this club: its name in the title, or the club's own channel. Then two are enough for a row. */
  club?: string
  className?: string
}) {
  const news = useVideo()
  const games = useSportVideo(sport)
  const { status, answer } = sport ? games : news
  const words = club ? clubWords(club) : null
  const rail = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })
  const channels = new Map((answer?.channels ?? []).map((c) => [c.id, c]))
  const items = (answer?.items ?? []).filter((v) => isVideoId(v.id) && channels.has(v.channelId) && (sport || !desk || videoDesks(v.title, channels.get(v.channelId)!.name).includes(desk)) && (!club || (!!words && (words.test(v.title) || words.test(channels.get(v.channelId)!.name))))).slice(0, MOST)
  const feed = sport ? '/watch?show=sport' : desk ? `/watch?show=${desk}` : '/watch'
  const heading = (desk || club) && name ? `Watch: ${name}` : 'Watch'
  const shown = status === 'ready' && items.length >= (club ? 2 : 4)
  const from = sport ? 'competitions, clubs and sport broadcasters' : 'news broadcasters'

  // Which arrows have somewhere to go.
  useEffect(() => {
    const el = rail.current
    if (!el || !shown) return
    const measure = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      el.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [shown, items.length])

  if (!shown) return null
  const step = (dir: 1 | -1) => {
    const el = rail.current
    if (!el) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.8), behavior: calm ? 'auto' : 'smooth' })
  }

  return (
    <section aria-labelledby={`watch-${desk ?? 'all'}`} className={twMerge('bg-ink py-9 text-white lg:py-12', className)}>
      <Container>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-3 lg:mb-6">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-signal" />
            <h2 id={`watch-${desk ?? 'all'}`} className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">{heading}</h2>
            <p className="mt-1.5 flex max-w-[64ch] items-start gap-2.5 text-[13.5px] leading-snug text-mirror">
              <OtherMark dark className="mt-[3px]" />
              <span><b className="font-semibold text-white">Not MirrorActu reporting.</b> The newest videos from {from}, as they published them. Press one to watch it, then swipe on to the next.</span>
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-x-5 gap-y-2">
            <FromYouTube />
            <Link to={feed} data-track="watch:feed" className="inline-flex h-10 items-center gap-2 rounded-full bg-signal px-4 text-[14.5px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover">
              <Play className="size-3.5" fill="currentColor" strokeWidth={0} aria-hidden="true" /> Watch the feed
            </Link>
            <TextLink to="/video" className="text-[14.5px] text-white max-sm:hidden">All video</TextLink>
            <div className="hidden gap-2 sm:flex">
              <RailButton label="Earlier videos" disabled={edge.start} onClick={() => step(-1)}><ArrowLeft size={17} strokeWidth={2.2} aria-hidden="true" /></RailButton>
              <RailButton label="More videos" disabled={edge.end} onClick={() => step(1)}><ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" /></RailButton>
            </div>
          </div>
        </div>
      </Container>

      {/* The row starts on the page's own margin and runs to the screen's edge. */}
      <div className="mx-auto w-full max-w-[1440px]">
        <ul
          ref={rail}
          aria-label={`${items.length} videos from ${from}`}
          className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain scroll-px-[18px] px-[18px] pb-1 sm:scroll-px-6 sm:gap-5 sm:px-6 lg:scroll-px-10 lg:px-10 [&::-webkit-scrollbar]:hidden"
        >
          {items.map((v) => {
            const c = channels.get(v.channelId)!
            return (
              <li key={v.id} className="w-[min(74vw,284px)] flex-none snap-start sm:w-[284px] lg:w-[300px]">
                <Link
                  to={`/watch/${v.id}${sport ? '?show=sport' : desk ? `?show=${desk}` : ''}`}
                  data-track="watch:open"
                  aria-label={`Watch ${v.title}, from ${c.name}${v.live ? ', live now' : `, ${ago(v.publishedAt)}`}. Opens the Watch feed.`}
                  className="group block"
                >
                  <Thumb video={v} dark />
                  <span className="mt-3 flex items-center gap-2 text-[12.5px] font-semibold text-mirror">
                    <Avatar channel={c} size={20} dark />
                    <span translate="no" className="truncate">{c.name}</span>
                    {!v.live && <time dateTime={v.publishedAt} className="ml-auto flex-none font-normal">{ago(v.publishedAt)}</time>}
                  </span>
                  <span lang={c.lang} dir="auto" className="mt-1.5 line-clamp-3 text-[16.5px] font-semibold leading-[1.22] tracking-[-0.01em] text-white decoration-signal decoration-2 underline-offset-[0.16em] group-hover:underline group-focus-visible:underline">
                    {v.title}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

function RailButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-10 items-center justify-center rounded-full border border-mirror/40 text-white transition-colors duration-150 hover:border-white disabled:opacity-35 disabled:hover:border-mirror/40"
    >
      {children}
    </button>
  )
}
