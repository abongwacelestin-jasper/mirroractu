/**
 * The engine behind the Lifestyle, Fashion and Beauty desks' open-data sections.
 *
 *   Shelves    'archive:<desk>': about ten objects from The Met's Open Access collection (met.ts),
 *              drawn afresh every few hours (STYLE_ARCHIVE_HOURS) from a different part of the
 *              collection, never the ones just shown. 'ingredients': eight of the ingredients most
 *              listed on labels in Open Beauty Facts (obf.ts), a different eight each day, each
 *              with its functions and Wikipedia's own summary.
 *   Catalogue  'catalogue': every ingredient among the 400 most listed that Open Beauty Facts
 *              recognises (about 250), kept in style_ingredients for the ingredient pages, the
 *              search and the browsing by function. Product counts are read again every day (one
 *              request). Records, Wikipedia's summaries and example products are filled in a few
 *              at a time, every two hours until all are in, then renewed as they age.
 *   Objects    Every object a shelf shows is kept, with the museum's whole record, in
 *              style_objects, so its page still opens after the shelf is drawn again.
 *   Spacing    One request at a time: a second apart to The Met (they allow 80 a second), seven
 *              seconds apart to Open Beauty Facts, fifteen for its searches (they allow ten a
 *              minute, and readers' look-ups share that).
 *   Failure    A shelf that fails is tried again later and later (10 minutes, doubling, up to
 *              6 hours).
 *   Never out  A failed fetch never removes anything: the last good shelf is kept and served.
 *              Only a shelf with too few real records is refused.
 *
 * Only one API instance runs the engine at a time (a database lock decides which). Readers never
 * cause a request here: the site reads only what is in style_shelves. (A reader's product
 * look-up is the one exception, and has its own budget: lookup.ts.)
 */
import type { ArchiveItem, ArchiveObject, ArchiveObjectAnswer, ArchiveShelf, ExampleProduct, Ingredient, IngredientAnswer, IngredientBrief, IngredientIndex, IngredientRecord, IngredientShelf, StyleDesk } from '../../../src/live/styleApi'
import { STYLE_DESKS, ingredientSlug, isIngredientSlug } from '../../../src/live/styleApi'
import { one, q } from '../db'
import { LOCKS, tryLead } from '../leader'
import { log } from '../log'
import { MET_CREDIT, SHELVES, fetchObject, searchMet } from './met'
import { type Candidate, OBF_CREDIT, type Register, type TaxonomyEntry, WIKI_CREDIT, fetchCandidates, fetchListed, fetchTaxonomy, productsWith, sameSubstance, wikiItems, wikiSummary } from './obf'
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
const KEYS = [...STYLE_DESKS.map((d) => `archive:${d}`), 'ingredients', 'catalogue']
/** The catalogue, a run: records read (40 to a request), summaries read, example lists read. */
const TAXONOMY_CHUNK = 40
const TAXONOMY_CHUNKS = 4
const WIKI_A_RUN = 40
const EXAMPLES_A_RUN = 16
const OBF_SEARCH_GAP_MS = 15000
/** A record is read again after a month, a summary after a month, example products after two weeks. */
const RECORD_DAYS = 30
const EXAMPLES_DAYS = 14

type Row<T> = { data: T | null; fetched_at: Date | null; fails: number }

/** `n` different entries of `list`, in a random order. */
function sample<T>(list: T[], n: number): T[] {
  const pool = [...list]
  const out: T[] = []
  while (pool.length && out.length < n) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
  return out
}

/**
 * A new shelf for a desk: its searches in a random order, each from a random page of its results,
 * and from each the first object that is in the public domain with a picture, so no two plates
 * side by side are the same kind of thing.
 */
async function drawArchive(desk: StyleDesk, previous: ArchiveItem[]): Promise<ArchiveItem[]> {
  const objects: ArchiveObject[] = []
  const { departmentId, queries } = SHELVES[desk]
  const shown = new Set(previous.map((i) => i.id))
  // The collection holds pairs and sets under separate numbers: one of each is enough.
  const same = (i: ArchiveItem) => `${i.title}|${i.maker}|${i.date}`.toLowerCase()
  const kinds = new Set<string>()
  const items: ArchiveItem[] = []
  let failures = 0
  for (const query of sample(queries, queries.length)) {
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
        if (kept >= 1) break
        if (shown.has(id)) continue
        const object = await fetchObject(id, style.userAgent)
        await wait(MET_GAP_MS)
        if (!object || kinds.has(same(object))) continue
        const { detail: _detail, ...item } = object
        shown.add(id)
        kinds.add(same(item))
        objects.push(object)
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
  // Each with the museum's whole record, for its own page (kept after the shelf moves on).
  for (const o of objects) await q(`INSERT INTO style_objects (id, desk, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO UPDATE SET desk = EXCLUDED.desk, data = EXCLUDED.data, fetched_at = now()`, [o.id, desk, JSON.stringify(o)])
  return items
}

/**
 * Which eight of the candidates today. The 64 most-listed are taken in eight bands, from the most
 * listed down, and today's set is one from each band: a step along each band a day, so a set has
 * both the everyday and the less common, and none returns for eight days. Exported for the check.
 */
export function todaysCandidates(all: Candidate[], day: number, n = INGREDIENTS): Candidate[] {
  const pool = all.slice(0, n * n)
  if (pool.length < n * n) return pool.slice(0, n)
  return Array.from({ length: n }, (_, band) => pool[band * n + ((day + band) % n)])
}

async function drawIngredients(): Promise<Ingredient[]> {
  const candidates = await fetchCandidates(style.userAgent)
  const chosen = todaysCandidates(candidates, Math.floor(Date.now() / 86400000))
  if (chosen.length < INGREDIENTS_MIN) throw new Error(`Open Beauty Facts listed only ${chosen.length} usable ingredients`)
  await wait(OBF_GAP_MS)
  const taxonomy = await fetchTaxonomy(chosen.map((c) => c.id), style.userAgent)
  // Wikipedia is an extra: when it does not answer, the ingredient still has its own record.
  const articles = await wikiItems(chosen.map((c) => c.wikidata).filter((w): w is string => !!w), style.userAgent).catch(() => ({}) as Awaited<ReturnType<typeof wikiItems>>)
  const items: Ingredient[] = []
  for (const c of chosen) {
    // Quoted only when it is checkably the same substance (obf.ts, sameSubstance).
    const article = c.wikidata ? articles[c.wikidata] : undefined
    const title = article && sameSubstance(taxonomy[c.id], c.inci, article) ? article.title : null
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

/* ---------- The catalogue ---------- */

/** What style_ingredients.data holds: the ingredient's own record, as Open Beauty Facts gave it. */
type Stored = { id: string; inci: string; url: string; wikidata: string | null; functions: string[]; cas: string | null; allCas: string[]; names: string[]; register: Register }
type CatalogueRow = { id: string; data: Stored; products: number; counted_at: Date; wiki: Ingredient['wiki']; wiki_at: Date | null; examples: ExampleProduct[] | null; examples_at: Date | null }

/**
 * One run of the catalogue: count again (one request), then a few records, summaries and example
 * lists that are missing or have aged, today's ingredients first. What is read is saved as it is
 * read, so a failure part-way loses nothing. Returns how much is still to read.
 */
async function fillCatalogue(): Promise<{ listed: number; pending: number }> {
  const ua = style.userAgent
  const listed = await fetchListed(ua)
  if (listed.length < 24) throw new Error(`Open Beauty Facts listed only ${listed.length} usable ingredients`)
  const byId = new Map(listed.map((c) => [c.id, c]))
  // The counts, for every ingredient already held, in one statement.
  await q(`UPDATE style_ingredients i SET products = v.products, counted_at = now() FROM unnest($1::text[], $2::int[]) AS v(id, products) WHERE i.id = v.id`, [listed.map((c) => c.id), listed.map((c) => c.products)])
  const today = new Set(((await one<{ data: Ingredient[] | null }>(`SELECT data FROM style_shelves WHERE key = 'ingredients'`))?.data ?? []).map((i) => i.id))
  const first = <T extends { id: string }>(list: T[]) => [...list.filter((x) => today.has(x.id)), ...list.filter((x) => !today.has(x.id))]

  // Records: ingredients not held yet, then those read longest ago.
  const held = new Map((await q<{ id: string; old: boolean }>(`SELECT id, data_at < now() - make_interval(days => $1::int) AS old FROM style_ingredients`, [RECORD_DAYS])).map((r) => [r.id, r.old]))
  const toRead = first([...listed.filter((c) => !held.has(c.id)), ...listed.filter((c) => held.get(c.id))])
  for (const chunk of Array.from({ length: Math.min(TAXONOMY_CHUNKS, Math.ceil(toRead.length / TAXONOMY_CHUNK)) }, (_, i) => toRead.slice(i * TAXONOMY_CHUNK, (i + 1) * TAXONOMY_CHUNK))) {
    await wait(OBF_GAP_MS)
    const taxonomy = await fetchTaxonomy(chunk.map((c) => c.id), ua)
    for (const c of chunk) {
      const t = taxonomy[c.id]
      // Something must say what it is; an entry with no functions waits for the taxonomy to gain them.
      if (!t?.functions.length) continue
      const data: Stored = { id: c.id, inci: c.inci, url: c.url, wikidata: c.wikidata, functions: t.functions, cas: t.cas, allCas: t.allCas, names: t.names, register: t.register }
      await q(`INSERT INTO style_ingredients (id, data, products) VALUES ($1, $2::jsonb, $3) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, data_at = now(), products = EXCLUDED.products, counted_at = now()`, [c.id, JSON.stringify(data), c.products])
    }
  }

  const rows = first(await q<CatalogueRow>(`SELECT id, data, wiki_at, examples_at FROM style_ingredients WHERE counted_at > now() - interval '2 days' ORDER BY products DESC`))
  // Wikipedia's summaries: quoted only for the checkably same substance (obf.ts, sameSubstance).
  const wikiDue = rows.filter((r) => !r.wiki_at || Date.now() - new Date(r.wiki_at).getTime() > RECORD_DAYS * 86400000)
  const batch = wikiDue.slice(0, WIKI_A_RUN)
  const withItem = batch.filter((r) => r.data.wikidata)
  const articles = withItem.length ? await wikiItems(withItem.map((r) => r.data.wikidata!), ua) : {}
  for (const r of batch) {
    const article = r.data.wikidata ? articles[r.data.wikidata] : undefined
    const entry: TaxonomyEntry = { functions: r.data.functions, cas: r.data.cas, allCas: r.data.allCas, names: r.data.names }
    const title = article && sameSubstance(entry, r.data.inci, article) ? article.title : null
    // Wikipedia not answering leaves the ingredient for the next run; "no article" is an answer.
    const wiki = title ? await wikiSummary(title, ua).catch(() => undefined) : null
    if (title) await wait(WIKI_GAP_MS)
    if (wiki !== undefined) await q(`UPDATE style_ingredients SET wiki = $2::jsonb, wiki_at = now() WHERE id = $1`, [r.id, JSON.stringify(wiki)])
  }

  // Products that list it: one search each, well apart.
  const examplesDue = rows.filter((r) => !r.examples_at || Date.now() - new Date(r.examples_at).getTime() > EXAMPLES_DAYS * 86400000)
  for (const r of examplesDue.slice(0, EXAMPLES_A_RUN)) {
    await wait(OBF_SEARCH_GAP_MS)
    const examples = await productsWith(r.id, ua)
    await q(`UPDATE style_ingredients SET examples = $2::jsonb, examples_at = now() WHERE id = $1`, [r.id, JSON.stringify(examples)])
  }
  catalogueMemo = null
  const unread = listed.filter((c) => !held.has(c.id)).length - TAXONOMY_CHUNK * TAXONOMY_CHUNKS
  return { listed: byId.size, pending: Math.max(0, unread) + Math.max(0, wikiDue.length - WIKI_A_RUN) + Math.max(0, examplesDue.length - EXAMPLES_A_RUN) }
}

async function refresh(key: string) {
  const row = await one<Row<unknown[]>>('SELECT data, fetched_at, fails FROM style_shelves WHERE key = $1', [key])
  try {
    const desk = key.startsWith('archive:') ? (key.slice(8) as StyleDesk) : null
    const filled = key === 'catalogue' ? await fillCatalogue() : null
    const data = filled ? [filled] : desk ? await drawArchive(desk, (row?.data as ArchiveItem[] | null) ?? []) : await drawIngredients()
    // The catalogue: every two hours while there is more to read, then once a day.
    const hours = filled ? (filled.pending ? 2 : 24) : desk ? style.archiveHours : 24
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

/* ---------- The catalogue, as the site reads it ---------- */

let catalogueMemo: { at: number; rows: CatalogueRow[] } | null = null
/** Every ingredient held whose count is current, the most listed first. Read at most once a minute per instance. */
async function catalogue(): Promise<CatalogueRow[]> {
  if (catalogueMemo && Date.now() - catalogueMemo.at < 60000) return catalogueMemo.rows
  const rows = await q<CatalogueRow>(`SELECT id, data, products, counted_at, wiki, wiki_at, examples, examples_at FROM style_ingredients WHERE counted_at > now() - make_interval(secs => $1::int) ORDER BY products DESC, id`, [INGREDIENTS_MAX_AGE_MS / 1000])
  catalogueMemo = { at: Date.now(), rows }
  return rows
}
const brief = (r: CatalogueRow): IngredientBrief => ({ id: r.id, inci: r.data.inci, functions: r.data.functions, products: r.products })

/** Each function and how many ingredients have it, the commonest first. Pure; exported for the check. */
export function functionCounts(items: Pick<IngredientBrief, 'functions'>[]): { name: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const i of items) for (const f of i.functions) counts.set(f, (counts.get(f) ?? 0) + 1)
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/**
 * Other ingredients that share a function with this one: for each of its functions (the rarest
 * first: sharing "UV filter" says more than sharing "skin conditioning"), the most listed others.
 * Pure; exported for the check.
 */
export function relatedByFunction(id: string, functions: string[], all: IngredientBrief[], groups = 3, each = 5): IngredientRecord['related'] {
  const counts = new Map(functionCounts(all).map((f) => [f.name, f.count]))
  const used = new Set<string>([id])
  const out: IngredientRecord['related'] = []
  for (const f of [...functions].sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))) {
    if (out.length >= groups) break
    const items = all.filter((i) => !used.has(i.id) && i.functions.includes(f)).slice(0, each)
    if (!items.length) continue
    items.forEach((i) => used.add(i.id))
    out.push({ function: f, items })
  }
  return out
}

export async function ingredientIndex(): Promise<IngredientIndex> {
  const base = { credit: OBF_CREDIT }
  if (!style.on) return { ...base, configured: false, items: [], functions: [], fetchedAt: null }
  const rows = await catalogue()
  const items = rows.map(brief)
  const newest = rows.reduce<Date | null>((a, r) => (!a || new Date(r.counted_at) > a ? new Date(r.counted_at) : a), null)
  return { ...base, configured: true, items, functions: functionCounts(items), fetchedAt: iso(newest) }
}

/** The ingredients held, by id: what a product's label can link to. */
export async function heldIngredients(): Promise<Map<string, IngredientBrief>> {
  return new Map((await catalogue()).map((r) => [r.id, brief(r)]))
}

/** One ingredient's whole record, or null when it is not held. Today's shelf answers for an ingredient the catalogue has not read yet. */
export async function ingredientRecord(slug: string): Promise<IngredientAnswer | null> {
  if (!style.on || !isIngredientSlug(slug)) return null
  const rows = await catalogue()
  const all = rows.map(brief)
  const row = rows.find((r) => ingredientSlug(r.id) === slug)
  const credits = { configured: true, credit: OBF_CREDIT, wikiCredit: WIKI_CREDIT }
  if (row) {
    const d = row.data
    return {
      ...credits,
      item: {
        id: d.id, inci: d.inci, functions: d.functions, cas: d.cas, products: row.products, url: d.url, wiki: row.wiki ?? null,
        description: d.register.description, names: d.register.names, allCas: d.allCas, einecs: d.register.einecs, cosing: d.register.cosing, restriction: d.register.restriction, groups: d.register.groups,
        examples: row.examples_at ? (row.examples ?? []) : null,
        related: relatedByFunction(d.id, d.functions, all),
        countedAt: iso(row.counted_at),
      },
    }
  }
  const shelf = await ingredientShelf()
  const i = shelf.items.find((x) => ingredientSlug(x.id) === slug)
  if (!i) return null
  return { ...credits, item: { ...i, description: null, names: [], allCas: i.cas ? [i.cas] : [], einecs: [], cosing: null, restriction: null, groups: [], examples: null, related: relatedByFunction(i.id, i.functions, all), countedAt: shelf.fetchedAt } }
}

/** One museum object's record: as kept when a shelf showed it, else as it stands on a shelf now. Null when it was never shown. */
export async function archiveObject(id: number, desk: StyleDesk | null): Promise<ArchiveObjectAnswer | null> {
  if (!style.on || !Number.isInteger(id) || id < 1 || id > 2_000_000_000) return null
  const kept = await one<{ desk: string; data: ArchiveObject }>('SELECT desk, data FROM style_objects WHERE id = $1', [id])
  let item: ArchiveObject | null = kept?.data ?? null
  let home = (kept?.desk as StyleDesk | undefined) ?? null
  if (!item)
    for (const d of STYLE_DESKS) {
      const on = (await shelf<ArchiveItem>(`archive:${d}`))?.data?.find((x) => x.id === id)
      if (on) {
        item = { ...on, detail: null }
        home = d
        break
      }
    }
  if (!item || !home) return null
  // Shown under the desk it was opened from when that desk is a style desk; its own otherwise.
  const from = desk ?? home
  const others = ((await shelf<ArchiveItem>(`archive:${from}`))?.data ?? []).filter((x) => x.id !== id).slice(0, 8)
  return { configured: true, desk: from, item, others, credit: MET_CREDIT }
}
