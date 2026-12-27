/**
 * Open Beauty Facts (https://world.openbeautyfacts.org): the open database of cosmetics, the
 * sister of Open Food Facts, and Wikipedia's summaries for the ingredients it names.
 *
 * Their terms, all kept here:
 *   - the database is under the Open Database License, its records under the Database Contents
 *     License: free to use, commercially too, with credit to Open Beauty Facts and a link to the
 *     site or the product's page (see OBF_CREDIT; every record we show carries its page);
 *   - product photographs are CC BY-SA and may show packaging that others hold rights in: we
 *     show none;
 *   - a User-Agent that names the app and a contact (STYLE_USER_AGENT);
 *   - at most 10 searches and 15 product reads a minute from one address, and never
 *     search-as-you-type: a look-up is sent only when a reader submits it, on a budget well under
 *     that (lookup.ts), and its answer is kept for hours.
 *
 * Wikipedia's text is CC BY-SA 4.0: shown as its own words, with its name and a link (WIKI_CREDIT).
 */
import type { BeautyProduct, BeautyProductDetail, ExampleProduct, Ingredient, StyleCredit } from '../../../src/live/styleApi'

export const OBF_CREDIT: StyleCredit = {
  name: 'Open Beauty Facts',
  url: 'https://world.openbeautyfacts.org',
  licence: 'Open Database License',
  licenceUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
}
export const WIKI_CREDIT: StyleCredit = {
  name: 'Wikipedia',
  url: 'https://en.wikipedia.org',
  licence: 'CC BY-SA 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
}
const SITE = 'https://world.openbeautyfacts.org'
const EXTRACT_MAX = 700

export class Slow extends Error {}

const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null)

async function ask(url: string, userAgent: string, timeoutMs = 15000): Promise<{ status: number; body: any }> {
  const res = await fetch(url, { headers: { 'User-Agent': userAgent, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
  if (res.status === 429 || res.status === 503) throw new Slow(`asked to slow down (${res.status})`)
  if (res.status === 404) return { status: 404, body: await res.json().catch(() => null) }
  if (!res.ok) throw new Error(`answered ${res.status}`)
  const text = await res.text()
  try {
    return { status: res.status, body: JSON.parse(text) }
  } catch {
    throw new Error('answered with a page, not data')
  }
}

/* ---------- Ingredients ---------- */

/** One row of the ingredients list: a label name Open Beauty Facts knows, how many products list it, and its Wikidata item. */
export type Candidate = { id: string; inci: string; products: number; url: string; wikidata: string | null }

/** Not substances a reader would look up, or groups rather than one ingredient. */
const SKIP = /^en:(water|aqua|fragrance|parfum|allergenic-fragrances|aroma|flavou?r|colorants|silicones|minerals|e\d+[a-z]?)$/

/**
 * The most-listed ingredients → candidates: English entries Open Beauty Facts recognises, with a
 * Wikidata item, one per item (water and aqua are the same thing). `anyKnown`: for the catalogue,
 * those without a Wikidata item too (they have their own record, and no Wikipedia summary).
 * Exported for the check.
 */
export function parseFacet(body: any, anyKnown = false): Candidate[] {
  const tags: any[] = Array.isArray(body?.tags) ? body.tags : []
  const seen = new Set<string>()
  const out: Candidate[] = []
  for (const t of tags) {
    const id = str(t?.id, 80)
    const inci = str(t?.name, 80)
    const products = Number(t?.products)
    const wikidata = (Array.isArray(t?.sameAs) ? t.sameAs : []).map((s: unknown) => String(s).match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q\d{1,12})$/)?.[1]).find(Boolean)
    if (!id || !inci || !/^en:[a-z0-9-]{2,70}$/.test(id) || SKIP.test(id) || t?.known !== 1 || (!wikidata && !anyKnown) || !(products > 0) || seen.has(wikidata ?? id)) continue
    seen.add(wikidata ?? id)
    out.push({ id, inci, products, wikidata: wikidata ?? null, url: `${SITE}/facets/ingredients/${encodeURIComponent(id.slice(3))}` })
  }
  return out
}

export const fetchCandidates = async (userAgent: string) => parseFacet((await ask(`${SITE}/facets/ingredients.json?page_size=200`, userAgent, 25000)).body)

/** The catalogue's list: every ingredient among the 400 most listed that Open Beauty Facts recognises. One request. */
export const fetchListed = async (userAgent: string) => parseFacet((await ask(`${SITE}/facets/ingredients.json?page_size=400`, userAgent, 30000)).body, true)

/** "en:hair-conditioning, en:humectant" → ["hair conditioning", "humectant"]. Exported for the check. */
export function parseFunctions(entry: any): string[] {
  const raw = str(entry?.inci_functions?.en, 400)
  if (!raw) return []
  return [...new Set(raw.split(',').map((f) => f.trim().replace(/^en:/, '').replace(/-/g, ' ')).filter((f) => /^[a-z][a-z ]{2,40}$/.test(f)))].slice(0, 6)
}

export type TaxonomyEntry = { functions: string[]; cas: string | null; allCas: string[]; names: string[] }

/** One taxonomy entry → its functions, CAS numbers and the names it goes by. Exported for the check. */
export function parseTaxonomyEntry(e: any): TaxonomyEntry {
  const allCas = [...new Set(String(e?.cas?.en ?? '').match(/\b\d{2,7}-\d{2}-\d\b/g) ?? [])]
  const names = [e?.name?.en, ...(Array.isArray(e?.synonyms?.en) ? e.synonyms.en : []), e?.['inn-name']?.en, e?.inci_description?.en].map((n) => str(n, 120)).filter((n): n is string => !!n)
  return { functions: parseFunctions(e), cas: allCas.length === 1 ? allCas[0] : null, allCas, names }
}

/** What else the taxonomy records of an ingredient, shown on its own page. Each field is the source's, verbatim. */
export type Register = {
  /** CosIng's chemical name or description. */
  description: string | null
  names: { label: string; value: string }[]
  einecs: string[]
  cosing: string | null
  restriction: string | null
  groups: string[]
}

/** One taxonomy entry → the rest of its record. Exported for the check. */
export function parseRegister(e: any): Register {
  const name = str(e?.name?.en, 120)
  const same = (a: string | null, b: string | null) => !!a && !!b && plain(a) === plain(b)
  const description = str(e?.inci_description?.en, 240)
  const names: Register['names'] = []
  const add = (label: string, value: string | null) => {
    if (value && !same(value, name) && !same(value, description) && !names.some((n) => same(n.value, value))) names.push({ label, value })
  }
  add('International non-proprietary name', str(e?.['inn-name']?.en, 120))
  add('European Pharmacopoeia name', str(e?.['ph-eur-name']?.en, 120))
  for (const s of Array.isArray(e?.synonyms?.en) ? e.synonyms.en.slice(0, 8) : []) add('Also listed as', str(s, 120))
  const cosing = str(e?.cosing?.en, 12)
  return {
    description: same(description, name) ? null : description,
    names: names.slice(0, 6),
    einecs: [...new Set(String(e?.einecs?.en ?? '').match(/\b\d{3}-\d{3}-\d\b/g) ?? [])].slice(0, 8),
    cosing: cosing && /^\d{1,7}$/.test(cosing) ? cosing : null,
    restriction: str(e?.inci_restriction?.en, 120),
    groups: (Array.isArray(e?.parents) ? e.parents : []).map((g: unknown) => String(g).match(/^en:([a-z][a-z0-9-]{2,60})$/)?.[1].replace(/-/g, ' ')).filter((g: string | undefined): g is string => !!g).slice(0, 4),
  }
}

export type TaxonomyFull = TaxonomyEntry & { register: Register }

/** The taxonomy's entries for these ids (a few dozen at a time: they travel in the address). */
export async function fetchTaxonomy(ids: string[], userAgent: string): Promise<Record<string, TaxonomyFull>> {
  const { body } = await ask(`${SITE}/api/v2/taxonomy?tagtype=ingredients&tags=${ids.map(encodeURIComponent).join(',')}`, userAgent, 25000)
  const out: Record<string, TaxonomyFull> = {}
  for (const id of ids) if (body?.[id]) out[id] = { ...parseTaxonomyEntry(body[id]), register: parseRegister(body[id]) }
  return out
}

export type WikiItem = { title: string; cas: string[] }

/** Wikidata's answer → each item's English Wikipedia article and the CAS numbers Wikidata gives it. Exported for the check. */
export function parseWikidata(body: any, items: string[]): Record<string, WikiItem> {
  const out: Record<string, WikiItem> = {}
  for (const id of items) {
    const e = body?.entities?.[id]
    const title = str(e?.sitelinks?.enwiki?.title, 200)
    if (!title) continue
    const cas = (Array.isArray(e?.claims?.P231) ? e.claims.P231 : []).map((c: any) => c?.mainsnak?.datavalue?.value).filter((v: unknown): v is string => typeof v === 'string')
    out[id] = { title, cas }
  }
  return out
}

export async function wikiItems(items: string[], userAgent: string): Promise<Record<string, WikiItem>> {
  const res = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${items.join('|')}&props=sitelinks|claims&sitefilter=enwiki&format=json`, {
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`Wikidata answered ${res.status}`)
  return parseWikidata(await res.json(), items)
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Whether Wikipedia's article is about the very substance on the label. Open Beauty Facts links
 * each ingredient to a Wikidata item, and a few of those links point at a near relative (another
 * isomer, a salt). So the article is quoted only when it can be checked: the two share a CAS
 * registry number, or, where either side gives none, the article is titled with one of the
 * ingredient's own names. Otherwise the ingredient is shown without it. Exported for the check.
 */
export function sameSubstance(entry: TaxonomyEntry | undefined, inci: string, wiki: WikiItem): boolean {
  if (entry?.allCas.length && wiki.cas.length) return entry.allCas.some((c) => wiki.cas.includes(c))
  return [inci, ...(entry?.names ?? [])].some((n) => plain(n) === plain(wiki.title))
}

/** Wikipedia's summary answer → what we show, or null. Exported for the check. */
export function parseSummary(s: any): Ingredient['wiki'] {
  if (s?.type !== 'standard' || typeof s.extract !== 'string' || s.extract.length < 60) return null
  const page = s.content_urls?.desktop?.page
  if (typeof page !== 'string' || !/^https:\/\/en\.wikipedia\.org\/wiki\/\S+$/.test(page)) return null
  // Whole sentences only, so Wikipedia's words are never cut mid-thought.
  let extract = s.extract.trim()
  if (extract.length > EXTRACT_MAX) {
    const cut = extract.slice(0, EXTRACT_MAX)
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'))
    extract = end > 120 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…'
  }
  return { title: String(s.title ?? '').slice(0, 200), description: str(s.description, 160), extract, url: page }
}

export async function wikiSummary(title: string, userAgent: string): Promise<Ingredient['wiki']> {
  const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, {
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Wikipedia answered ${res.status}`)
  return parseSummary(await res.json())
}

/* ---------- Products ---------- */

const FIELDS = 'code,product_name,product_name_en,brands,quantity,ingredients_text_en,ingredients_text,last_modified_t'
/** The same, and the rest of what a product's own page shows. No picture fields: we show none. */
const DETAIL_FIELDS = `${FIELDS},ingredients,generic_name_en,generic_name,categories_tags,labels_tags,countries_tags,periods_after_opening,packaging,created_t`

/** A label's ingredient text → its ingredients in order. Brackets keep their commas. Exported for the check. */
export function splitIngredients(text: string | null): string[] {
  if (!text) return []
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of text.replace(/_/g, '')) {
    if (ch === '(' || ch === '[') depth++
    if ((ch === ')' || ch === ']') && depth) depth--
    if ((ch === ',' || ch === ';' || ch === '•') && !depth) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim().replace(/\s+/g, ' ').replace(/\.$/, '')).filter((s) => s.length > 1 && s.length <= 120).slice(0, 80)
}

/** One product record → what we show, or null when it has no name. Exported for the check. */
export function parseProduct(p: any): BeautyProduct | null {
  const code = str(p?.code, 20)
  const name = str(p?.product_name_en, 140) ?? str(p?.product_name, 140)
  if (!code || !/^\d{6,14}$/.test(code) || !name) return null
  const t = Number(p?.last_modified_t)
  return {
    code,
    name,
    brand: str(p?.brands, 100),
    quantity: str(p?.quantity, 40),
    ingredients: splitIngredients(str(p?.ingredients_text_en, 4000) ?? str(p?.ingredients_text, 4000)),
    updatedAt: Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null,
    url: `${SITE}/product/${code}`,
  }
}

/** Housekeeping tags, not kinds of product. */
const META_TAG = /^(non-food-products|open-beauty-facts|incorrect-product-type|unknown|undefined|null)$/i
/** ["en:hair-care", "fr:Laits de toilette"] → ["Hair care", "Laits de toilette"]: the record's own tags, readable. Exported for the check. */
export function readTags(tags: unknown, max = 8): string[] {
  const out: string[] = []
  for (const raw of Array.isArray(tags) ? tags : []) {
    const m = String(raw).match(/^([a-z]{2}):(.{2,60})$/)
    if (!m || META_TAG.test(m[2].replace(/ /g, '-'))) continue
    const text = (m[1] === 'en' ? m[2].replace(/-/g, ' ') : m[2]).replace(/\s+/g, ' ').trim()
    const shown = text[0].toUpperCase() + text.slice(1)
    if (!/^[\p{L}\p{N}][\p{L}\p{N} '&.,()/+-]*$/u.test(shown) || out.some((o) => o.toLowerCase() === shown.toLowerCase())) continue
    out.push(shown)
  }
  return out.slice(0, max)
}

/**
 * One product record → its whole page, or null when it has no name. The label is Open Beauty
 * Facts' own reading of the typed list where it has one (each entry with the ingredient it
 * recognised), else the typed list split at its commas. Its guessed percentages are left out:
 * they are estimates, not the label. Exported for the check.
 */
export function parseProductDetail(p: any): BeautyProductDetail | null {
  const base = parseProduct(p)
  if (!base) return null
  const { ingredients, ...rest } = base
  const read: BeautyProductDetail['label'] = (Array.isArray(p?.ingredients) ? p.ingredients : [])
    .map((i: any) => ({ text: str(String(i?.text ?? '').replace(/_/g, ''), 120), id: i?.is_in_taxonomy === 1 && /^en:[a-z0-9-]{2,70}$/.test(String(i?.id)) ? String(i.id) : null, functions: [] }))
    .filter((i: { text: string | null }) => !!i.text && i.text.length > 1)
    .slice(0, 80)
  const created = Number(p?.created_t)
  const after = str(p?.periods_after_opening, 30)
  return {
    ...rest,
    genericName: str(p?.generic_name_en, 140) ?? str(p?.generic_name, 140),
    label: read.length ? read : ingredients.map((text) => ({ text, id: null, functions: [] })),
    categories: readTags(p?.categories_tags),
    labels: readTags(p?.labels_tags),
    countries: readTags(p?.countries_tags, 12),
    // "12 M" → "12 months", as packs print it; anything else is left out.
    afterOpening: after && /^\d{1,2}\s*m(onths?)?$/i.test(after) ? `${Number.parseInt(after, 10)} months` : null,
    packaging: (str(p?.packaging, 200) ?? '').split(',').map((x) => x.trim()).filter((x) => /^[\p{L}][\p{L}\p{N} '-]{1,40}$/u.test(x) && !/^[a-z]{2}:/.test(x)).slice(0, 5),
    createdAt: Number.isFinite(created) && created > 0 ? new Date(created * 1000).toISOString() : null,
  }
}

/** Products whose label has been typed in come first: they are what a reader is looking for. */
const withLabelFirst = (list: BeautyProduct[]) => [...list.filter((p) => p.ingredients.length), ...list.filter((p) => !p.ingredients.length)]

/** A look-up's answer: the products to list, and each one's whole record, so opening one asks the source nothing more. */
export type Found = { total: number; products: BeautyProduct[]; details: BeautyProductDetail[] }

function found(records: any[], count: number, max: number): Found {
  const products = withLabelFirst(records.map(parseProduct).filter((x: BeautyProduct | null): x is BeautyProduct => !!x)).slice(0, max)
  const details = products.map((p) => parseProductDetail(records.find((r) => str(r?.code, 20) === p.code))).filter((d): d is BeautyProductDetail => !!d)
  return { total: Math.max(count || 0, products.length), products, details }
}

export async function searchProducts(query: string, userAgent: string): Promise<Found> {
  const p = new URLSearchParams({ search_terms: query, search_simple: '1', action: 'process', json: '1', page_size: '12', fields: DETAIL_FIELDS })
  const { body } = await ask(`${SITE}/cgi/search.pl?${p}`, userAgent, 20000)
  if (!Array.isArray(body?.products)) throw new Error('not a search answer')
  return found(body.products, Number(body.count), 6)
}

/** One product by its barcode. */
export async function productByCode(code: string, userAgent: string): Promise<Found> {
  const { status, body } = await ask(`${SITE}/api/v2/product/${code}?fields=${DETAIL_FIELDS}`, userAgent)
  return found(status === 404 || !body?.product ? [] : [body.product], 1, 1)
}

/** Listed products → the ones that can be named. Exported for the check. */
export function parseExamples(body: any, max = 6): ExampleProduct[] {
  const out: ExampleProduct[] = []
  for (const r of Array.isArray(body?.products) ? body.products : []) {
    const p = parseProduct(r)
    // A name that is a stock code ("68YN5T 400ml") tells a reader nothing: letters, and more than one word or a brand.
    if (!p || !/\p{L}{3}/u.test(p.name) || /^(?=[A-Z0-9]*\d)[A-Z0-9]{5,}\b/.test(p.name) || out.some((o) => o.code === p.code || (o.name === p.name && o.brand === p.brand))) continue
    out.push({ code: p.code, name: p.name, brand: p.brand, quantity: p.quantity })
    if (out.length >= max) break
  }
  return out
}

/** The most-scanned products whose label lists an ingredient. One search request. */
export async function productsWith(id: string, userAgent: string): Promise<ExampleProduct[]> {
  const p = new URLSearchParams({ ingredients_tags: id, fields: 'code,product_name,product_name_en,brands,quantity', page_size: '16', sort_by: 'unique_scans_n' })
  const { body } = await ask(`${SITE}/api/v2/search?${p}`, userAgent, 25000)
  if (!Array.isArray(body?.products)) throw new Error('not a search answer')
  return parseExamples(body)
}
