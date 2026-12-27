/**
 * A reader's product look-up in Open Beauty Facts: the one request here a reader can cause.
 *
 *   Budget   At most STYLE_LOOKUP_PER_MINUTE requests a minute leave this API instance (4 by
 *            default; Open Beauty Facts allows 10 searches a minute per address). Past that the
 *            answer is `busy` and nothing is sent.
 *   Kept     An answer is kept six hours (in the shared cache), so the same question is asked
 *            of the source once however many readers ask it. Failures are not kept.
 *   Shared   Readers asking the same thing at the same moment share one request.
 *   A day    At most STYLE_DAILY_LOOKUPS requests a day in all, counted in the database
 *            (leads_usage), so a restart or a deploy does not start the count again.
 *
 * A product's own page (productPage) is the other: a look-up's answer carries each product's whole
 * record, so opening one from the results asks the source nothing; a page opened cold (a shared
 * link) is one product read, on its own budget (STYLE_PRODUCT_PER_MINUTE; they allow 15 a
 * minute), kept six hours, "no such product" included.
 *
 * A barcode (8 to 14 digits) is read as one product; anything else is a search by name.
 */
import type { BeautyProductDetail, ProductAnswer, ProductLookup } from '../../../src/live/styleApi'
import { cached } from '../cache'
import { log } from '../log'
import { spend as spendToday } from '../upstream'
import { heldIngredients } from './engine'
import { type Found, OBF_CREDIT, productByCode, searchProducts } from './obf'
import { style } from './settings'

const KEEP_S = 6 * 3600
const sent: number[] = []
const reads: number[] = []
const inFlight = new Map<string, Promise<Found>>()
const BUSY = new Error('busy')

/** What a reader typed → the question we ask, or null when it is not one. Exported for the check. */
export function normaliseQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.normalize('NFKC').replace(/[^\p{L}\p{N}\s'&.+-]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60)
  return text.replace(/[^\p{L}\p{N}]/gu, '').length >= 3 ? text : null
}

/** True when a request may be sent now; it is then counted. Exported for the check. */
export function spend(now = Date.now(), perMinute = style.lookupPerMinute, log_ = sent): boolean {
  while (log_.length && now - log_[0] >= 60000) log_.shift()
  if (log_.length >= perMinute) return false
  log_.push(now)
  return true
}
/** The day's allowance, counted in the database. With the database away the minute's budget still holds. */
const dayHasRoom = () => spendToday('obf:lookup', style.dailyLookups).catch(() => true)

export async function lookUp(raw: unknown): Promise<ProductLookup | null> {
  const query = normaliseQuery(raw)
  if (!query) return null
  const base = { configured: style.on, query, total: 0, products: [], credit: OBF_CREDIT }
  if (!style.on) return { ...base, status: 'ok' }
  const digits = query.replace(/[\s-]/g, '')
  const code = /^\d{8,14}$/.test(digits) ? digits : null
  try {
    const answer = await cached('style-lookup', code ?? query, KEEP_S, () => {
      const key = code ?? query
      const pending = inFlight.get(key)
      if (pending) return pending
      if (!spend()) throw BUSY
      const request = dayHasRoom()
        .then((room) => {
          if (!room) throw BUSY
          return code ? productByCode(code, style.userAgent) : searchProducts(query, style.userAgent)
        })
        .finally(() => inFlight.delete(key))
      inFlight.set(key, request)
      return request
    })
    for (const d of answer.details ?? []) remember(d)
    return { ...base, status: 'ok', total: answer.total, products: answer.products }
  } catch (e: any) {
    if (e === BUSY) return { ...base, status: 'busy' }
    log.warn(`Style: product look-up failed: ${String(e?.message ?? e).slice(0, 200)}`)
    return { ...base, status: 'error' }
  }
}

/* ---------- One product's page ---------- */

/** Records a look-up just returned, by barcode: opening one of its results costs the source nothing. */
const fresh = new Map<string, { at: number; product: BeautyProductDetail }>()
function remember(product: BeautyProductDetail) {
  if (fresh.size > 600) for (const [k, v] of fresh) if (Date.now() - v.at > KEEP_S * 1000 || fresh.size > 500) fresh.delete(k)
  fresh.set(product.code, { at: Date.now(), product })
}

/** Each entry of the label that is an ingredient the site holds a record of keeps its id, and gains what it does. Pure, given what is held. Exported for the check. */
export function withHeld(product: BeautyProductDetail, held: Map<string, { functions: string[] }>): BeautyProductDetail {
  return { ...product, label: product.label.map((l) => (l.id && held.has(l.id) ? { ...l, functions: held.get(l.id)!.functions.slice(0, 2) } : { ...l, id: null, functions: [] })) }
}

export async function productPage(raw: unknown): Promise<ProductAnswer | null> {
  const code = typeof raw === 'string' && /^\d{6,14}$/.test(raw) ? raw : null
  if (!code) return null
  const base = { configured: style.on, product: null, credit: OBF_CREDIT }
  if (!style.on) return { ...base, status: 'none' }
  try {
    const known = fresh.get(code)
    const product =
      known && Date.now() - known.at < KEEP_S * 1000
        ? known.product
        : (
            await cached<{ product: BeautyProductDetail | null }>('style-product', code, KEEP_S, async () => {
              if (!spend(Date.now(), style.productPerMinute, reads) || !(await dayHasRoom())) throw BUSY
              return { product: (await productByCode(code, style.userAgent)).details[0] ?? null }
            })
          ).product
    if (!product) return { ...base, status: 'none' }
    return { ...base, status: 'ok', product: withHeld(product, await heldIngredients().catch(() => new Map())) }
  } catch (e: any) {
    if (e === BUSY) return { ...base, status: 'busy' }
    log.warn(`Style: product ${code} could not be read: ${String(e?.message ?? e).slice(0, 200)}`)
    return { ...base, status: 'error' }
  }
}
