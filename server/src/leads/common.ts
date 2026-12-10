/**
 * What every news provider module shares: the errors the engine treats differently, and the
 * tidying of text and links that come from another outlet. No imports, no config, no database,
 * so a provider module (newsdata.ts, gnews.ts) can be reused outside the leads engine.
 */

/* ---------- Errors the engine treats differently ---------- */

/** "Slow down": pause the provider for a while. */
export class RateLimited extends Error {
  constructor(message: string, public retryAfterS?: number) {
    super(message)
  }
}
/** The day's credits are spent: pause until 00:00 UTC. */
export class DayLimit extends Error {}
/** The key was refused: nothing will work until someone fixes it. */
export class KeyRefused extends Error {}

/* ---------- Tidying ---------- */

export const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
/** Plain text: tags dropped, common entities read, whitespace collapsed. */
export const plain = (v: unknown) =>
  str(v)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
      const k = e.toLowerCase()
      if (entities[k]) return entities[k]
      const n = k.startsWith('#x') ? parseInt(k.slice(2), 16) : k.startsWith('#') ? parseInt(k.slice(1), 10) : NaN
      return Number.isFinite(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/\s+/g, ' ')
    .trim()

/** At most `max` characters, cut at a word where possible, with an ellipsis when cut. */
export function clip(text: string, max: number) {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/, '')}…`
}

/** A web link (http or https), normalised, or null. */
export const httpUrl = (v: unknown) => {
  const s = str(v).trim()
  if (!/^https?:\/\//i.test(s) || s.length > 1000) return null
  try {
    return new URL(s).toString()
  } catch {
    return null
  }
}
