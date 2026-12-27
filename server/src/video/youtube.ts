/**
 * The YouTube Data API v3, read the cheap way (https://developers.google.com/youtube/v3):
 *
 *   channels.list        1 unit   a broadcaster's name, picture and "uploads" playlist; fifty ids a call
 *   playlistItems.list   1 unit   the latest videos in that uploads playlist
 *   videos.list          1 unit   each video's title, length, live state and whether it may be embedded; fifty ids a call
 *
 * search.list (100 units) is never used. The key travels in a request header, never in an address,
 * so it cannot end up in a log line or an error message; a redirect is an error, never followed
 * (upstream.ts). Nothing a reader types reaches these requests: the ids come from our own list of
 * broadcasters (channels.ts) and from YouTube's own answers, and each is checked against its shape.
 *
 * What is kept of an answer: only what the site shows (title, time, length, live state, picture
 * address). No descriptions, no statistics, no tags.
 */
import { durationSeconds, isChannelId, isVideoId } from '../../../src/live/videoApi'
import { fetchJson } from '../upstream'

const API = 'https://www.googleapis.com/youtube/v3'
/** Shorter than this is a Short or a teaser, not a news report: left out. */
export const SHORTEST_S = 61

export type ChannelMeta = { id: string; title: string; avatar: string | null; uploads: string }
export type VideoRaw = {
  id: string
  channelId: string
  title: string
  publishedAt: string
  durationS: number | null
  live: boolean
  thumb: string
  poster: string
}

const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** A picture address at one of YouTube's own picture servers, over https. Anything else: null. */
export function youtubeImage(v: unknown, hosts: RegExp): string | null {
  const s = str(v)
  if (!s || s.length > 400) return null
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && !u.username && !u.port && hosts.test(u.hostname) ? u.toString() : null
  } catch {
    return null
  }
}
const VIDEO_PICTURES = /^i\d?\.ytimg\.com$/
const CHANNEL_PICTURES = /^(yt\d\.ggpht\.com|yt\d\.googleusercontent\.com|i\d?\.ytimg\.com)$/

const items = (body: unknown, kind: string): unknown[] => {
  const b = obj(body)
  if (!Array.isArray(b.items)) throw new Error(`YouTube's ${kind} answer has no list`)
  return b.items
}

/** channels.list (part=snippet,contentDetails). */
export function parseChannels(body: unknown): ChannelMeta[] {
  const out: ChannelMeta[] = []
  for (const raw of items(body, 'channels')) {
    const c = obj(raw)
    const uploads = str(obj(obj(c.contentDetails).relatedPlaylists).uploads)
    const title = str(obj(c.snippet).title).slice(0, 120)
    if (!isChannelId(c.id) || !title || !/^[A-Za-z0-9_-]{12,64}$/.test(uploads)) continue
    const pictures = obj(obj(c.snippet).thumbnails)
    const avatar = youtubeImage(obj(pictures.medium).url, CHANNEL_PICTURES) ?? youtubeImage(obj(pictures.default).url, CHANNEL_PICTURES)
    out.push({ id: c.id, title, avatar, uploads })
  }
  return out
}

/** playlistItems.list (part=contentDetails): the video ids, in the playlist's order (newest first). */
export function parsePlaylist(body: unknown): string[] {
  const ids: string[] = []
  for (const raw of items(body, 'playlist')) {
    const id = obj(obj(raw).contentDetails).videoId
    if (isVideoId(id) && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/**
 * videos.list (part=snippet,contentDetails,status,liveStreamingDetails): only what may be shown.
 * Left out: anything not public, not fully uploaded, not embeddable, age-restricted, made for
 * children (YouTube asks embedders to treat those differently; a news desk has no use for them),
 * limited to some countries (it would play for some readers and not for others), not yet
 * started, shorter than SHORTEST_S or marked #shorts, and anything without a title, a date or a
 * picture at YouTube's own picture servers.
 */
export function parseVideos(body: unknown, now = Date.now()): VideoRaw[] {
  const out: VideoRaw[] = []
  for (const raw of items(body, 'videos')) {
    const v = obj(raw)
    const snippet = obj(v.snippet)
    const status = obj(v.status)
    const details = obj(v.contentDetails)
    const stream = obj(v.liveStreamingDetails)
    if (!isVideoId(v.id) || !isChannelId(snippet.channelId)) continue
    if (status.privacyStatus !== 'public' || status.embeddable !== true || status.madeForKids === true) continue
    if (obj(details.contentRating).ytRating === 'ytAgeRestricted') continue
    const region = obj(details.regionRestriction)
    if (list(region.blocked).length > 0 || Array.isArray(region.allowed)) continue
    const title = str(snippet.title).slice(0, 200)
    const at = Date.parse(str(snippet.publishedAt))
    if (!title || !Number.isFinite(at) || at > now + 3600000) continue
    // On air: YouTube says so, it has started and it has not ended.
    const state = str(snippet.liveBroadcastContent)
    const live = state === 'live' && !!str(stream.actualStartTime) && !str(stream.actualEndTime)
    if (state === 'upcoming' || (state === 'live' && !live)) continue
    const durationS = live ? null : durationSeconds(details.duration)
    if (!live) {
      if (status.uploadStatus !== 'processed') continue
      if (durationS === null || durationS < SHORTEST_S || /#shorts?\b/i.test(title)) continue
    }
    const pictures = obj(snippet.thumbnails)
    const pick = (...names: string[]) => names.map((n) => youtubeImage(obj(pictures[n]).url, VIDEO_PICTURES)).find((u) => !!u) ?? null
    const thumb = pick('medium', 'high', 'default')
    if (!thumb) continue
    out.push({ id: v.id, channelId: snippet.channelId, title, publishedAt: new Date(at).toISOString(), durationS, live, thumb, poster: pick('maxres', 'standard', 'high') ?? thumb })
  }
  return out
}

/** True when YouTube's refusal is about the quota or the rate, not about the question. */
export const isQuotaError = (e: any) => (e?.status === 403 || e?.status === 429) && /quota|rateLimit|dailyLimit|userRateLimit/i.test(String(e?.message ?? ''))

async function ask(path: string, params: Record<string, string>, key: string): Promise<unknown> {
  const url = `${API}/${path}?${new URLSearchParams(params)}`
  const { body } = await fetchJson(url, { headers: { 'X-Goog-Api-Key': key, Accept: 'application/json' } }, { timeoutMs: 12000, maxBytes: 2 * 1024 * 1024, name: 'YouTube Data API' })
  return body
}

/** Up to fifty channels in one request (1 unit). */
export const fetchChannels = async (ids: string[], key: string) => parseChannels(await ask('channels', { part: 'snippet,contentDetails', id: ids.filter(isChannelId).slice(0, 50).join(','), maxResults: '50' }, key))

/** The latest `n` videos of an uploads playlist (1 unit). */
export const fetchUploads = async (playlist: string, n: number, key: string) => parsePlaylist(await ask('playlistItems', { part: 'contentDetails', playlistId: playlist, maxResults: String(Math.min(50, Math.max(1, n))) }, key))

/** Up to fifty videos in one request (1 unit). */
export const fetchVideos = async (ids: string[], key: string) => parseVideos(await ask('videos', { part: 'snippet,contentDetails,status,liveStreamingDetails', id: ids.filter(isVideoId).slice(0, 50).join(','), maxResults: '50' }, key))
