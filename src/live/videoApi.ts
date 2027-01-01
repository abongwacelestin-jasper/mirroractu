/**
 * The Video desk: the contract between the API (server/src/video) and the site (src/live/video.ts,
 * src/components/video). Types and a few pure helpers; it imports nothing, so the API image can
 * carry it.
 *
 * Every video is a broadcaster's own upload on YouTube, read through the YouTube Data API and
 * played in YouTube's own embedded player. Nothing here is MirrorActu reporting, and nothing is
 * downloaded or hosted by us.
 *
 * Routes (under /api/v1, from stored data only: a reader never causes a request to YouTube):
 *   GET /video?country=KE          -> VideoAnswer   the edition's broadcasters and their latest videos, newest first
 *   GET /video/status?country=KE   -> VideoStatus   whether the desk has anything to show for that edition
 */

/** A YouTube video id: eleven characters of this alphabet and nothing else. Checked before an id is put into any address. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
export const isVideoId = (id: unknown): id is string => typeof id === 'string' && VIDEO_ID.test(id)
/** A YouTube channel id: "UC" and 22 characters. */
export const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/
export const isChannelId = (id: unknown): id is string => typeof id === 'string' && CHANNEL_ID.test(id)

/** The video's page at YouTube. Null for anything that is not a video id. */
export const watchUrl = (id: string) => (isVideoId(id) ? `https://www.youtube.com/watch?v=${id}` : null)
export const channelUrl = (id: string) => (isChannelId(id) ? `https://www.youtube.com/channel/${id}` : null)

/** Where YouTube's embedded player is served from: its privacy-enhanced address. */
export const EMBED_ORIGIN = 'https://www.youtube-nocookie.com'

/**
 * The address of YouTube's embedded player for a video, in privacy-enhanced mode
 * (youtube-nocookie.com). Null for anything that is not a video id. `autoplay` is set only when
 * the reader has just pressed play on this very video, or with `mute` when the video starts by
 * itself, without sound, as it comes into view. `api` lets the page that shows the player
 * send it commands by message (a feed pauses a video the reader has scrolled away from); `origin`
 * is then that page's own address, the only one the player takes them from.
 */
export function embedUrl(id: string, opts: { autoplay?: boolean; mute?: boolean; lang?: string; api?: boolean; origin?: string } = {}): string | null {
  if (!isVideoId(id)) return null
  const p = new URLSearchParams({ playsinline: '1', rel: '0' })
  if (opts.autoplay) p.set('autoplay', '1')
  if (opts.mute) p.set('mute', '1')
  if (opts.lang && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(opts.lang)) p.set('hl', opts.lang)
  if (opts.api) {
    p.set('enablejsapi', '1')
    if (opts.origin && /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(opts.origin)) p.set('origin', opts.origin)
  }
  return `${EMBED_ORIGIN}/embed/${id}?${p}`
}

export type VideoChannel = {
  /** YouTube's channel id. */
  id: string
  /** The broadcaster's name as we list it: "France 24 English". */
  name: string
  /** The language it broadcasts in: "en", "fr", "ar", "sw"… */
  lang: string
  /** The channel's page at YouTube. */
  url: string
  /** The channel's own picture, from YouTube. Null when YouTube gave none. */
  avatar: string | null
}

export type VideoItem = {
  id: string
  channelId: string
  /** The broadcaster's own title, as YouTube gives it. */
  title: string
  publishedAt: string
  /** Length in seconds. Null for a live stream, which has none yet. */
  durationS: number | null
  /** On air when YouTube was last asked, and asked recently: otherwise false. */
  live: boolean
  /** The video's picture, from YouTube's picture servers: a small one for lists, */
  thumb: string
  /** and the largest YouTube has, for the player's poster. */
  poster: string
  /** The video's page at YouTube. */
  url: string
}

export type VideoCredit = { name: string; url: string; termsUrl: string; privacyUrl: string }

export type VideoAnswer = {
  /** False when the desk is off or has no key: the site shows no video anywhere. */
  configured: boolean
  country: string
  /** The edition's broadcasters that have a video in `items`, in the edition's order. */
  channels: VideoChannel[]
  /** Newest first, live streams ahead of everything. */
  items: VideoItem[]
  /** When YouTube was last asked for the oldest of what is shown. */
  fetchedAt: string | null
  credit: VideoCredit
}

export type VideoStatus = { configured: boolean; ready: boolean; count: number }

/** "PT1H2M3S" in seconds. Null for anything else, and for the zero length a live stream has ("P0D", "PT0S"). */
export function durationSeconds(iso: unknown): number | null {
  if (typeof iso !== 'string') return null
  const m = /^P(?:(\d{1,3})D)?(?:T(?:(\d{1,3})H)?(?:(\d{1,4})M)?(?:(\d{1,6})S)?)?$/.exec(iso)
  if (!m) return null
  const s = Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)
  return s > 0 ? s : null
}

/** 754 -> "12:34", 3723 -> "1:02:03". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}
