/**
 * The Video desk (contract: src/live/videoApi.ts): the latest videos from news broadcasters' own
 * YouTube channels, for the reader's edition. What the API's engine last stored; readers never
 * call YouTube from here.
 *
 * There is no sample. Until the API says the desk has videos for this edition, and whenever it
 * has none, is off or cannot be reached, the state is 'off' and everything that would show video
 * (the page, the menu entries, the strip on the front page) leaves itself out.
 */
import { useEffect, useSyncExternalStore } from 'react'

import type { VideoAnswer, VideoStatus } from './videoApi'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'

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

/* ---------- One thing playing at a time ---------- */

/** Said on the window when a YouTube video starts here, so anything else that makes sound can stop. */
export const VIDEO_STARTED = 'ma:video-started'
/** Said on the window when the listening player starts speaking, so a playing video is put away. */
export const LISTEN_STARTED = 'ma:listen-started'
