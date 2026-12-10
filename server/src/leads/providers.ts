/**
 * The providers the leads engine loops over (engine.ts). Each one has its own key, budget, round
 * of queries and state; either works alone, or both together. A provider here only says what to
 * ask and turns the answer into leads; the fetching and parsing are in newsdata.ts and gnews.ts.
 *
 *   NewsData.io  /latest by groups of five countries, with a few sets of categories.
 *   GNews        top-headlines by country where GNews has it (bw eg et gh ke ma na ng sn za tz ug
 *                zw), with a few categories; elsewhere (Rwanda, Burundi, DR Congo…) a search for
 *                the country's name in titles and descriptions, newest first.
 *
 * The same article from both providers is one lead: leads.link_hash is unique whatever the
 * provider (linkHash in newsdata.ts).
 */
import { COUNTRIES } from '../../../src/data/geo'
import { config } from '../config'
import { GNEWS_PROVIDER, GNewsArticle, GNewsCategory, GNewsRequest, fetchGNews, gnewsCountryRequest } from './gnews'
import { Lead, PROVIDER as NEWSDATA, Query, deskFor, fetchLatest, linkHash } from './newsdata'

export type Provider<Q = any> = {
  /** As stored in leads.provider, leads_usage and leads_state. */
  id: string
  name: string
  /** The environment variable that holds the key, for messages. */
  keyVar: string
  connected: () => boolean
  /** Most requests a day for leads. */
  budget: () => number
  /** The account's quota, if other features share the key; usage.ts sums every caller. */
  quota?: () => number
  queries: () => Q[]
  fetch: (query: Q) => Promise<Lead[]>
  describe: (query: Q) => string
}

export const leadCountries = () => (config.leads.countries.length ? config.leads.countries : COUNTRIES.filter((c) => c.region === 'Africa').map((c) => c.code.toLowerCase()))

/* ---------- NewsData.io ---------- */

/** Category sets, in NewsData's own words. Null asks for everything (its top news included). */
const CATEGORY_SETS: (string[] | null)[] = [null, ['politics', 'world', 'domestic', 'crime'], ['business', 'technology', 'science'], ['environment', 'health', 'education'], ['sports', 'entertainment', 'lifestyle']]

/**
 * Every query, in the order they are asked. Country groups alternate, so consecutive queries
 * cover different countries: group 1 everything, group 2 everything, …, group 1 politics, …
 */
export function allQueries(countries = leadCountries(), languages = config.leads.languages): Query[] {
  const groups: string[][] = []
  for (let i = 0; i < countries.length; i += 5) groups.push(countries.slice(i, i + 5))
  return CATEGORY_SETS.flatMap((categories) => groups.map((g) => ({ countries: g, categories, languages })))
}

export const newsData: Provider<Query> = {
  id: NEWSDATA,
  name: 'NewsData.io',
  keyVar: 'NEWSDATA_API_KEY',
  connected: () => !!config.leads.apiKey,
  budget: () => config.leads.budget,
  queries: () => allQueries(),
  fetch: async (query) => (await fetchLatest(query)).leads,
  describe: (query) => `${query.countries.join(',')} ${query.categories?.join(',') ?? 'all'}`,
}

/* ---------- GNews ---------- */

/** Top-headlines categories asked in turn, in GNews's own words. Undefined is its top news. */
const GNEWS_CATEGORY_SETS: (GNewsCategory | undefined)[] = [undefined, 'business', 'sports', 'technology', 'health', 'entertainment']

export type GNewsQuery = { country: string; request: GNewsRequest; languages: string[] }

/**
 * Every GNews query, in the order they are asked: each country's top news first, then each
 * country's business, sports… Countries GNews has no headlines for are searched by name, once in
 * every pass (a search has no categories, but new articles come up each time).
 *
 * GNews takes one language per request. With one language set, it is asked for; with several,
 * none is (one request covers them all) and articles in other languages are left out (gnewsLeads).
 */
export function gnewsQueries(countries = leadCountries(), languages = config.leads.languages, max = config.leads.gnews.max): GNewsQuery[] {
  const lang = languages.length === 1 ? languages[0] : undefined
  const out: GNewsQuery[] = []
  for (const category of GNEWS_CATEGORY_SETS)
    for (const c of countries) {
      const country = c.toLowerCase()
      const request = gnewsCountryRequest(country, COUNTRIES.find((x) => x.code === country.toUpperCase())?.name, { category, lang, max })
      if (request) out.push({ country, languages, request })
    }
  return out
}

/**
 * GNews articles as leads. The country is the one asked about (GNews's source.country is where
 * the outlet is, not what the story is about); the categories, the one asked for.
 */
export function gnewsLeads(articles: GNewsArticle[], query: GNewsQuery): Lead[] {
  const countries = [query.country.toUpperCase()]
  const categories = query.request.endpoint === 'top-headlines' && query.request.category ? [query.request.category] : []
  return articles
    .filter((a) => !a.lang || !query.languages.length || query.languages.includes(a.lang))
    .map((a) => ({
      articleId: a.id,
      linkHash: linkHash(a.url),
      title: a.title,
      description: a.description,
      sourceId: a.source.id,
      sourceName: a.source.name,
      sourceUrl: a.source.url,
      link: a.url,
      publishedAt: a.publishedAt,
      countries,
      categories,
      language: a.lang,
      desk: deskFor(categories, countries),
    }))
}

export const gnews: Provider<GNewsQuery> = {
  id: GNEWS_PROVIDER,
  name: 'GNews',
  keyVar: 'GNEWS_API_KEY',
  connected: () => !!config.leads.gnews.apiKey,
  budget: () => config.leads.gnews.budget,
  quota: () => config.leads.gnews.quota,
  queries: () => gnewsQueries(),
  fetch: async (query) => gnewsLeads((await fetchGNews(query.request, config.leads.gnews.apiKey)).articles, query),
  describe: (query) => `${query.request.endpoint} ${query.country}${query.request.endpoint === 'top-headlines' ? ` ${query.request.category ?? 'top'}` : ''}`,
}

export const PROVIDERS: Provider[] = [newsData, gnews]
