/**
 * Near-duplicates in search results: the same event reported by several outlets (or the same
 * outlet twice) becomes one group. Two headlines join when they were published within 48 hours of
 * each other and share enough significant words: in the headline itself, or in the headline and
 * the first lines of the outlet's summary together. The searched words never count (every result
 * has them). Runs on everything loaded so far, so groups keep growing as more pages arrive.
 */

const STOP = new Set(
  'a an and are as at be by for from has have in into is it its of on or over says said the their this to under up was were will with after amid about new news more than over not but who what how why when de la le les des du et en un une el los las y del al por para con em do da dos das que il di per und der die das ist mit von zu im auf'.split(' ')
)
const WINDOW = 48 * 3600000

const stem = (w: string) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)
export function wordsOf(text: string, skip: Set<string>, cap = 40): Set<string> {
  const out = new Set<string>()
  for (const raw of text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || STOP.has(raw)) continue
    const w = stem(raw)
    if (skip.has(w)) continue
    out.add(w)
    if (out.size >= cap) break
  }
  return out
}

const shared = (a: Set<string>, b: Set<string>) => {
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n
}

type Clusterable = { id: string; title: string; description: string | null; publishedAt: string | null; source: { name: string | null } }
export type Group<T> = { lead: T; more: T[]; outlets: string[] }

export function groupResults<T extends Clusterable>(items: T[], query: string): Group<T>[] {
  const skip = new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1).map(stem))
  // Adjectives of the searched place ("kenyan" for "kenya") say nothing either.
  for (const w of [...skip]) for (const s of ['n', 'an', 'ian', 's']) skip.add(w + s)
  const meta = items.map((h) => {
    const t = wordsOf(h.title, skip)
    const d = wordsOf(`${h.title} ${(h.description ?? '').slice(0, 220)}`, skip)
    return { t, d, at: h.publishedAt ? new Date(h.publishedAt).getTime() : null }
  })
  const parent = items.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = meta[i], b = meta[j]
      if (a.at != null && b.at != null && Math.abs(a.at - b.at) > WINDOW) continue
      const st = shared(a.t, b.t)
      const small = Math.min(a.t.size, b.t.size)
      const titleClose = st >= 3 && st / Math.max(1, small) >= 0.5
      const sd = shared(a.d, b.d)
      const both = sd / Math.max(1, a.d.size + b.d.size - sd)
      if (titleClose || (sd >= 5 && both >= 0.3) || (a.t.size > 1 && st === small && st >= 2)) parent[find(j)] = find(i)
    }
  }
  const byRoot = new Map<number, T[]>()
  items.forEach((h, i) => {
    const r = find(i)
    const list = byRoot.get(r)
    if (list) list.push(h)
    else byRoot.set(r, [h])
  })
  // Groups keep the order of their best-ranked member; that member leads (one with a picture, if the lead has none).
  return [...byRoot.values()].map((list) => {
    const withPic = list.findIndex((h) => !!(h as { image?: string | null }).image)
    const lead = withPic > 0 && !(list[0] as { image?: string | null }).image ? list[withPic] : list[0]
    const more = list.filter((h) => h !== lead)
    const outlets = [...new Set(list.map((h) => h.source.name ?? '').filter(Boolean))]
    return { lead, more, outlets }
  })
}
