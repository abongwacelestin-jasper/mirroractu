/**
 * Readership events arriving from the site: POST /events (one event, as before) and
 * POST /events/batch (up to 40 that waited a few seconds in the page, so a visit costs a
 * handful of requests instead of one per page and press).
 *
 * The site only calls these for readers who allowed "Readership measurement" (src/lib/track.ts).
 * Nothing here widens that: an event is dropped if the browser sends Global Privacy Control, if
 * it comes from a crawler, a monitor or a script, or if the browser carries a staff session.
 * No IP address is stored: the reader code is a hash that changes every day and cannot be
 * turned back into an address (visitorHash in auth.ts).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'

import { currentUser, sameOrigin, visitorHash } from '../auth'
import { publish } from '../bus'
import { q } from '../db'
import { countryFromHeaders } from '../trends'
import { EventRow, eventSchema, isBot, normalizeEvent } from './logic'

export const BATCH_MAX = 40
const COLUMNS = ['at', 'type', 'story_id', 'path', 'country', 'lang', 'label', 'ref', 'value', 'device', 'os', 'browser', 'visit', 'engaged', 'depth', 'gap', 'cohort', 'campaign', 'medium'] as const

/** Whether events from this request are kept at all. */
async function counted(req: FastifyRequest): Promise<boolean> {
  // Respect "do not track" style signals even if the page called us.
  if (req.headers['sec-gpc'] === '1') return false
  if (isBot(req.headers['user-agent'])) return false
  // Staff reading their own site (the same browser holds a dashboard session) are not readership.
  if (Object.keys(req.cookies ?? {}).length && (await currentUser(req).catch(() => null))) return false
  return true
}

export async function storeEvents(rows: EventRow[], visitor: string) {
  if (!rows.length) return
  await q(
    `INSERT INTO events (${COLUMNS.join(', ')}, visitor)
     SELECT x.at, x.type, x.story_id, x.path, x.country, x.lang, x.label, x.ref, x.value, x.device, x.os, x.browser, x.visit, x.engaged, x.depth, x.gap, x.cohort, x.campaign, x.medium, $2
     FROM jsonb_to_recordset($1::jsonb) AS x(at timestamptz, type text, story_id text, path text, country text, lang text, label text, ref text, value integer, device text, os text, browser text, visit text, engaged integer, depth smallint, gap smallint, cohort date, campaign text, medium text)`,
    [JSON.stringify(rows), visitor]
  )
  // The dashboard sees it as it happens. No reader code is included. (Time on a page is a
  // measurement, not a request, so it is not announced.) A long batch announces its first few.
  for (const r of rows.filter((r) => r.type !== 'time').slice(0, 12)) publish('event', { at: r.at, type: r.type, path: r.path, label: r.label, ref: r.ref, value: r.value, country: r.country, lang: r.lang, device: r.device, os: r.os, browser: r.browser, visit: r.visit })
}

export function collectRoutes(app: FastifyInstance) {
  app.post('/events', { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    if (!(await counted(req))) return reply.code(204).send()
    const body = eventSchema.safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Bad event.' })
    const row = normalizeEvent(body.data, { country: countryFromHeaders(req.headers), now: Date.now() })
    if (row) await storeEvents([row], visitorHash(req))
    return reply.code(204).send()
  })

  app.post('/events/batch', { bodyLimit: 32 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
    if (!(await counted(req))) return reply.code(204).send()
    const body = z.object({ events: z.array(z.unknown()).min(1).max(BATCH_MAX) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Bad events.' })
    const country = countryFromHeaders(req.headers)
    const now = Date.now()
    // One bad event does not lose the rest.
    const rows = body.data.events.flatMap((e) => {
      const p = eventSchema.safeParse(e)
      const row = p.success ? normalizeEvent(p.data, { country, now }) : null
      return row ? [row] : []
    })
    await storeEvents(rows, visitorHash(req))
    return reply.code(204).send()
  })
}
