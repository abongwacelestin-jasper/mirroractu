/**
 * The Video desk over HTTP (contract: src/live/videoApi.ts).
 *
 *   GET /api/v1/video?country=KE          the edition's broadcasters and their latest videos on
 *                                         YouTube, newest first. From stored data only.
 *   GET /api/v1/video/status?country=KE   whether there is anything to show for that edition, so
 *                                         the site can leave the desk out of its menus when not.
 *
 *   GET /api/v1/video/likes?ids=a,b       public: how many readers liked each video (cached 15 s),
 *                                         and, with X-Device-Id or a signed-in reader, which of
 *                                         them the caller liked (then never cached)
 *   POST /api/v1/video/item/:id/like      from the site: { on: boolean, device } -> VideoLike
 *
 * Off without YOUTUBE_API_KEY (or with VIDEO=off): both say so and the site shows no video.
 * A reader's request never reaches YouTube: the only input is a country code, which chooses
 * among our own lists; an unknown one gets the international edition.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { getCountry } from '../../../src/data/geo'
import { isVideoId, type VideoLike, type VideoLikes } from '../../../src/live/videoApi'
import { sameOrigin } from '../auth'
import { bump, cached } from '../cache'
import { q } from '../db'
import { COUNTED_VOTER, reactionOrigin, voterId } from '../headlines/details'
import { currentReader } from '../readers/session'
import { videoFor, videoKnown, videoStatus } from './engine'

/** How many readers liked each of these videos: a signed-in reader's like always counts, the others once per origin. */
async function likeCounts(ids: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]))
  if (!ids.length) return out
  const rows = await q<{ video_id: string; n: number }>(`SELECT video_id, count(DISTINCT ${COUNTED_VOTER})::int AS n FROM video_likes WHERE video_id = ANY($1) GROUP BY video_id`, [ids])
  for (const r of rows) out[r.video_id] = r.n
  return out
}

/** The edition a request names: a known country's code, otherwise the international edition. */
export function editionOf(query: unknown): string {
  const raw = (query as Record<string, unknown> | undefined)?.country
  return typeof raw === 'string' && /^[A-Za-z]{2,3}$/.test(raw) ? getCountry(raw.toUpperCase()).code : 'INT'
}

export async function videoRoutes(app: FastifyInstance) {
  app.get('/video', async (req, reply) => {
    // ?desk=sport: the competitions', clubs' and sport broadcasters' own videos, kept apart from the news desk.
    const answer = await videoFor(editionOf(req.query), (req.query as { desk?: unknown } | undefined)?.desk === 'sport' ? 'sport' : 'news')
    // Short, so a stream that ended or a video that was removed leaves the page soon after it leaves the store.
    reply.header('Cache-Control', answer.items.length ? 'public, max-age=120' : 'public, max-age=60')
    return answer
  })

  app.get('/video/status', async (req, reply) => {
    reply.header('Cache-Control', 'public, max-age=120')
    return videoStatus(editionOf(req.query))
  })

  const device = (req: { headers: Record<string, unknown> }, body?: unknown) => {
    const d = (body as { device?: unknown })?.device ?? req.headers['x-device-id']
    return typeof d === 'string' ? d : null
  }

  app.get('/video/likes', async (req, reply): Promise<VideoLikes | { error: string }> => {
    const p = z.object({ ids: z.string().max(1300) }).safeParse(req.query ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const ids = [...new Set(p.data.ids.split(',').filter(isVideoId))].sort().slice(0, 100)
    // One query for the whole set, cached by the sorted ids; a new like drops every cached set.
    const counts = await cached('video-likes', `counts:${ids.join(',')}`, 15, () => likeCounts(ids))
    const reader = await currentReader(req)
    const voter = voterId(reader ? Number(reader.id) : null, device(req))
    if (!voter) {
      // The same address answers differently for a known reader: no shared cache may give one the other's.
      reply.header('Vary', 'X-Device-Id, Cookie')
      reply.header('Cache-Control', 'public, max-age=15')
      return { counts, mine: [] }
    }
    // With the caller's own likes in it: theirs alone.
    reply.header('Cache-Control', 'private, no-store')
    const mine = ids.length ? await q<{ video_id: string }>('SELECT video_id FROM video_likes WHERE voter = $1 AND video_id = ANY($2)', [voter, ids]) : []
    return { counts, mine: mine.map((r) => r.video_id) }
  })

  app.post('/video/item/:id/like', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req, reply): Promise<VideoLike | { error: string }> => {
    reply.header('Cache-Control', 'private, no-store')
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    const id = String((req.params as { id?: string }).id ?? '')
    // Only a video the desk is showing now can be liked: nothing else gets a row.
    if (!isVideoId(id) || !(await videoKnown(id))) return reply.code(404).send({ error: 'Not found.' })
    const p = z.object({ on: z.boolean(), device: z.string().max(64).optional() }).safeParse(req.body ?? {})
    if (!p.success) return reply.code(400).send({ error: 'Bad request.' })
    const reader = await currentReader(req)
    const voter = voterId(reader ? Number(reader.id) : null, device(req, p.data))
    if (!voter) return reply.code(400).send({ error: 'This browser could not be recognised. Allow site storage and try again.' })
    if (p.data.on) await q('INSERT INTO video_likes (video_id, voter, origin) VALUES ($1, $2, $3) ON CONFLICT (video_id, voter) DO NOTHING', [id, voter, reader ? null : reactionOrigin(req.ip)])
    else await q('DELETE FROM video_likes WHERE video_id = $1 AND voter = $2', [id, voter])
    await bump('video-likes')
    return { id, count: (await likeCounts([id]))[id] ?? 0, mine: p.data.on }
  })
}
