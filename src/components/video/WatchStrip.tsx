import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OtherMark } from '@/components/feed/Headlines'
import { Container, TextLink } from '@/components/ui'
import { STRIP_MOST, useVideo } from '@/live/video'
import { isVideoId } from '@/live/videoApi'
import { ago } from '@/live/webTrends'
import { Avatar, FromYouTube, Thumb } from '@/pages/VideoPage'

/*
 * Watch: a row of the newest videos from the edition's broadcasters, on the front page. Each is a
 * link to the Video desk, where that video is on the stage and plays in YouTube's player (asking
 * first when the reader has not allowed YouTube). No player is loaded here, so nothing but the
 * videos' pictures comes from YouTube on this page.
 *
 * A row that scrolls sideways, one card snapping at a time; arrows from 640px. Labelled as not our
 * reporting. With fewer than four videos, or no Video desk at all, the section is not there.
 */
const MOST = STRIP_MOST

export function WatchStrip({ className }: { className?: string }) {
  const { status, answer } = useVideo()
  const rail = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })
  const channels = new Map((answer?.channels ?? []).map((c) => [c.id, c]))
  const items = (answer?.items ?? []).filter((v) => isVideoId(v.id) && channels.has(v.channelId)).slice(0, MOST)
  const shown = status === 'ready' && items.length >= 4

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
    <section aria-labelledby="watch" className={twMerge('bg-ink py-9 text-white lg:py-12', className)}>
      <Container>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-3 lg:mb-6">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-signal" />
            <h2 id="watch" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Watch</h2>
            <p className="mt-1.5 flex max-w-[64ch] items-start gap-2.5 text-[13.5px] leading-snug text-mirror">
              <OtherMark dark className="mt-[3px]" />
              <span><b className="font-semibold text-white">Not MirrorActu reporting.</b> The newest videos from news broadcasters, as they published them. They play on the Video desk, in YouTube’s player.</span>
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-x-5 gap-y-2">
            <FromYouTube />
            <TextLink to="/video" className="text-[14.5px] text-white">All video</TextLink>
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
          aria-label={`${items.length} videos from news broadcasters`}
          className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain scroll-px-[18px] px-[18px] pb-1 sm:scroll-px-6 sm:gap-5 sm:px-6 lg:scroll-px-10 lg:px-10 [&::-webkit-scrollbar]:hidden"
        >
          {items.map((v) => {
            const c = channels.get(v.channelId)!
            return (
              <li key={v.id} className="w-[min(74vw,284px)] flex-none snap-start sm:w-[284px] lg:w-[300px]">
                <Link
                  to={`/video?v=${v.id}`}
                  state={{ play: true }}
                  data-track="watch:open"
                  aria-label={`Watch ${v.title}, from ${c.name}${v.live ? ', live now' : `, ${ago(v.publishedAt)}`}. Opens the Video desk.`}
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
