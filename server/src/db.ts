import { AsyncLocalStorage } from 'node:async_hooks'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

import { config } from './config'

// Managed Postgres (Railway and others) needs TLS from outside its private network.
export const pgSsl = /sslmode=require|\.proxy\.rlwy\.net/.test(config.databaseUrl) ? { rejectUnauthorized: false } : undefined

/**
 * No single query from the site may run longer than this: a request that makes the database work
 * for minutes (by accident or on purpose) is stopped, and its connection goes back to the others.
 * PG_STATEMENT_TIMEOUT_MS changes it. Work that is slow by nature runs inside `unhurried`.
 */
export const STATEMENT_TIMEOUT_MS = Math.max(500, Number(process.env.PG_STATEMENT_TIMEOUT_MS) || 5000)
/** For `unhurried` work: the dashboard's figures, housekeeping deletes. */
export const UNHURRIED_TIMEOUT_MS = Math.max(STATEMENT_TIMEOUT_MS, 120000)

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  statement_timeout: STATEMENT_TIMEOUT_MS,
  // Connections for queries only: the engines' leader locks and the LISTEN connections have their own.
  max: Math.max(2, Number(process.env.PG_POOL_MAX) || 20),
  // A request waits at most this long for a free connection, then fails instead of hanging.
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  ssl: pgSsl,
})
// An idle connection that drops (database restart, network) must not take the process down.
pool.on('error', (e) => console.warn('Database: an idle connection failed', e?.message ?? e))

const patient = new AsyncLocalStorage<true>()
let slowPool: pg.Pool | null = null
/** A few connections with the long time limit, opened only when unhurried work first runs. */
const unhurriedPool = () =>
  (slowPool ??= (() => {
    const p = new pg.Pool({ connectionString: config.databaseUrl, max: 4, statement_timeout: UNHURRIED_TIMEOUT_MS, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000, ssl: pgSsl })
    p.on('error', (e) => console.warn('Database: an idle connection failed', e?.message ?? e))
    return p
  })())

/**
 * Run `fn` with the long time limit for every `q` / `one` inside it (and whatever they await).
 * For staff and housekeeping only, never for a request a reader can make. As a callback
 * (`unhurried(done)`) it also suits a Fastify hook, which then covers the whole request.
 */
export const unhurried = <T>(fn: () => T): T => patient.run(true, fn)

/** Run a query. Values are always passed as parameters, never built into the SQL text. */
export async function q<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await (patient.getStore() ? unhurriedPool() : pool).query<T>(text, params)
  return r.rows
}
export const one = async <T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) => (await q<T>(text, params))[0] as T | undefined

/** Apply any migration files that have not run yet, in name order, each in a transaction. Returns the names applied. */
export async function migrate(): Promise<string[]> {
  const here = dirname(fileURLToPath(import.meta.url))
  const dir = [join(here, '../migrations'), join(here, 'migrations')].find((d) => {
    try {
      return readdirSync(d).length > 0
    } catch {
      return false
    }
  })
  if (!dir) throw new Error('Migrations folder not found')
  await pool.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  const done = new Set((await q<{ name: string }>('SELECT name FROM migrations')).map((r) => r.name))
  const applied: string[] = []
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      // A migration may build an index or rewrite a table: no time limit, for this transaction only.
      await client.query('SET LOCAL statement_timeout = 0')
      await client.query(readFileSync(join(dir, name), 'utf8'))
      await client.query('INSERT INTO migrations (name) VALUES ($1)', [name])
      await client.query('COMMIT')
      console.log(`Applied migration ${name}`)
      applied.push(name)
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally {
      client.release()
    }
  }
  return applied
}

/** Wait for the database to accept connections (it may still be starting). */
export async function waitForDb(tries = 30) {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1')
      return
    } catch (e) {
      if (i >= tries) throw e
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}
