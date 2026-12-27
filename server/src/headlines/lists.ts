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
 *              Sport use GNews's category of the same kind; Africa, Climate and the living desks
 *              (Travel, Hotels, Lifestyle, Fashion, Beauty), which have none, use a search (DESK_SEARCH). Worldwide, in English, not per country, to keep
 *              requests down.
 *   Kept       Title, link, source name and address, time, language, the outlet's own short
 *              description (trimmed to about 400 characters on a sentence), its picture as a
 *              link to the outlet's file (shown only with HEADLINES_IMAGES), and the country.
 *              And an excerpt: the opening of the article as GNews sends it, cut to a few
 *              sentences (excerptOf: at most EXCERPT_MAX characters and never more than half the
 *              article), shown only on the headline's own page, quoted, credited and linked.
 *              Never the article's full text (`content`): we point to other outlets' reporting,
 *              we do not republish it. The one exception is an outlet that has given the site
 *              permission and is listed in HEADLINES_FULL_TEXT_SOURCES (fullTextAllowed, bodyOf):
 *              its article is kept whole for its own page, credited and linked.
 *   Dropped    No title, no web link (http or https only), the words webtrends never shows
 *              (ALWAYS_BLOCKED, GAMBLING, and the editors' own list), the same link twice, and a
 *              title that is nearly the same as one already in the list.
 *   Guarded    On the living desks only, a headline must also be about the desk and must not be a
 *              crime, accident, war or sports story that only shares a word with it (guard.ts).
 */
import { COUNTRIES } from '../../../src/data/geo'
import { GNewsArticle, GNewsCategory, GNewsRequest, gnewsCountryRequest } from '../leads/gnews'
import { linkHash } from '../leads/newsdata'
import { fullTextDomainProblem } from './fulltext'
import { ALWAYS_BLOCKED, GAMBLING } from '../webtrends/engine'

export { DESK_GUARDS, GUARDED_DESKS, deskAccepts, deskVerdict, guardItems } from './guard'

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
  /**
   * The opening of the outlet's article, cut short (excerptOf). Only on a headline's own page
   * (/headlines/item/:id): never in a list (publicItem leaves it out). Paragraphs are separated by
   * a blank line. Null or absent: none, or it would only repeat the description.
   */
  excerpt?: string | null
  /**
   * The whole article as GNews sent it, plain text, paragraphs separated by a blank line (bodyOf).
   * Only for an outlet listed in HEADLINES_FULL_TEXT_SOURCES, and only on a headline's own page.
   * Null or absent for every other outlet: the page then shows the excerpt.
   */
  body?: string | null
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
/** An excerpt is at most this many characters… */
export const EXCERPT_MAX = 800
/** …at most this many paragraphs… */
export const EXCERPT_PARAGRAPHS = 4
/** …and never more than this share of the article, when its length is known. */
export const EXCERPT_SHARE = 0.5
/** Shorter than this, or less than this much longer than the description, it is not worth showing. */
const EXCERPT_MIN = 200
const EXCERPT_GAIN = 100

const flat = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * An excerpt of an outlet's article, from the opening of its text as GNews sent it (`content`,
 * already plain text with blank lines between paragraphs: leads/gnews.ts). The rule, in order:
 *   1. feed leftovers go ("[+1234 chars]", a trailing "..."), and so does a first paragraph that
 *      only repeats the headline;
 *   2. whole paragraphs are taken from the top, four at most, while they fit in the budget: 800
 *      characters, or half the article when its length is known (`total`), whichever is less;
 *   3. a paragraph that does not fit, or that the feed itself cut mid-sentence, is cut at the end
 *      of its last whole sentence that fits;
 *   4. it ends with "…", because the article goes on;
 *   5. nothing at all when the result is under 200 characters, adds under 100 characters to the
 *      outlet's description, or says the same as the description.
 * The description is the outlet's own summary and is shown either way; this is for the reader who
 * wants the opening of the report before deciding to read it at the outlet.
 */
export function excerptOf(content: string | null | undefined, opts: { description?: string | null; title?: string | null; total?: number | null } = {}): string | null {
  const paragraphs = String(content ?? '')
    .replace(/\s*\[\+?\d+\s*chars?\]\s*$/i, '')
    .replace(/\s*(\[\s*(…|\.\.\.)\s*\]|…|\.\.\.)\s*$/, '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (opts.title && paragraphs.length > 1 && flat(paragraphs[0]) === flat(opts.title)) paragraphs.shift()
  const known = paragraphs.reduce((n, p) => n + p.length, 0)
  const total = Math.max(known, opts.total ?? 0)
  const budget = Math.min(EXCERPT_MAX, Math.floor(total * EXCERPT_SHARE))
  const out: string[] = []
  let used = 0
  for (const p of paragraphs.slice(0, EXCERPT_PARAGRAPHS)) {
    const room = budget - used
    // A whole paragraph that fits and ends on a sentence (the feed's own cut can stop mid-sentence).
    if (p.length <= room && /[.!?]["”’)\]]?$/.test(p)) {
      out.push(p)
      used += p.length
      continue
    }
    // The last sentence end that fits; a paragraph with none that fits is left out.
    const head = p.slice(0, Math.max(0, room))
    const ends = [...head.matchAll(/[.!?](?=["”’)\]]?(\s|$))["”’)\]]?/g)]
    const last = ends.length ? ends[ends.length - 1] : null
    if (last) {
      const cut = head.slice(0, last.index! + last[0].length).trim()
      if (cut.length >= 40 || !out.length) out.push(cut)
    }
    break
  }
  const text = out.join('\n\n')
  const description = (opts.description ?? '').trim()
  if (text.length < EXCERPT_MIN || text.length < description.length + EXCERPT_GAIN) return null
  if (description && flat(text) === flat(description)) return null
  return `${text} …`
}

/* ---------- The full text, for outlets that allow it ---------- */

/** A full text is at most this long (the column's own limit, migration 031)… */
export const BODY_MAX = 60000
/** …and shorter than this it is not an article's text worth a reading view (the excerpt does as well). */
const BODY_MIN = 600

const hostOf = (url: string | null | undefined) => {
  try {
    return new URL(String(url)).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}

/**
 * May this article be shown in full? Only when the address of the article itself is on one of the
 * listed domains (`allowed`: HEADLINES_FULL_TEXT_SOURCES, the outlets whose permission the site
 * holds), or on a subdomain of one. The article's own address decides, not the outlet's name or
 * the address GNews gives for the outlet: a name can be shared by two outlets, a link cannot.
 */
export function fullTextAllowed(url: string | null | undefined, allowed: string[]): boolean {
  const host = hostOf(url)
  // A public suffix or a shared platform never counts, even if a caller passes one (fulltext.ts; config.ts already refuses them).
  return !!host && allowed.some((d) => !fullTextDomainProblem(d) && (host === d || host.endsWith(`.${d}`)))
}

/**
 * The article's text as paragraphs, from GNews's `content` (plain text already: leads/gnews.ts).
 * Null unless it is whole (`complete`: not cut by GNews, not cut by us) and long enough to be an
 * article. A first paragraph that only repeats the headline goes, as do feed leftovers at the end.
 * Nothing is added, reworded or summarised: these are the outlet's words or nothing.
 */
export function bodyOf(content: string | null | undefined, opts: { title?: string | null; complete?: boolean } = {}): string | null {
  if (!opts.complete) return null
  const paragraphs = String(content ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (opts.title && paragraphs.length > 1 && flat(paragraphs[0]) === flat(opts.title)) paragraphs.shift()
  const text = paragraphs.join('\n\n')
  if (text.length < BODY_MIN || text.length > BODY_MAX) return null
  // Cut somewhere after all (no closing punctuation on the last paragraph): the excerpt stands instead.
  if (/(…|\.\.\.)$/.test(text)) return null
  return text
}

export type ListDef = { key: string; name: string; request: GNewsRequest }

/** The site's desks that match a GNews category. */
export const DESK_CATEGORY: Record<string, GNewsCategory> = { world: 'world', business: 'business', tech: 'technology', health: 'health', culture: 'entertainment', sport: 'sports' }

/** African editions whose own press is mainly in French: their country search is in French. */
export const FRENCH_PRESS = new Set(['BI', 'CD', 'SN', 'CI', 'CM', 'MA'])

/** Editions outside Africa whose own press is in English: their top headlines are asked for in English. */
export const ENGLISH_PRESS = new Set(['US', 'GB', 'AU', 'NZ'])

/** One edition's list. INT is the international edition. */
export function editionList(code: string, max = 25): ListDef | null {
  const c = code.toUpperCase()
  if (c === 'INT') return { key: 'ed:INT', name: 'Worldwide', request: { endpoint: 'top-headlines', category: 'general', lang: 'en', max } }
  const country = COUNTRIES.find((x) => x.code === c && x.code !== 'INT')
  if (!country) return null
  // Outside Africa no `lang` as a rule: headlines in the country's own languages, so a German edition reads German headlines.
  // African editions: news that names the country. GNews's African country feeds carry whatever
  // their outlets publish (a Phys.org graphene story under Uganda), and they also fill the Africa desk.
  // Elsewhere: GNews's top headlines for the country, category "general" by default.
  const african = country.region === 'Africa'
  // A search with no language brings Italian, Spanish and other coverage of the country from abroad:
  // English, or French where the country's own press is mainly French.
  // And where the country's press is in English, its top headlines in English: GNews files Spanish-language
  // outlets writing about Cuba and Venezuela under the United States, and they filled a quarter of that edition.
  const request = gnewsCountryRequest(c, country.name, { max, search: african, lang: african ? (FRENCH_PRESS.has(c) ? 'fr' : 'en') : ENGLISH_PRESS.has(c) ? 'en' : undefined })
  return request ? { key: `ed:${c}`, name: country.name, request } : null
}

/**
 * Desks with no GNews category of their own: a search in titles only (descriptions mention "Africa"
 * or "emissions" in passing), newest first. The living desks' answers also pass the relevance guard
 * (guard.ts) before they are stored and again when they are served.
 */
export const DESK_SEARCH: Record<string, string> = {
  africa: 'Africa OR African OR "African Union" OR ECOWAS OR "East African Community" OR SADC',
  climate: '"climate change" OR "global warming" OR emissions OR drought OR "extreme weather" OR "renewable energy"',
  // The living desks (src/data/desks.ts). GNews's syntax (gnews.io/docs/query-syntax): OR between
  // the subject's words, in brackets; then NOT before each word or phrase that must not be in the
  // title; a phrase in quotes; nothing but letters, digits and spaces outside quotes; 200
  // characters at most. Subject words are those that name the subject in a headline, never one
  // that mostly means something else there: no "runway" (an airport has one), no bare "hotel" (the
  // place where a crime happened), "cruise ship" not "cruise" (Tom Cruise, a cruise missile, a team
  // that cruises past another), no "airport". The NOT words are the commonest false friends; what
  // still gets through is refused in code (guard.ts), which is the real safety net. Each is kept
  // under 190 characters, in case GNews counts differently from us.
  travel: '(travel OR tourism OR tourists OR airline OR airlines OR visa OR safari OR destinations OR "cruise ship") NOT crash NOT killed NOT dead NOT death NOT attack NOT police NOT missile',
  hotels: '(hotels OR resort OR resorts OR hospitality OR Airbnb OR Marriott OR Accor OR "luxury hotel" OR "boutique hotel" OR "new hotel") NOT police NOT arrested NOT raped NOT killed NOT dead',
  lifestyle: '(lifestyle OR wellness OR wellbeing OR recipe OR recipes OR parenting OR gardening OR mindfulness OR "interior design" OR "home decor") NOT police NOT dead NOT killed NOT disaster',
  fashion: '(fashion OR couture OR streetwear OR menswear OR womenswear OR Vogue OR Dior OR Prada OR "red carpet" OR "street style" OR "Met Gala") NOT NFL NOT NBA NOT teammates NOT police',
  beauty: '(beauty OR skincare OR makeup OR cosmetics OR fragrance OR perfume OR haircare OR sunscreen OR "skin care") NOT "beauty spot" NOT "natural beauty" NOT pageant NOT police NOT dead',
}

/**
 * A search without its NOT words and brackets: `(a OR b) NOT x NOT y` → `a OR b`. What the engine
 * asks instead when GNews refuses the full search as malformed (a 400), so a desk is never left
 * without headlines over a point of syntax; the guard (guard.ts) then does all the refusing. Null
 * when the search has no NOT words (there is nothing simpler to ask).
 */
export function plainQuery(q: string): string | null {
  const m = q.match(/^\((.+)\)((?: NOT (?:"[^"]+"|[^\s"()]+))+)$/)
  return m ? m[1] : null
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

/**
 * A title whose beginning is missing. The news index sometimes cuts a title at its first hyphen
 * and sends only what follows: "Kenya declared Ebola-free after 42 days" arrives as "free after
 * 42 days with no new infections", "Kansas couple bought a five-bedroom house…" as "bedroom house
 * in Illinois…", "Lee Young-hee Surpasses…" as "hee Surpasses…". What is left is not a headline,
 * and the missing words cannot be put back reliably, so it is not shown. The sign: the first word
 * is written all in lower-case letters. A word with a capital or a digit inside it is a name that
 * is written that way (iPhone, eBay, mRNA, macOS, x86), and scripts without capitals never match.
 */
export function cutTitle(title: string): boolean {
  const first = title.trim().split(/\s+/)[0] ?? ''
  return /^\p{Ll}[\p{Ll}'’-]*[,:;.!?]?$/u.test(first) && /^[a-zà-öø-ÿœ]/.test(first)
}

/**
 * At most `max` headlines about the same event (sameEvent), the first ones met: one cricket match
 * or one government's U-turn reported by a dozen outlets must not be most of a list. The others
 * are still found on each headline's own page ("the same event elsewhere").
 */
export function capEvents<T extends { title: string }>(items: T[], max = EVENT_MAX): T[] {
  const out: T[] = []
  // Each event met so far: every title about it (kept or not, so a later one is recognised through any of them) and how many were kept.
  const events: { titles: string[]; kept: number }[] = []
  for (const i of items) {
    const event = events.find((e) => e.titles.some((t) => sameEvent(t, i.title, true)))
    if (!event) events.push({ titles: [i.title], kept: 1 })
    else {
      event.titles.push(i.title)
      if (event.kept >= max) continue
      event.kept++
    }
    out.push(i)
  }
  return out
}
export const EVENT_MAX = 2

const STOP = new Set('the a an and or of to in on for at by with from as is are was were be been has have had it its this that after over into about says said new more than not but will would could can may up out off who what how why when where vs de la le les des du et en un une el los las y al da di il au aux dans par pour sur est qui que avec son ses leur plus pas après apres entre contre sous chez'.split(' '))
const keyWords = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w.length > 2 && !STOP.has(w)))

/**
 * Two headlines about the same event: at least three telling words shared, and two fifths of the
 * shorter one's. `strict` (for leaving headlines out of a list, capEvents): four shared words, or
 * three that are three fifths of the shorter title, since in an edition's list every title shares
 * the country's name already ("Côte d'Ivoire: …" is two of the three).
 */
export function sameEvent(a: string, b: string, strict = false) {
  const x = keyWords(a)
  const y = keyWords(b)
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  const part = shared / Math.min(x.size, y.size)
  return strict ? (shared >= 4 && part >= 0.4) || (shared >= 3 && part >= 0.6) : shared >= 3 && part >= 0.4
}

const blockedBy = (i: Pick<HeadlineItem, 'title' | 'url' | 'source'>, blocked: string[]) => {
  const t = i.title.toLowerCase()
  return NOT_AN_ARTICLE.test(i.title.trim()) || cutTitle(i.title) || ALWAYS_BLOCKED.test(i.title) || ALWAYS_BLOCKED.test(i.url) || GAMBLING.test(`${i.title} ${i.url} ${i.source.name ?? ''} ${i.source.url ?? ''}`) || blocked.some((b) => t.includes(b))
}

/**
 * Page titles that are not headlines: a bot check, an error or a consent wall that a news index
 * read instead of the article (e.g. "Checking your browser" from a site behind a challenge page).
 */
export const NOT_AN_ARTICLE = /^(checking your browser|captcha|one moment,? please|just a moment|attention required|access denied|are you a robot|verify(ing)? (you are|that you are) (a )?human|verifying (your )?(device|browser|connection)|security check|please wait|one more step|403 forbidden|404 not found|page not found|error \d{3}|forbidden|not found|before you continue)[\s.!…]*([|·:–—-].{0,60})?$/i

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
 * A stored item as it may leave the server in a list: exactly these fields, nothing else that
 * might be stored (never `content`, and not the excerpt, which only a headline's own page carries). Items stored before ids, descriptions and pictures were kept get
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
 * GNews articles as headlines (the article's text is used only to cut the excerpt, then dropped,
 * unless the outlet is one of `fullText`: the domains allowed to be shown in full). `country` is the list's own
 * (an edition), otherwise the outlet's. Built field by field, so nothing else GNews sends is kept.
 */
export function toItems(articles: GNewsArticle[], blocked: string[], country: string | null = null, fullText: string[] = []): HeadlineItem[] {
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
      excerpt: excerptOf(a.content, { description: a.description, title: a.title, total: a.contentLength }),
      // The whole text, only for an outlet that allows it (fullTextAllowed); otherwise it is dropped here.
      ...(fullText.length && fullTextAllowed(a.url, fullText) ? { body: bodyOf(a.content, { title: a.title, complete: a.contentComplete }) } : {}),
      // The list's country (an edition), never the outlet's: an Indian outlet writing about Africa is not news about India.
      country: country?.toUpperCase() ?? null,
    })),
    blocked
  )
}
