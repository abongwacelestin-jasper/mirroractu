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
import type { BeautyProduct, Ingredient, StyleCredit } from '../../../src/live/styleApi'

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
export type Candidate = { id: string; inci: string; products: number; url: string; wikidata: string }

/** Not substances a reader would look up, or groups rather than one ingredient. */
const SKIP = /^en:(water|aqua|fragrance|parfum|allergenic-fragrances|colorants|silicones|minerals|e\d+[a-z]?)$/

/**
 * The most-listed ingredients → candidates: English entries Open Beauty Facts recognises, with a
 * Wikidata item, one per item (water and aqua are the same thing). Exported for the check.
 */
export function parseFacet(body: any): Candidate[] {
  const tags: any[] = Array.isArray(body?.tags) ? body.tags : []
  const seen = new Set<string>()
  const out: Candidate[] = []
  for (const t of tags) {
    const id = str(t?.id, 80)
    const inci = str(t?.name, 80)
    const products = Number(t?.products)
    const wikidata = (Array.isArray(t?.sameAs) ? t.sameAs : []).map((s: unknown) => String(s).match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q\d{1,12})$/)?.[1]).find(Boolean)
    if (!id || !inci || !/^en:[a-z0-9-]{2,70}$/.test(id) || SKIP.test(id) || t?.known !== 1 || !wikidata || !(products > 0) || seen.has(wikidata)) continue
    seen.add(wikidata)
    out.push({ id, inci, products, wikidata, url: `${SITE}/facets/ingredients/${encodeURIComponent(id.slice(3))}` })
  }
  return out
}

export const fetchCandidates = async (userAgent: string) => parseFacet((await ask(`${SITE}/facets/ingredients.json?page_size=200`, userAgent, 25000)).body)

/** "en:hair-conditioning, en:humectant" → ["hair conditioning", "humectant"]. Exported for the check. */
export function parseFunctions(entry: any): string[] {
  const raw = str(entry?.inci_functions?.en, 400)
  if (!raw) return []
  return [...new Set(raw.split(',').map((f) => f.trim().replace(/^en:/, '').replace(/-/g, ' ')).filter((f) => /^[a-z][a-z ]{2,40}$/.test(f)))].slice(0, 6)
}

/** The taxonomy's entries for these ids: each one's functions and CAS number. */
export async function fetchTaxonomy(ids: string[], userAgent: string): Promise<Record<string, { functions: string[]; cas: string | null }>> {
  const { body } = await ask(`${SITE}/api/v2/taxonomy?tagtype=ingredients&tags=${ids.map(encodeURIComponent).join(',')}`, userAgent)
  const out: Record<string, { functions: string[]; cas: string | null }> = {}
  for (const id of ids) {
    const e = body?.[id]
    if (!e) continue
    const cas = str(e?.cas?.en, 40)
    out[id] = { functions: parseFunctions(e), cas: cas && /^\d{2,7}-\d{2}-\d$/.test(cas) ? cas : null }
  }
  return out
}

/** Wikidata items → their English Wikipedia article titles. */
export async function wikiTitles(items: string[], userAgent: string): Promise<Record<string, string>> {
  const res = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${items.join('|')}&props=sitelinks&sitefilter=enwiki&format=json`, {
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`Wikidata answered ${res.status}`)
  const body: any = await res.json()
  const out: Record<string, string> = {}
  for (const id of items) {
    const title = str(body?.entities?.[id]?.sitelinks?.enwiki?.title, 200)
    if (title) out[id] = title
  }
  return out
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

/** Products whose label has been typed in come first: they are what a reader is looking for. */
const withLabelFirst = (list: BeautyProduct[]) => [...list.filter((p) => p.ingredients.length), ...list.filter((p) => !p.ingredients.length)]

export async function searchProducts(query: string, userAgent: string): Promise<{ total: number; products: BeautyProduct[] }> {
  const p = new URLSearchParams({ search_terms: query, search_simple: '1', action: 'process', json: '1', page_size: '12', fields: FIELDS })
  const { body } = await ask(`${SITE}/cgi/search.pl?${p}`, userAgent, 20000)
  if (!Array.isArray(body?.products)) throw new Error('not a search answer')
  const products = withLabelFirst(body.products.map(parseProduct).filter((x: BeautyProduct | null): x is BeautyProduct => !!x)).slice(0, 6)
  return { total: Math.max(Number(body.count) || 0, products.length), products }
}

/** One product by its barcode. */
export async function productByCode(code: string, userAgent: string): Promise<{ total: number; products: BeautyProduct[] }> {
  const { status, body } = await ask(`${SITE}/api/v2/product/${code}?fields=${FIELDS}`, userAgent)
  const product = status === 404 ? null : parseProduct(body?.product)
  return { total: product ? 1 : 0, products: product ? [product] : [] }
}
