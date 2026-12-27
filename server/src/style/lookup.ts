/**
 * A reader's product look-up in Open Beauty Facts: the one request here a reader can cause.
 *
 *   Budget   At most STYLE_LOOKUP_PER_MINUTE requests a minute leave this API instance (4 by
 *            default; Open Beauty Facts allows 10 searches a minute per address). Past that the
 *            answer is `busy` and nothing is sent.
 *   Kept     An answer is kept six hours (in the shared cache), so the same question is asked
 *            of the source once however many readers ask it. Failures are not kept.
 *   Shared   Readers asking the same thing at the same moment share one request.
 *
 * A barcode (8 to 14 digits) is read as one product; anything else is a search by name.
 */
import type { ProductLookup } from '../../../src/live/styleApi'
import { cached } from '../cache'
import { log } from '../log'
import { OBF_CREDIT, productByCode, searchProducts } from './obf'
import { style } from './settings'

const KEEP_S = 6 * 3600
const sent: number[] = []
const inFlight = new Map<string, Promise<{ total: number; products: ProductLookup['products'] }>>()
const BUSY = new Error('busy')

/** What a reader typed → the question we ask, or null when it is not one. Exported for the check. */
export function normaliseQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.normalize('NFKC').replace(/[^\p{L}\p{N}\s'&.+-]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60)
  return text.replace(/[^\p{L}\p{N}]/gu, '').length >= 3 ? text : null
}

/** True when a request may be sent now; it is then counted. Exported for the check. */
export function spend(now = Date.now(), perMinute = style.lookupPerMinute): boolean {
  while (sent.length && now - sent[0] >= 60000) sent.shift()
  if (sent.length >= perMinute) return false
  sent.push(now)
  return true
}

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
      const request = (code ? productByCode(code, style.userAgent) : searchProducts(query, style.userAgent)).finally(() => inFlight.delete(key))
      inFlight.set(key, request)
      return request
    })
    return { ...base, status: 'ok', ...answer }
  } catch (e: any) {
    if (e === BUSY) return { ...base, status: 'busy' }
    log.warn(`Style: product look-up failed: ${String(e?.message ?? e).slice(0, 200)}`)
    return { ...base, status: 'error' }
  }
}
