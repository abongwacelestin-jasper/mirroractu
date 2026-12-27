/**
 * The engine behind the Lifestyle, Fashion and Beauty desks' open-data sections.
 *
 *   Shelves    'archive:<desk>': about ten objects from The Met's Open Access collection (met.ts),
 *              drawn afresh every few hours (STYLE_ARCHIVE_HOURS) from a different part of the
 *              collection, never the ones just shown. 'ingredients': eight of the ingredients most
 *              listed on labels in Open Beauty Facts (obf.ts), a different eight each day, each
 *              with its functions and Wikipedia's own summary.
 *   Spacing    One request at a time: a second apart to The Met (they allow 80 a second), seven
 *              seconds apart to Open Beauty Facts (three requests a day in all).
 *   Failure    A shelf that fails is tried again later and later (10 minutes, doubling, up to
 *              6 hours).
 *   Never out  A failed fetch never removes anything: the last good shelf is kept and served.
 *              Only a shelf with too few real records is refused.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Readers never
 * cause a request here: the site reads only what is in style_shelves. (A reader's product
 * look-up is the one exception, and has its own budget: lookup.ts.)
 */
import type { ArchiveItem, ArchiveShelf, Ingredient, IngredientShelf, StyleDesk } from '../../../src/live/styleApi'
import { STYLE_DESKS } from '../../../src/live/styleApi'
import { one, q } from '../db'
import { LOCKS, tryLead } from '../leader'
import { log } from '../log'
import { MET_CREDIT, SHELVES, fetchObject, searchMet } from './met'
import { type Candidate, OBF_CREDIT, WIKI_CREDIT, fetchCandidates, fetchTaxonomy, wikiSummary, wikiTitles } from './obf'
import { style } from './settings'

const TICK_MS = 60000
const HOUR = 3600
const MET_GAP_MS = 1000
const OBF_GAP_MS = 7000
const WIKI_GAP_MS = 400
/** A museum shelf: this many objects when the collection gives them, and never fewer than MIN. */
const ARCHIVE_SIZE = 10
const ARCHIVE_MIN = 4
const INGREDIENTS = 8
const INGREDIENTS_MIN = 3
/** Product counts older than this are not shown as current: the ingredient shelf is left out. */
const INGREDIENTS_MAX_AGE_MS = 14 * 86400000

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const KEYS = [...STYLE_DESKS.map((d) => `archive:${d}`), 'ingredients']

type Row<T> = { data: T | null; fetched_at: Date | null; fails: number }

/** `n` different entries of `list`, in a random order. */
function sample<T>(list: T[], n: number): T[] {
  const pool = [...list]
  const out: T[] = []
  while (pool.length && out.length < n) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
  return out
}

/**
 * A new shelf for a desk: several of its searches, each from a random page of its results, and
 * from each the first two objects that are in the public domain with a picture.
 */
async function drawArchive(desk: StyleDesk, previous: ArchiveItem[]): Promise<ArchiveItem[]> {
  const { departmentId, queries } = SHELVES[desk]
  const shown = new Set(previous.map((i) => i.id))
  const items: ArchiveItem[] = []
  let failures = 0
  for (const query of sample(queries, 8)) {
    if (items.length >= ARCHIVE_SIZE) break
    try {
      let found = await searchMet(query, departmentId, Math.floor(Math.random() * 120), 8, style.userAgent)
      await wait(MET_GAP_MS)
      if (!found.ids.length && found.total > 0) {
        // The random page was past the end of a short list: take from its start.
        found = await searchMet(query, departmentId, Math.floor(Math.random() * Math.max(1, found.total - 8)), 8, style.userAgent)
        await wait(MET_GAP_MS)
      }
      let kept = 0
      for (const id of found.ids.slice(0, 6)) {
        if (kept >= 2 || items.length >= ARCHIVE_SIZE) break
        if (shown.has(id)) continue
        const item = await fetchObject(id, style.userAgent)
        await wait(MET_GAP_MS)
        if (!item) continue
        shown.add(id)
        items.push(item)
        kept++
      }
    } catch (e: any) {
      // One search failing is not the shelf failing; three in a row is the source failing.
      if (++failures >= 3) throw e
      await wait(MET_GAP_MS * 3)
    }
  }
  if (items.length < ARCHIVE_MIN) throw new Error(`The Met gave only ${items.length} usable objects`)
  return items
}

/** Which eight of the candidates today: the list is walked eight at a time, a step a day. Exported for the check. */
export function todaysCandidates(all: Candidate[], day: number, n = INGREDIENTS): Candidate[] {
  const pool = all.slice(0, 96)
  if (pool.length <= n) return pool
  const start = (day * n) % pool.length
  return Array.from({ length: n }, (_, i) => pool[(start + i) % pool.length])
}

async function drawIngredients(): Promise<Ingredient[]> {
  const candidates = await fetchCandidates(style.userAgent)
  const chosen = todaysCandidates(candidates, Math.floor(Date.now() / 86400000))
  if (chosen.length < INGREDIENTS_MIN) throw new Error(`Open Beauty Facts listed only ${chosen.length} usable ingredients`)
  await wait(OBF_GAP_MS)
  const taxonomy = await fetchTaxonomy(chosen.map((c) => c.id), style.userAgent)
  // Wikipedia is an extra: when it does not answer, the ingredient still has its own record.
  const titles = await wikiTitles(chosen.map((c) => c.wikidata), style.userAgent).catch(() => ({}) as Record<string, string>)
  const items: Ingredient[] = []
  for (const c of chosen) {
    const title = titles[c.wikidata]
    const wiki = title ? await wikiSummary(title, style.userAgent).catch(() => null) : null
    if (title) await wait(WIKI_GAP_MS)
    const functions = taxonomy[c.id]?.functions ?? []
    // Something must say what it is: its functions, or Wikipedia.
    if (!functions.length && !wiki) continue
    items.push({ id: c.id, inci: c.inci, functions, cas: taxonomy[c.id]?.cas ?? null, products: c.products, url: c.url, wiki })
  }
  if (items.length < INGREDIENTS_MIN) throw new Error(`only ${items.length} ingredients had a record worth showing`)
  return items
}

async function refresh(key: string) {
  const row = await one<Row<unknown[]>>('SELECT data, fetched_at, fails FROM style_shelves WHERE key = $1', [key])
  try {
    const desk = key.startsWith('archive:') ? (key.slice(8) as StyleDesk) : null
    const data = desk ? await drawArchive(desk, (row?.data as ArchiveItem[] | null) ?? []) : await drawIngredients()
    const hours = desk ? style.archiveHours : 24
    await q(`UPDATE style_shelves SET data = $2::jsonb, fetched_at = now(), fails = 0, last_error = NULL, next_at = now() + make_interval(secs => $3::int) WHERE key = $1`, [key, JSON.stringify(data), hours * HOUR + Math.round(Math.random() * 300)])
    memo.delete(key)
  } catch (e: any) {
    const message = String(e?.cause?.message ? `${e.message}: ${e.cause.message}` : (e?.message ?? e)).slice(0, 300)
    const fails = (row?.fails ?? 0) + 1
    await q(`UPDATE style_shelves SET fails = $2, last_error = $3, next_at = now() + make_interval(secs => $4::int) WHERE key = $1`, [key, fails, message, Math.min(6 * HOUR, 600 * 2 ** Math.min(fails - 1, 6))])
    log.warn(`Style: ${key} failed ${fails} times in a row: ${message}`)
  }
}

async function tick() {
  if (!(await tryLead(LOCKS.style, 'Style'))) return
  const due = await q<{ key: string }>('SELECT key FROM style_shelves WHERE next_at <= now() AND key = ANY($1) ORDER BY next_at LIMIT 2', [KEYS])
  for (const { key } of due) await refresh(key)
}

/** One pass of the loop, for checks. The running engine calls it every minute. */
export const styleTick = () => tick()

export async function startStyle() {
  if (!style.on) return log.info('Style: off (STYLE=off)')
  for (const [i, key] of KEYS.entries()) await q(`INSERT INTO style_shelves (key, next_at) VALUES ($1, now() + make_interval(secs => $2::int)) ON CONFLICT (key) DO NOTHING`, [key, i * 5])
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    tick()
      .catch((e) => log.warn('Style: tick failed', e?.message ?? e))
      .finally(() => {
        busy = false
      })
  }
  setInterval(run, TICK_MS).unref()
  setTimeout(run, 9000).unref()
  log.info(`Style: engine started (The Met Open Access, Open Beauty Facts; as "${style.userAgent}")`)
}

/* ---------- What the site reads ---------- */

/** Each shelf is read from the database at most once a minute per instance. */
const memo = new Map<string, { at: number; row: Row<unknown[]> | undefined }>()
async function shelf<T>(key: string): Promise<Row<T[]> | undefined> {
  const known = memo.get(key)
  if (known && Date.now() - known.at < 60000) return known.row as Row<T[]> | undefined
  const row = await one<Row<unknown[]>>('SELECT data, fetched_at, fails FROM style_shelves WHERE key = $1', [key])
  memo.set(key, { at: Date.now(), row })
  return row as Row<T[]> | undefined
}
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null)

export async function archiveFor(desk: StyleDesk): Promise<ArchiveShelf> {
  if (!style.on) return { desk, configured: false, items: [], fetchedAt: null, credit: MET_CREDIT }
  const row = await shelf<ArchiveItem>(`archive:${desk}`)
  return { desk, configured: true, items: row?.data ?? [], fetchedAt: iso(row?.fetched_at), credit: MET_CREDIT }
}

export async function ingredientShelf(): Promise<IngredientShelf> {
  const base = { credit: OBF_CREDIT, wikiCredit: WIKI_CREDIT }
  if (!style.on) return { ...base, configured: false, items: [], fetchedAt: null }
  const row = await shelf<Ingredient>('ingredients')
  const fresh = !!row?.fetched_at && Date.now() - new Date(row.fetched_at).getTime() < INGREDIENTS_MAX_AGE_MS
  return { ...base, configured: true, items: fresh ? (row?.data ?? []) : [], fetchedAt: iso(row?.fetched_at) }
}
