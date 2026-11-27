/**
 * NewsData.io, read for leads only (see engine.ts). One plain request from the server per query;
 * nothing about any reader is sent. The key travels in the X-ACCESS-KEY header, never in the URL,
 * so it does not end up in logs.
 *
 *   GET https://newsdata.io/api/1/latest?country=rw,ke&category=business&language=en,fr&removeduplicate=1
 *
 * Documented answer (v1, newsdata.io/openapi.json):
 *   { status: "success", totalResults, results: Article[], nextPage: string | null }
 *   Article: { article_id, title, link, description, content, pubDate "YYYY-MM-DD HH:MM:SS",
 *              pubDateTZ "UTC", source_id, source_name, source_url, source_icon, country: string[],
 *              category: string[], language: string, duplicate: boolean, … } — anything but
 *              article_id may be null.
 *   Error:   { status: "error", results: { message, code } }, with HTTP 400/401/403/422/429/5xx.
 *
 * What is kept from an article is deliberately small (parseLatest): title, a description cut to
 * 300 characters, source, link, time, countries, categories, language. Never `content`, images,
 * creators or keywords: leads are pointers for editors to report from, not text to reuse.
 */
import { createHash } from 'node:crypto'

import { COUNTRIES } from '../../../src/data/geo'
import { config } from '../config'

export const PROVIDER = 'newsdata'
export const ENDPOINT = 'https://newsdata.io/api/1/latest'
export const DESCRIPTION_MAX = 300
const TITLE_MAX = 300

export type Desk = 'world' | 'africa' | 'business' | 'tech' | 'climate' | 'health' | 'culture' | 'sport'
export const DESKS: Desk[] = ['world', 'africa', 'business', 'tech', 'climate', 'health', 'culture', 'sport']

export type Lead = {
  articleId: string
  linkHash: string
  title: string
  description: string | null
  sourceId: string | null
  sourceName: string | null
  sourceUrl: string | null
  link: string
  publishedAt: string | null
  countries: string[]
  categories: string[]
  language: string | null
  desk: Desk
}

export type Query = { countries: string[]; categories: string[] | null; languages: string[] }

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

/**
 * NewsData answers problems as { status: "error", results: { message, code } }. Codes seen in
 * the documentation: Unauthorized, AccessDenied, TooManyRequests, RateLimitExceeded,
 * ApiKeyLimitExceeded, UnsupportedParameter, MalformedQuery, InvalidRequest…
 */
export function newsDataError(httpStatus: number, body: any, retryAfter?: string | null): Error | null {
  const failed = body?.status === 'error' || httpStatus >= 400
  if (!failed) return null
  const r = body?.results
  const code = typeof r?.code === 'string' ? r.code : ''
  const message = (typeof r?.message === 'string' ? r.message : typeof r === 'string' ? r : '') || `answered ${httpStatus}`
  const text = `${code ? `${code}: ` : ''}${message}`.slice(0, 300)
  if (/ApiKeyLimitExceeded|credit|daily limit|limit for the day|quota/i.test(`${code} ${message}`)) return new DayLimit(text)
  if (httpStatus === 429 || /TooManyRequests|RateLimit/i.test(code)) {
    const s = Number(retryAfter)
    return new RateLimited(text, Number.isFinite(s) && s > 0 ? s : undefined)
  }
  if (httpStatus === 401 || httpStatus === 403 || /Unauthori[sz]ed|AccessDenied|apikey|api key/i.test(`${code} ${message}`)) return new KeyRefused(text)
  return new Error(text)
}

/* ---------- Tidying ---------- */

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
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

const httpUrl = (v: unknown) => {
  const s = str(v).trim()
  if (!/^https?:\/\//i.test(s) || s.length > 1000) return null
  try {
    return new URL(s).toString()
  } catch {
    return null
  }
}

/** The same article reached through two queries, or with tracking added, is one lead. */
export function linkHash(link: string) {
  let key = link
  try {
    const u = new URL(link)
    for (const p of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|cmp$)/i.test(p)) u.searchParams.delete(p)
    u.hash = ''
    key = `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`
  } catch {
    /* hash as given */
  }
  return createHash('sha256').update(key).digest('hex')
}

/** "2026-11-27 08:15:00" in UTC (pubDateTZ), or an ISO string. */
export function pubDate(v: unknown, tz?: unknown) {
  const s = str(v).trim()
  if (!s) return null
  const zone = str(tz).trim().toUpperCase()
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(:\d{2})?)$/)
  // Without a zone of its own the time is UTC: we never ask for another time zone.
  const d = new Date(m ? `${m[1]}T${m[2]}${m[3] ? '' : ':00'}${!zone || zone === 'UTC' ? 'Z' : ''}` : s)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const NAMES: Record<string, string> = Object.fromEntries(COUNTRIES.filter((c) => c.code !== 'INT').map((c) => [c.name.toLowerCase(), c.code]))
Object.assign(NAMES, {
  'democratic republic of the congo': 'CD', 'dr congo': 'CD', 'congo, the democratic republic of the': 'CD',
  'ivory coast': 'CI', "cote d'ivoire": 'CI', 'côte d\'ivoire': 'CI', 'côte d’ivoire': 'CI',
  'united states of america': 'US', 'usa': 'US', 'uk': 'GB', 'england': 'GB', 'turkey': 'TR', 'uae': 'AE', 'korea': 'KR', 'republic of korea': 'KR',
})
/** NewsData gives countries as names ("rwanda") or codes ("rw"). Codes out, upper case. Unknown names are dropped. */
export function countryCodes(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []
  const out = new Set<string>()
  for (const raw of list) {
    const s = str(raw).trim().toLowerCase()
    if (/^[a-z]{2}$/.test(s)) out.add(s.toUpperCase())
    else if (NAMES[s]) out.add(NAMES[s])
  }
  return [...out].slice(0, 12)
}

const LANGS: Record<string, string> = { english: 'en', french: 'fr', swahili: 'sw', arabic: 'ar', portuguese: 'pt', spanish: 'es', german: 'de', kinyarwanda: 'rw', amharic: 'am', hausa: 'ha', yoruba: 'yo', zulu: 'zu', afrikaans: 'af', somali: 'so' }
export function languageCode(v: unknown) {
  const s = str(Array.isArray(v) ? v[0] : v).trim().toLowerCase()
  if (/^[a-z]{2,3}$/.test(s)) return s
  return LANGS[s] ?? (s ? s.slice(0, 20) : null)
}

const AFRICA = new Set(COUNTRIES.filter((c) => c.region === 'Africa').map((c) => c.code))
/**
 * The desk a lead most likely belongs to, from NewsData's categories. Only a suggestion for
 * filtering; the editor decides. General news about an African country goes to the Africa desk.
 */
export function deskFor(categories: string[], countries: string[]): Desk {
  const has = (...c: string[]) => c.some((x) => categories.includes(x))
  if (has('sports')) return 'sport'
  if (has('business')) return 'business'
  if (has('technology', 'science')) return 'tech'
  if (has('environment')) return 'climate'
  if (has('health')) return 'health'
  if (has('entertainment', 'lifestyle', 'food', 'tourism')) return 'culture'
  if (countries.some((c) => AFRICA.has(c))) return 'africa'
  return 'world'
}

/** The documented /latest answer, as leads. Anything without an id, a title or a web link is skipped. */
export function parseLatest(body: any): { leads: Lead[]; skipped: number; nextPage: string | null } {
  const results: any[] = Array.isArray(body?.results) ? body.results : []
  const leads: Lead[] = []
  const seen = new Set<string>()
  let skipped = 0
  for (const a of results) {
    const articleId = str(a?.article_id).trim().slice(0, 100)
    const link = httpUrl(a?.link)
    const title = clip(plain(a?.title), TITLE_MAX)
    if (!articleId || !link || title.length < 4 || a?.duplicate === true) {
      skipped++
      continue
    }
    const hash = linkHash(link)
    if (seen.has(hash)) {
      skipped++
      continue
    }
    seen.add(hash)
    const description = clip(plain(a?.description), DESCRIPTION_MAX)
    const categories = (Array.isArray(a?.category) ? a.category : typeof a?.category === 'string' ? [a.category] : []).map((c: unknown) => str(c).trim().toLowerCase()).filter((c: string) => /^[a-z_ -]{2,30}$/.test(c)).slice(0, 6)
    const countries = countryCodes(a?.country)
    leads.push({
      articleId,
      linkHash: hash,
      title,
      // Never the same as the title, and never the article's text: only its short summary.
      description: description && description !== title ? description : null,
      sourceId: str(a?.source_id).trim().slice(0, 100) || null,
      sourceName: plain(a?.source_name).slice(0, 120) || null,
      sourceUrl: httpUrl(a?.source_url),
      link,
      publishedAt: pubDate(a?.pubDate, a?.pubDateTZ),
      countries,
      categories,
      language: languageCode(a?.language),
      desk: deskFor(categories, countries),
    })
  }
  return { leads, skipped, nextPage: typeof body?.nextPage === 'string' && body.nextPage ? body.nextPage : null }
}

/** The query string for one query. Exported for the check script. */
export function queryParams(query: Query) {
  const params: Record<string, string> = { country: query.countries.slice(0, 5).join(','), removeduplicate: '1' }
  if (query.categories?.length) params.category = query.categories.slice(0, 5).join(',')
  if (query.languages.length) params.language = query.languages.slice(0, 5).join(',')
  return new URLSearchParams(params)
}

/** One request: the first page only (up to 10 articles on the free plan, one credit). */
export async function fetchLatest(query: Query) {
  const res = await fetch(`${ENDPOINT}?${queryParams(query)}`, { headers: { 'X-ACCESS-KEY': config.leads.apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
  const body: any = await res.json().catch(() => null)
  const problem = newsDataError(res.status, body, res.headers.get('retry-after'))
  if (problem) throw problem
  if (body?.status !== 'success') throw new Error('unexpected answer (no status "success")')
  return parseLatest(body)
}
