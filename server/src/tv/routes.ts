/**
 * TV listings over HTTP.
 *
 *   GET /api/v1/tv?country=ZA   tonight's broadcast highlights and today's streaming releases for one
 *                               country edition, from stored data only (10-minute cache)
 *
 * Answer: { configured, country, date, tonight, streaming, credit, fetchedAt }. `configured` is false
 * while TV_LISTINGS is off; the site then shows nothing. Empty lists mean TVmaze has nothing for that
 * edition (or it has not been fetched yet): the site hides the block.
 */
import type { FastifyInstance } from 'fastify'

import { cached } from '../cache'
import { config } from '../config'
import { q } from '../db'
import { tvCountries } from './engine'
import { CREDIT, Listing, ZONE, streaming, tonight, zoneDay } from './tvmaze'

type Item = Omit<Listing, 'showId' | 'weight'>
type Board = { configured: boolean; country: string; date: string | null; tonight: Item[]; streaming: Item[]; credit: typeof CREDIT; fetchedAt: string | null }

async function tvBoard(country: string): Promise<Board> {
  const empty: Board = { configured: config.tv.on, country, date: null, tonight: [], streaming: [], credit: CREDIT, fetchedAt: null }
  if (!config.tv.on || !tvCountries().includes(country)) return empty
  const date = zoneDay(ZONE[country])
  return cached('tv', `board:${country}:${date}`, 600, async () => {
    const rows = await q<{ kind: string; data: Listing[]; fetched_at: Date | null }>("SELECT kind, data, fetched_at FROM tv_listings WHERE country = $1 AND day = $2", [country, date])
    const of = (kind: string) => rows.find((r) => r.kind === kind)?.data ?? []
    const times = rows.map((r) => r.fetched_at).filter((t): t is Date => !!t).map((t) => new Date(t).toISOString()).sort()
    // The site needs neither TVmaze's show id nor its popularity score.
    const strip = (l: Listing[]): Item[] => l.map(({ showId: _s, weight: _w, ...r }) => r)
    return { ...empty, date, tonight: strip(tonight(of('broadcast'))), streaming: strip(streaming(of('web'))), fetchedAt: times.at(-1) ?? null }
  })
}

export async function tvRoutes(app: FastifyInstance) {
  app.get('/tv', async (req, reply) => {
    const raw = String((req.query as Record<string, unknown>)?.country ?? '').toUpperCase()
    const country = /^[A-Z]{2,3}$/.test(raw) ? raw : 'INT'
    reply.header('Cache-Control', 'public, max-age=600')
    return tvBoard(country)
  })
}
