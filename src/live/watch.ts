/**
 * The Watch feed (src/pages/WatchPage.tsx): one video to a screen, from the edition's broadcasters
 * (live/video.ts), in an order made for this reader. Everything learned about the reader stays in
 * their browser:
 *
 *   ma-watch-seen     ids of the videos they have watched, newest last (300 at most), so a video
 *                     already watched comes after the ones that are new to them
 *   ma-watch-follow   ids of the broadcasters they follow, which come first
 *   ma-affinity       the same desk and outlet scores the For you timeline keeps (lib/affinity.ts):
 *                     watching, liking and sharing a video counts for its desks and its broadcaster
 *
 * Likes are the one thing kept on the server (contract: live/videoApi.ts), as headline likes are:
 * a count per video, and the reader's own by their account or a random id of this browser.
 */
import { useEffect, useSyncExternalStore } from 'react'

import { api, apiOnline } from '@/lib/api'
import { deviceId, read, useStoredValue } from '@/lib/store'
import type { FeedVideo } from '@/live/video'
import { type VideoLike, type VideoLikes, isVideoId, videoDesks } from '@/live/videoApi'

export type WatchVideo = FeedVideo & {
  /** The desks it is filed under (videoDesks: a guess from the title's words). */
  desks: string[]
  /** Where its broadcaster stands in the edition's list: 0 is the most local. */
  place: number
}

/** The edition's videos with their desks, in the order the API gives them (live first, then newest). */
export function watchVideos(videos: FeedVideo[]): WatchVideo[] {
  const order = new Map<string, number>()
  for (const v of videos) if (!order.has(v.channel.id)) order.set(v.channel.id, order.size)
  return videos.map((v) => ({ ...v, desks: videoDesks(v.video.title, v.channel.name), place: order.get(v.channel.id) ?? 99 }))
}

/* ---------- Watched, and followed ---------- */

const SEEN = 'ma-watch-seen'
const FOLLOW = 'ma-watch-follow'
const list = (raw: string): string[] => {
  try {
    const l = JSON.parse(raw)
    return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** The videos this reader has watched. Read once when an order is made; `mark` adds one. */
export function useWatched(): { seen: () => string[]; mark: (id: string) => void } {
  const [, write] = useStoredValue(SEEN, '[]')
  return {
    seen: () => list(read(SEEN, '[]')),
    mark: (id) => {
      const now = list(read(SEEN, '[]'))
      if (isVideoId(id) && now[now.length - 1] !== id) write(JSON.stringify([...now.filter((x) => x !== id), id].slice(-300)))
    },
  }
}

/** The broadcasters this reader follows (channel ids). */
export function useFollowedChannels(): [string[], (id: string) => void] {
  const [raw, write] = useStoredValue(FOLLOW, '[]')
  const followed = list(raw)
  return [followed, (id) => write(JSON.stringify(followed.includes(id) ? followed.filter((x) => x !== id) : [...followed, id].slice(-60)))]
}

/* ---------- The order ---------- */

export type WatchTaste = {
  /** Desk and outlet scores (lib/affinity.ts). */
  desk: Record<string, number>
  outlet: Record<string, number>
  /** Desks the reader follows by name or id (lib/store.ts). */
  desks: string[]
  channels: string[]
  seen: string[]
}

/**
 * "For you": live streams first, then the videos in an order that starts from newest-first and
 * moves a video up by what is known of the reader: a broadcaster they follow, a desk they follow
 * or have been watching, a broadcaster of their own country (the edition lists those first). A
 * video can pass a dozen newer ones at most, so the feed stays today's news. What they have
 * already watched comes after everything they have not.
 */
export function forYou(videos: WatchVideo[], taste: WatchTaste): WatchVideo[] {
  const seen = new Set(taste.seen)
  const follows = new Set(taste.desks.map((d) => d.toLowerCase()))
  const lift = (v: WatchVideo) => {
    const desk = Math.max(0, ...v.desks.map((d) => taste.desk[d] ?? 0))
    const disliked = Math.min(0, ...v.desks.map((d) => taste.desk[d] ?? 0))
    let n = (desk + disliked) / 2 + (taste.outlet[v.channel.name] ?? 0) / 3
    if (taste.channels.includes(v.channel.id)) n += 6
    if (v.desks.some((d) => follows.has(d))) n += 4
    // The edition's own broadcasters: the first few in its list.
    n += Math.max(0, 3 - v.place)
    return Math.max(-6, Math.min(12, n))
  }
  return videos
    .map((v, i) => ({ v, key: (seen.has(v.video.id) ? 10000 : 0) + (v.video.live ? -1000 : 0) + i - lift(v) }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.v)
}

/* ---------- Likes ---------- */

type Likes = { counts: Record<string, number>; mine: Set<string> }
let likes: Likes = { counts: {}, mine: new Set() }
const asked = new Set<string>()
const watchers = new Set<() => void>()
const subscribe = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
const tell = () => watchers.forEach((w) => w())

function loadLikes(ids: string[]) {
  const want = ids.filter((id) => isVideoId(id) && !asked.has(id)).slice(0, 100)
  if (!want.length || !apiOnline) return
  want.forEach((id) => asked.add(id))
  api<VideoLikes>(`/video/likes?ids=${want.join(',')}`, { headers: { 'X-Device-Id': deviceId() } })
    .then((a) => {
      likes = { counts: { ...likes.counts, ...a.counts }, mine: new Set([...likes.mine, ...a.mine]) }
      tell()
    })
    // Asked again the next time the feed wants them.
    .catch(() => want.forEach((id) => asked.delete(id)))
}

const pending = new Set<string>()

/** Forgets what was heard, so the counts and the reader's own likes are asked afresh (the feed opening; the reader signing in or out). */
export function forgetLikes() {
  asked.clear()
  likes = { counts: {}, mine: new Set() }
  tell()
}

/** Like counts for these videos and which the reader liked; `toggle` likes or takes the like back, shown at once. */
export function useVideoLikes(ids: string[]): { count: (id: string) => number; liked: (id: string) => boolean; toggle: (id: string) => Promise<boolean | 'gone'> } {
  const key = ids.join(',')
  useEffect(() => loadLikes(key ? key.split(',') : []), [key])
  const now = useSyncExternalStore(subscribe, () => likes, () => likes)
  return {
    count: (id) => now.counts[id] ?? 0,
    liked: (id) => now.mine.has(id),
    toggle: async (id) => {
      // One press at a time for a video: a second before the first is answered could leave the heart wrong.
      if (pending.has(id)) return true
      pending.add(id)
      const on = !likes.mine.has(id)
      const put = (liked: boolean, count: number) => {
        const mine = new Set(likes.mine)
        if (liked) mine.add(id)
        else mine.delete(id)
        likes = { counts: { ...likes.counts, [id]: Math.max(0, count) }, mine }
        tell()
      }
      put(on, (likes.counts[id] ?? 0) + (on ? 1 : -1))
      try {
        const a = await api<VideoLike>(`/video/item/${id}/like`, { body: { on, device: deviceId() } })
        put(a.mine, a.count)
        return true
      } catch (e) {
        // Not saved: this heart alone goes back to what it was; the others keep what has been heard since.
        put(!on, (likes.counts[id] ?? 0) + (on ? -1 : 1))
        return (e as { status?: number } | null)?.status === 404 ? 'gone' : false
      } finally {
        pending.delete(id)
      }
    },
  }
}
