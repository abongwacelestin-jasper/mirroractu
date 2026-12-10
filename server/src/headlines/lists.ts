/**
 * What "Headlines from around the web" asks GNews for, and how an answer becomes a list fit to
 * show. No database: the engine (engine.ts) stores and serves the lists.
 *
 *   Editions   One list per edition (src/data/geo.ts). African editions: a search for the
 *              country's name (Rwanda, Kenya, DR Congo…; gnewsCountryRequest in leads/gnews.ts), so
 *              the list is news about the country. Elsewhere GNews's top headlines for the
 *              country where it has them, otherwise the same search. International: GNews's top
 *              headlines in English, with no country.
 *   Desks      One list per desk. World, Business, Tech, Health, Culture (entertainment) and
 *              Sport use GNews's category of the same kind; Africa and Climate, which have none,
 *              use a search (DESK_SEARCH). Worldwide, in English, not per country, to keep
 *              requests down.
 *   Kept       Title, link, source name and address, time, language, the outlet's own short
 *              description (trimmed to about 400 characters on a sentence), its picture as a
 *              link to the outlet's file (shown only with HEADLINES_IMAGES), and the country.
 *              Never the article's text (`content`): we point to other outlets' reporting, we
 *              do not republish it.
 *   Dropped    No title, no web link (http or https only), the words webtrends never shows
 *              (ALWAYS_BLOCKED, GAMBLING, and the editors' own list), the same link twice, and a
 *              title that is nearly the same as one already in the list.
 */
import { COUNTRIES } from '../../../src/data/geo'
import { GNewsArticle, GNewsCategory, GNewsRequest, gnewsCountryRequest } from '../leads/gnews'
import { linkHash } from '../leads/newsdata'
import { ALWAYS_BLOCKED, GAMBLING } from '../webtrends/engine'

export const CREDIT = { name: 'GNews', url: 'https://gnews.io' }
/** At most this many headlines in a list: a whole answer (GNEWS_MAX, 25 on Essential), for no extra requests. */
export const LIST_MAX = 25
/** The outlet's description is trimmed to about this many characters, on a sentence where possible. */
export const DESCRIPTION_MAX = 400

export type HeadlineItem = {
  /** Stable: the first 16 hex characters of the link's hash (tracking parameters, www and # ignored). */
  id: string
  title: string
  url: string
  source: { name: string | null; url: string | null }
  publishedAt: string | null
  lang: string | null
  /** The outlet's own short summary as published, trimmed. Never the article's text. */
  description: string | null
  /** The outlet's picture, as a link to its own file. */
  image: string | null
  /** The edition's country (ed:RW → RW), or the outlet's country from GNews, upper case. */
  country: string | null
}

export const itemId = (url: string) => linkHash(url).slice(0, 16)
export const isItemId = (id: string) => /^[a-f0-9]{16}$/.test(id)

/**
 * The outlet's description, at most `max` characters: whole sentences when the cut keeps at least
 * a third of it, otherwise cut at a word with an ellipsis. Feed leftovers such as "[+1234 chars]"
 * or a trailing "..." are removed first.
 */
export function trimDescription(text: string | null | undefined, max = DESCRIPTION_MAX): string | null {
  const t = String(text ?? '')
    .replace(/\s*\[\+?\d+\s*chars?\]\s*$/i, '')
    .replace(/\s*(\[\s*(…|\.\.\.)\s*\]|…|\.\.\.)\s*$/, '…')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t || t === '…') return null
  if (t.length <= max) return t
  const head = t.slice(0, max)
  const ends = [...head.matchAll(/[.!?](?=["”’)\]]?(\s|$))["”’)\]]?/g)]
  const last = ends.length ? ends[ends.length - 1] : null
  if (last && last.index! + last[0].length >= max / 3) return head.slice(0, last.index! + last[0].length).trim()
  const space = head.lastIndexOf(' ')
  return `${(space > max * 0.6 ? head.slice(0, space) : head.slice(0, max - 1)).replace(/[\s,;:.–-]+$/, '')}…`
}
export type ListDef = { key: string; name: string; request: GNewsRequest }

/** The site's desks that match a GNews category. */
export const DESK_CATEGORY: Record<string, GNewsCategory> = { world: 'world', business: 'business', tech: 'technology', health: 'health', culture: 'entertainment', sport: 'sports' }

/** African editions whose own press is mainly in French: their country search is in French. */
export const FRENCH_PRESS = new Set(['BI', 'CD', 'SN', 'CI', 'CM', 'MA'])

/** One edition's list. INT is the international edition. */
export function editionList(code: string, max = 25): ListDef | null {
  const c = code.toUpperCase()
  if (c === 'INT') return { key: 'ed:INT', name: 'Worldwide', request: { endpoint: 'top-headlines', category: 'general', lang: 'en', max } }
  const country = COUNTRIES.find((x) => x.code === c && x.code !== 'INT')
  if (!country) return null
  // Outside Africa no `lang`: headlines in the country's own languages, so a German edition reads German headlines.
  // African editions: news that names the country. GNews's African country feeds carry whatever
  // their outlets publish (a Phys.org graphene story under Uganda), and they also fill the Africa desk.
  // Elsewhere: GNews's top headlines for the country, category "general" by default.
  const african = country.region === 'Africa'
  // A search with no language brings Italian, Spanish and other coverage of the country from abroad:
  // English, or French where the country's own press is mainly French.
  const request = gnewsCountryRequest(c, country.name, { max, search: african, lang: african ? (FRENCH_PRESS.has(c) ? 'fr' : 'en') : undefined })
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

export const DESKS = [...Object.keys(DESK_CATEGORY), ...Object.keys(DESK_SEARCH)]

/** The African editions' lists: merged into the Africa desk's feed, at no extra request (they are fetched for the editions anyway). */
export const AFRICAN_EDITIONS = COUNTRIES.filter((c) => c.code !== 'INT' && c.region === 'Africa').map((c) => c.code)

/** The country a list is about: ed:RW → RW. Desks and International have none. */
export const listCountry = (key: string) => (/^ed:[A-Z]{2}$/.test(key) && key !== 'ed:INT' ? key.slice(3) : null)
/** The desk a list belongs to: desk:business → business. */
export const listDesk = (key: string) => (key.startsWith('desk:') ? key.slice(5) : null)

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

const blockedBy = (i: Pick<HeadlineItem, 'title' | 'url' | 'source'>, blocked: string[]) => {
  const t = i.title.toLowerCase()
  return NOT_AN_ARTICLE.test(i.title.trim()) || ALWAYS_BLOCKED.test(i.title) || ALWAYS_BLOCKED.test(i.url) || GAMBLING.test(`${i.title} ${i.url} ${i.source.name ?? ''} ${i.source.url ?? ''}`) || blocked.some((b) => t.includes(b))
}

/**
 * Page titles that are not headlines: a bot check, an error or a consent wall that a news index
 * read instead of the article (e.g. "Checking your browser" from a site behind a challenge page).
 */
export const NOT_AN_ARTICLE = /^(checking your browser|captcha|one moment,? please|just a moment|attention required|access denied|are you a robot|verify(ing)? (you are|that you are) (a )?human|security check|please wait|one more step|403 forbidden|404 not found|page not found|error \d{3}|forbidden|not found|before you continue)[\s.!…]*([|·:–—-].{0,60})?$/i

/** Filter, de-duplicate and cut a list. Run on every answer, and again when a list is served (the editors' words may have changed). */
export function cleanItems<T extends Pick<HeadlineItem, 'title' | 'url' | 'source'>>(items: T[], blocked: string[], max = LIST_MAX): T[] {
  const out: T[] = []
  const hashes = new Set<string>()
  for (const i of items) {
    if (!i?.title || !/^https?:\/\//i.test(i.url ?? '') || blockedBy(i, blocked)) continue
    const h = linkHash(i.url)
    if (hashes.has(h) || out.some((o) => nearSame(o.title, i.title))) continue
    hashes.add(h)
    out.push(i)
    if (out.length >= max) break
  }
  return out
}

/** Newest first; undated last. */
export const byNewest = (a: HeadlineItem, b: HeadlineItem) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')

/**
 * A stored item as it may leave the server: exactly these fields, nothing else that might be
 * stored (and never `content`). Items stored before ids, descriptions and pictures were kept get
 * their id from the link. `images` false: no picture.
 */
/**
 * True for a "picture" that is really the outlet's icon or logo (some send their favicon when the
 * article has no photo, e.g. Yahoo's favicon_y24_48x48.svg). Those are dropped so the card shows
 * its no-picture layout instead of a blown-up logo.
 */
export function isIconImage(url: string): boolean {
  let path: string
  try { path = new URL(url).pathname.toLowerCase() } catch { return true }
  if (/\.(svg|ico)$/.test(path)) return true
  const file = path.slice(path.lastIndexOf('/') + 1)
  return /(^|[^a-z])(favicon|apple-touch-icon|logo|placeholder|default[-_]?(image|thumb|og))/.test(file)
}

export function publicItem(i: Partial<HeadlineItem> & { title: string; url: string }, images: boolean, country: string | null = null): HeadlineItem {
  const image = images && typeof i.image === 'string' && /^https?:\/\//i.test(i.image) && !isIconImage(i.image) ? i.image : null
  return {
    id: i.id && isItemId(i.id) ? i.id : itemId(i.url),
    title: i.title,
    url: i.url,
    // The outlet's address is shown as a link: http(s) only, whatever was stored.
    source: { name: i.source?.name ?? null, url: typeof i.source?.url === 'string' && /^https?:\/\//i.test(i.source.url) ? i.source.url : null },
    publishedAt: i.publishedAt ?? null,
    lang: i.lang ?? null,
    description: typeof i.description === 'string' ? trimDescription(i.description) : null,
    image,
    country: (i.country ?? country ?? null)?.toUpperCase() ?? null,
  }
}

/**
 * GNews articles as headlines (parseGNews never keeps `content`). `country` is the list's own
 * (an edition), otherwise the outlet's. Built field by field, so nothing else GNews sends is kept.
 */
export function toItems(articles: GNewsArticle[], blocked: string[], country: string | null = null): HeadlineItem[] {
  return cleanItems(
    articles.map((a) => ({
      id: itemId(a.url),
      title: a.title,
      url: a.url,
      source: { name: a.source.name, url: a.source.url },
      publishedAt: a.publishedAt,
      lang: a.lang,
      description: trimDescription(a.description),
      image: a.image ?? null,
      // The list's country (an edition), never the outlet's: an Indian outlet writing about Africa is not news about India.
      country: country?.toUpperCase() ?? null,
    })),
    blocked
  )
}
