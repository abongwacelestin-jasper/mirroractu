/**
 * "Keep listening": one video carried into the player docked at the foot of the window
 * (components/video/MiniPlayer, mounted once in the Layout), where it goes on playing, with its
 * sound, while the reader moves between pages.
 *
 * It is still YouTube's own player, on screen and never smaller than 200 by 200 pixels: YouTube
 * does not allow a video's sound to be played without its picture, so there is no audio-only mode
 * and the docked player has no folded-away state.
 *
 * The contract, for whoever puts a "Keep listening" button on a video:
 *
 *   dock(video, channel, startAt?)
 *     - Call it from the reader's own press, on a video that is ALREADY PLAYING for them: that is
 *       what makes sure "Video by YouTube" has been allowed (the docked player never asks; without
 *       permission it closes itself at once) and that the browser lets it start with its sound.
 *     - `startAt`: the second to go on from, when the caller knows it. Left out, the video starts
 *       from its beginning (a live stream is always at its live edge).
 *     - It says VIDEO_STARTED on the window, so the player the reader pressed it on is put away by
 *       itself (YouTubePlayer listens for that): the caller does not stop its own player. It also
 *       pauses the read-aloud player.
 *     - One video is docked at a time: docking another replaces it. Docking the same video again
 *       starts it again from `startAt`.
 *     - Anything that is not a video id is refused (returns false, nothing changes).
 *     - On /watch the docked player is not drawn (the feed plays there), and arriving at /watch
 *       closes it. To dock from the Watch feed, call dock() and leave the page in the same press:
 *       the player appears on the page the reader lands on.
 *
 *   undock()      stops the video and takes the player away. Safe to call when nothing is docked.
 *   useDocked()   the docked video, live, or null: for a button that says "Playing below".
 *   docked()      the same, outside React: something that starts videos by itself can hold off
 *                 while this is not null (a video starting anywhere closes the docked player).
 *
 * The docked player closes by itself when the read-aloud player starts speaking (LISTEN_STARTED)
 * or when another video starts anywhere on the page (VIDEO_STARTED): one thing plays at a time.
 */
import { useSyncExternalStore } from 'react'

import { pause as pauseListening } from './listen'
import { LISTEN_STARTED, VIDEO_STARTED } from './video'
import { type VideoChannel, type VideoItem, isVideoId } from './videoApi'

export type Docked = {
  video: VideoItem
  channel: VideoChannel
  /** The second the video goes on from. Null: from its beginning. */
  startAt: number | null
  /** A new number for each dock(), so the same video docked again is a new player. */
  turn: number
}

let state: Docked | null = null
let turn = 0
const watchers = new Set<() => void>()
const subscribe = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
function set(next: Docked | null) {
  state = next
  watchers.forEach((w) => w())
}

/** Something else started: the docked player goes. Heard only while a video is docked. */
let hearing = false
const away = () => undock()
function hear(on: boolean) {
  if (typeof window === 'undefined' || hearing === on) return
  hearing = on
  for (const name of [VIDEO_STARTED, LISTEN_STARTED]) {
    if (on) window.addEventListener(name, away)
    else window.removeEventListener(name, away)
  }
}

/** Carry a playing video into the docked player. False when it is not a video that can be played. */
export function dock(video: VideoItem, channel: VideoChannel, startAt?: number): boolean {
  if (typeof window === 'undefined' || !video || !channel || !isVideoId(video.id)) return false
  // Said before this starts listening again, so it does not hear itself.
  hear(false)
  pauseListening()
  window.dispatchEvent(new Event(VIDEO_STARTED))
  set({ video, channel, startAt: typeof startAt === 'number' && Number.isFinite(startAt) && startAt >= 1 ? Math.floor(startAt) : null, turn: ++turn })
  hear(true)
  return true
}

/** Stop the docked video and take the player away. */
export function undock(): void {
  hear(false)
  if (state) set(null)
}

/** The docked video, live. Null when nothing is docked. */
export const useDocked = (): Docked | null => useSyncExternalStore(subscribe, () => state, () => null)
/** The docked video now, outside React. */
export const docked = (): Docked | null => state
