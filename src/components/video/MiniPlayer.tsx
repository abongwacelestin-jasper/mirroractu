import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Loader2, Pause, Play, X } from 'lucide-react'
import { AnimatePresence, m as motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { Link, useLocation } from 'react-router-dom'

import { useConsent } from '@/lib/consent'
import { useSheet } from '@/lib/prompts'
import { type Docked, undock, useDocked } from '@/live/miniPlayer'
import { EMBED_ORIGIN, type VideoChannel, clock, embedUrl } from '@/live/videoApi'
import { YouTubeIcon } from '@/components/video/YouTubePlayer'

/**
 * "Keep listening": the docked player, one for the whole site (components/layout/Layout), shown
 * only while a video is docked (src/live/miniPlayer.ts). It stays as the reader scrolls and as
 * they move between pages, so a broadcast can be listened to while the headlines are read.
 *
 * The video is YouTube's own player, exactly as YouTube serves it, always on screen and never
 * smaller than 200 by 200 pixels; nothing of ours is drawn over it. YouTube does not allow a
 * video's sound without its picture, so this cannot fold away to a bar: it is closed or it is
 * shown. What is ours is around it, like a radio's face: who is speaking, the title, play and
 * pause, where it has got to (asked of the player by message, as YouTube's own script does), a
 * way into the Watch feed, and Close.
 *
 * On phones it is a sheet across the foot of the screen, above the tab bar and above the
 * read-aloud player's place; from 640px a card in the bottom right corner. On /watch it is not
 * drawn, and arriving there closes it: the feed plays there. Without the reader's permission for
 * "Video by YouTube" it closes: it never asks. While it is up no optional prompt opens, and the
 * anchored advert and the live alert stand aside, so nothing of ours comes to lie over the player.
 */
export function MiniPlayer() {
  const d = useDocked()
  const { allows } = useConsent()
  const allowed = allows('video')
  const { pathname } = useLocation()
  const onWatch = pathname === '/watch' || pathname.startsWith('/watch/')

  // Arriving at the Watch feed closes it. (Docked from the feed itself, it waits for the next page.)
  useEffect(() => {
    if (pathname === '/watch' || pathname.startsWith('/watch/')) undock()
  }, [pathname])
  // Permission withdrawn, or never given: nothing of YouTube's is loaded.
  useEffect(() => {
    if (d && !allowed) undock()
  }, [d, allowed])

  const shown = !!d && allowed && !onWatch
  // A panel on screen (lib/prompts): no optional prompt offers itself over the player, and the
  // anchored advert and the live alert stand aside for it.
  useSheet('video', shown)
  return (
    <>
      {/* On phones the sheet covers the foot of the page: room for it, so the page's own foot can still be reached. */}
      {shown && <div aria-hidden="true" className="h-[calc(max(200px,56.25vw)+150px)] sm:hidden print:hidden" />}
      <AnimatePresence>{shown && d && <Dock key={d.turn} d={d} />}</AnimatePresence>
    </>
  )
}

/** What YouTube's player says it is doing: 1 playing, 2 paused, 3 loading the next seconds, 0 ended. */
type Doing = number | null

function Dock({ d }: { d: Docked }) {
  const { video, channel, startAt } = d
  const reduce = useReducedMotion()
  // Leaving: the player goes at once, so nothing is heard while the card slides away.
  const present = useIsPresent()
  const root = useRef<HTMLElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [arrived, setArrived] = useState(false)
  const [ready, setReady] = useState(false)
  const [doing, setDoing] = useState<Doing>(null)
  const [at, setAt] = useState(startAt ?? 0)
  const [length, setLength] = useState<number | null>(video.durationS)
  // While the reader drags the line, it shows where they are dragging to, not where the player is.
  const [dragging, setDragging] = useState<number | null>(null)

  const origin = typeof window !== 'undefined' ? window.location.origin : undefined
  const src = embedUrl(video.id, { autoplay: true, api: true, origin, ...(startAt ? { start: startAt } : {}) })
  const post = (message: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), EMBED_ORIGIN)
  const command = (func: string, args: unknown[] = []) => post({ event: 'command', func, args })

  // Ask the player to say what it is doing (as YouTube's own script for embedders does), and listen
  // for that from its own frame and address only.
  useEffect(() => {
    let knock = 0
    let known = false
    const heard = (e: MessageEvent) => {
      if (e.origin !== EMBED_ORIGIN || e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return
      let said: { event?: unknown; info?: { playerState?: unknown; currentTime?: unknown; duration?: unknown } | null }
      try {
        said = JSON.parse(e.data)
      } catch {
        return
      }
      if (said.event !== 'onReady' && said.event !== 'infoDelivery' && said.event !== 'initialDelivery') return
      if (!known) {
        known = true
        window.clearInterval(knock)
        setReady(true)
      }
      const info = said.info
      if (!info) return
      if (typeof info.playerState === 'number') setDoing(info.playerState)
      if (typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)) setAt(info.currentTime)
      if (typeof info.duration === 'number' && Number.isFinite(info.duration) && info.duration > 0) setLength(info.duration)
    }
    window.addEventListener('message', heard)
    knock = window.setInterval(() => post({ event: 'listening', id: 1, channel: 'widget' }), 500)
    return () => {
      window.clearInterval(knock)
      window.removeEventListener('message', heard)
    }
  }, [])
  // Escape closes it when the keyboard is inside it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && root.current?.contains(document.activeElement)) undock()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  if (!src) return null
  const playing = doing === 1 || doing === 3
  const live = video.live
  const whole = !live && length ? length : null
  const now = dragging ?? at
  const share = whole ? Math.max(0, Math.min(1, now / whole)) : 0
  const round = 'flex size-9 flex-none items-center justify-center rounded-full text-mirror-light transition-colors duration-150 hover:bg-white/10 hover:text-white'

  return (
    <motion.section
      ref={root}
      aria-label={`Keep listening: ${video.title}, from ${channel.name}`}
      data-mini-player=""
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 36, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, transition: { duration: 0.16, ease: 'easeIn' } }}
      transition={reduce ? { duration: 0.12 } : { type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
      // Above the tab bar (60px and its 1px rule), and above the read-aloud player's place while that is up (--listen-h, its
      // height; on wide screens a little more, for the gap between the two cards).
      className="fixed inset-x-0 bottom-[calc(61px+env(safe-area-inset-bottom)+var(--listen-h,0px))] z-[56] origin-bottom overflow-hidden rounded-t-[14px] bg-ink text-mirror-light shadow-[0_0_0_1px_rgba(174,184,198,.16),0_-22px_60px_-18px_rgba(0,0,0,.7)] sm:inset-x-auto sm:bottom-[calc(73px+env(safe-area-inset-bottom)+var(--listen-h,0px))] sm:right-3 sm:w-[356px] sm:origin-bottom-right sm:rounded-[14px] sm:shadow-[0_0_0_1px_rgba(174,184,198,.18),0_34px_80px_-22px_rgba(6,10,20,.85),0_10px_24px_-12px_rgba(6,10,20,.6)] lg:bottom-[calc(20px+var(--listen-h,0px)*1.1875)] lg:right-5 print:hidden"
    >
      {/* Ours: what this is, the way into the Watch feed, and Close. */}
      <header className="flex h-11 items-center gap-2 pl-3.5 pr-1.5">
        <Bars moving={playing && !reduce} />
        <p className="min-w-0 flex-1 truncate text-[12.5px] font-bold uppercase tracking-[0.09em] text-white">Keep listening</p>
        <Link
          to={`/watch/${video.id}`}
          onClick={() => undock()}
          data-track="video:mini-watch"
          className="inline-flex h-8 flex-none items-center gap-1 rounded-full border border-white/20 pl-3 pr-2.5 text-[12.5px] font-semibold text-white transition-colors duration-150 hover:border-white/60 hover:bg-white/5"
        >
          Open in Watch <ArrowUpRight className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
        </Link>
        <button type="button" onClick={() => undock()} data-track="video:mini-close" aria-label="Stop the video and close the player" className={round}>
          <X className="size-[18px]" aria-hidden="true" />
        </button>
      </header>

      {/* YouTube's own player, untouched, never under 200 by 200. Its picture waits behind it until it has arrived. */}
      <div data-mini-frame="" className="relative aspect-video min-h-[200px] w-full min-w-[200px] bg-black">
        {present && (
          <>
            {!arrived && <img src={video.poster} alt="" aria-hidden="true" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" />}
            <iframe
              ref={frame}
              src={src}
              title={`YouTube video player: ${video.title}, from ${channel.name}`}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              // YouTube asks embedders to say where the player is shown: our address, nothing more.
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => setArrived(true)}
              className={`absolute inset-0 size-full border-0 transition-opacity duration-300 motion-reduce:transition-none ${arrived ? '' : 'opacity-0'}`}
            />
          </>
        )}
      </div>

      {/* Where it has got to: a line, which is also a slider. A live broadcast has no length: the line is whole. */}
      <div className="relative h-[3px] bg-ink-3">
        <div aria-hidden="true" className="h-full origin-left bg-signal" style={{ width: whole ? `${Math.round(share * 1000) / 10}%` : live ? '100%' : '0%' }} />
        {whole && (
          <input
            type="range"
            min={0}
            max={Math.floor(whole)}
            step={1}
            value={Math.floor(now)}
            disabled={!ready}
            onChange={(e) => {
              const to = Number(e.target.value)
              setDragging(to)
              command('seekTo', [to, true])
              setAt(to)
            }}
            onPointerUp={() => setDragging(null)}
            onBlur={() => setDragging(null)}
            aria-label="Position in the video"
            aria-valuetext={`${clock(now)} of ${clock(whole)}`}
            className="absolute inset-x-0 -top-2.5 h-6 w-full cursor-pointer opacity-0 focus-visible:opacity-100 focus-visible:accent-signal"
          />
        )}
      </div>

      <div className="flex items-center gap-3 py-3 pl-3 pr-3.5">
        <button
          type="button"
          onClick={() => command(playing ? 'pauseVideo' : 'playVideo')}
          disabled={!ready}
          data-track={playing ? 'video:mini-pause' : 'video:mini-play'}
          aria-label={!ready ? 'The video is loading' : playing ? 'Pause' : 'Play'}
          className="flex size-11 flex-none items-center justify-center rounded-full bg-signal text-ink transition-colors duration-150 hover:bg-signal-hover disabled:opacity-75"
        >
          {!ready ? <Loader2 className="size-5 motion-safe:animate-spin" aria-hidden="true" /> : playing ? <Pause className="size-5" fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play className="size-5 translate-x-px" fill="currentColor" strokeWidth={0} aria-hidden="true" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold leading-none text-mirror">
            <Initial channel={channel} />
            <span translate="no" className="truncate">{channel.name}</span>
            {live ? (
              <span className="ml-auto flex-none rounded-[3px] bg-signal px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.04em] text-ink">Live</span>
            ) : (
              whole && <span className="ml-auto flex-none tabular-nums text-mirror">{`${clock(now)} / ${clock(whole)}`}</span>
            )}
          </p>
          <p className="mt-1.5 line-clamp-2 text-[14.5px] font-semibold leading-[1.28] tracking-[-0.01em] text-white">{video.title}</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] leading-none text-mirror">
            <YouTubeIcon className="h-3" />
            Playing from YouTube
          </p>
        </div>
      </div>
    </motion.section>
  )
}

/** The broadcaster's own picture from YouTube; its initial when YouTube gave none or it does not load. */
function Initial({ channel }: { channel: VideoChannel }) {
  const [failed, setFailed] = useState(false)
  if (channel.avatar && !failed)
    return <img src={channel.avatar} alt="" width={18} height={18} decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-[18px] flex-none rounded-full bg-ink-3 object-cover" />
  return (
    <span aria-hidden="true" className="inline-flex size-[18px] flex-none items-center justify-center rounded-full bg-ink-3 text-[9.5px] font-bold text-mirror-light">
      {channel.name.charAt(0)}
    </span>
  )
}

/** Four bars that move while the video plays, and rest when it does not (and for reduced motion). */
function Bars({ moving }: { moving: boolean }) {
  const rest = [0.45, 0.9, 0.6, 0.3]
  return (
    <span aria-hidden="true" className="flex h-3.5 flex-none items-end gap-[2px]">
      {rest.map((h, i) => (
        <motion.span
          key={i}
          className="block h-full w-[3px] origin-bottom rounded-full bg-signal"
          initial={false}
          animate={moving ? { scaleY: [h, 1, 0.35, 0.8, h] } : { scaleY: h }}
          transition={moving ? { duration: 1.1 + i * 0.17, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
        />
      ))}
    </span>
  )
}
