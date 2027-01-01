import React, { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

import { VideoCard } from '@/components/video/VideoCard'
import { useEdition } from '@/lib/edition'
import { type FeedVideo, useFeedVideos } from '@/live/video'

/*
 * Videos among a feed's headlines: one video card after every few headline cards, the newest video
 * first, each video once.
 *
 *   const videos = useVideoSlots()                       // in the feed's component
 *   {cards.map((h, i) => (
 *     <React.Fragment key={h.id}>
 *       <li>…the headline card…</li>
 *       <FeedVideoItem slots={videos} after={i} dense />  // an <li>, or nothing
 *     </React.Fragment>
 *   ))}
 *
 * With no videos for the edition (the Video desk is off, or has none) every slot is empty and the
 * feed is exactly what it is without this. Nothing is asked of the API beyond what
 * `useFeedVideos` describes (live/video.ts).
 *
 * A slot keeps the video it was first given for as long as the feed is on the page: a newer list
 * arriving must not swap a video the reader is watching, nor move the cards under their thumb.
 * Later slots take the newest videos not yet placed.
 *
 * Two feeds on one page (the front page's "Every desk" and "Keep reading") share what has been
 * placed, so a video is on a page once: whichever feed reaches a slot first takes the next video.
 * A feed that leaves the page gives its videos back.
 */

/** The videos placed on the page now on screen, by every feed on it. Starts again with another page or edition. */
let page: { key: string; used: Set<string> } = { key: '', used: new Set() }

/** A video after the 2nd headline card, then one every 4. */
const FIRST = 2
const EVERY = 4

export type VideoSlots = {
  /** The video to show after the feed's card at this index (from 0), or null. */
  after: (index: number) => FeedVideo | null
}

/**
 * `skip`: leave out this many of the newest videos (the front page's Watch row already shows them).
 * `first`, `every`: after which card the first video comes, and how many cards lie between two.
 * `taken`: ids of videos the page shows elsewhere; never placed here.
 */
export function useVideoSlots({ skip = 0, first = FIRST, every = EVERY, taken }: { skip?: number; first?: number; every?: number; taken?: string[] } = {}): VideoSlots {
  const [country] = useEdition()
  const { pathname } = useLocation()
  const videos = useFeedVideos(skip)
  const key = `${country.code} ${pathname}`
  if (page.key !== key) page = { key, used: new Set() }
  const kept = useRef<{ key: string; slots: Map<number, FeedVideo> }>({ key, slots: new Map() })
  // Another edition has other broadcasters, another page its own feed: the slots start again.
  if (kept.current.key !== key) kept.current = { key, slots: new Map() }
  const { slots } = kept.current
  const { used } = page
  // Leaving the page (or a feed being made anew, as when a desk is switched) gives this feed's videos back.
  useEffect(() => {
    const mine = kept.current
    if (page.key === mine.key) for (const v of mine.slots.values()) page.used.add(v.video.id)
    return () => {
      if (page.key === mine.key) for (const v of mine.slots.values()) page.used.delete(v.video.id)
    }
  }, [key])
  const step = Math.max(2, Math.floor(every))
  const start = Math.max(1, Math.floor(first))

  return {
    after(index) {
      const n = (index + 1 - start) / step
      if (n < 0 || !Number.isInteger(n) || !videos.length) return null
      const held = slots.get(n)
      // The same video, with what the newest answer says of it (a stream that has ended, a corrected title).
      if (held) return videos.find((v) => v.video.id === held.video.id) ?? held
      const next = videos.find((v) => !used.has(v.video.id) && !taken?.includes(v.video.id))
      if (!next) return null
      slots.set(n, next)
      used.add(next.video.id)
      return next
    },
  }
}

/** The list item for a video slot: a video card, or nothing when the slot has no video. */
export function FeedVideoItem({ slots, after, dense = false, as, track, className }: {
  slots: VideoSlots
  /** The index (from 0) of the headline card this comes after. */
  after: number
  dense?: boolean
  as?: 'h2' | 'h3' | 'h4'
  track?: string
  /** For the `<li>`. */
  className?: string
}) {
  const found = slots.after(after)
  if (!found) return null
  return (
    <li data-video-slot={found.video.id} className={className ?? 'min-w-0'}>
      <VideoCard video={found.video} channel={found.channel} dense={dense} as={as} track={track} />
    </li>
  )
}
