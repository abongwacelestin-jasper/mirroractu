/**
 * The engine behind the Video desk: the latest uploads of the broadcasters we list (channels.ts),
 * read from the YouTube Data API (youtube.ts) and kept in video_channels.
 *
 *   Schedule   Every VIDEO_REFRESH_MINUTES each broadcaster's uploads playlist is read again
 *              (1 unit each), then every video found is looked up, fifty to a request (1 unit a
 *              request), for its length, live state and whether it may be embedded. Once a day
 *              the channels themselves are looked up (1 unit for fifty) for their name, picture
 *              and uploads playlist. search.list (100 units) is never used.
 *   Budget     At most VIDEO_DAILY_QUOTA units a day (UTC), counted in the database (leads_usage,
 *              caller "youtube"), so a restart does not start the count again. It shows on the
 *              dashboard's Security page with the other metered services. When it is spent, or
 *              YouTube says the quota is, the engine waits and asks nothing.
 *   Failure    A broadcaster that fails is tried again later and later (10 minutes, doubling, up
 *              to 6 hours). A failed look never removes anything.
 *   Fresh      Each successful look replaces the broadcaster's videos, so one the broadcaster
 *              removed, made private or stopped streaming is gone at the next look. What was last
 *              read more than SHOWN_FOR_MS ago is not shown at all, and a "live" mark is believed
 *              only for two looks. Rows not refreshed for thirty days are deleted (prune.ts), as
 *              YouTube's terms require of stored API data.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Readers never
 * cause a request to YouTube: the site reads only what is in video_channels.
 */
import type { VideoAnswer, VideoChannel, VideoCredit, VideoItem, VideoStatus } from '../../../src/live/videoApi'
import { channelUrl, watchUrl } from '../../../src/live/videoApi'
import { q } from '../db'
import { LOCKS, tryLead } from '../leader'
import { usedToday } from '../leads/usage'
import { log } from '../log'
import { registerBudget } from '../security/budgets'
import { spend } from '../upstream'
import { CHANNELS, channelsFor, sportChannelsFor } from './channels'
import { video } from './settings'
import { type ChannelMeta, type VideoRaw, fetchChannels, fetchUploads, fetchVideos, isQuotaError } from './youtube'

const TICK_MS = 60000
const HOUR = 3600
const CALLER = 'youtube'
/** A broadcaster's name, picture and uploads playlist are looked up again this often. */
const META_EVERY_MS = 24 * 3600000
/** What was last read from YouTube longer ago than this is not shown. */
export const SHOWN_FOR_MS = 6 * 3600000
/** A video published longer ago than this is not news any more: not shown (a live stream always is). */
export const NEWS_FOR_MS = 7 * 86400000
/** The desk appears only with at least this many videos to show. */
export const FEWEST = 4
const MOST = 72

export const VIDEO_CREDIT: VideoCredit = {
  name: 'YouTube',
  url: 'https://www.youtube.com/',
  termsUrl: 'https://www.youtube.com/t/terms',
  privacyUrl: 'https://policies.google.com/privacy',
}

registerBudget({
  id: CALLER,
  label: 'YouTube Data API',
  unit: 'units',
  note: 'The Video desk: broadcasters’ latest uploads. Counted here by UTC day; Google’s own count starts again at midnight Pacific Time.',
  on: () => video.on,
  limit: () => video.dailyQuota,
  used: () => usedToday(CALLER),
})

type Row = { id: string; title: string | null; avatar: string | null; uploads: string | null; meta_at: Date | null; items: VideoRaw[] | null; fetched_at: Date | null; fails: number }

const ids = CHANNELS.map((c) => c.id)
const chunks = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))
const message = (e: any) => String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)

/** Thrown inside a pass when no more may be asked today (our budget) or for now (YouTube's refusal). */
class Stop extends Error {}
let pausedUntil = 0
let lastStopLog = 0

async function pay() {
  if (!(await spend(CALLER, video.dailyQuota))) throw new Stop(`today's budget of ${video.dailyQuota} units is spent`)
}

async function failed(id: string, fails: number, why: string) {
  await q(`UPDATE video_channels SET fails = $2, last_error = $3, next_at = now() + make_interval(secs => $4::int) WHERE id = $1`, [id, fails, why, Math.min(6 * HOUR, 600 * 2 ** Math.min(fails - 1, 6))])
  log.warn(`Video: ${CHANNELS.find((c) => c.id === id)?.name ?? id} failed ${fails} times in a row: ${why}`)
}

/**
 * One pass over the broadcasters that are due. What is asked of YouTube goes through `api`, so a
 * check can run the pass against answers of its own.
 */
export async function pass(api = { fetchChannels, fetchUploads, fetchVideos }, key = video.key): Promise<{ channels: number; stored: number }> {
  const due = await q<Row>('SELECT id, title, avatar, uploads, meta_at, items, fetched_at, fails FROM video_channels WHERE id = ANY($1) AND next_at <= now() ORDER BY next_at LIMIT 100', [ids])
  if (!due.length) return { channels: 0, stored: 0 }
  const fails = new Map(due.map((r) => [r.id, r.fails]))
  const bad = new Map<string, string>()
  let stored = 0
  try {
    /* The channels themselves, once a day. */
    const meta = new Map<string, ChannelMeta>()
    const stale = due.filter((r) => !r.uploads || !r.meta_at || Date.now() - new Date(r.meta_at).getTime() > META_EVERY_MS)
    for (const group of chunks(stale, 50)) {
      await pay()
      const found = await api.fetchChannels(group.map((r) => r.id), key)
      for (const m of found) {
        if (!group.some((r) => r.id === m.id)) continue
        meta.set(m.id, m)
        await q('UPDATE video_channels SET title = $2, avatar = $3, uploads = $4, meta_at = now() WHERE id = $1', [m.id, m.title, m.avatar, m.uploads])
      }
      for (const r of group) if (!meta.has(r.id)) bad.set(r.id, 'YouTube lists no channel with this id')
    }

    /* Each broadcaster's latest uploads. */
    const latest = new Map<string, string[]>()
    for (const r of due) {
      if (bad.has(r.id)) continue
      const uploads = meta.get(r.id)?.uploads ?? r.uploads
      if (!uploads) continue
      await pay()
      try {
        latest.set(r.id, await api.fetchUploads(uploads, video.perChannel, key))
      } catch (e: any) {
        if (isQuotaError(e)) throw e
        bad.set(r.id, message(e))
      }
    }

    /* Every video found, fifty to a request. */
    const known = new Map<string, VideoRaw>()
    const wanted = [...new Set([...latest.values()].flat())]
    const unanswered = new Set<string>()
    for (const group of chunks(wanted, 50)) {
      await pay()
      try {
        for (const v of await api.fetchVideos(group, key)) if (group.includes(v.id)) known.set(v.id, v)
      } catch (e: any) {
        if (isQuotaError(e)) throw e
        for (const id of group) unanswered.add(id)
        log.warn(`Video: a look-up of ${group.length} videos failed: ${message(e)}`)
      }
    }

    /* Store: only the broadcaster's own videos, and only when every one of them was answered for. */
    for (const [id, list] of latest) {
      if (list.some((v) => unanswered.has(v))) {
        bad.set(id, 'the look-up of its videos failed')
        continue
      }
      const items = list.map((v) => known.get(v)).filter((v): v is VideoRaw => !!v && v.channelId === id)
      await q(`UPDATE video_channels SET items = $2::jsonb, fetched_at = now(), fails = 0, last_error = NULL, next_at = now() + make_interval(secs => $3::int) WHERE id = $1`, [id, JSON.stringify(items), video.refreshMinutes * 60 - 30])
      stored += items.length
    }
  } catch (e: any) {
    if (!(e instanceof Stop) && !isQuotaError(e)) throw e
    // Nothing more is asked for a while; what was not reached keeps its last good videos.
    pausedUntil = Date.now() + (e instanceof Stop ? 30 : 60) * 60000
    if (Date.now() - lastStopLog > 6 * 3600000) {
      lastStopLog = Date.now()
      log.warn(`Video: ${e instanceof Stop ? e.message : `YouTube refused (${message(e)})`}. Waiting; the videos already read stay until they are too old to show.`)
    }
  } finally {
    for (const [id, why] of bad) await failed(id, (fails.get(id) ?? 0) + 1, why).catch(() => {})
    memo = null
  }
  return { channels: due.length, stored }
}

async function tick() {
  if (Date.now() < pausedUntil) return
  if (!(await tryLead(LOCKS.video, 'Video'))) return
  await pass()
}

/** One pass of the loop, for checks. The running engine calls it every minute. */
export const videoTick = () => tick()

export async function startVideo() {
  if (!video.on) return log.info(video.key ? 'Video: off (VIDEO=off)' : 'Video: off (no YOUTUBE_API_KEY)')
  for (const [i, id] of ids.entries()) await q(`INSERT INTO video_channels (id, next_at) VALUES ($1, now() + make_interval(secs => $2::int)) ON CONFLICT (id) DO NOTHING`, [id, Math.floor(i / 10)])
  // A broadcaster taken off the list loses its stored videos at once.
  await q('DELETE FROM video_channels WHERE NOT (id = ANY($1))', [ids])
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => log.warn('Video: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }
  setInterval(run, TICK_MS).unref()
  setTimeout(run, 11000).unref()
  log.info(`Video: engine started (${ids.length} broadcasters on YouTube, every ${video.refreshMinutes} minutes, at most ${video.dailyQuota} units a day)`)
}

/**
 * What YouTube said about a broadcaster more than thirty days ago is erased (YouTube's terms for
 * stored API data): its name, picture, playlist and videos. The bare row stays, so the engine
 * asks again when it next runs. Returns how many were erased.
 */
/** One video the desk holds now, with its broadcaster's name, for the page of its own on the Watch feed (seo.ts). */
export async function videoOne(id: string): Promise<{ title: string; channel: string; picture: string; publishedAt: string } | null> {
  if (!video.on) return null
  for (const r of await rows()) {
    const v = (r.items ?? []).find((x) => x.id === id)
    if (v) return { title: v.title, channel: CHANNELS.find((c) => c.id === r.id)?.name ?? r.title ?? 'a news broadcaster', picture: v.poster || v.thumb, publishedAt: v.publishedAt }
  }
  return null
}

/** Is this a video some broadcaster's row holds now? (Only such a video can be liked.) */
export async function videoKnown(id: string): Promise<boolean> {
  if (!video.on) return false
  return (await rows()).some((r) => (r.items ?? []).some((v) => v.id === id))
}

export async function pruneVideo(): Promise<number> {
  // Likes of videos long gone from the desk (videos are shown for seven days).
  await q("DELETE FROM video_likes WHERE at < now() - interval '30 days'").catch(() => {})
  const gone = await q<{ id: string }>(
    `UPDATE video_channels SET title = NULL, avatar = NULL, uploads = NULL, meta_at = NULL, items = NULL, fetched_at = NULL
     WHERE coalesce(fetched_at, meta_at) < now() - interval '30 days' RETURNING id`
  ).catch(() => [])
  if (gone.length) memo = null
  return gone.length
}

/* ---------- What the site reads ---------- */

/** The stored rows are read from the database at most once a minute per instance. */
let memo: { at: number; rows: Row[] } | null = null
async function rows(): Promise<Row[]> {
  if (memo && Date.now() - memo.at < 60000) return memo.rows
  const found = await q<Row>('SELECT id, title, avatar, uploads, meta_at, items, fetched_at, fails FROM video_channels WHERE id = ANY($1) AND fetched_at IS NOT NULL', [ids])
  memo = { at: Date.now(), rows: found }
  return found
}

/**
 * An edition's answer from stored rows. Pure, for checks. Live streams first, then newest first;
 * nothing read too long ago, nothing too old to be news, and a "live" mark only from a recent look.
 */
export function compose(country: string, stored: Row[], now = Date.now(), refreshMinutes = video.refreshMinutes, desk: 'news' | 'sport' = 'news'): Pick<VideoAnswer, 'channels' | 'items' | 'fetchedAt'> {
  const liveFor = (2 * refreshMinutes + 5) * 60000
  const items: VideoItem[] = []
  const channels: VideoChannel[] = []
  let oldest: number | null = null
  for (const c of desk === 'sport' ? sportChannelsFor(country) : channelsFor(country)) {
    const row = stored.find((r) => r.id === c.id)
    const at = row?.fetched_at ? new Date(row.fetched_at).getTime() : 0
    if (!row || !at || now - at > SHOWN_FOR_MS) continue
    const own: VideoItem[] = []
    for (const v of row.items ?? []) {
      const url = watchUrl(v.id)
      const live = !!v.live && now - at <= liveFor
      // A stream whose "live" mark is no longer believed has no length to show either: left out.
      if (!url || v.channelId !== c.id || (v.live && !live)) continue
      if (!live && now - Date.parse(v.publishedAt) > NEWS_FOR_MS) continue
      own.push({ id: v.id, channelId: c.id, title: v.title, publishedAt: v.publishedAt, durationS: live ? null : v.durationS, live, thumb: v.thumb, poster: v.poster, url })
    }
    if (!own.length) continue
    items.push(...own)
    channels.push({ id: c.id, name: c.name, lang: c.lang, url: channelUrl(c.id)!, avatar: row.avatar })
    oldest = oldest === null ? at : Math.min(oldest, at)
  }
  items.sort((a, b) => Number(b.live) - Number(a.live) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  const shown = items.slice(0, MOST)
  return { items: shown, channels: channels.filter((c) => shown.some((v) => v.channelId === c.id)), fetchedAt: oldest ? new Date(oldest).toISOString() : null }
}

export async function videoFor(country: string, desk: 'news' | 'sport' = 'news'): Promise<VideoAnswer> {
  if (!video.on) return { configured: false, country, channels: [], items: [], fetchedAt: null, credit: VIDEO_CREDIT }
  const made = compose(country, await rows(), Date.now(), video.refreshMinutes, desk)
  // Too few to make a desk: nothing, rather than a thin page.
  return made.items.length >= FEWEST ? { configured: true, country, ...made, credit: VIDEO_CREDIT } : { configured: true, country, channels: [], items: [], fetchedAt: made.fetchedAt, credit: VIDEO_CREDIT }
}

export async function videoStatus(country: string): Promise<VideoStatus> {
  if (!video.on) return { configured: false, ready: false, count: 0 }
  const count = (await videoFor(country)).items.length
  return { configured: true, ready: count > 0, count }
}

/** For the sitemap and the pages search engines read: is there a Video desk at all right now? */
export const videoListed = async () => video.on && (await videoStatus('INT').catch(() => ({ ready: false }))).ready
