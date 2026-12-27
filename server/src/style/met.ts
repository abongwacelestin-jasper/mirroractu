/**
 * The Metropolitan Museum of Art's Collection API: https://metmuseum.github.io/
 *
 * Open Access: the museum has waived its rights to the data (CC0), and the pictures of works in
 * the public domain are CC0 as well ("unrestricted commercial and noncommercial use"). No key.
 * The museum asks for at most 80 requests a second; the engine makes one at a time, a second apart.
 *
 * What the documentation says, and what we saw, kept here:
 *   - search is /v1.1/search (the old /v1/search was retired on 1 October 2026): it returns
 *     { total, objectIDs } a page at a time (offset, limit up to 500; offset + limit at most
 *     10,000), and objectIDs is null past the end;
 *   - search has no public-domain filter, so each object is asked for and kept only when its own
 *     record says isPublicDomain and carries a picture;
 *   - the API sits behind a bot filter that sometimes answers with a web page instead of JSON:
 *     that is a failure like any other, and the last good shelf stays.
 */
import type { ArchiveItem, StyleCredit, StyleDesk } from '../../../src/live/styleApi'

export const MET_CREDIT: StyleCredit = {
  name: 'The Metropolitan Museum of Art',
  url: 'https://www.metmuseum.org/art/collection',
  licence: 'Open Access, CC0',
  licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
}
const API = 'https://collectionapi.metmuseum.org/public/collection'

/**
 * What each desk's shelf is drawn from. Every search is in objects' titles, with a picture.
 * Fashion: the Costume Institute only. Lifestyle: things made for the home and the table.
 * Beauty: what people kept scent, colour and ointment in, and groomed with.
 */
export const SHELVES: Record<StyleDesk, { departmentId?: number; queries: string[] }> = {
  fashion: {
    departmentId: 8,
    queries: ['dress', 'evening dress', 'wedding dress', 'ensemble', 'suit', 'coat', 'jacket', 'cape', 'robe', 'hat', 'bonnet', 'shoes', 'slippers', 'boots', 'gloves', 'fan', 'parasol', 'corset', 'shawl', 'waistcoat'],
  },
  lifestyle: {
    queries: ['teapot', 'coffeepot', 'tureen', 'cup and saucer', 'plate', 'vase', 'candlestick', 'armchair', 'side chair', 'table', 'cabinet', 'clock', 'quilt', 'carpet', 'pitcher', 'bowl', 'tray', 'wine glass'],
  },
  beauty: {
    queries: ['perfume bottle', 'scent bottle', 'cosmetic', 'kohl', 'comb', 'hand mirror', 'mirror', 'ointment jar', 'toilet set', 'hairpin', 'perfume vase', 'razor', 'patch box'],
  },
}

const str = (v: unknown, max = 240) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null)
/** The museum's own placeholders say nothing: "[no medium available]", a maker given as "Unknown". */
const said = (v: string | null) => (v && !/^\[.*\]$/.test(v) && !/^(unknown|unidentified|anonymous)( (artist|maker|designer))?$/i.test(v) ? v : null)

/** One object record → what we show, or null when it is not in the public domain, has no picture, or says too little. */
export function parseObject(o: any): ArchiveItem | null {
  if (!o || o.isPublicDomain !== true || !Number.isInteger(o.objectID)) return null
  const image = str(o.primaryImageSmall, 400)
  const url = str(o.objectURL, 300)
  if (!image || !/^https:\/\/images\.metmuseum\.org\/[\w\-./%()]+\.(jpe?g|png)$/i.test(image)) return null
  if (!url || !/^https:\/\/www\.metmuseum\.org\/art\/collection\/search\/\d+$/.test(url)) return null
  const name = str(o.objectName, 120)
  const title = str(o.title) ?? name
  if (!title) return null
  return {
    id: o.objectID,
    title,
    kind: name && name.toLowerCase() !== title.toLowerCase() ? name : null,
    maker: said(str(o.artistDisplayName, 160)),
    culture: said(str(o.culture, 120)),
    date: said(str(o.objectDate, 160)),
    medium: said(str(o.medium, 200)),
    department: str(o.department, 80),
    creditLine: str(o.creditLine, 240),
    image,
    url,
  }
}

/** A search answer → object ids ([] past the end). Throws when it is not a search answer. */
export function parseSearch(body: any): { total: number; ids: number[] } {
  if (!body || typeof body.total !== 'number' || !(body.objectIDs === null || Array.isArray(body.objectIDs))) throw new Error('The Met: not a search answer')
  return { total: body.total, ids: (body.objectIDs ?? []).filter((n: unknown) => Number.isInteger(n)) }
}

async function ask(url: string, userAgent: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': userAgent, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`The Met answered ${res.status}`)
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('The Met answered with a page, not data')
  }
}

export async function searchMet(query: string, departmentId: number | undefined, offset: number, limit: number, userAgent: string) {
  const p = new URLSearchParams({ q: query, title: 'true', hasImages: 'true', offset: String(offset), limit: String(limit) })
  if (departmentId) p.set('departmentId', String(departmentId))
  return parseSearch(await ask(`${API}/v1.1/search?${p}`, userAgent))
}

/** One object, or null when it is gone or may not be shown. */
export const fetchObject = async (id: number, userAgent: string) => parseObject(await ask(`${API}/v1/objects/${id}`, userAgent))
