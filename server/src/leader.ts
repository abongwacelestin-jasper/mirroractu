/**
 * Which instance does the fetching. Each engine (trends, sport, weather…) must run on one API
 * instance only, so each takes a Postgres advisory lock and only the holder fetches.
 *
 * All the locks are held by one connection of their own, outside the query pool: holding a
 * pooled connection for ever would take it away from readers' requests. If that connection
 * drops, Postgres frees its locks at once, every lock here is forgotten, and the next tryLead
 * connects again and asks afresh (another instance may have taken over meanwhile).
 */
import pg from 'pg'

import { config } from './config'
import { pgSsl } from './db'
import { log } from './log'

/** Advisory lock keys in use, so none is taken twice by mistake. */
export const LOCKS = {
  webTrends: 778201,
  sport: 778202,
  tv: 778211,
  leads: 778212,
  headlines: 778214,
  weather: 778303,
  flights: 778304,
  style: 778305,
  video: 778306,
  housekeeping: 778400,
  polls: 778401,
  security: 778402,
} as const

let client: pg.Client | null = null
let connecting: Promise<pg.Client> | null = null
const held = new Set<number>()
let closed = false

function drop(c: pg.Client, why: string) {
  if (client !== c) return
  client = null
  connecting = null
  if (held.size) log.warn(`Leader: lost the lock connection (${why}). Fetching stops here until it is taken again.`)
  held.clear()
  c.end().catch(() => {})
}

function connection(): Promise<pg.Client> {
  if (client) return Promise.resolve(client)
  if (connecting) return connecting
  const c = new pg.Client({ connectionString: config.databaseUrl, ssl: pgSsl, keepAlive: true, connectionTimeoutMillis: 5000 })
  c.on('error', (e) => drop(c, e?.message ?? 'error'))
  c.on('end', () => drop(c, 'closed'))
  connecting = c.connect().then(
    () => {
      client = c
      connecting = null
      return c
    },
    (e) => {
      connecting = null
      c.end().catch(() => {})
      throw e
    }
  )
  return connecting
}

/** True when this instance holds the lock: already, or just now. Never throws. */
export async function tryLead(key: number, name: string): Promise<boolean> {
  if (closed) return false
  if (held.has(key)) return true
  try {
    const c = await connection()
    const r = await c.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [key])
    if (!r.rows[0]?.ok || client !== c) return false
    held.add(key)
    log.info(`${name}: this instance is fetching`)
    return true
  } catch {
    return false
  }
}

export const isLeader = (key: number) => held.has(key)

export const leaderStatus = () => ({ connected: client !== null, locks: [...held] })

/** On shutdown: close the connection, which frees every lock for another instance at once. */
export async function releaseLeader() {
  closed = true
  held.clear()
  const c = client ?? (connecting ? await connecting.catch(() => null) : null)
  client = null
  connecting = null
  if (c) await c.end().catch(() => {})
}
