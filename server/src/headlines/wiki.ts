/**
 * Background for a headline's page: Wikipedia's own summary (CC BY-SA 4.0, credited and linked) of
 * the headline's country and of names in the headline that are exact Wikipedia article titles.
 *
 * Conservative on purpose: a candidate is the country, or a run of two to four capitalised words
 * in the title (not the title's first word alone, not all-capitals shouting). It is used only when
 * Wikipedia has an article with exactly that title: no redirects, no disambiguation pages, no
 * search. Each answer (found or not) is kept a week (wiki_summaries); at most three lookups per
 * page, inside NEWS_WIKIPEDIA_BUDGET a day. Nothing confident: nothing shown.
 */
import { getCountry } from '../../../src/data/geo'
import { config } from '../config'
import { one, q } from '../db'
import { spend } from './publisher'

export type Background = { title: string; extract: string; description: string | null; url: string; licence: { name: string; url: string } }
const LICENCE = { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' }
const EXTRACT_MAX = 1200

const SMALL = new Set(['of', 'de', 'du', 'des', 'la', 'le', 'les', 'al', 'el', 'bin', 'van', 'von', 'da', 'do', 'dos', 'der'])
// Capitalised words that open many headlines and are not names.
const NOT_NAMES = new Set(['Breaking', 'Live', 'Watch', 'Update', 'Updates', 'Exclusive', 'Opinion', 'Analysis', 'Explainer', 'Video', 'Photos', 'Report', 'News', 'Why', 'How', 'What', 'When', 'Who', 'Where', 'The', 'A', 'An', 'In', 'On', 'At', 'After', 'Before', 'As', 'New', 'Top', 'Latest', 'Here', 'This', 'That', 'These', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'President', 'Minister', 'Prime', 'Mr', 'Mrs', 'Ms', 'Dr', 'Says', 'Said'])

/**
 * Names worth looking up in a headline: runs of 2–4 capitalised words (small joining words such
 * as "of" allowed inside), most specific first. Exported for the check.
 */
export function namesIn(title: string): string[] {
  // Headlines Set In Title Case say nothing about which words are names.
  const words = title.replace(/[‘’]/g, "'").split(/\s+/).filter(Boolean)
  // Title Case: no ordinary lower-case word of four letters or more anywhere.
  if (words.length >= 5 && !words.some((w) => /^\p{Ll}[\p{L}'-]{3,}/u.test(w))) return []
  const tokens = title
    .replace(/[“”"«»()[\]]/g, ' | ')
    .replace(/[:;,!?–—]|\s-\s/g, ' | ')
    .replace(/'s\b|’s\b/g, '')
    .split(/\s+/)
    .filter(Boolean)
  const out: string[] = []
  let run: string[] = []
  const flush = () => {
    while (run.length && SMALL.has(run[run.length - 1].toLowerCase())) run.pop()
    while (run.length && NOT_NAMES.has(run[0])) run.shift()
    const real = run.filter((w) => !SMALL.has(w.toLowerCase()))
    if (real.length >= 2 && run.length <= 5 && !run.some((w) => w.length > 2 && w === w.toUpperCase() && /\p{L}{3}/u.test(w) && !/^[A-Z]{2,5}$/.test(w))) out.push(run.join(' '))
    run = []
  }
  for (const raw of tokens) {
    if (raw === '|') {
      flush()
      continue
    }
    const w = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, '').replace(/\.$/, '')
    if (!w) {
      flush()
      continue
    }
    if (/^\p{Lu}[\p{L}\p{M}'.-]*$/u.test(w)) run.push(w)
    else if (run.length && SMALL.has(w.toLowerCase())) run.push(w)
    else flush()
  }
  flush()
  return [...new Set(out)].sort((a, b) => b.split(' ').length - a.split(' ').length).slice(0, 4)
}

/** The candidates for one headline: names in the title first, then its country. At most three. Exported for the check. */
export function pickEntities(title: string, country: string | null): string[] {
  const place = country ? getCountry(country) : null
  const names = namesIn(title).filter((n) => !place || n.toLowerCase() !== place.name.toLowerCase())
  const list = [...names.slice(0, 2), ...(place && place.code !== 'INT' ? [place.name] : [])]
  return [...new Set(list)].slice(0, 3)
}

/** Whether a page summary from Wikipedia is an exact, ordinary article for this name. Exported for the check. */
export function acceptSummary(name: string, s: any): boolean {
  if (!s || s.type !== 'standard') return false
  const norm = (x: string) => x.replace(/_/g, ' ').trim().toLowerCase()
  const titles = [s.title, s.titles?.normalized, s.titles?.canonical].filter((t) => typeof t === 'string').map(norm)
  if (!titles.includes(norm(name))) return false
  if (typeof s.extract !== 'string' || s.extract.length < 40) return false
  if (/may refer to|peut désigner/i.test(s.extract)) return false
  return true
}

const userAgent = () => (process.env.WEB_TRENDS_USER_AGENT ? config.webTrendsUserAgent : config.newsDetails.userAgent)

async function lookup(name: string): Promise<Background | null> {
  const key = `en:${name}`.slice(0, 300)
  const known = await one<{ found: boolean; title: string; extract: string; description: string | null; url: string }>(
    `SELECT found, title, extract, description, url FROM wiki_summaries WHERE key = $1 AND fetched_at > now() - interval '7 days'`,
    [key]
  )
  if (known) return known.found ? { title: known.title, extract: known.extract, description: known.description, url: known.url, licence: LICENCE } : null
  if (!(await spend('wikipedia'))) return null
  let found: Background | null = null
  try {
    // redirect=false: a name that is only a redirect is not an exact title, and is not used.
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name.replace(/ /g, '_'))}?redirect=false`, {
      headers: { 'User-Agent': userAgent(), Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    })
    if (res.status === 200) {
      const s: any = await res.json()
      if (acceptSummary(name, s)) {
        const extract = s.extract.length > EXTRACT_MAX ? s.extract.slice(0, EXTRACT_MAX - 1).replace(/\s+\S*$/, '') + '…' : s.extract
        const url = typeof s.content_urls?.desktop?.page === 'string' && /^https:\/\/[a-z-]+\.wikipedia\.org\//.test(s.content_urls.desktop.page) ? s.content_urls.desktop.page : `https://en.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`
        found = { title: String(s.title).slice(0, 200), extract, description: typeof s.description === 'string' ? s.description.slice(0, 200) : null, url, licence: LICENCE }
      }
    } else if (res.status >= 500 || res.status === 429) {
      return null // try again another time; do not remember a failure as "no article"
    }
  } catch {
    return null
  }
  await q(
    `INSERT INTO wiki_summaries (key, found, title, extract, description, url, fetched_at) VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (key) DO UPDATE SET found = EXCLUDED.found, title = EXCLUDED.title, extract = EXCLUDED.extract, description = EXCLUDED.description, url = EXCLUDED.url, fetched_at = now()`,
    [key, !!found, found?.title ?? null, found?.extract ?? null, found?.description ?? null, found?.url ?? null]
  ).catch(() => {})
  return found
}

/** Up to three summaries for a headline. Never throws; empty when nothing is certain. */
export async function background(title: string, country: string | null): Promise<Background[]> {
  if (!config.newsDetails.on) return []
  const out: Background[] = []
  for (const name of pickEntities(title, country)) {
    const b = await lookup(name).catch(() => null)
    if (b && !out.some((x) => x.title === b.title)) out.push(b)
  }
  return out
}
