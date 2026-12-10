/**
 * What "Headlines from around the web" asks GNews for, and how an answer becomes a list fit to
 * show. No database: the engine (engine.ts) stores and serves the lists.
 *
 *   Editions   One list per edition (src/data/geo.ts): GNews's top headlines for the country
 *              where it has them, otherwise a search for the country's name (Rwanda, Burundi,
 *              DR Congo…; gnewsCountryRequest in leads/gnews.ts). International: GNews's top
 *              headlines in English, with no country.
 *   Desks      One list per desk. World, Business, Tech, Health, Culture (entertainment) and
 *              Sport use GNews's category of the same kind; Africa and Climate, which have none,
 *              use a search (DESK_SEARCH). Worldwide, in English, not per country, to keep
 *              requests down.
 *   Kept       Title, link, source name and address, time and language. Never the article's
 *              text, its description or its picture: we link to other outlets, we do not
 *              reproduce them, and we hold no licence for their photographs.
 *   Dropped    No title, no web link (http or https only), the words webtrends never shows
 *              (ALWAYS_BLOCKED, GAMBLING, and the editors' own list), the same link twice, and a
 *              title that is nearly the same as one already in the list.
 */
import { COUNTRIES } from '../../../src/data/geo'
import { GNewsArticle, GNewsCategory, GNewsRequest, gnewsCountryRequest } from '../leads/gnews'
import { linkHash } from '../leads/newsdata'
import { ALWAYS_BLOCKED, GAMBLING } from '../webtrends/engine'

export const CREDIT = { name: 'GNews', url: 'https://gnews.io' }
/** At most this many headlines in a list. */
export const LIST_MAX = 12

export type HeadlineItem = { title: string; url: string; source: { name: string | null; url: string | null }; publishedAt: string | null; lang: string | null }
export type ListDef = { key: string; name: string; request: GNewsRequest }

/** The site's desks that match a GNews category. */
export const DESK_CATEGORY: Record<string, GNewsCategory> = { world: 'world', business: 'business', tech: 'technology', health: 'health', culture: 'entertainment', sport: 'sports' }

/** One edition's list. INT is the international edition. */
export function editionList(code: string, max = 25): ListDef | null {
  const c = code.toUpperCase()
  if (c === 'INT') return { key: 'ed:INT', name: 'Worldwide', request: { endpoint: 'top-headlines', category: 'general', lang: 'en', max } }
  const country = COUNTRIES.find((x) => x.code === c && x.code !== 'INT')
  if (!country) return null
  // Local outlets in the country's own languages: no `lang`, so a German edition reads German headlines.
  // No category: GNews's default is "general".
  const request = gnewsCountryRequest(c, country.name, { max })
  return request ? { key: `ed:${c}`, name: country.name, request } : null
}

/** Desks with no GNews category of their own: a search in titles only (descriptions mention "Africa" or "emissions" in passing), newest first. */
export const DESK_SEARCH: Record<string, string> = {
  africa: 'Africa OR African OR "African Union" OR ECOWAS OR "East African Community" OR SADC',
  climate: '"climate change" OR "global warming" OR emissions OR drought OR "extreme weather" OR "renewable energy"',
}

/** One desk's list: its GNews category, or a search for desks without one. Null for an unknown desk. */
export function deskList(desk: string, max = 25): ListDef | null {
  const category = DESK_CATEGORY[desk]
  if (category) return { key: `desk:${desk}`, name: desk, request: { endpoint: 'top-headlines', category, lang: 'en', max } }
  const q = DESK_SEARCH[desk]
  return q ? { key: `desk:${desk}`, name: desk, request: { endpoint: 'search', q, lang: 'en', in: ['title'], sortby: 'publishedAt', max } } : null
}

const DESKS = [...Object.keys(DESK_CATEGORY), ...Object.keys(DESK_SEARCH)]

export function allLists(max = 25): ListDef[] {
  return [...COUNTRIES.map((c) => editionList(c.code, max)), ...DESKS.map((d) => deskList(d, max))].filter((l): l is ListDef => !!l)
}

export const listByKey = (key: string, max = 25) => allLists(max).find((l) => l.key === key) ?? null

/** The list a page asks for: a desk's own if it has one, otherwise the reader's edition. */
export function listKeyFor(country: string | null | undefined, desk: string | null | undefined): string | null {
  if (desk) return deskList(desk) ? `desk:${desk}` : null
  const c = (country ?? '').toUpperCase()
  return c && editionList(c) ? `ed:${c}` : 'ed:INT'
}

/* ---------- Cleaning ---------- */

const words = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter((w) => w.length > 1)

/** Nearly the same headline: the same words, or nine in ten of them shared. */
export function nearSame(a: string, b: string) {
  const x = new Set(words(a))
  const y = new Set(words(b))
  if (!x.size || !y.size) return false
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  return shared / (x.size + y.size - shared) >= 0.75
}

const blockedBy = (i: HeadlineItem, blocked: string[]) => {
  const t = i.title.toLowerCase()
  return ALWAYS_BLOCKED.test(i.title) || ALWAYS_BLOCKED.test(i.url) || GAMBLING.test(`${i.title} ${i.url} ${i.source.name ?? ''} ${i.source.url ?? ''}`) || blocked.some((b) => t.includes(b))
}

/** Filter, de-duplicate and cut a list. Run on every answer, and again when a list is served (the editors' words may have changed). */
export function cleanItems(items: HeadlineItem[], blocked: string[]): HeadlineItem[] {
  const out: HeadlineItem[] = []
  const hashes = new Set<string>()
  for (const i of items) {
    if (!i?.title || !/^https?:\/\//i.test(i.url ?? '') || blockedBy(i, blocked)) continue
    const h = linkHash(i.url)
    if (hashes.has(h) || out.some((o) => nearSame(o.title, i.title))) continue
    hashes.add(h)
    out.push(i)
    if (out.length >= LIST_MAX) break
  }
  return out
}

/** GNews articles as headlines: only what the panel shows (parseGNews has already dropped `content` and `image`). */
export function toItems(articles: GNewsArticle[], blocked: string[]): HeadlineItem[] {
  return cleanItems(
    articles.map((a) => ({ title: a.title, url: a.url, source: { name: a.source.name, url: a.source.url }, publishedAt: a.publishedAt, lang: a.lang })),
    blocked
  )
}
