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
 *              Climate and Sport have a lighter guard of their own there, and an African edition's
 *              headline joins the Africa desk only when its title names the country (onAfricaDesk).
 *   Tidied     What other outlets send is not always fit to show as it is. Each of these only
 *              drops, trims or marks a string the outlet published, never rewords one, and each
 *              runs when a headline is stored and again when it is served (publicItem), so rows
 *              stored before a rule existed are tidied on the way out:
 *                tidyDescription  a template key instead of a summary ("web.meta:description:home"),
 *                                 a summary that only repeats the title, promotional tails
 *                                 ("Get Latest News on National only on lokmattimes.com");
 *                wholeTitle       a title the index cut mid-word ("…interventions in Latin A");
 *                sourceBlocked    sites that are not news outlets (NOT_NEWS_SOURCES,
 *                                 HEADLINES_BLOCKED_SOURCES).
 */
import { COUNTRIES } from '../../../src/data/geo'
import { GNewsArticle, GNewsCategory, GNewsRequest, gnewsCountryRequest } from '../leads/gnews'
import { linkHash } from '../leads/newsdata'
import { fullTextDomainProblem } from './fulltext'
import { ALWAYS_BLOCKED, GAMBLING } from '../webtrends/engine'

export { ALL_GUARDED_DESKS, DESK_GUARDS, GUARDED_DESKS, NEWS_GUARDS, deskAccepts, deskVerdict, guardItems } from './guard'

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
const flat = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/* ---------- The outlet's summary, tidied ---------- */

/** Invisible characters some feeds scatter through a text (word joiner, zero-width space, byte-order mark). Not ZWJ/ZWNJ: scripts need those. */
const INVISIBLE = /[\u200B\u2060\uFEFF]/g
/** A value a template left behind instead of a text. */
const PLACEHOLDER_WORD = /^(?:undefined|null|none|nan|n\/a|tbd|todo|untitled|description|meta description|default description|no description(?: available)?|\[object object\]|lorem ipsum\b.*)[\s.!…]*$/i
/** A template that was never filled in: {{ … }}, ${…}, <%…, {name}, or a bare %s. */
const PLACEHOLDER_MARK = /\{\{|\}\}|\$\{[^}]*\}|<%|%>|(?:^|\s)\{[a-z_.]+\}(?=\s|$|[.,])|(?:^|\s)%(?:\d\$)?[sd](?=\s|$|[.,])/i
/** One "word" in Latin letters, digits and punctuation, with no space at all: a key ("web.meta:description:home"), an address, a file name. */
const ONE_LATIN_TOKEN = /^[\u0021-\u007E\u00A1-\u024F]+$/
/** Scripts written without spaces between words: a short text in them can still be a sentence. */
const UNSPACED_SCRIPT = /[\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF]/
/** A photo agency's credit at the very start ("[Getty Images] Arsenal manager…"): the picture's, not the summary's. */
const LEADING_CREDIT = /^\[(?:[^\]]{0,24}\b(?:Getty|Reuters|AFP|AP|EPA|PA Media|Shutterstock)\b[^\]]{0,12})\]\s*/i
/**
 * A promotional sentence at the very end. It must start the text, or follow the end of a sentence,
 * an ellipsis or a dash, and run to the end: a summary that merely contains these words is untouched.
 */
const PROMO_TAIL = new RegExp(
  String.raw`(?:^|(?<=[.!?…"”’)])\s*|\s+[-–—|•·]\s+)(?:` +
    [
      // "Get Latest News on National only on lokmattimes.com": only with the site named after it.
      String.raw`get (?:the |all the )?latest\b[^.!?]{0,80}?\b(?:only (?:on|at)\s+\S+|(?:on|at)\s+[\w-]+(?:\.[\w-]+)+)`,
      String.raw`read (?:more|the full (?:story|article)|full (?:story|article))(?:\s*(?:»|>+|→)|\s+(?:on|at|here|in|about)\b(?:[^.!?]|\.(?=\S)){0,60})?`,
      String.raw`click here\b(?:[^.!?]|\.(?=\S)){0,80}`,
      String.raw`subscribe (?:to|now)\b(?:[^.!?]|\.(?=\S)){0,80}`,
      String.raw`follow us on\b(?:[^.!?]|\.(?=\S)){0,80}`,
    ].join('|') +
    String.raw`)[\s.!…]*$`,
  'iu'
)
/** A section or site label after a bar at the very end: "… | Bengaluru News", "… | Mumbai news". Five words at most. */
const BAR_TAIL = /\s+[|•·]\s+([^|•·.!?]{2,40})$/u
/** What is left of "sentence. , World News, Times Now" once the outlet's name is gone: ", World News" after a full stop. */
const SECTION_AFTER_STOP = /([.!?…])\s*,\s*[^,.!?]{2,30}$/u
const TRAILING_JOINERS = /[\s,;:|•·–—-]+$/u

export type DescriptionContext = { title?: string | null; source?: string | null; url?: string | null }

/**
 * The outlet's summary without what is not a summary. Only ever drops it (null) or trims its ends;
 * never rewords it. In order:
 *   1. invisible characters go, and a photo agency's credit at the very start ("[Getty Images] …");
 *   2. tails go, as long as one matches: a promotional last sentence (PROMO_TAIL), a section label
 *      after a bar ("| Bengaluru News"), the outlet's own name after a comma, bar or dash, and the
 *      section left before it (". , World News, Times Now");
 *   3. the headline repeated at the start, followed by a dash or colon, goes ("<title> - <summary>");
 *   4. what is left is dropped when it is a template's placeholder ("web.meta:description:home",
 *      "{{ description }}", "undefined"), a single Latin token with no space, only the headline
 *      again (or its beginning), only the outlet's name or address, or too short to say anything
 *      (under three words and under 25 characters; under 6 characters in scripts without spaces).
 * Cheap: precompiled patterns over a text of at most a few hundred characters, no I/O.
 */
export function tidyDescription(text: string | null | undefined, ctx: DescriptionContext = {}): string | null {
  let t = String(text ?? '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  const title = (ctx.title ?? '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
  const source = (ctx.source ?? '').replace(/\s+/g, ' ').trim()
  // A template left unfilled anywhere in it: nothing of it can be trusted.
  if (PLACEHOLDER_MARK.test(t)) return null
  t = t.replace(LEADING_CREDIT, '')
  for (let n = 0; n < 5; n++) {
    const before = t
    const promo = PROMO_TAIL.exec(t)
    if (promo) t = t.slice(0, promo.index)
    const bar = BAR_TAIL.exec(t)
    if (bar && bar[1].trim().split(' ').length <= 5) t = t.slice(0, bar.index)
    // The outlet's own name as the last thing, set off by a comma, a bar, a dash or a colon ("…, Times Now", "… - BBC News").
    if (source.length > 1 && t.length > source.length && t.toLowerCase().endsWith(source.toLowerCase())) {
      const head = t.slice(0, t.length - source.length)
      if (/(?:[,|•·:]\s*|\s[–—-]\s+)$/u.test(head)) {
        t = head.replace(TRAILING_JOINERS, '')
        // "…military activities. , World News" → "…military activities."
        const section = SECTION_AFTER_STOP.exec(t)
        if (section) t = t.slice(0, section.index + 1)
      }
    }
    t = t.replace(TRAILING_JOINERS, '').trim()
    if (t === before) break
  }
  // "<headline> - <summary>": the headline is already shown above it.
  if (title.length >= 12 && t.length > title.length + 20 && t.slice(0, title.length).toLowerCase() === title.toLowerCase()) {
    const rest = t.slice(title.length)
    const joiner = /^\s*[-–—:|]\s+/u.exec(rest)
    if (joiner) t = rest.slice(joiner[0].length).trim()
  }
  if (!t || PLACEHOLDER_WORD.test(t)) return null
  if (!t.includes(' ') && ONE_LATIN_TOKEN.test(t)) return null
  const f = flat(t)
  if (!f) return null
  if (title) {
    const ft = flat(title)
    // Only the headline again, its beginning, or the headline with a word after it ("… | VIDEO").
    if (f === ft || ft.startsWith(f) || (f.startsWith(ft) && f.length - ft.length < 15)) return null
  }
  if (source && f === flat(source)) return null
  const host = ctx.url ? hostOfLink(ctx.url) : null
  if (host && f === flat(host)) return null
  if (UNSPACED_SCRIPT.test(t) ? t.length < 6 : t.length < 25 && t.split(' ').length < 3) return null
  return t
}

/** The summary as it is stored and served: tidied (tidyDescription), then trimmed to length on a sentence (trimDescription). */
export const describe = (text: string | null | undefined, ctx: DescriptionContext = {}, max = DESCRIPTION_MAX): string | null => trimDescription(tidyDescription(trimDescription(text, 4000), ctx), max)

/* ---------- A title cut mid-word ---------- */

/**
 * The length at which the news index cuts a very long title, with no ellipsis (seen: a 200-character
 * title ending "…[World Custom Machine"). Our own cut (leads/gnews.ts, clip) is at 300 and always
 * ends in an ellipsis at a word, so a title of exactly this length ending in a letter is the index's.
 */
export const INDEX_TITLE_CUT = 200

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
const slugWords = (s: string) => fold(s).replace(/['’‘`]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** The words of the address's own title: its path segment with the most words ("us-history-of-military-interventions-in-latin-america"). */
function addressWords(url: string): string[] {
  const path = url.replace(/^https?:\/\/[^/?#]*/i, '').split(/[?#]/)[0]
  let best: string[] = []
  for (const seg of path.split('/')) {
    if (seg.length < 12) continue
    let text = seg
    try { text = decodeURIComponent(seg) } catch { /* as written */ }
    const w = slugWords(text.replace(/\.[a-z0-9]{2,5}$/i, ''))
    if (w.length > best.length) best = w
  }
  return best
}

/**
 * Was this title cut, and how? The cuts are not ours: the index (or the outlet's own <title>) stops
 * a title at a hyphen or mid-word, with no ellipsis. Two real ones:
 *   "US history of military interventions in Latin A"   the outlet's page says "…in Latin America"
 *   "Apply Now: €200,000 Grants for African E"          the page says "…for African E-Waste Ventures"
 * The only evidence at hand without asking the outlet is its address, which carries the title's
 * words (…-in-latin-america/, …-for-african-e-waste-ventures/). A title is called cut only when it
 * ends in a single letter after a space, AND the two words before it are found side by side in the
 * address, AND there the address goes on:
 *   'word'      with more letters of the same word (a → america): the letter is a fragment;
 *   'compound'  with further words after that same letter (e → e-waste-ventures): the letter is the
 *               first half of a hyphenated word, or the title is simply shorter than the address
 *               ("…top of Serie A" at …-serie-a-after-derby-win), which this cannot tell apart.
 *   'length'    separately: exactly INDEX_TITLE_CUT characters, ending in a letter or digit.
 * Null otherwise: "Vitamin D", "Plan B", "Malcolm X", "Serie A" at the end of an address are whole,
 * and scripts whose addresses do not carry the title (Arabic, most French accents fold fine) never match.
 */
export function titleCut(title: string, url: string | null | undefined): 'word' | 'compound' | 'length' | null {
  const t = title.trim()
  if (!/[\p{L}\p{N}]$/u.test(t)) return null
  if (t.length === INDEX_TITLE_CUT) return 'length'
  if (!url || !/\s\p{L}$/u.test(t)) return null
  const words = slugWords(t)
  if (words.length < 4) return null
  const last = words[words.length - 1]
  const p1 = words[words.length - 3]
  const p2 = words[words.length - 2]
  if (last.length !== 1) return null
  const slug = addressWords(url)
  for (let j = 2; j < slug.length; j++) {
    if (slug[j - 2] !== p1 || slug[j - 1] !== p2) continue
    if (slug[j] === last) return j + 1 < slug.length ? 'compound' : null
    if (slug[j].length >= 3 && slug[j].startsWith(last)) return 'word'
  }
  return null
}

/**
 * A title that never ends mid-word without saying so. The outlet's full title is not kept anywhere
 * (headline_meta holds no title), so nothing is completed or guessed:
 *   'word', 'length'  cut back to the last whole word, then "…"   "…interventions in Latin…"
 *   'compound'        kept as it is, then "…"                     "…Grants for African E…"
 * Any other title is returned unchanged. Run twice, it changes nothing the second time.
 */
export function wholeTitle(title: string, url: string | null | undefined): string {
  const cut = titleCut(title, url)
  if (!cut) return title
  const t = title.trim()
  if (cut === 'compound') return `${t}…`
  const back = t.replace(/\s+\S*$/u, '').replace(/[\s,;:.–—-]+$/u, '')
  return back ? `${back}…` : title
}

/* ---------- Sites that are not news outlets ---------- */

/**
 * Sites the index files as news outlets that are not: a club's or a company's own site, which
 * publishes its own publicity (and, here, a template key for a summary). Their pages are never
 * listed. Keyed on the host of the article's address or of the outlet's, subdomains included.
 * Seeded only with sites seen misbehaving on the live site (28 December 2026):
 *   realmadrid.com   two cards on the Sport desk whose summary read "web.meta:description:home"
 *   arsenal.com      the club's own video round-up ("Watch every goal our top scorer…") as a Sport headline
 * More are added without a deploy with HEADLINES_BLOCKED_SOURCES (hosts, comma separated:
 * "example-fc.com, press.example.org"); an entry that starts with "-" takes a built-in one off
 * ("-arsenal.com"). Keep it short: this is for sites that are not the press, not for outlets one dislikes.
 */
export const NOT_NEWS_SOURCES = ['realmadrid.com', 'arsenal.com']

/** The hosts never listed: the built-in ones and HEADLINES_BLOCKED_SOURCES (see NOT_NEWS_SOURCES). Anything that is not a host name is ignored. */
export function blockedSources(setting: string | null | undefined = process.env.HEADLINES_BLOCKED_SOURCES, builtIn: string[] = NOT_NEWS_SOURCES): string[] {
  const out = new Set(builtIn)
  for (const raw of String(setting ?? '').split(/[,\s]+/)) {
    const off = raw.startsWith('-')
    const host = raw.replace(/^-/, '').toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[/?#:].*$/, '')
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) continue
    if (off) out.delete(host)
    else out.add(host)
  }
  return [...out]
}
/** Read once as the server starts. */
const BLOCKED_SOURCES = blockedSources()

/** The host of a link, lower case, without www; no URL parsing (this runs on every item of every list). */
function hostOfLink(url: string | null | undefined): string | null {
  const m = /^https?:\/\/(?:[^/?#@]*@)?(?:www\.)?([^/?#:]+)/i.exec(String(url ?? ''))
  return m ? m[1].toLowerCase() : null
}

/** Is this headline from a site that is not a news outlet (its own address, or the outlet's)? */
export function sourceBlocked(i: { url?: string | null; source?: { url?: string | null } | null }, hosts: string[] = BLOCKED_SOURCES): boolean {
  if (!hosts.length) return false
  for (const host of [hostOfLink(i.url), hostOfLink(i.source?.url)]) {
    if (host && hosts.some((d) => host === d || host.endsWith(`.${d}`))) return true
  }
  return false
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

/**
 * The words that name each African edition's country in a headline: the country, its people, its
 * capital and largest city, in English and French. An edition's list is a search in titles AND
 * descriptions (leads/gnews.ts), so it also holds stories that only mention the country in passing
 * ("OPEC Monthly Oil Market Report" names Nigeria in a list of producers; a story about an
 * Indonesian pyramid names Egypt's for comparison). That is the edition's business; the Africa desk
 * takes from an edition only the headlines whose TITLE names an African country or the continent.
 */
const nameWords = (list: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, flags)
const AFRICA_WORDS = nameWords("afric\\p{L}*|afrique|africain\\p{L}*|african union|union africaine|ecowas|cedeao|sadc|afcon|sahel")
export const COUNTRY_WORDS: Record<string, RegExp> = {
  RW: nameWords('rwanda\\p{L}*|kigali'),
  KE: nameWords('kenya\\p{L}*|k[ée]nyan\\p{L}*|nairobi|mombasa'),
  UG: nameWords('uganda\\p{L}*|ouganda\\p{L}*|kampala'),
  TZ: nameWords('tanzani\\p{L}*|zanzibar|dar es salaam|dodoma'),
  BI: nameWords('burundi\\p{L}*|bujumbura|gitega'),
  CD: nameWords('dr congo|drc|rdc|congo\\p{L}*|kinshasa|goma|lubumbashi'),
  ET: nameWords('ethiopia\\p{L}*|[ée]thiopi\\p{L}*|addis ababa|addis-abeba|tigray'),
  SD: nameWords('sudan\\p{L}*|soudan\\p{L}*|khartoum|darfur|darfour'),
  SS: nameWords('south sudan\\p{L}*|soudan du sud|sud-soudan\\p{L}*|juba'),
  EG: nameWords("egypt\\p{L}*|[ée]gypt\\p{L}*|cairo|le caire|alexandria|suez"),
  MA: nameWords('morocc\\p{L}*|maroc\\p{L}*|rabat|casablanca|marrakech|marrakesh|tanger|tangier'),
  NG: nameWords('nigeria\\p{L}*|nig[ée]ria\\p{L}*|lagos|abuja'),
  GH: nameWords('ghana\\p{L}*|ghan[ée]en\\p{L}*|accra|kumasi'),
  SN: nameWords('senegal\\p{L}*|s[ée]n[ée]gal\\p{L}*|dakar'),
  CI: nameWords("ivory coast|c[ôo]te d['’ ]ivoire|ivorian\\p{L}*|ivoirien\\p{L}*|abidjan|yamoussoukro"),
  CM: nameWords('cameroon\\p{L}*|cameroun\\p{L}*|yaound[ée]|douala'),
  ZA: nameWords("south africa\\p{L}*|afrique du sud|sud-africain\\p{L}*|johannesburg|cape town|pretoria|durban|springboks?|proteas|bafana"),
  ZW: nameWords('zimbabwe\\p{L}*|harare|bulawayo'),
}
/** "SA" in capitals is how South Africa's own press writes the country ("SA condemns US strikes on Cuba"). Capitals only. */
const SA = nameWords('SA', 'u')

/**
 * May a headline from this list be shown on the Africa desk? The desk's own list, yes (its search
 * is in titles already). An African edition's: only when its title names an African country or
 * the continent (COUNTRY_WORDS), not merely its description. Any other list: yes, unchanged.
 */
export function onAfricaDesk(listKey: string | null | undefined, item: { title: string }): boolean {
  const code = listKey ? listCountry(listKey) : null
  if (!code || !COUNTRY_WORDS[code]) return true
  // Its own country first (the likeliest), the continent, then any other African country ("…express concern over Sudan", from Egypt's list).
  if (COUNTRY_WORDS[code].test(item.title) || AFRICA_WORDS.test(item.title) || (code === 'ZA' && SA.test(item.title))) return true
  for (const other in COUNTRY_WORDS) if (other !== code && COUNTRY_WORDS[other].test(item.title)) return true
  return false
}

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
  // The same cut inside brackets: "WWE Raw (Dec. 28-26): Special Start Time…" arrives as "26): Special Start Time…".
  // The sign: the first word closes a bracket that it never opened.
  if (/^[^\s([]*[)\]]/.test(first)) return true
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
  return NOT_AN_ARTICLE.test(i.title.trim()) || cutTitle(i.title) || sourceBlocked(i) || ALWAYS_BLOCKED.test(i.title) || ALWAYS_BLOCKED.test(i.url) || GAMBLING.test(`${i.title} ${i.url} ${i.source.name ?? ''} ${i.source.url ?? ''}`) || blocked.some((b) => t.includes(b))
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
    // Whatever is stored: a title the index cut mid-word says so (wholeTitle).
    title: wholeTitle(i.title, i.url),
    url: i.url,
    // The outlet's address is shown as a link: http(s) only, whatever was stored.
    source: { name: i.source?.name ?? null, url: typeof i.source?.url === 'string' && /^https?:\/\//i.test(i.source.url) ? i.source.url : null },
    publishedAt: i.publishedAt ?? null,
    lang: i.lang ?? null,
    // Whatever is stored: a placeholder, a repeat of the title or a promotional tail never leaves (tidyDescription).
    description: typeof i.description === 'string' ? describe(i.description, { title: i.title, source: i.source?.name, url: i.url }) : null,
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
      title: wholeTitle(a.title, a.url),
      url: a.url,
      source: { name: a.source.name, url: a.source.url },
      publishedAt: a.publishedAt,
      lang: a.lang,
      description: describe(a.description, { title: a.title, source: a.source.name, url: a.url }),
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
