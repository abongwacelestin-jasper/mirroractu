/**
 * Real time, over WebSockets.
 *
 *   /api/v1/live         the public site: the live wire, and a nudge whenever trends, outside
 *                        trends or the edition change, so open pages update by themselves.
 *   /api/v1/admin/live   the dashboard (signed-in staff, through the dashboard's own server):
 *                        all of that, plus reader activity as it happens, how many readers
 *                        are on the site right now and from where, and a nudge whenever the
 *                        inbox, subscribers, email, staff or the trends engine change.
 *
 * Browsers only listen. The one thing the site may say is which country edition it is showing,
 * and it says that only for readers who allowed measurement; everyone else is counted without
 * a country. Nothing identifies a reader: a connection is a number in a count. A story page
 * may also say which story it shows ({t:'watch'}), so it hears when that story's comments change.
 */
import websocket from '@fastify/websocket'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { randomBytes } from 'node:crypto'
import type { WebSocket } from 'ws'

import { currentUser, sameOrigin, throughAdminGateway } from './auth'
import { BusMessage, onBus } from './bus'
import { redisClient } from './cache'
import { onWire, recentWire } from './wire'

type Client = { socket: WebSocket; admin: boolean; country: string | null; alive: boolean; ip: string; /** The story whose comments this page shows */ story?: string | null }
const clients = new Set<Client>()
const INSTANCE = randomBytes(6).toString('hex')
const MAX_TOTAL = 20000
const MAX_PER_ADDRESS = 30

/** What the public site may hear. Everything else is for staff. */
const PUBLIC_TOPICS = new Set(['wire', 'trends', 'webtrends', 'content', 'sport', 'tv'])
// Weather: a new forecast for any edition's city (pages refetch only their own city).
PUBLIC_TOPICS.add('weather')
// Headlines from around the web: a list changed (pages refetch only their own list).
PUBLIC_TOPICS.add('headlines')
// Reader polls (server/src/polls): 'poll' says which poll's counts changed, as { t: 'poll', id }.
PUBLIC_TOPICS.add('poll')
// Flights (server/src/flights): one airport's board changed, as { t: 'flights', icao } (pages refetch only that board).
PUBLIC_TOPICS.add('flights')
// Live sport: 'sport.live' carries the matches that just changed (scores, minute, status; no reader
// data, nothing private), sent at once rather than as a nudge. 'sport-detail': a match centre's
// stats or timeline were updated.
PUBLIC_TOPICS.add('sport.live')
PUBLIC_TOPICS.add('sport-detail')
/** Topics sent on with their data, straight away. Everything else is a bare nudge, held for a moment. */
const PASS_THROUGH = new Set(['sport.live'])
// News leads (server/src/leads): 'leads' is staff only and must never be added above.
const STAFF_ONLY_TOPICS = new Set(['leads'])
for (const t of STAFF_ONLY_TOPICS) if (PUBLIC_TOPICS.has(t)) throw new Error(`Live topic "${t}" is staff only`)

const send = (c: Client, message: unknown) => {
  if (c.socket.readyState === 1) c.socket.send(JSON.stringify(message))
}
const broadcast = (message: BusMessage, to: 'all' | 'admin') => {
  const text = JSON.stringify(message)
  for (const c of clients) if ((to === 'all' || c.admin) && c.socket.readyState === 1) c.socket.send(text)
}

/* ---------- From the bus to the browsers ---------- */

// Signals are held for a moment and sent once, so a burst of changes is one nudge, not fifty.
const pending = new Map<string, NodeJS.Timeout>()
const nudge = (t: string) => {
  if (pending.has(t)) return
  pending.set(t, setTimeout(() => {
    pending.delete(t)
    broadcast({ t }, PUBLIC_TOPICS.has(t) ? 'all' : 'admin')
  }, 700))
}
// Reader events go to the dashboard in small batches, twice a second at most.
let events: unknown[] = []
let dropped = 0
setInterval(() => {
  if (!events.length) return
  broadcast({ t: 'events', d: { items: events, more: dropped } }, 'admin')
  events = []
  dropped = 0
}, 500).unref()

// One message per poll per second at most, however many votes arrive.
const pollPending = new Map<number, NodeJS.Timeout>()
const pollChanged = (id: number) => {
  if (pollPending.has(id) || pollPending.size > 200) return
  pollPending.set(id, setTimeout(() => {
    pollPending.delete(id)
    broadcast({ t: 'poll', id, d: { id } } as BusMessage, 'all')
  }, 1000))
}

// One message per airport every few seconds at most.
const flightsPending = new Map<string, NodeJS.Timeout>()
const flightsChanged = (icao: string) => {
  if (flightsPending.has(icao) || flightsPending.size > 100) return
  flightsPending.set(icao, setTimeout(() => {
    flightsPending.delete(icao)
    broadcast({ t: 'flights', icao, d: { icao } } as BusMessage, 'all')
  }, 2000))
}

function onMessage(m: BusMessage) {
  if (m.t === 'flights') {
    const icao = String((m.d as any)?.icao ?? '').toUpperCase()
    if (/^[A-Z]{4}$/.test(icao)) flightsChanged(icao)
    return
  }
  if (m.t === 'poll') {
    const id = Number((m.d as any)?.id)
    if (Number.isInteger(id) && id > 0) pollChanged(id)
    return
  }
  // A comment appeared or was taken down: only pages showing that story are told, at once,
  // and only its id. The text never travels here (see comments/service.ts).
  if (m.t === 'comments' && typeof (m.d as any)?.storyId === 'string') {
    const d = { storyId: (m.d as any).storyId as string, id: Number((m.d as any).id) || 0 }
    for (const c of clients) if (!c.admin && c.story === d.storyId) send(c, { t: 'comments', d })
    nudge('comments')
    return
  }
  if (PASS_THROUGH.has(m.t) && PUBLIC_TOPICS.has(m.t)) {
    // Without data (too big for the bus) it is still a signal: pages reload the scoreboard.
    broadcast(m.d === undefined ? { t: m.t } : { t: m.t, d: m.d }, 'all')
    return
  }
  if (m.t === 'event') {
    if (events.length < 40) events.push(m.d)
    else dropped++
    return
  }
  nudge(m.t)
}

/* ---------- Who is on the site right now ---------- */

type Presence = { total: number; countries: Record<string, number> }
let lastPresence = ''

function localPresence(): Presence {
  const p: Presence = { total: 0, countries: {} }
  for (const c of clients) {
    if (c.admin) continue
    p.total++
    if (c.country) p.countries[c.country] = (p.countries[c.country] ?? 0) + 1
  }
  return p
}

/** This instance's count, added to the others' when Redis is there to share them. */
async function presence(): Promise<Presence> {
  const mine = localPresence()
  const redis = redisClient()
  if (redis?.status !== 'ready') return mine
  try {
    await redis.set(`ma:live:presence:${INSTANCE}`, JSON.stringify(mine), 'EX', 20)
    const keys: string[] = []
    let cursor = '0'
    do {
      const [next, found] = await redis.scan(cursor, 'MATCH', 'ma:live:presence:*', 'COUNT', 100)
      cursor = next
      keys.push(...found)
    } while (cursor !== '0' && keys.length < 200)
    const all: Presence = { total: 0, countries: {} }
    for (const raw of keys.length ? await redis.mget(keys) : []) {
      if (!raw) continue
      const p = JSON.parse(raw) as Presence
      all.total += p.total
      for (const [k, n] of Object.entries(p.countries)) all.countries[k] = (all.countries[k] ?? 0) + n
    }
    return all
  } catch {
    return mine
  }
}

async function tellPresence(force = false) {
  if (![...clients].some((c) => c.admin)) return
  const p = await presence()
  const text = JSON.stringify(p)
  if (!force && text === lastPresence) return
  lastPresence = text
  broadcast({ t: 'presence', d: p }, 'admin')
}

/* ---------- Connections ---------- */

function accept(socket: WebSocket, req: FastifyRequest, admin: boolean) {
  const ip = req.ip
  let fromHere = 0
  for (const c of clients) if (c.ip === ip) fromHere++
  if (clients.size >= MAX_TOTAL || fromHere >= MAX_PER_ADDRESS) {
    socket.close(1013, 'Too many connections')
    return
  }
  const client: Client = { socket, admin, country: null, alive: true, ip }
  clients.add(client)
  socket.on('pong', () => {
    client.alive = true
  })
  socket.on('close', () => clients.delete(client))
  socket.on('error', () => clients.delete(client))
  socket.on('message', (raw) => {
    // The only thing a browser may tell us: which country edition it is showing.
    if (admin || String(raw).length > 200) return
    try {
      const m = JSON.parse(String(raw))
      if (m?.t === 'hello') client.country = typeof m.country === 'string' && /^[A-Z]{2}$/.test(m.country) ? m.country : null
      // Which conversation the page shows: a story's id, or "h:<id>" for a headline from another
      // outlet. One at a time: a new one replaces the last.
      if (m?.t === 'watch') client.story = typeof m.story === 'string' && /^(h:[a-f0-9]{16}|[\w-]{1,80})$/.test(m.story) ? m.story : null
    } catch {
      /* ignored */
    }
  })
  send(client, { t: 'ready', d: { admin } })
  // The wire as it stands, then each new item as it is filed.
  recentWire(40).then((items) => send(client, { t: 'wire.backfill', d: items })).catch(() => {})
  if (admin) tellPresence(true).catch(() => {})
}

export async function liveRoutes(app: FastifyInstance) {
  await app.register(websocket, { options: { maxPayload: 1024 } })

  app.get('/live', { websocket: true, config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, preValidation: async (req, reply) => {
    // Browsers always say where a WebSocket is opened from: only our own site may connect.
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Request did not come from the MirrorActu site.' })
  } }, (socket, req) => accept(socket, req, false))

  app.get('/admin/live', { websocket: true, preValidation: async (req, reply) => {
    if (!throughAdminGateway(req)) return reply.code(404).send({ error: 'Not found.' })
    if (!sameOrigin(req, 'admin')) return reply.code(403).send({ error: 'Request did not come from the MirrorActu dashboard.' })
    const user = await currentUser(req)
    if (!user || user.mustChangePassword) return reply.code(401).send({ error: 'Sign in first.' })
  } }, (socket, req) => accept(socket, req, true))
}

export function startLive() {
  onBus(onMessage)
  onWire((item) => broadcast({ t: 'wire', d: item }, 'all'))
  // Drop connections that have gone quiet, and keep the rest open through proxies.
  setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        c.socket.terminate()
        clients.delete(c)
        continue
      }
      c.alive = false
      try {
        c.socket.ping()
      } catch {
        clients.delete(c)
      }
    }
  }, 25000).unref()
  setInterval(() => tellPresence().catch(() => {}), 4000).unref()
  console.log('Live: WebSockets ready (/api/v1/live, /api/v1/admin/live)')
}
