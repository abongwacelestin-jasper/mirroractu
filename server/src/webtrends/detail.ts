/**
 * More on one trend: everything its source already gave us about it, gathered from the stored
 * lists, plus what Wikipedia says about a most-read article. Asked for when a reader opens "More
 * on this trend" (GET /api/v1/web-trends/detail?source=…&title=…).
 *
 *   places     every country's list the trend is on, with that country's own figure (searches,
 *              views, outlets) and the age of that list;
 *   articles   Google: the news items it lists for the search (title, outlet, link; a snippet when
 *              Google sends one). GDELT: the reports it grouped into the story, one per outlet,
 *              with the time GDELT saw each;
 *   onSite     other outlets' headlines kept on MirrorActu that are about the trend (each has a
 *              page here), with the outlet's own short description;
 *   wiki       Wikipedia readings only: Wikipedia's own summary of the article (CC BY-SA 4.0);
 *   views      Wikipedia readings only: the article's daily views over the last two weeks
 *              (Wikimedia's pageviews API, people only, not bots).
 *
 * Only what the sources return: Google's feed has no history and no related searches; GDELT's
 * article list has no tone. Nothing here is computed beyond adding the places up. The two
 * Wikipedia requests are made at most once per article (the summary is kept a week, the views
 * twelve hours) and count against NEWS_WIKIPEDIA_BUDGET.
 */
import { getCountry } from '../../../src/data/geo'
import { cached } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { trendMatches } from '../headlines/details'
import { type ItemRow, headlinesOn, imagesOn, rowItem } from '../headlines/engine'
import { type HeadlineItem, cleanItems } from '../headlines/lists'
import { spend } from '../headlines/publisher'
import { blockedTerms, clean, trendKey } from './engine'
import { storedPictures, wantPicture } from './picture'
import { type TrendArticle, type WebTrend, TREND_ARTICLES, sameStory, sourceById } from './sources'

export type TrendPlace = { code: string; name: string; note: string; weight: number; rank?: number; fetchedAt: string | null }
export type TrendDetail = {
  source: string
  label: string
  credit: { name: string; url: string }
  title: string
  url: string
  /** The newest list it is on. */
  fetchedAt: string | null
  /** The source's measure: searches added up over the countries (Google, "at least"); Wikipedia's views, worldwide when it has a worldwide list, otherwise added up over the countries; 0 for GDELT (see outlets). */
  weight: number
  startedAt: string | null
  outlets: number | null
  reports: number | null
  places: TrendPlace[]
  articles: TrendArticle[]
  onSite: HeadlineItem[]
  /**
   * A picture for the trend when no kept headline has one: the picture the outlet's own article
   * declares, for one of the articles the source lists (picture.ts). The address is the outlet's;
   * `url`, `title` and `publisher` are that article's, for the credit. Null until it has been read.
   */
  picture?: { image: string; url: string; title: string; publisher: string } | null
  wiki: { title: string; extract: string; description: string | null; url: string; licence: { name: string; url: string } } | null
  views: { project: string; days: { date: string; views: number }[]; credit: { name: string; url: string } } | null
}

const LICENCE = { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' }
const VIEWS_CREDIT = { name: 'Wikimedia pageviews', url: 'https://pageviews.wmcloud.org' }
const EXTRACT_MAX = 1200
const userAgent = () => (process.env.WEB_TRENDS_USER_AGENT ? config.webTrendsUserAgent : config.newsDetails.userAgent)

/** "https://en.wikipedia.org/wiki/Kenya" → { project: "en.wikipedia", article: "Kenya" }. Exported for the check. */
export function wikiArticle(url: string): { project: string; article: string } | null {
  const m = url.match(/^https:\/\/([a-z-]{2,12}\.wikipedia)\.org\/wiki\/([^?#]{1,300})$/)
  if (!m) return null
  try {
    return { project: m[1], article: decodeURIComponent(m[2]) }
  } catch {
    return null
  }
}

async function wikiSummary(project: string, article: string): Promise<TrendDetail['wiki']> {
  const key = `w:${project}:${article}`.slice(0, 300)
  const known = await one<{ found: boolean; title: string; extract: string; description: string | null; url: string }>(
    `SELECT found, title, extract, description, url FROM wiki_summaries WHERE key = $1 AND fetched_at > now() - interval '7 days'`,
    [key]
  )
  if (known) return known.found ? { title: known.title, extract: known.extract, description: known.description, url: known.url, licence: LICENCE } : null
  if (!config.newsDetails.on || !(await spend('wikipedia'))) return null
  let found: TrendDetail['wiki'] = null
  try {
    const res = await fetch(`https://${project}.org/api/rest_v1/page/summary/${encodeURIComponent(article)}`, { headers: { 'User-Agent': userAgent(), Accept: 'application/json' }, signal: AbortSignal.timeout(5000) })
    if (res.status >= 500 || res.status === 429) return null
    if (res.status === 200) {
      const s: any = await res.json()
      if (s?.type === 'standard' && typeof s.extract === 'string' && s.extract.length >= 40) {
        const extract = s.extract.length > EXTRACT_MAX ? s.extract.slice(0, EXTRACT_MAX - 1).replace(/\s+\S*$/, '') + '…' : s.extract
        const page = s.content_urls?.desktop?.page
        found = {
          title: String(s.title ?? article.replace(/_/g, ' ')).slice(0, 200),
          extract,
          description: typeof s.description === 'string' ? s.description.slice(0, 200) : null,
          url: typeof page === 'string' && /^https:\/\/[a-z-]+\.wikipedia\.org\//.test(page) ? page : `https://${project}.org/wiki/${encodeURIComponent(article)}`,
          licence: LICENCE,
        }
      }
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

const NOT_ASKED = new Error('not asked')
const ymd = (d: Date) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`

/** Wikimedia's per-article answer as days. Exported for the check. */
export function viewDays(body: any): { date: string; views: number }[] {
  const items: any[] = Array.isArray(body?.items) ? body.items : []
  return items
    .map((i) => ({ date: String(i?.timestamp ?? '').replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3'), views: Number(i?.views) }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(d.views) && d.views >= 0)
    .slice(-14)
}

async function wikiViews(project: string, article: string): Promise<TrendDetail['views']> {
  try {
    const days = await cached('wikiviews', `${project}:${article}`.slice(0, 300), 12 * 3600, async () => {
      if (!config.newsDetails.on || !(await spend('wikipedia'))) throw NOT_ASKED
      const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${project}/all-access/user/${encodeURIComponent(article.replace(/ /g, '_'))}/daily/${ymd(new Date(Date.now() - 15 * 86400000))}/${ymd(new Date(Date.now() - 86400000))}`
      const res = await fetch(url, { headers: { 'User-Agent': userAgent(), Accept: 'application/json' }, signal: AbortSignal.timeout(5000) })
      if (res.status === 404) return []
      if (!res.ok) throw NOT_ASKED
      return viewDays(await res.json())
    })
    return days.length >= 3 ? { project: `${project}.org`, days, credit: VIEWS_CREDIT } : null
  } catch {
    return null
  }
}

type Row = { source: string; country: string; items: WebTrend[]; fetched_at: Date | null; age_s: number }

/**
 * The stored lists' own data about one trend, gathered. Pure: exported for the check. A trend is
 * found by its title (letters and digits compared); a GDELT story also by titles that tell the
 * same story (sources.ts, sameStory), since each country's list words it its own way.
 */
export function gather(source: string, title: string, rows: Row[]): Pick<TrendDetail, 'title' | 'url' | 'fetchedAt' | 'weight' | 'startedAt' | 'outlets' | 'reports' | 'places' | 'articles'> | null {
  const k = trendKey(title)
  const hits: { row: Row; item: WebTrend; exact: boolean }[] = []
  for (const row of rows) {
    if (row.source !== source) continue
    const item = row.items.find((i) => trendKey(i.title) === k) ?? (source === 'gdelt' ? row.items.find((i) => sameStory(i.title, title)) : undefined)
    if (item) hits.push({ row, item, exact: trendKey(item.title) === k })
  }
  if (!hits.length) return null
  const lead = (hits.find((h) => h.exact) ?? hits[0]).item
  const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)
  const places = hits
    .map((h): TrendPlace => ({ code: h.row.country, name: h.row.country ? getCountry(h.row.country).name : 'Worldwide', note: h.item.note, weight: h.item.weight, ...(h.item.rank ? { rank: h.item.rank } : {}), fetchedAt: iso(h.row.fetched_at) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 12)
  const seen = new Set<string>()
  const articles = hits
    .flatMap((h) => h.item.articles ?? (h.item.headline ? [{ title: h.item.headline.title, url: h.item.headline.url, publisher: h.item.headline.publisher }] : []))
    .filter((a) => a?.title && /^https?:\/\//i.test(a.url ?? '') && !seen.has(a.url) && seen.add(a.url))
    .sort((a, b) => (b.seenAt ?? '').localeCompare(a.seenAt ?? ''))
    .slice(0, TREND_ARTICLES + 2)
  const started = hits.map((h) => h.item.startedAt).filter((x): x is string => !!x).sort()[0] ?? null
  const sum = (f: (i: WebTrend) => number | undefined) => hits.reduce((n, h) => n + (f(h.item) ?? 0), 0)
  return {
    title: lead.title,
    url: lead.url,
    fetchedAt: hits.map((h) => iso(h.row.fetched_at)).filter((x): x is string => !!x).sort().at(-1) ?? null,
    // GDELT's weight is a ranking score, not a count: its real figures are outlets and reports.
    // A worldwide list already counts every country's readers: its figure stands alone, never added to theirs.
    weight: source === 'gdelt' ? 0 : (hits.find((h) => !h.row.country)?.item.weight ?? sum((i) => i.weight)),
    startedAt: started,
    outlets: source === 'gdelt' ? sum((i) => i.outlets) || null : null,
    reports: source === 'gdelt' ? sum((i) => i.reports) || null : null,
    places,
    articles,
  }
}

/** Other outlets' headlines kept here that are about the trend (every telling word of the trend is in the headline). */
async function onSite(title: string): Promise<HeadlineItem[]> {
  if (!headlinesOn()) return []
  const rows = await cached('headlines', 'trend-detail-recent', 120, () =>
    q<ItemRow>(
      `SELECT id, url, title, description, image, source_name, source_url, published_at, lang, country, lists, first_seen, last_seen FROM headline_items
       WHERE coalesce(published_at, first_seen) > now() - interval '4 days' ORDER BY coalesce(published_at, first_seen) DESC LIMIT 2000`
    )
  )
  return cleanItems(rows.filter((r) => trendMatches(title, r.title)).map((r) => rowItem({ ...r, published_at: r.published_at ? new Date(r.published_at) : null }, imagesOn())), await blockedTerms(), 5)
}

export async function trendDetail(sourceId: string, title: string): Promise<TrendDetail | null> {
  const detail = await trendDetailBase(sourceId, title)
  if (!detail || !imagesOn()) return detail
  // Outside the cached part, so a picture read a moment ago is on the very next answer.
  const articles = detail.articles.filter((a) => /^https?:\/\//i.test(a.url)).slice(0, 2)
  const known = await storedPictures(articles.map((a) => a.url)).catch(() => new Map<string, string>())
  const pictured = articles.find((a) => known.has(a.url))
  // Nothing yet, and no kept headline brings a picture either: read the first article's, in the background.
  if (!pictured && articles[0] && !detail.onSite.some((h) => h.image)) wantPicture(articles[0].url)
  return { ...detail, picture: pictured ? { image: known.get(pictured.url)!, url: pictured.url, title: pictured.title, publisher: pictured.publisher } : null }
}

async function trendDetailBase(sourceId: string, title: string): Promise<TrendDetail | null> {
  const source = sourceById(sourceId)
  if (!source || !config.webTrendsSources.includes(source.id)) return null
  return cached('webtrends', `detail:${source.id}:${trendKey(title).slice(0, 200)}`, 300, async () => {
    const on = await one<{ enabled: boolean }>('SELECT enabled FROM web_trend_sources WHERE source = $1', [source.id])
    if (!on?.enabled) return null
    const blocked = await blockedTerms()
    const rows = (await q<Row>("SELECT source, country, items, fetched_at, extract(epoch FROM now() - fetched_at)::int AS age_s FROM web_trend_feeds WHERE source = $1 AND fetched_at IS NOT NULL AND jsonb_array_length(items) > 0", [source.id]))
      .filter((r) => r.age_s < source.keepS)
      .map((r) => ({ ...r, items: clean(r.items, blocked) }))
    const found = gather(source.id, title, rows)
    if (!found) return null
    const wiki = source.id === 'wikimedia' ? wikiArticle(found.url) : null
    const [summary, views, here] = await Promise.all([wiki ? wikiSummary(wiki.project, wiki.article).catch(() => null) : null, wiki ? wikiViews(wiki.project, wiki.article) : null, onSite(found.title).catch(() => [])])
    return { source: source.id, label: source.label, credit: source.credit, ...found, onSite: here, wiki: summary, views }
  })
}
