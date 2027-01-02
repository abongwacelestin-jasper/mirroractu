/**
 * The Video desk (contract: src/live/videoApi.ts): the latest videos from news broadcasters' own
 * YouTube channels, for the reader's edition. What the API's engine last stored; readers never
 * call YouTube from here.
 *
 * There is no sample. Until the API says the desk has videos for this edition, and whenever it
 * has none, is off or cannot be reached, the state is 'off' and everything that would show video
 * (the page, the menu entries, the strip on the front page) leaves itself out.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'

import { type VideoAnswer, type VideoChannel, type VideoItem, type VideoStatus, isVideoId } from './videoApi'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { useStoredValue } from '@/lib/store'

export type { VideoAnswer, VideoChannel, VideoItem } from './videoApi'

/** loading: not known yet. off: nothing to show. ready: `answer` has videos. */
export type VideoState = { status: 'loading' | 'ready' | 'off'; answer: VideoAnswer | null }

const LOADING: VideoState = { status: 'loading', answer: null }
const OFF: VideoState = { status: 'off', answer: null }
/** A page that shows videos asks again after this long: a stream ends, a newer report arrives. */
const REFRESH_MS = 180000
/** Whether there is a desk at all is asked again after this long. */
const STATUS_MS = 600000

const watchers = new Set<() => void>()
const subscribe = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
const tell = () => watchers.forEach((w) => w())

/* ---------- Is there a Video desk for this edition? ---------- */

const ready = new Map<string, boolean>()
const askedAt = new Map<string, number>()

function loadStatus(country: string) {
  if (!apiOnline || Date.now() - (askedAt.get(country) ?? 0) < STATUS_MS) return
  askedAt.set(country, Date.now())
  api<VideoStatus>(`/video/status?country=${encodeURIComponent(country)}`)
    .then((s) => ready.set(country, !!s?.configured && !!s.ready))
    .catch(() => {
      // Ask again the next time something wants to know.
      askedAt.delete(country)
    })
    .finally(tell)
}

/** True once the API says this edition has videos to show; false until then, and when it has none. */
export function useVideoReady(): boolean {
  const [country] = useEdition()
  useEffect(() => loadStatus(country.code), [country.code])
  return useSyncExternalStore(subscribe, () => ready.get(country.code) ?? false, () => false)
}

/* ---------- The edition's videos ---------- */

const states = new Map<string, VideoState>()
const loadedAt = new Map<string, number>()
const inflight = new Set<string>()

function load(country: string, force = false) {
  if (inflight.has(country) || (!force && Date.now() - (loadedAt.get(country) ?? 0) < REFRESH_MS)) return
  if (!apiOnline) {
    states.set(country, OFF)
    return tell()
  }
  inflight.add(country)
  api<VideoAnswer>(`/video?country=${encodeURIComponent(country)}`)
    .then((answer) => {
      loadedAt.set(country, Date.now())
      const has = !!answer?.configured && Array.isArray(answer.items) && answer.items.length > 0
      states.set(country, has ? { status: 'ready', answer } : OFF)
      ready.set(country, has)
    })
    // A failed refresh keeps what is already shown.
    .catch(() => states.set(country, states.get(country)?.answer ? states.get(country)! : OFF))
    .finally(() => {
      inflight.delete(country)
      tell()
    })
}

/** The edition's videos. While a page shows them they are asked for again every few minutes, when the tab is in view. */
export function useVideo(): VideoState {
  const [country] = useEdition()
  const code = country.code
  useEffect(() => {
    load(code)
    const again = () => document.visibilityState === 'visible' && load(code)
    const timer = window.setInterval(again, REFRESH_MS)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [code])
  return useSyncExternalStore(subscribe, () => states.get(code) ?? LOADING, () => LOADING)
}

/* ---------- Sport: competitions', clubs' and sport broadcasters' own videos ---------- */

const sportStates = new Map<string, VideoState>()
const sportAt = new Map<string, number>()
const sportAsking = new Set<string>()

function loadSport(country: string) {
  if (sportAsking.has(country) || !apiOnline || Date.now() - (sportAt.get(country) ?? 0) < REFRESH_MS) return
  sportAsking.add(country)
  api<VideoAnswer>(`/video?country=${encodeURIComponent(country)}&desk=sport`)
    .then((answer) => {
      sportAt.set(country, Date.now())
      sportStates.set(country, answer?.configured && Array.isArray(answer.items) && answer.items.length > 0 ? { status: 'ready', answer } : OFF)
    })
    // A failed look keeps what is already shown.
    .catch(() => sportStates.set(country, sportStates.get(country)?.answer ? sportStates.get(country)! : OFF))
    .finally(() => {
      sportAsking.delete(country)
      tell()
    })
}

/**
 * The sport videos for the edition: from competitions', clubs' and sport broadcasters' own
 * channels, kept apart from the news desk. Asked for only where a page shows them (the Sport desk,
 * a club's page, Watch), and only once the site is known to have video at all.
 */
export function useSportVideo(wanted = true): VideoState {
  const [country] = useEdition()
  const code = country.code
  const has = useVideoReady()
  useEffect(() => {
    if (has && wanted) loadSport(code)
  }, [code, has, wanted])
  return useSyncExternalStore(subscribe, () => sportStates.get(code) ?? LOADING, () => LOADING)
}

/** The words a club is called by in a video's title: its name, and the name without "FC" and the like. */
export function clubWords(team: string): RegExp | null {
  const bare = team.replace(/\b(?:A?FC|CF|SC|AC|AS|SSC|CD|FK|SK)\b\.?/gi, ' ').replace(/\s+/g, ' ').trim()
  const names = [...new Set([team.trim(), bare])].filter((n) => n.length >= 4)
  if (!names.length) return null
  const safe = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${safe.join('|')})(?![\\p{L}\\p{N}])`, 'iu')
}

/* ---------- Videos for a feed of headlines ---------- */

/** How many of the newest videos the front page's Watch row shows (components/video/WatchStrip). */
export const STRIP_MOST = 10

export type FeedVideo = { video: VideoItem; channel: VideoChannel }

/**
 * The edition's videos for a feed to place among its headlines (components/video/FeedVideos):
 * newest first as the API gives them, each with its broadcaster. Empty until the API has said the
 * edition has videos, and whenever it has none, so the feed is then exactly as it is without video.
 *
 * Cheap on purpose: whether there are videos is the question the masthead already asks on every
 * page; the list itself is asked for once, only when that answer is yes, and shared with the Watch
 * row and the Video desk. A feed does not ask again by itself.
 *
 * `skip`: leave out this many of the newest, where the page already shows them elsewhere.
 */
export function useFeedVideos(skip = 0): FeedVideo[] {
  const [country] = useEdition()
  const code = country.code
  const has = useVideoReady()
  useEffect(() => {
    if (has) load(code)
  }, [has, code])
  const state = useSyncExternalStore(subscribe, () => states.get(code) ?? LOADING, () => LOADING)
  return useMemo(() => {
    if (!has || state.status !== 'ready' || !state.answer) return []
    const channels = new Map(state.answer.channels.map((c) => [c.id, c]))
    const out: FeedVideo[] = []
    const seen = new Set<string>()
    for (const video of state.answer.items) {
      const channel = channels.get(video.channelId)
      if (!channel || !isVideoId(video.id) || seen.has(video.id)) continue
      seen.add(video.id)
      out.push({ video, channel })
    }
    return out.slice(skip)
  }, [has, state, skip])
}

/* ---------- One thing playing at a time ---------- */

/** Said on the window when a YouTube video starts here, so anything else that makes sound can stop. */
export const VIDEO_STARTED = 'ma:video-started'
/** Said on the window when the listening player starts speaking, so a playing video is put away. */
export const LISTEN_STARTED = 'ma:listen-started'

/* ---------- Videos that start by themselves ---------- */

/**
 * Whether a video that starts by itself does so with its sound. On by default; "Mute" on a video
 * turns it off for the videos after it, "Sound on" turns it on again. Kept in this browser.
 */
export function useVideoSound(): { on: boolean; set: (on: boolean) => void } {
  const [raw, write] = useStoredValue('ma-video-sound', 'on')
  return { on: raw !== 'off', set: (on) => write(on ? 'on' : 'off') }
}

/**
 * Whether a video may start by itself as the reader scrolls to it
 * (components/video/YouTubePlayer). The reader's own switch, kept in this browser and on by
 * default; it only ever applies to a reader who has allowed "Video by YouTube". Never where the
 * device asks for reduced motion or to save data: there the switch is not offered at all.
 */
export function useAutoplay(): { capable: boolean; chosen: boolean; on: boolean; set: (on: boolean) => void } {
  const [raw, write] = useStoredValue('ma-video-autoplay', 'on')
  const capable = useMemo(
    () =>
      typeof window !== 'undefined' &&
      typeof IntersectionObserver !== 'undefined' &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches &&
      !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
    []
  )
  const chosen = raw !== 'off'
  return { capable, chosen, on: capable && chosen, set: (on) => write(on ? 'on' : 'off') }
}
