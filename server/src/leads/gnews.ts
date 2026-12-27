/**
 * GNews (gnews.io), API v4. Self-contained on purpose: no config, no database, nothing from the
 * leads engine, so the same code can serve something else later (a list of headlines that links
 * out to their sources, say). The caller passes the key. The leads engine reads it through
 * providers.ts. One plain request from the server per query; nothing about any reader is sent.
 * The key travels in the X-Api-Key header (docs.gnews.io/openapi.yaml, securitySchemes
 * ApiKeyHeader), never in the URL, so it does not end up in logs.
 *
 *   GET https://gnews.io/api/v4/top-headlines?category=business&country=ke&max=10&nullable=description,content,image
 *   GET https://gnews.io/api/v4/search?q=%22Rwanda%22&in=title,description&sortby=publishedAt&max=10&nullable=…
 *
 * Documented answer:
 *   { totalArticles, articles: Article[], information?: {…}, articlesRemovedFromResponse?: n }
 *   Article: { id, title, description | null, content | null, url, image | null,
 *              publishedAt "2026-11-27T08:15:00Z", lang, source: { id, name, url, country } }
 *   Error:   { errors: ["message"] } or { errors: { q: "message" } }, with HTTP
 *            400 missing or malformed key, or a bad query   401 the key matches no account
 *            403 email not verified, or the daily quota is used up
 *            429 more than 1 request a second (Free) or 10 (paid)   500/503 try again later
 *
 * top-headlines takes a country only from its own list (GNEWS_HEADLINE_COUNTRIES; in Africa: bw eg
 * et gh ke ma na ng sn za tz ug zw), search from a shorter one (in Africa only eg). For any other
 * country, gnewsCountryRequest searches for its name (q="Rwanda") without a country.
 *
 * What is kept from an article is deliberately small (parseGNews): id, title, a description cut
 * to 300 characters, link, time, language and source. `content` (the article's text) is read only
 * when a caller asks (`content: n`), and then only so the caller can cut a short, credited
 * excerpt from its opening (headlines/lists.ts, excerptOf). The text itself is not stored or
 * served, with one exception: an outlet whose permission the site holds and has listed
 * (HEADLINES_FULL_TEXT_SOURCES; headlines/lists.ts, bodyOf). The leads never ask. The image link is kept only when a caller asks (the public
 * headlines do, behind HEADLINES_IMAGES; the leads never do). Without `nullable`, GNews drops
 * articles with no description, content or image, so every request sets it.
 *
 * `content` costs nothing extra: it is a field of every article in the same answer. Paid plans
 * get the full text by default; the Free plan (or `truncate=content`) gets its first 250
 * characters followed by "[+1234 chars]" (gnews.io/docs, top-headlines and search endpoints).
 *
 * Plans: Free is 100 requests a day, 10 articles a request, 1 request a second, 12 hours late,
 * and NON-COMMERCIAL use only. The live site uses a paid plan (Essential: 1,000 a day, 25
 * articles a request, 10 a second, real time, full content, commercial use). GNews's terms give no
 * rights in the articles themselves ("A paid subscription does not grant you any rights in
 * third-party content", gnews.io/terms 3.3; they "remain the property of their respective owners",
 * 5.2), so the full content is kept only for outlets that have given the site their permission;
 * for every other outlet, at most a short excerpt of its opening.
 *
 * The daily quota belongs to the account, not to one feature: callers count their requests with
 * usage.ts under "gnews" or "gnews:<feature>", so they can share it.
 */
import { DayLimit, KeyRefused, RateLimited, clip, httpUrl, plain, str } from './common'

export const GNEWS_PROVIDER = 'gnews'
export const GNEWS_BASE = 'https://gnews.io/api/v4/'
export const GNEWS_DESCRIPTION_MAX = 300
/** The most of an article's `content` a caller may ask to read (GNewsParseOptions.content). */
export const GNEWS_CONTENT_MAX = 60000
const TITLE_MAX = 300
/** GNews's own limit on `q`. */
export const GNEWS_Q_MAX = 200
/** Requests from this process start at least this far apart: well inside paid plans' 10 a second. */
export const GNEWS_MIN_GAP_MS = 250

export const GNEWS_CATEGORIES = ['general', 'world', 'nation', 'business', 'technology', 'entertainment', 'sports', 'science', 'health'] as const
export type GNewsCategory = (typeof GNEWS_CATEGORIES)[number]
/** Countries top-headlines accepts (docs.gnews.io/openapi.yaml, `country` enum). */
export const GNEWS_HEADLINE_COUNTRIES = new Set('ar au at bd be bw br bg ca cl cn co cu cz eg ee et fi fr de gh gr hk hu in id ie il it jp ke lv lb lt my mx ma na nl nz ng no pk pe ph pl pt ro ru sa sn sg sk si za kr es se ch tw tz th tr ug ua ae gb us ve vn zw'.split(' '))
/** Countries search accepts (the same file): in Africa, only eg. */
export const GNEWS_SEARCH_COUNTRIES = new Set('ar au bd br ca cn co eg fr de gr hk in id ie il it jp my mx nl no pk pe ph pt ro ru sg es se ch tw tr ua gb us'.split(' '))

/** What to search for a country GNews has no headlines for: its name as we write it, and as others do. */
const SEARCH_NAMES: Record<string, string> = {
  cd: '"DR Congo" OR "DRC" OR "RDC" OR "Democratic Republic of the Congo"',
  ci: '"Ivory Coast" OR "Côte d\'Ivoire" OR "Cote d\'Ivoire"',
  cm: '"Cameroon" OR "Cameroun"',
  ss: '"South Sudan" OR "Soudan du Sud"',
}

/**
 * The request for one country's news: its top headlines where GNews has them, otherwise a search
 * for its name in titles and descriptions, newest first. `name` is the country's name in English.
 */
export function gnewsCountryRequest(code: string, name: string | undefined, opts: { category?: GNewsCategory; lang?: string; max?: number; search?: boolean } = {}): GNewsRequest | null {
  const country = code.toLowerCase()
  // `search`: news that names the country, even where GNews has a country feed (its feeds hold any
  // outlet it files under the country, whatever the story is about).
  if (!opts.search && GNEWS_HEADLINE_COUNTRIES.has(country)) return { endpoint: 'top-headlines', country, category: opts.category, lang: opts.lang, max: opts.max }
  const q = SEARCH_NAMES[country] ?? (name ? `"${name.replace(/"/g, '')}"` : '')
  return q ? { endpoint: 'search', q, in: ['title', 'description'], sortby: 'publishedAt', lang: opts.lang, max: opts.max } : null
}

export type GNewsRequest =
  | { endpoint: 'top-headlines'; category?: GNewsCategory; country?: string; lang?: string; q?: string; max?: number }
  | { endpoint: 'search'; q: string; country?: string; lang?: string; in?: ('title' | 'description' | 'content')[]; sortby?: 'publishedAt' | 'relevance'; max?: number }

export type GNewsArticle = {
  id: string
  title: string
  /** Its short summary, never its text. Null when there is none, or when it only repeats the title. */
  description: string | null
  url: string
  publishedAt: string | null
  lang: string | null
  source: { id: string | null; name: string | null; url: string | null; country: string | null }
  /** The publisher's picture, as a link (http or https only). Present only when the caller asks for it (`image: true`). */
  image?: string | null
  /**
   * The opening of the article's text as GNews sent it, tags removed, paragraphs kept as blank
   * lines, read at most `content` characters. Present only when the caller asks. For cutting an
   * excerpt from; never stored or served as it is.
   */
  content?: string | null
  /** How long the whole article's text is, when GNews's answer tells (the text itself, or its "[+N chars]" tail). */
  contentLength?: number | null
  /**
   * True when `content` above is the whole article as GNews sent it: not cut by GNews ("[+N chars]",
   * a trailing "…") and not cut by the `content` limit the caller gave. Only then may a caller that
   * holds the outlet's permission keep it as the article's text (headlines/lists.ts, bodyOf).
   */
  contentComplete?: boolean
}

/**
 * What a caller keeps beyond the default. The leads use the default: a description cut to 300
 * characters and no image. The public headlines ask for a longer description (they trim it on a
 * sentence themselves), the image link, and the opening of `content` to cut an excerpt from.
 */
export type GNewsParseOptions = { descriptionMax?: number; image?: boolean; content?: number }

/** GNews's `content` as plain text: tags and entities removed, paragraphs kept as blank lines. Exported for the check. */
export function plainParagraphs(v: unknown): string {
  return str(v)
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>|<\s*\/\s*(p|div|li|h[1-6]|blockquote)\s*>/gi, '\n\n')
    .split(/\r?\n\s*\r?\n|\r?\n/)
    .map((p) => plain(p))
    .filter(Boolean)
    .join('\n\n')
}

/* ---------- Errors ---------- */

/** GNews's `errors`, as one line: a list of messages, or { param: message }. */
function errorText(body: any) {
  const e = body?.errors
  const parts = Array.isArray(e) ? e.map(str) : e && typeof e === 'object' ? Object.entries(e).map(([k, v]) => `${k}: ${str(v)}`) : typeof e === 'string' ? [e] : []
  return parts.filter(Boolean).join('; ')
}

/** The error a GNews answer stands for, or null when it is a good answer. */
export function gnewsError(httpStatus: number, body: any, retryAfter?: string | null): Error | null {
  const failed = httpStatus >= 400 || (body && typeof body === 'object' && 'errors' in body && !Array.isArray(body?.articles))
  if (!failed) return null
  const message = errorText(body) || `answered ${httpStatus}`
  const text = `GNews ${httpStatus}: ${message}`.slice(0, 300)
  // 403 is either the day's quota or an account whose email is not verified.
  if (/quota|requests? (per|a) day|daily/i.test(message)) return new DayLimit(text)
  if (httpStatus === 429) {
    const s = Number(retryAfter)
    return new RateLimited(text, Number.isFinite(s) && s > 0 ? s : undefined)
  }
  // "Retry with backoff": the engine pauses the provider (5 minutes, doubling) rather than ask again at once.
  if (httpStatus === 500 || httpStatus === 502 || httpStatus === 503 || httpStatus === 504) return new RateLimited(`${text} (service unavailable)`)
  if (httpStatus === 401 || httpStatus === 403) return new KeyRefused(text)
  if (httpStatus === 400 && /api ?key|apikey|x-api-key/i.test(message)) return new KeyRefused(text)
  return new Error(text)
}

/* ---------- Requests ---------- */

/** The query string for one request. Never the key. Exported for the check script. */
export function gnewsParams(req: GNewsRequest) {
  const p = new URLSearchParams()
  const q = (req.q ?? '').trim()
  if (req.endpoint === 'search' && !q) throw new Error('GNews search needs q')
  if (q.length > GNEWS_Q_MAX) throw new Error(`GNews q is longer than ${GNEWS_Q_MAX} characters`)
  if (q) p.set('q', q)
  if (req.endpoint === 'top-headlines' && req.category) p.set('category', req.category)
  if (req.endpoint === 'search') {
    if (req.in?.length) p.set('in', req.in.join(','))
    if (req.sortby) p.set('sortby', req.sortby)
  }
  if (req.lang && /^[a-z]{2}$/.test(req.lang)) p.set('lang', req.lang)
  if (req.country && /^[a-z]{2}$/i.test(req.country)) p.set('country', req.country.toLowerCase())
  p.set('max', String(Math.max(1, Math.min(100, Math.floor(req.max ?? 25)))))
  // Without this, articles with no description, content or image are left out of the answer.
  p.set('nullable', 'description,content,image')
  return p
}

export const gnewsUrl = (req: GNewsRequest) => `${GNEWS_BASE}${req.endpoint}?${gnewsParams(req)}`

/* ---------- Answers ---------- */

/** "2026-11-27T08:15:00Z" (always UTC), as an ISO string, or null. */
function isoTime(v: unknown) {
  const s = str(v).trim()
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** The opening of `content` (at most `max` characters) and the whole article's length when the answer tells it. */
function readContent(v: unknown, max: number): { content: string | null; contentLength: number | null; contentComplete: boolean } {
  const text = plainParagraphs(v)
  if (!text) return { content: null, contentLength: null, contentComplete: false }
  // Cut by GNews: "… [+1234 chars]" says how much more there is.
  const tail = text.match(/\[\+?(\d+)\s*chars?\]\s*$/i)
  const body = tail ? text.slice(0, tail.index).trim() : text
  // "…" or "..." at the very end: cut somewhere, by an unknown amount.
  const cut = !tail && /(…|\.\.\.)\s*$/.test(body)
  const limit = Math.max(1, Math.min(GNEWS_CONTENT_MAX, max))
  return { content: body.replace(/\s*(\[\s*(…|\.\.\.)\s*\]|…|\.\.\.)\s*$/, '').slice(0, limit) || null, contentLength: tail ? body.length + Number(tail[1]) : cut ? null : body.length, contentComplete: !tail && !cut && body.length <= limit }
}

/** The documented answer, as articles. Anything without a title or a web link is skipped. */
export function parseGNews(body: any, opts: GNewsParseOptions = {}): { articles: GNewsArticle[]; skipped: number; total: number } {
  const descriptionMax = Math.max(1, Math.min(2000, opts.descriptionMax ?? GNEWS_DESCRIPTION_MAX))
  const list: any[] = Array.isArray(body?.articles) ? body.articles : []
  const articles: GNewsArticle[] = []
  const seen = new Set<string>()
  let skipped = 0
  for (const a of list) {
    const url = httpUrl(a?.url)
    const title = clip(plain(a?.title), TITLE_MAX)
    if (!url || title.length < 4 || seen.has(url)) {
      skipped++
      continue
    }
    seen.add(url)
    const description = clip(plain(a?.description), descriptionMax)
    const lang = str(a?.lang).trim().toLowerCase()
    const country = str(a?.source?.country).trim().toLowerCase()
    articles.push({
      // GNews documents an id; without one, the link stands in.
      id: str(a?.id).trim().slice(0, 100) || url.slice(0, 100),
      title,
      description: description && description !== title ? description : null,
      url,
      publishedAt: isoTime(a?.publishedAt),
      lang: /^[a-z]{2,3}$/.test(lang) ? lang : null,
      source: {
        id: str(a?.source?.id).trim().slice(0, 100) || null,
        name: plain(a?.source?.name).slice(0, 120) || null,
        url: httpUrl(a?.source?.url),
        country: /^[a-z]{2}$/.test(country) ? country : null,
      },
      ...(opts.image ? { image: httpUrl(a?.image) } : {}),
      ...(opts.content ? readContent(a?.content, opts.content) : {}),
    })
  }
  const total = Number(body?.totalArticles)
  return { articles, skipped, total: Number.isFinite(total) ? total : articles.length }
}

/* ---------- One request ---------- */

// Requests from this process start at least `gapMs` apart (1000 on the Free plan), whoever makes them.
let nextSlot = 0
async function pace(gapMs: number) {
  const now = Date.now()
  const at = Math.max(now, nextSlot)
  nextSlot = at + Math.max(0, gapMs)
  if (at > now) await new Promise((r) => setTimeout(r, at - now))
}

/** One request: the first page only. Throws RateLimited, DayLimit, KeyRefused or Error. */
export async function fetchGNews(req: GNewsRequest, apiKey: string, { timeoutMs = 15000, gapMs = GNEWS_MIN_GAP_MS, parse = {} as GNewsParseOptions } = {}) {
  if (!apiKey) throw new KeyRefused('No GNews key')
  await pace(gapMs)
  const res = await fetch(gnewsUrl(req), { headers: { 'X-Api-Key': apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
  const body: any = await res.json().catch(() => null)
  const problem = gnewsError(res.status, body, res.headers.get('retry-after'))
  if (problem) throw problem
  if (!body || !Array.isArray(body.articles)) throw new Error('unexpected answer (no articles)')
  return parseGNews(body, parse)
}
