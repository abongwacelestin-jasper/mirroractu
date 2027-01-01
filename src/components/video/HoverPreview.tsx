import React, { useEffect, useRef, useState } from 'react'

import { useConsent } from '@/lib/consent'
import { VIDEO_STARTED, type VideoItem, useAutoplay } from '@/live/video'
import { embedUrl, isVideoId } from '@/live/videoApi'

/**
 * A video that starts by itself, without sound, while a mouse rests on its card: a look at it
 * before the reader chooses it. Wrapped around a card whose picture carries `data-preview`; the
 * player is laid exactly over that picture and is gone when the pointer leaves.
 *
 * The same rules as YouTubePlayer, which this does not replace:
 * - Nothing of YouTube's player loads unless the reader has allowed "Video by YouTube" and has
 *   kept autoplay on (useAutoplay: also off for reduced motion and data saving). Otherwise the
 *   card is exactly as it is without this.
 * - Only for a real mouse, and only after it has rested on the card for a moment: a pointer that
 *   is merely crossing the page loads nothing.
 * - Never smaller than 200 by 200 pixels (YouTube's minimum): the picture is measured, and a
 *   picture smaller than that either way gets no player.
 * - One video plays on a page at a time: a preview says it has started, as every player here does,
 *   and goes when another says so. It never starts while a player is already playing on the page,
 *   in view or not: a reader listening to a video they started must not lose it to a passing hover.
 * - It is YouTube's own player from youtube-nocookie.com, as YouTube serves it, and nothing of
 *   ours is drawn over it. It does not take the pointer: a press goes through to the card, which
 *   does what it always did.
 */

/** How long the pointer rests on a card before its video is loaded. */
const REST_MS = 350
/** YouTube's minimum for a player, either way. */
const SMALLEST = 200

type Box = { left: number; top: number; width: number; height: number }

export function HoverPreview({ video, children, className }: { video: VideoItem; children: React.ReactNode; className?: string }) {
  const { allows } = useConsent()
  const autoplay = useAutoplay()
  const may = allows('video') && autoplay.on
  const wrap = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  // Where the player goes, within the wrapper: the picture's own place. Null: no preview.
  const [box, setBox] = useState<Box | null>(null)
  // YouTube's player has arrived in its frame: until then it is clear, and the card's picture shows through.
  const [arrived, setArrived] = useState(false)

  const stop = () => {
    window.clearTimeout(timer.current)
    setBox(null)
    setArrived(false)
  }
  const start = () => {
    const el = wrap.current
    const picture = el?.querySelector<HTMLElement>('[data-preview]')
    if (!el || !picture || document.visibilityState !== 'visible') return
    // The pointer may have left without saying so (the page scrolled under it).
    if (!el.matches(':hover')) return
    // A player is already playing on this page: it is left alone.
    if (document.querySelector('[data-player="playing"]')) return
    const outer = el.getBoundingClientRect()
    const inner = picture.getBoundingClientRect()
    if (inner.width < SMALLEST || inner.height < SMALLEST) return
    setBox({ left: inner.left - outer.left, top: inner.top - outer.top, width: inner.width, height: inner.height })
  }

  const enter = (e: React.PointerEvent) => {
    if (!may || box || e.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(start, REST_MS)
  }

  // Playing: said for anything else that plays, and put away when something else says so.
  const on = box !== null
  useEffect(() => {
    if (!on) return
    // Said before this starts listening, so it does not hear itself.
    window.dispatchEvent(new Event(VIDEO_STARTED))
    const away = () => stop()
    const hidden = () => document.visibilityState !== 'visible' && stop()
    window.addEventListener(VIDEO_STARTED, away)
    // The layout under the player changes: it would no longer sit on its picture, or be large enough.
    window.addEventListener('resize', away)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener(VIDEO_STARTED, away)
      window.removeEventListener('resize', away)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [on])
  // Permission withdrawn, or autoplay switched off, while a preview is up: it goes.
  useEffect(() => {
    if (!may) stop()
  }, [may])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const src = box && isVideoId(video.id) ? embedUrl(video.id, { autoplay: true, mute: true }) : null

  return (
    <div ref={wrap} onPointerEnter={enter} onPointerLeave={stop} className={className ? `relative ${className}` : 'relative'}>
      {children}
      {box && src && (
        <span data-preview-player="" style={box} className="pointer-events-none absolute block overflow-hidden rounded-[var(--radius-media)]">
          <iframe
            key={video.id}
            src={src}
            title={`YouTube video player, preview without sound: ${video.title}`}
            tabIndex={-1}
            allow="autoplay; encrypted-media"
            // YouTube asks embedders to say where the player is shown: our address, nothing more.
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setArrived(true)}
            className={`absolute inset-0 size-full border-0 transition-opacity duration-300 motion-reduce:transition-none ${arrived ? '' : 'opacity-0'}`}
          />
        </span>
      )}
    </div>
  )
}
