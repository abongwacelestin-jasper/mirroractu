/**
 * The Video desk over HTTP (contract: src/live/videoApi.ts).
 *
 *   GET /api/v1/video?country=KE          the edition's broadcasters and their latest videos on
 *                                         YouTube, newest first. From stored data only.
 *   GET /api/v1/video/status?country=KE   whether there is anything to show for that edition, so
 *                                         the site can leave the desk out of its menus when not.
 *
 * Off without YOUTUBE_API_KEY (or with VIDEO=off): both say so and the site shows no video.
 * A reader's request never reaches YouTube: the only input is a country code, which chooses
 * among our own lists; an unknown one gets the international edition.
 */
import type { FastifyInstance } from 'fastify'

import { getCountry } from '../../../src/data/geo'
import { videoFor, videoStatus } from './engine'

/** The edition a request names: a known country's code, otherwise the international edition. */
export function editionOf(query: unknown): string {
  const raw = (query as Record<string, unknown> | undefined)?.country
  return typeof raw === 'string' && /^[A-Za-z]{2,3}$/.test(raw) ? getCountry(raw.toUpperCase()).code : 'INT'
}

export async function videoRoutes(app: FastifyInstance) {
  app.get('/video', async (req, reply) => {
    const answer = await videoFor(editionOf(req.query))
    // Short, so a stream that ended or a video that was removed leaves the page soon after it leaves the store.
    reply.header('Cache-Control', answer.items.length ? 'public, max-age=120' : 'public, max-age=60')
    return answer
  })

  app.get('/video/status', async (req, reply) => {
    reply.header('Cache-Control', 'public, max-age=120')
    return videoStatus(editionOf(req.query))
  })
}
