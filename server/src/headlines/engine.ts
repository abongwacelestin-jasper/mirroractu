/**
 * The engine that keeps "Headlines from around the web" fresh, from GNews, inside its share of
 * the GNews account's daily quota (lists.ts says what each list asks).
 *
 *   On         Whenever GNEWS_API_KEY is set, unless HEADLINES=off. Off: nothing is fetched and
 *              the site hides the panel.
 *   Demand     A list a reader asked for in the last two hours is refreshed about every 30
 *              minutes; others drift to every 4 hours. A list asked for the first time jumps the
 *              queue. One request at a time, a few seconds apart.
 *   Budget     GNEWS_HEADLINES_BUDGET requests per UTC day (650), and never past
 *              GNEWS_DAILY_QUOTA (1000) counting the leads' requests too (leads/usage.ts, as
 *              "gnews:headlines"). Running ahead of the clock slows every list down; at the
 *              budget, fetching stops until 00:00 UTC.
 *   Slow down  "Too many requests" (or GNews being down) pauses the engine, doubling if it happens
 *              again (an hour at most). "Quota used up" pauses it until 00:00 UTC. A refused key
 *              pauses it for six hours.
 *   Failure    A list that errors is retried later and later (doubling, from ten minutes; from two
 *              minutes while it has never had a headline, so a new desk is not left bare). A
 *              search GNews refuses as malformed is asked again at once without its NOT words.
 *   New lists  A list added by a deploy is fetched within seconds of the start (20 seconds apart
 *              among the new ones), not after every list that was already there.
 *   Guard      The living desks' headlines pass the relevance guard (guard.ts) before they are
 *              stored and when they are served; as the server starts, what is already stored for
 *              those desks is put through it too, and a list that lost something is fetched again.
 *   Never out  A failed fetch or an empty answer never removes a list: the last good one keeps
 *              being served, with its age, until it is 36 hours old.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Everything it
 * knows is in the database (headline_lists, and leads_state / leads_usage under
 * "gnews:headlines"), so a restart carries on where it left off.
 */
import { createHash } from 'node:crypto'

import { bump, cached } from '../cache'
import { publish } from '../bus'
import { config } from '../config'
import { one, q } from '../db'
import { LOCKS, tryLead as takeLead } from '../leader'
import { log } from '../log'
import { DayLimit, KeyRefused, RateLimited } from '../leads/common'
import { fetchGNews } from '../leads/gnews'
import { accountUsedToday, budgetLeft, countUsage, usageToday } from '../leads/usage'
import { blockedTerms } from '../webtrends/engine'
import { ALL_GUARDED_DESKS, deskAccepts, guardItems } from './guard'
import { onAfricaDesk, AFRICAN_EDITIONS, BODY_MAX, CREDIT, DESKS, EXCERPT_MAX, HeadlineItem, LIST_MAX, ListDef, allLists, byNewest, capEvents, cleanItems, sameEvent, deskList, editionList, fullTextAllowed, isItemId, itemId, listByKey, listCountry, listDesk, listKeyFor, nearSame, plainQuery, publicItem, toItems } from './lists'

export { sameEvent }

export const CALLER = 'gnews:headlines'
const TICK_MS = 5000
const GAP_MS = 3000
const HOUR = 3600
/** Lists readers look at. */
export const WANTED_S = 1800
/** Edition lists nobody has asked for lately. */
export const IDLE_S = 4 * HOUR
/** Desk lists nobody has asked for lately: every front page shows each desk's newest headline, so they drift less. */
export const DESK_IDLE_S = 2 * HOUR
/** GNews's description is read this long, then trimmed on a sentence (lists.ts, trimDescription). */
const DESCRIPTION_READ = 1000
/** How much of GNews's `content` is read to cut the excerpt from (lists.ts, excerptOf); the rest is never looked at. */
const CONTENT_READ = 4000
/** Outlets that may be shown in full (HEADLINES_FULL_TEXT_SOURCES). Empty: none, and no article's text is kept. */
export const fullTextSources = () => config.headlines.fullText
/** With such outlets listed, the whole of `content` is read, so theirs can be kept (lists.ts, bodyOf). */
const parseOptions = () => ({ descriptionMax: DESCRIPTION_READ, image: true, content: fullTextSources().length ? BODY_MAX : CONTENT_READ })
/** Older than this, a list is not shown at all. */
export const KEEP_S = 36 * HOUR
/**
 * Older than this, a list is shown marked as stale: later than the slowest schedule's own turn
 * (IDLE_S plus its jitter), so "stale" means a fetch is overdue, not that nobody had asked. At
 * three hours, every edition nobody had opened lately was called stale for the last hour of each
 * turn, on the very request that brings its refresh forward.
 */
export const STALE_S = 5 * HOUR
let lastRequest = 0

export const headlinesOn = () => config.headlines.on && !!config.leads.gnews.apiKey
export const imagesOn = () => config.headlines.images
const idleFor = (key: string) => (key.startsWith('desk:') ? DESK_IDLE_S : IDLE_S)
const jitter = (seconds: number) => Math.round(seconds * (0.9 + Math.random() * 0.2))
const secondsToMidnightUtc = (now = new Date()) => Math.max(60, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000))

/** What the headlines may still ask today: their own share, and what the leads left of the account's quota. */
export async function headlinesLeft() {
  return budgetLeft(config.headlines.budget, (await usageToday(CALLER)).requests, config.leads.gnews.quota, await accountUsedToday('gnews'))
}

/**
 * How much to slow down because of today's budget: 1 on pace, more when the day's use is ahead
 * of the clock, Infinity when nothing is left. Exported for the check script.
 */
export function budgetFactor(used: number, left: number, share: number, now = new Date()) {
  if (left < 1) return Infinity
  const dayPart = Math.max(0.05, (now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds()) / 86400)
  const ahead = used / Math.max(1, share) - dayPart
  return ahead > 0.1 ? 1 + ahead * 6 : 1
}

/* ---------- Start-up ---------- */

/** Exported for the check (check-search.ts): database only, nothing is asked of GNews. */
export async function ensureRows() {
  const keys = allLists().map((l) => l.key)
  // Spread first fetches out, so a fresh start does not ask for everything at once. International first.
  // Only the lists that are not there yet are numbered: a list added by a deploy is first fetched
  // 20 seconds after the start (the next new one 20 seconds later), not after the 40 that exist.
  await q(
    `INSERT INTO headline_lists (key, next_at)
     SELECT u.k, now() + (row_number() OVER (ORDER BY u.ord) * 20) * interval '1 second'
     FROM unnest($1::text[]) WITH ORDINALITY AS u(k, ord)
     WHERE NOT EXISTS (SELECT 1 FROM headline_lists h WHERE h.key = u.k)
     ON CONFLICT DO NOTHING`,
    [['ed:INT', ...keys.filter((k) => k !== 'ed:INT')]]
  )
  // A list that has never had an answer (its first fetch failed, or the server stopped before its
  // turn) does not sit out a backoff across a restart: its turn comes now, 20 seconds apart.
  await q(
    `UPDATE headline_lists h SET next_at = least(h.next_at, now() + (o.rn * 20) * interval '1 second')
     FROM (SELECT key, row_number() OVER (ORDER BY next_at) AS rn FROM headline_lists WHERE fetched_at IS NULL AND key = ANY($1)) o
     WHERE h.key = o.key`,
    [keys]
  ).catch((e) => log.warn('Headlines: could not bring unfetched lists forward', e?.message ?? e))
  await guardStored().catch((e) => log.warn('Headlines: could not put the stored living desks through the guard', e?.message ?? e))
  await q('INSERT INTO leads_state (provider) VALUES ($1) ON CONFLICT DO NOTHING', [CALLER])
  // Headlines stored before each had a page of its own: give them one, so links from a list served now still open.
  const rows = await q<{ key: string; items: HeadlineItem[]; fetched_at: Date | null }>("SELECT key, items, fetched_at FROM headline_lists WHERE jsonb_array_length(items) > 0")
  for (const r of rows) await storeItems(r.key, (r.items ?? []).map((i) => ({ ...publicItem(i, true, listCountry(r.key)), image: i.image ?? null })), false).catch(() => {})
  // Lists stored before headlines kept a summary and a picture: fetch them again soon, spread out,
  // instead of waiting up to their next turn (hours for a list nobody is reading).
  await q(
    `UPDATE headline_lists h SET next_at = least(h.next_at, now() + (o.rn * 20) * interval '1 second')
     FROM (SELECT key, row_number() OVER (ORDER BY (key = 'ed:INT') DESC, wanted_at DESC NULLS LAST) AS rn FROM headline_lists
           WHERE jsonb_array_length(items) > 0
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) e WHERE coalesce(e->>'description', e->>'image') IS NOT NULL)) o
     WHERE h.key = o.key`
  ).catch((e) => log.warn('Headlines: could not bring older lists forward', e?.message ?? e))
}

/**
 * What is already stored for the guarded desks (the living desks, and Climate and Sport), put through the guard (guard.ts) as the server
 * starts, so a tighter rule or a new search does not wait for old headlines to age out:
 *   - a desk's stored list loses the headlines the guard refuses, and such a list is fetched again
 *     within the next minutes (20 seconds apart), since the search that let them in has likely changed;
 *   - a refused headline stops counting as the desk's (its desk is taken off headline_items.lists),
 *     so search, the timeline and its own page no longer file it there. The headline itself stays:
 *     its page still opens, and it remains in any other list it was in.
 * Only the guarded desks' lists are read or written. Returns how many headlines were taken off a desk.
 */
export async function guardStored(): Promise<number> {
  let removed = 0
  let lists = 0
  for (const desk of ALL_GUARDED_DESKS) {
    const key = `desk:${desk}`
    const row = await one<{ items: HeadlineItem[] }>('SELECT items FROM headline_lists WHERE key = $1', [key])
    const items = row?.items ?? []
    const kept = guardItems(desk, items)
    if (kept.length !== items.length) {
      lists++
      await q(`UPDATE headline_lists SET items = $2::jsonb, next_at = least(next_at, now() + ($3::int * 20) * interval '1 second') WHERE key = $1`, [key, JSON.stringify(kept), lists])
    }
    // Headlines filed under the desk in the last month (older ones met the guard of their day, and no list shows them).
    const filed = await q<{ id: string; title: string; description: string | null; url: string }>("SELECT id, title, description, url FROM headline_items WHERE $1 = ANY(lists) AND last_seen > now() - interval '30 days'", [key])
    const gone = filed.filter((r) => !deskAccepts(desk, r)).map((r) => r.id)
    if (gone.length) await q('UPDATE headline_items SET lists = array_remove(lists, $2) WHERE id = ANY($1)', [gone, key])
    removed += gone.length
  }
  if (removed || lists) {
    await bump('headlines')
    log.info(`Headlines: the guard took ${removed} headline(s) off the guarded desks; ${lists} list(s) will be fetched again`)
  }
  return removed
}

/**
 * Keep each headline of a list in headline_items (its own page). Field by field: title, link,
 * outlet, time, language, description, picture link, country, the short excerpt (lists.ts,
 * excerptOf) and which lists it was in. The article's text is written only for an outlet listed in
 * HEADLINES_FULL_TEXT_SOURCES (column `body`, migration 031); for every other outlet it is never kept.
 * `seen`: it was in a fresh answer just now.
 */
export async function storeItems(key: string, items: HeadlineItem[], seen = true) {
  if (!items.length) return
  const v = items.map((i) => ({
    id: isItemId(i.id) ? i.id : itemId(i.url),
    url: i.url,
    title: i.title,
    description: i.description ? i.description.slice(0, 600) : null,
    image: i.image && /^https?:\/\//i.test(i.image) ? i.image.slice(0, 1000) : null,
    source_name: i.source?.name ?? null,
    source_url: i.source?.url ?? null,
    published_at: i.publishedAt ?? null,
    lang: i.lang ?? null,
    country: i.country ?? null,
    excerpt: i.excerpt && i.excerpt.length <= EXCERPT_MAX + 20 ? i.excerpt : null,
    // Checked again here: nothing but a listed outlet's text reaches the column.
    body: i.body && i.body.length <= BODY_MAX && fullTextAllowed(i.url, fullTextSources()) ? i.body : null,
  }))
  await q(
    `INSERT INTO headline_items (id, url, title, description, image, source_name, source_url, published_at, lang, country, excerpt, body, lists)
     SELECT x.id, x.url, x.title, x.description, x.image, x.source_name, x.source_url, x.published_at, x.lang, x.country, x.excerpt, x.body, ARRAY[$2::text]
     FROM jsonb_to_recordset($1::jsonb) AS x(id text, url text, title text, description text, image text, source_name text, source_url text, published_at timestamptz, lang text, country text, excerpt text, body text)
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       description = coalesce(EXCLUDED.description, headline_items.description),
       excerpt = coalesce(EXCLUDED.excerpt, headline_items.excerpt),
       body = coalesce(EXCLUDED.body, headline_items.body),
       image = coalesce(EXCLUDED.image, headline_items.image),
       published_at = coalesce(EXCLUDED.published_at, headline_items.published_at),
       country = coalesce(headline_items.country, EXCLUDED.country),
       lists = CASE WHEN $2 = ANY(headline_items.lists) THEN headline_items.lists ELSE headline_items.lists || $2::text END,
       last_seen = CASE WHEN $3 THEN now() ELSE headline_items.last_seen END`,
    [JSON.stringify(v), key, seen]
  )
}

const tryLead = () => takeLead(LOCKS.headlines, 'Headlines')

/* ---------- One fetch ---------- */

type Row = { key: string; items: HeadlineItem[]; fails: number; wanted: boolean }
/** The first retry of a list that has no headlines yet; it doubles from there like any other. */
export const FIRST_RETRY_S = 120
/** GNews answered 400 about the request itself (a malformed or too long search), not about the key, the quota or its own health. */
export const queryRefused = (e: unknown) => e instanceof Error && !(e instanceof DayLimit) && !(e instanceof RateLimited) && !(e instanceof KeyRefused) && /^GNews 400\b/.test(e.message)

async function fetchOne(def: ListDef, row: Row, slow: number) {
  lastRequest = Date.now()
  await countUsage(CALLER, 'requests')
  await q('UPDATE leads_state SET last_fetch_at = now() WHERE provider = $1', [CALLER])
  try {
    // The description (read long, trimmed on a sentence), the picture's link, and a short excerpt cut
    // from the opening of the text (the same answer: no extra request); never the article's text.
    let note: string | null = null
    const got = await fetchGNews(def.request, config.leads.gnews.apiKey, { parse: parseOptions() }).catch(async (e) => {
      // GNews refuses the search itself (400, not the key): ask once more without its NOT words,
      // so the desk still gets headlines; the guard below refuses what the NOT words would have.
      const plain = def.request.endpoint === 'search' && queryRefused(e) ? plainQuery(def.request.q) : null
      if (!plain || def.request.endpoint !== 'search') throw e
      note = `GNews refused this list's search (${String(e?.message ?? e).slice(0, 160)}); asked without its NOT words instead. Fix the search in headlines/lists.ts.`
      log.warn(`Headlines: ${def.key}: ${note}`)
      await countUsage(CALLER, 'requests')
      return fetchGNews({ ...def.request, q: plain }, config.leads.gnews.apiKey, { parse: parseOptions() })
    })
    // The living desks: only headlines that are about the desk, and no crime, accident or sports story (guard.ts).
    const found = guardItems(listDesk(def.key), toItems(got.articles, await blockedTerms(), listCountry(def.key), fullTextSources()))
    // The list itself stays light: the excerpt is kept with each headline (headline_items), for its own page.
    const items = found.map(({ excerpt: _e, body: _b, ...i }) => i)
    const keep = items.length === 0 && (row.items ?? []).length > 0
    const same = JSON.stringify(items.map((i) => i.url)) === JSON.stringify((row.items ?? []).map((i) => i.url))
    const interval = jitter(Math.min(12 * HOUR, (row.wanted ? WANTED_S : idleFor(def.key)) * slow))
    // An empty answer does not wipe a good list: the old one stays until it is too old to show.
    await q(
      `UPDATE headline_lists SET items = CASE WHEN $2 THEN items ELSE $3::jsonb END, status = $4, fails = 0, last_error = $6,
         fetched_at = CASE WHEN $2 THEN fetched_at ELSE now() END, interval_s = $5::int, next_at = now() + make_interval(secs => $5::int)
       WHERE key = $1`,
      [def.key, keep, JSON.stringify(items), items.length ? 'ok' : 'empty', interval, note]
    )
    await q('UPDATE leads_state SET last_ok_at = now(), pause_s = 0 WHERE provider = $1', [CALLER])
    await storeItems(def.key, found)
    if (!same && !keep) await bump('headlines')
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    await countUsage(CALLER, 'errors')
    const pauseAll = (pauseS: number, text: string) =>
      q('UPDATE leads_state SET last_error = $2, last_error_at = now(), paused_until = now() + make_interval(secs => $3::int), pause_s = $3::int WHERE provider = $1', [CALLER, text, pauseS])
    if (e instanceof DayLimit) {
      await pauseAll(secondsToMidnightUtc() + 120, `Today's quota is used up (${message}). Paused until 00:00 UTC.`)
      log.warn("Headlines: GNews says today's quota is used up. Paused until 00:00 UTC.")
    } else if (e instanceof RateLimited) {
      const prev = (await one<{ pause_s: number }>('SELECT pause_s FROM leads_state WHERE provider = $1', [CALLER]))?.pause_s ?? 0
      const pause = Math.min(HOUR, Math.max(e.retryAfterS ?? 0, prev ? prev * 2 : 300))
      await pauseAll(pause, `Asked to slow down (${message}). Paused ${Math.round(pause / 60)} min.`)
      log.warn(`Headlines: GNews asked us to slow down. Pausing ${Math.round(pause / 60)} min.`)
    } else if (e instanceof KeyRefused) {
      await pauseAll(6 * HOUR, `The key was refused (${message}). Check GNEWS_API_KEY.`)
      log.warn('Headlines: GNews refused the key. Check GNEWS_API_KEY. Trying again in 6 hours.')
    } else {
      await q('UPDATE leads_state SET last_error = $2, last_error_at = now() WHERE provider = $1', [CALLER, `${def.key}: ${message}`])
      log.warn(`Headlines: ${def.key} failed: ${message}`)
    }
    // This list waits its turn again: ten minutes, then twenty, forty… up to six hours. A list with
    // nothing to show yet (a new desk whose first fetch failed) starts from two minutes instead.
    const fails = row.fails + 1
    const wait = jitter(Math.min(6 * HOUR, ((row.items ?? []).length ? 600 : FIRST_RETRY_S) * 2 ** Math.min(fails - 1, 6)))
    await q(
      "UPDATE headline_lists SET status = CASE WHEN jsonb_array_length(items) > 0 THEN status ELSE 'error' END, fails = $2, last_error = $3, next_at = now() + make_interval(secs => $4::int) WHERE key = $1",
      [def.key, fails, message, wait]
    )
  } finally {
    // The dashboard follows the engine as it works.
    publish('engine')
  }
}

async function tick() {
  if (!headlinesOn() || !(await tryLead())) return
  if (Date.now() - lastRequest < GAP_MS) return
  const state = await one<{ paused: boolean }>('SELECT coalesce(paused_until > now(), false) AS paused FROM leads_state WHERE provider = $1', [CALLER])
  if (state?.paused) return
  const left = await headlinesLeft()
  const slow = budgetFactor((await usageToday(CALLER)).requests, left, config.headlines.budget)
  if (slow === Infinity) return
  const known = allLists(config.leads.gnews.max).map((l) => l.key)
  // The most wanted list that is due: asked for by a reader first, then the longest overdue.
  const row = await one<Row>(
    `SELECT key, items, fails, coalesce(wanted_at > now() - interval '2 hours', false) AS wanted FROM headline_lists
     WHERE next_at <= now() AND key = ANY($1)
     ORDER BY (wanted_at > now() - interval '2 hours') DESC NULLS LAST, next_at LIMIT 1`,
    [known]
  )
  const def = row && listByKey(row.key, config.leads.gnews.max)
  if (row && def) await fetchOne(def, row, slow)
}

/**
 * Full texts whose outlet is not (or no longer) on HEADLINES_FULL_TEXT_SOURCES leave the database:
 * every one when the list is empty, otherwise those whose article address is on no listed domain.
 * The rows stay (the pages still open, with their excerpts). Run once as the server starts and
 * with the hourly housekeeping (prune.ts). When anything went, answers cached with a text go too.
 * Returns how many were emptied. Never throws.
 */
export async function purgeUnlistedBodies(): Promise<number> {
  const domains = fullTextSources()
  try {
    // The address's host (no sign-in part, no port), lower case, without www: the same comparison as fullTextAllowed (lists.ts).
    const host = "regexp_replace(lower(substring(url from '^https?://(?:[^/?#@]*@)?([^/?#:]+)')), '^www\\.', '')"
    const rows = domains.length
      ? await q<{ n: string }>(
          `WITH gone AS (UPDATE headline_items SET body = NULL WHERE body IS NOT NULL AND NOT coalesce(${host} = ANY($1::text[]) OR ${host} LIKE ANY($2::text[]), false) RETURNING 1) SELECT count(*) AS n FROM gone`,
          // Domains hold only letters, digits, dots and hyphens (fulltext.ts), so none is a LIKE wildcard.
          [domains, domains.map((d) => `%.${d}`)]
        )
      : await q<{ n: string }>('WITH gone AS (UPDATE headline_items SET body = NULL WHERE body IS NOT NULL RETURNING 1) SELECT count(*) AS n FROM gone')
    const n = Number(rows[0]?.n ?? 0)
    if (n) {
      await bump('headlines')
      log.info(`Headlines: removed the full text of ${n} article(s) whose outlet is not on HEADLINES_FULL_TEXT_SOURCES`)
    }
    return n
  } catch (e) {
    log.warn('Headlines: could not remove full texts of unlisted outlets', (e as Error)?.message ?? e)
    return 0
  }
}

export async function startHeadlines() {
  // Before anything else, and even with the headlines off: a text kept for an outlet since taken off the list goes now.
  await purgeUnlistedBodies()
  if (!config.headlines.on) return log.info('Headlines: off (HEADLINES=off)')
  if (!config.leads.gnews.apiKey) return log.info('Headlines: not connected (GNEWS_API_KEY is not set). Nothing is fetched and the panel is hidden.')
  await ensureRows()
  let busy = false
  setInterval(() => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => log.warn('Headlines: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }, TICK_MS).unref()
  log.info(`Headlines: engine started (GNews, ${allLists().length} lists, ${config.headlines.budget} requests a day at most)`)
}

/* ---------- Demand ---------- */

const wantedAt = new Map<string, number>()
/** A reader asked for this list. Refresh it ahead of ones nobody is looking at. */
export function want(key: string) {
  if (Date.now() - (wantedAt.get(key) ?? 0) < 10 * 60000) return
  wantedAt.set(key, Date.now())
  // Never fetched, or drifting slowly because nobody wanted it: bring the next fetch forward.
  q(`UPDATE headline_lists SET wanted_at = now(), next_at = CASE WHEN status = 'new' OR (fails = 0 AND interval_s > ${WANTED_S * 1.5}) THEN least(next_at, now()) ELSE next_at END WHERE key = $1`, [key]).catch(() => {})
}

/* ---------- Reading ---------- */

export type HeadlinesAnswer = {
  configured: boolean
  list: string | null
  name: string | null
  fetchedAt: string | null
  stale: boolean
  /** Whether the outlets' pictures are shown (HEADLINES_IMAGES). */
  images: boolean
  credit: typeof CREDIT
  items: HeadlineItem[]
}

type ListRow = { key?: string; items: HeadlineItem[]; fetched_at: Date | string | null; age_s: number }
/** Most headlines a page may ask for in one answer (the Africa desk merges every African edition's list). */
export const ANSWER_MAX = 80

/**
 * What the public route answers, from a stored row. Exported for the check script. Every item
 * leaves through publicItem: the listed fields only, whatever is stored; the picture only when
 * `images` is on.
 */
export function answer(key: string | null, name: string | null, row: ListRow | null, blocked: string[], opts: { images?: boolean; limit?: number } = {}): HeadlinesAnswer {
  const fresh = row && row.fetched_at && row.age_s < KEEP_S ? row : null
  const images = opts.images ?? false
  return {
    configured: true,
    list: key,
    name,
    fetchedAt: fresh ? new Date(fresh.fetched_at!).toISOString() : null,
    stale: !!fresh && fresh.age_s > STALE_S,
    images,
    credit: CREDIT,
    // A living desk's list passes the guard again as it is served (guard.ts): whatever is stored, a refused headline never shows.
    // And no more than two headlines about one event (lists.ts, capEvents), before the list is cut to its length.
    items: fresh ? cleanItems(capEvents(cleanItems(guardItems(key ? listDesk(key) : null, fresh.items ?? []), blocked, LIST_MAX * 2)), blocked, opts.limit ?? 10).map((i) => publicItem(i, images, key ? listCountry(key) : null)) : [],
  }
}

/**
 * Several stored lists as one, newest first, without the same story twice (by link or a near
 * identical title). The age is the newest list's; stale when every list is. Exported for the check.
 */
export function merge(key: string, name: string, rows: ListRow[], blocked: string[], opts: { images?: boolean; limit?: number } = {}): HeadlinesAnswer {
  const fresh = rows.filter((r) => r.fetched_at && r.age_s < KEEP_S)
  const images = opts.images ?? false
  // On the Africa desk, an edition's headline only when its title names the country or the continent (lists.ts, onAfricaDesk).
  const all = fresh.flatMap((r) => (key === 'desk:africa' ? (r.items ?? []).filter((i) => onAfricaDesk(r.key, i)) : (r.items ?? [])).map((i) => publicItem(i, images, r.key ? listCountry(r.key) : null))).sort(byNewest)
  const newest = fresh.reduce<ListRow | null>((a, r) => (!a || r.age_s < a.age_s ? r : a), null)
  return {
    configured: true,
    list: key,
    name,
    fetchedAt: newest ? new Date(newest.fetched_at!).toISOString() : null,
    stale: !!newest && newest.age_s > STALE_S,
    images,
    credit: CREDIT,
    items: cleanItems(capEvents(cleanItems(all, blocked, all.length)), blocked, opts.limit ?? ANSWER_MAX),
  }
}

const off = (key: string | null): HeadlinesAnswer => ({ configured: headlinesOn(), list: key, name: null, fetchedAt: null, stale: false, images: imagesOn(), credit: CREDIT, items: [] })
const readRows = (keys: string[]) =>
  q<ListRow & { key: string }>('SELECT key, items, fetched_at, extract(epoch FROM now() - fetched_at)::int AS age_s FROM headline_lists WHERE key = ANY($1) AND fetched_at IS NOT NULL', [keys])

/**
 * The list for a page: a desk's own, or the reader's edition (INT when unknown). The Africa desk
 * is its own list merged with every African edition's (already fetched for the editions: no
 * extra request). `limit`: how many headlines (10 for a panel, more for a desk's feed).
 * `hurry: false` reads without marking the list as watched.
 */
export async function headlines(country: string | null | undefined, desk: string | null | undefined, limit = 10, opts: { hurry?: boolean } = {}): Promise<HeadlinesAnswer> {
  const key = listKeyFor(country, desk)
  if (!headlinesOn() || !key) return off(key)
  // A reader's page hurries its list; search engines' copies (seo.ts) only read what is stored.
  if (opts.hurry !== false) want(key)
  const n = Math.max(1, Math.min(ANSWER_MAX, limit))
  return cached('headlines', `${key}:${n}:${imagesOn() ? 1 : 0}`, 60, async () => {
    const def = listByKey(key)
    const blocked = await blockedTerms()
    if (key === 'desk:africa') {
      const rows = await readRows([key, ...AFRICAN_EDITIONS.map((c) => `ed:${c}`)])
      // The desk's own list leads the age shown: it is the one asked for.
      return merge(key, def?.name ?? 'africa', rows, blocked, { images: imagesOn(), limit: n })
    }
    const [row] = await readRows([key])
    return answer(key, def?.name ?? null, row ?? null, blocked, { images: imagesOn(), limit: n })
  })
}

/** How many of a desk's newest headlines are listed in brief (`recent`) beside the few sent whole. */
export const RECENT_MAX = 10
/** [id, publication time in seconds (0 when unknown), outlet]: enough for the site to count what is new to a reader. */
export type RecentBrief = [string, number, string | null]
/** A desk's newest headlines in brief, newest first. Exported for the check. */
export const recentBrief = (items: HeadlineItem[], max = RECENT_MAX): RecentBrief[] =>
  [...items].sort(byNewest).slice(0, max).map((i) => [i.id, i.publishedAt ? Math.floor(Date.parse(i.publishedAt) / 1000) || 0 : 0, i.source.name ?? null])

/**
 * Every desk's newest headlines, for the front page's desk grid and The Brief, and with them the
 * ids and times of the ten newest (`recent`), from which the masthead counts what is new to each
 * reader in their own browser: one answer for everyone, nothing kept per reader, and only what is
 * already stored. Reading only: it does not hurry any list.
 */
export async function deskTops(per = 3): Promise<{ configured: boolean; images: boolean; credit: typeof CREDIT; desks: Record<string, { fetchedAt: string | null; stale: boolean; items: HeadlineItem[]; recent: RecentBrief[] }> }> {
  if (!headlinesOn()) return { configured: false, images: imagesOn(), credit: CREDIT, desks: {} }
  const n = Math.max(1, Math.min(6, per))
  return cached('headlines', `desks:${n}:${imagesOn() ? 1 : 0}`, 60, async () => {
    const blocked = await blockedTerms()
    const rows = await readRows(DESKS.map((d) => `desk:${d}`))
    const desks: Record<string, { fetchedAt: string | null; stale: boolean; items: HeadlineItem[]; recent: RecentBrief[] }> = {}
    for (const d of DESKS) {
      const row = rows.find((r) => r.key === `desk:${d}`)
      const a = answer(`desk:${d}`, d, row ?? null, blocked, { images: imagesOn(), limit: Math.max(n * 3, RECENT_MAX) })
      const items = [...a.items].sort(byNewest).slice(0, n)
      if (items.length) desks[d] = { fetchedAt: a.fetchedAt, stale: a.stale, items, recent: recentBrief(a.items) }
    }
    return { configured: true, images: imagesOn(), credit: CREDIT, desks }
  })
}

/* ---------- One headline's own page ---------- */

export type ItemRow = { id: string; url: string; title: string; description: string | null; image: string | null; source_name: string | null; source_url: string | null; published_at: Date | null; lang: string | null; country: string | null; excerpt?: string | null; body?: string | null; lists: string[]; first_seen: Date; last_seen: Date }

export const rowItem = (r: ItemRow, images: boolean): HeadlineItem =>
  publicItem({ id: r.id, title: r.title, url: r.url, source: { name: r.source_name, url: r.source_url }, publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null, lang: r.lang, description: r.description, image: r.image, country: r.country }, images)

/**
 * One stored headline, unless a blocked word has been added since. Used by the route, by seo.ts and
 * by comments. Headlines are kept for good; should a discussed headline's row be gone all the same
 * (removed by hand), the discussion's own copy of the title, link and outlet stands in
 * (`archived`), so its page and discussion still open.
 */
export async function findItem(id: string): Promise<(HeadlineItem & { lists: string[]; firstSeen: string; lastSeen: string; archived?: boolean }) | null> {
  if (!isItemId(id)) return null
  const r =
    (await one<ItemRow>('SELECT id, url, title, description, image, source_name, source_url, published_at, lang, country, excerpt, body, lists, first_seen, last_seen FROM headline_items h WHERE h.id = $1', [id])) ??
    (await one<ItemRow>(`SELECT id, url, title, NULL AS description, NULL AS image, source_name, source_url, published_at, lang, country, '{}'::text[] AS lists, created_at AS first_seen, created_at AS last_seen, true AS archived FROM headline_threads WHERE id = $1`, [id]))
  if (!r || !cleanItems([{ title: r.title, url: r.url, source: { name: r.source_name, url: r.source_url } }], await blockedTerms()).length) return null
  return { ...rowItem(r, imagesOn()), excerpt: r.excerpt ?? null, body: r.body && fullTextAllowed(r.url, fullTextSources()) ? r.body : null, lists: r.lists ?? [], firstSeen: new Date(r.first_seen).toISOString(), lastSeen: new Date(r.last_seen).toISOString(), ...((r as ItemRow & { archived?: boolean }).archived ? { archived: true } : {}) }
}

export type ItemAnswer = {
  configured: boolean
  images: boolean
  credit: typeof CREDIT
  /** `excerpt`: the opening of the outlet's article, cut short (lists.ts, excerptOf), or null. Only here, never in a list. */
  /**
   * `body`: the whole article, paragraphs separated by a blank line, only for an outlet listed in
   * HEADLINES_FULL_TEXT_SOURCES (checked again as it is served, so taking an outlet off the list
   * hides its text at once). Null for every other outlet: the page shows the excerpt.
   */
  item: HeadlineItem & { excerpt: string | null; body: string | null; firstSeen: string; lastSeen: string }
  /** The list it came from: a desk ('desk:africa') or an edition ('ed:RW'), with its name. */
  from: { list: string; desk: string | null; country: string | null; name: string }
  desks: string[]
  /** Newest first, from the desk it came from (or its edition). */
  related: HeadlineItem[]
  /** From its country's edition, when that is not where it came from. */
  country: HeadlineItem[]
  /** The same event reported by other outlets. */
  coverage: HeadlineItem[]
}

/** Everything about one headline we may show: what the outlet published about it, never its text. Null: no such headline (any more). */
export async function headlineItem(id: string): Promise<ItemAnswer | null> {
  if (!headlinesOn() || !isItemId(id)) return null
  // The list of full-text outlets is part of the key: a changed list never meets an answer cached under the old one.
  return cached('headlines', `item:${id}:${imagesOn() ? 1 : 0}:${fullTextSources().join(',')}`, 60, async () => {
    const item = await findItem(id)
    if (!item) return null
    const images = imagesOn()
    const blocked = await blockedTerms()
    // A living desk the guard no longer accepts this headline on is not its desk (guard.ts).
    const lists = item.lists.filter((k) => listByKey(k) && deskAccepts(listDesk(k), item))
    const primary = lists.find((k) => k.startsWith('desk:')) ?? lists[0] ?? 'ed:INT'
    const desk = listDesk(primary)
    const country = item.country ?? listCountry(primary)
    const desks = [...new Set(lists.map(listDesk).filter((d): d is string => !!d))]
    // An African edition's headline belongs on the Africa desk too.
    if (!desks.length && country && AFRICAN_EDITIONS.includes(country) && onAfricaDesk(`ed:${country}`, item)) desks.push('africa')
    const countryKey = country && editionList(country) ? `ed:${country}` : null
    const rows = await readRows([primary, ...(countryKey && countryKey !== primary ? [countryKey] : [])])
    const others = (key: string | null) => {
      const row = rows.find((r) => r.key === key)
      return row ? answer(key, null, row, blocked, { images, limit: 25 }).items.filter((i) => i.id !== id && !nearSame(i.title, item.title)).sort(byNewest) : []
    }
    const related = others(primary).slice(0, 9)
    const fromCountry = others(countryKey !== primary ? countryKey : null).filter((i) => !related.some((r) => r.id === i.id)).slice(0, 6)
    // The same event elsewhere: headlines seen within three days of this one that share its telling words.
    const near = await q<ItemRow>(
      `SELECT id, url, title, description, image, source_name, source_url, published_at, lang, country, lists, first_seen, last_seen FROM headline_items WHERE id <> $1
         AND coalesce(published_at, first_seen) BETWEEN coalesce($2::timestamptz, now()) - interval '3 days' AND coalesce($2::timestamptz, now()) + interval '3 days'
       ORDER BY coalesce(published_at, first_seen) DESC LIMIT 1500`,
      [id, item.publishedAt]
    )
    const coverage = cleanItems(near.filter((r) => sameEvent(r.title, item.title) && (r.source_name ?? '') !== (item.source.name ?? '')).map((r) => rowItem(r, images)), blocked, 6)
    const def = listByKey(primary)
    return {
      configured: true,
      images,
      credit: CREDIT,
      item: { ...publicItem(item, images), excerpt: item.excerpt ?? null, body: item.body ?? null, firstSeen: item.firstSeen, lastSeen: item.lastSeen },
      from: { list: primary, desk, country: listCountry(primary), name: desk ? (deskList(desk)?.name ?? desk) : (def?.name ?? 'Worldwide') },
      desks,
      related,
      country: fromCountry,
      coverage,
    }
  })
}

/** Who asks GNews on behalf of reader searches (its own line in the usage table). */
export const SEARCH_CALLER = 'gnews:search'

/** The GNews query for a reader's search terms: every word must appear. Terms are letters and digits only. */
export const gnewsSearchQuery = (terms: string[]) =>
  terms
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((t) => t.length > 1)
    .slice(0, 6)
    .map((t) => `"${t}"`)
    .join(' AND ')

/** Thrown inside the cached top-up when GNews was not asked, so that answer is not kept for six hours. */
const NOT_ASKED = new Error('not asked')

/** Paid top-ups one network address may cause in a day, so one caller cannot spend everyone's share. */
export const SEARCH_TOPUPS_PER_ADDRESS = 10

/**
 * Count one top-up against a network address (`origin`: details.reactionOrigin, a daily hash, never
 * the address) and say whether it is still within the day's allowance. Counted and read in one
 * statement, in the usage table under its own name (not "gnews:…", so it is not a GNews request).
 */
export async function topUpAllowed(origin: string): Promise<boolean> {
  const r = await one<{ requests: number }>('INSERT INTO leads_usage (provider, requests) VALUES ($1, 1) ON CONFLICT (provider, day) DO UPDATE SET requests = leads_usage.requests + 1 RETURNING requests', [`search-origin:${origin}`])
  return (r?.requests ?? 1) <= SEARCH_TOPUPS_PER_ADDRESS
}

/**
 * When our database has little for a search, ask GNews once and keep what it finds (as headlines
 * like any other: metadata and a short excerpt, never the article's text). The same question is asked at most
 * once every six hours, within its own daily budget and what is left of the account's quota.
 * Returns how many headlines were stored. Never throws. `origin` (the asker's network address,
 * hashed) has a daily allowance of its own: past it, that address's searches ask nothing.
 */
export async function topUpSearch(terms: string[], origin?: string): Promise<number> {
  const query = gnewsSearchQuery(terms)
  if (!headlinesOn() || !query) return 0
  try {
    return await cached('gsearch', createHash('sha1').update(query).digest('hex'), 6 * HOUR, async () => {
      const paused = await one<{ paused: boolean }>('SELECT coalesce(paused_until > now(), false) AS paused FROM leads_state WHERE provider = $1', [CALLER])
      // Paused or out of budget: nothing asked, and nothing remembered, so the next search can ask once it is back.
      if (paused?.paused) throw NOT_ASKED
      const left = budgetLeft(config.headlines.searchBudget, (await usageToday(SEARCH_CALLER)).requests, config.leads.gnews.quota, await accountUsedToday('gnews'))
      if (left < 1) throw NOT_ASKED
      if (origin && !(await topUpAllowed(origin))) throw NOT_ASKED
      await countUsage(SEARCH_CALLER, 'requests')
      const got = await fetchGNews({ endpoint: 'search', q: query, sortby: 'publishedAt', max: config.leads.gnews.max }, config.leads.gnews.apiKey, {
        timeoutMs: 6000,
        parse: parseOptions(),
      })
      const items = toItems(got.articles, await blockedTerms(), null, fullTextSources())
      await storeItems('search', items, false)
      return items.length
    })
  } catch (e: any) {
    if (e === NOT_ASKED) return 0
    await countUsage(SEARCH_CALLER, 'errors').catch(() => {})
    log.warn('Search top-up failed:', e?.message ?? e)
    return 0
  }
}

/** Headlines kept in the last week whose title or description has every word searched for. Database only: never a GNews request. */
export async function searchHeadlines(text: string, limit = 12): Promise<{ configured: boolean; images: boolean; items: HeadlineItem[] }> {
  const words = text.toLowerCase().replace(/[%_\\]/g, ' ').split(/\s+/).filter((w) => w.length > 1).slice(0, 6)
  if (!headlinesOn() || !words.length) return { configured: headlinesOn(), images: imagesOn(), items: [] }
  return cached('headlines', `search:${words.join(' ')}:${imagesOn() ? 1 : 0}`, 60, async () => {
    const rows = await q<ItemRow>(
      `SELECT id, url, title, description, image, source_name, source_url, published_at, lang, country, lists, first_seen, last_seen FROM headline_items WHERE last_seen > now() - interval '7 days' AND (title || ' ' || coalesce(description, '')) ILIKE ALL($1)
       ORDER BY coalesce(published_at, first_seen) DESC LIMIT 60`,
      [words.map((w) => `%${w}%`)]
    )
    return { configured: true, images: imagesOn(), items: cleanItems(rows.map((r) => rowItem(r, imagesOn())), await blockedTerms(), Math.max(1, Math.min(30, limit))) }
  })
}


/* ---------- For the dashboard ---------- */

export async function headlinesStatus() {
  const usage = await usageToday(CALLER)
  const s = await one<{ last_fetch_at: Date | null; last_ok_at: Date | null; last_error: string | null; last_error_at: Date | null; paused_until: Date | null }>(
    'SELECT last_fetch_at, last_ok_at, last_error, last_error_at, paused_until FROM leads_state WHERE provider = $1',
    [CALLER]
  )
  const lists = await q<{ key: string; n: number; fails: number; wanted: boolean; fetched_at: Date | null; next_at: Date }>(
    "SELECT key, jsonb_array_length(items) AS n, fails, coalesce(wanted_at > now() - interval '2 hours', false) AS wanted, fetched_at, next_at FROM headline_lists ORDER BY key"
  )
  return {
    on: config.headlines.on,
    connected: !!config.leads.gnews.apiKey,
    running: headlinesOn(),
    budget: config.headlines.budget,
    quota: config.leads.gnews.quota,
    usedToday: usage.requests,
    errorsToday: usage.errors,
    accountUsedToday: await accountUsedToday('gnews'),
    budgetLeft: headlinesOn() ? await headlinesLeft() : 0,
    lastFetchAt: s?.last_fetch_at ?? null,
    lastOkAt: s?.last_ok_at ?? null,
    // An error older than the last good answer is history, not the current state.
    lastError: s?.last_error && (!s.last_ok_at || !s.last_error_at || new Date(s.last_error_at) >= new Date(s.last_ok_at)) ? s.last_error : null,
    lastErrorAt: s?.last_error_at ?? null,
    pausedUntil: s?.paused_until && new Date(s.paused_until) > new Date() ? s.paused_until : null,
    lists: { total: lists.length, ok: lists.filter((l) => l.n > 0).length, failing: lists.filter((l) => l.fails > 0).length, wanted: lists.filter((l) => l.wanted).length },
  }
}
