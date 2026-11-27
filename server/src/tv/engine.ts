/**
 * The engine that keeps TV listings fresh, gently. Off unless TV_LISTINGS=on (see config.ts:
 * the site owner must first confirm TVmaze's terms allow this commercial use).
 *
 * For each country edition (TV_COUNTRIES, default every edition) it keeps today's and tomorrow's
 * schedule, in that country's own time zone, broadcast and streaming: four rows per country.
 *
 *   Pace       Each row is fetched again about every 6 hours. A row that came back empty (TVmaze
 *              has little or nothing for many countries) is asked again after 12 hours.
 *   Spacing    One request at a time, at least 1.5 seconds apart: far inside TVmaze's limit of
 *              about 20 calls per 10 seconds.
 *   Slow down  "Too many requests" pauses all fetching for a minute, doubling up to an hour.
 *   Failure    A row that errors is retried later and later (5 minutes, doubling, up to 6 hours).
 *   Never out  A failed or empty fetch never removes listings already stored for that day.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Readers never
 * cause a request: the site reads only what is in tv_listings (see routes.ts).
 */
import type pg from 'pg'

import { bump } from '../cache'
import { config } from '../config'
import { pool, q } from '../db'
import { EDITIONS, Kind, Listing, RateLimited, ZONE, fetchSchedule, zoneDay } from './tvmaze'

const TICK_MS = 2000
const GAP_MS = 1500
const LOCK_KEY = 778211
const HOUR = 3600
const KINDS: Kind[] = ['broadcast', 'web']

let leader: pg.PoolClient | null = null
let lastRequest = 0
let pausedUntil = 0
let pauseS = 0
let lastHousekeeping = 0

const jitter = (seconds: number) => Math.round(seconds * (0.95 + Math.random() * 0.1))
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The editions to fetch: TV_COUNTRIES if set (only known editions), otherwise all of them. */
export const tvCountries = () => (config.tv.countries.length ? config.tv.countries.filter((c) => EDITIONS.includes(c)) : EDITIONS)

type Row = { country: string; day: string; kind: Kind; data: Listing[]; status: string; next_at: Date; fails: number }

/** Rows for today and tomorrow in each country's time zone. New rows are spread out so a fresh start does not ask for everything at once. */
async function ensureRows() {
  let i = 0
  for (const country of tvCountries()) {
    for (const days of [0, 1]) {
      const day = zoneDay(ZONE[country], days)
      for (const kind of KINDS) {
        await q("INSERT INTO tv_listings (country, day, kind, next_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4)) ON CONFLICT DO NOTHING", [country, day, kind, i++ * 2])
      }
    }
  }
}

async function tryLead() {
  if (leader) return true
  const client = await pool.connect()
  try {
    const r = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])
    if (r.rows[0].ok) {
      leader = client
      client.on('error', () => {
        leader = null
      })
      console.log('TV: this instance is fetching')
      return true
    }
  } catch {
    /* fall through */
  }
  client.release()
  return false
}

async function fetchOne(row: Row) {
  lastRequest = Date.now()
  const where = 'country = $1 AND day = $2 AND kind = $3'
  const key = [row.country, row.day, row.kind]
  try {
    const items = await fetchSchedule(row.country, row.day, row.kind)
    const old = row.data ?? []
    // An empty answer never replaces listings already stored for that day.
    const keep = items.length === 0 && old.length > 0
    const changed = !keep && !same(items, old)
    const status = items.length || keep ? 'ok' : 'empty'
    const wait = jitter(status === 'ok' ? 6 * HOUR : 12 * HOUR)
    await q(
      `UPDATE tv_listings SET data = CASE WHEN $4 THEN data ELSE $5::jsonb END, status = $6, fails = 0, last_error = NULL, fetched_at = now(),
         next_at = now() + make_interval(secs => $7::int) WHERE ${where}`,
      [...key, keep, JSON.stringify(items), status, wait]
    )
    pauseS = 0
    if (changed || status !== row.status) await bump('tv')
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    if (e instanceof RateLimited) {
      pauseS = Math.min(HOUR, pauseS ? pauseS * 2 : 60)
      pausedUntil = Date.now() + pauseS * 1000
      console.warn(`TV: TVmaze asked us to slow down. Pausing ${Math.round(pauseS / 60)} min.`)
      return
    }
    const fails = row.fails + 1
    const wait = jitter(Math.min(6 * HOUR, 300 * 2 ** Math.min(fails - 1, 7)))
    await q(`UPDATE tv_listings SET status = CASE WHEN jsonb_array_length(data) > 0 THEN status ELSE 'error' END, fails = $4, last_error = $5, next_at = now() + make_interval(secs => $6::int) WHERE ${where}`, [
      ...key,
      fails,
      message,
      wait,
    ])
    if (config.logLevel === 'debug') console.warn(`TV: ${row.country} ${row.day} ${row.kind} failed: ${message}`)
  }
}

async function tick() {
  if (!(await tryLead())) return
  if (Date.now() < pausedUntil || Date.now() - lastRequest < GAP_MS) return
  // New local dates appear at each country's midnight; days long past are dropped.
  if (Date.now() - lastHousekeeping > 10 * 60000) {
    lastHousekeeping = Date.now()
    await ensureRows()
    await q("DELETE FROM tv_listings WHERE day < (now() AT TIME ZONE 'UTC')::date - 2")
  }
  // Only today and tomorrow, in each country's own time zone.
  const wanted = new Set(tvCountries().flatMap((c) => [0, 1].map((d) => `${c}|${zoneDay(ZONE[c], d)}`)))
  const due = await q<Row>("SELECT country, to_char(day, 'YYYY-MM-DD') AS day, kind, data, status, next_at, fails FROM tv_listings WHERE next_at <= now() ORDER BY (status = 'new') DESC, day, next_at")
  const next = due.find((r) => wanted.has(`${r.country}|${r.day}`))
  if (next) await fetchOne(next)
}

/** One pass of the loop, for checks. */
export const tvTick = () => tick()

export async function startTv() {
  if (!config.tv.on) return console.log('TV listings: off (set TV_LISTINGS=on once TVmaze\'s terms for commercial use are confirmed). No listings are shown.')
  const countries = tvCountries()
  if (!countries.length) return console.log('TV listings: no known editions in TV_COUNTRIES. No listings are shown.')
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => console.warn('TV: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }
  setInterval(run, TICK_MS).unref()
  setTimeout(run, 3000).unref()
  console.log(`TV listings: engine started (TVmaze, ${countries.length} editions)`)
}
