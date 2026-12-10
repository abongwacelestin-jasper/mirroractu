/**
 * A quick check of the NewsData and GNews parsers, their error handling, the GNews queries and
 * the budget arithmetic, with sample answers shaped like NewsData.io's documented /api/1/latest
 * response (openapi.json, v1) and GNews's documented v4 response (docs.gnews.io). No network, no
 * database.
 *
 *   cd server && npx tsx src/leads/check.ts
 *
 * Nothing here calls GNews or NewsData: the samples follow their documentation.
 */
import assert from 'node:assert/strict'

import { allQueries, perRound } from './engine'
import { GNEWS_DESCRIPTION_MAX, GNEWS_Q_MAX, gnewsError, gnewsParams, gnewsUrl, parseGNews } from './gnews'
import { gnewsLeads, gnewsQueries } from './providers'
import { budgetLeft } from './usage'
import { DESCRIPTION_MAX, DayLimit, KeyRefused, RateLimited, clip, countryCodes, deskFor, linkHash, newsDataError, parseLatest, pubDate, queryParams } from './newsdata'

const long = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(12)

const sample = {
  status: 'success',
  totalResults: 4,
  results: [
    {
      article_id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      title: 'Kigali hosts <b>regional</b> trade talks &amp; signs accord',
      link: 'https://www.example-news.rw/business/trade-talks?utm_source=newsdata&id=7',
      keywords: ['trade'],
      creator: ['A Reporter'],
      description: long,
      content: 'ONLY AVAILABLE IN PAID PLANS',
      pubDate: '2026-11-27 08:15:00',
      pubDateTZ: 'UTC',
      image_url: 'https://www.example-news.rw/img.jpg',
      source_id: 'examplenewsrw',
      source_priority: 120345,
      source_name: 'Example News Rwanda',
      source_url: 'https://www.example-news.rw',
      source_icon: 'https://i.bytvi.com/domain_icons/examplenewsrw.png',
      language: 'english',
      country: ['rwanda', 'kenya'],
      category: ['business'],
      duplicate: false,
    },
    {
      // The same article again, with different tracking: one lead.
      article_id: 'ffffffffffffffffffffffffffffffff',
      title: 'Kigali hosts regional trade talks',
      link: 'https://example-news.rw/business/trade-talks?id=7&utm_medium=x#top',
      pubDate: '2026-11-27 08:15:00',
      country: ['rwanda'],
      category: ['top'],
      duplicate: false,
    },
    {
      article_id: '0000000000000000000000000000000a',
      title: 'Élections : la Côte d’Ivoire prépare le scrutin',
      link: 'https://exemple.ci/politique/scrutin',
      description: null,
      pubDate: '2026-11-26 21:00:00',
      pubDateTZ: 'UTC',
      source_id: 'exempleci',
      source_name: 'Exemple CI',
      source_url: 'https://exemple.ci',
      language: 'french',
      country: ['ivory coast'],
      category: ['politics'],
      duplicate: false,
    },
    { article_id: 'dup', title: 'A duplicate the provider marked', link: 'https://x.example/a', duplicate: true },
    { article_id: '', title: 'No id', link: 'https://x.example/b' },
    { article_id: 'nolink', title: 'Not a web link', link: 'javascript:alert(1)' },
  ],
  nextPage: '1732695300123456789',
}

const parsed = parseLatest(sample)
assert.equal(parsed.leads.length, 2)
assert.equal(parsed.skipped, 4)
assert.equal(parsed.nextPage, '1732695300123456789')

const [a, b] = parsed.leads
assert.equal(a.articleId, 'a1b2c3d4e5f60718293a4b5c6d7e8f90')
assert.equal(a.title, 'Kigali hosts regional trade talks & signs accord')
assert.ok(a.description && a.description.length <= DESCRIPTION_MAX && a.description.endsWith('…'), 'description is cut to 300 characters')
assert.equal(a.publishedAt, '2026-11-27T08:15:00.000Z')
assert.deepEqual(a.countries, ['RW', 'KE'])
assert.deepEqual(a.categories, ['business'])
assert.equal(a.language, 'en')
assert.equal(a.desk, 'business')
assert.equal(a.sourceName, 'Example News Rwanda')
assert.equal(a.sourceUrl, 'https://www.example-news.rw/')
// Nothing but the fields we keep: never the article's text, images or authors.
assert.deepEqual(Object.keys(a).sort(), ['articleId', 'categories', 'countries', 'description', 'desk', 'language', 'link', 'linkHash', 'publishedAt', 'sourceId', 'sourceName', 'sourceUrl', 'title'])
assert.ok(!JSON.stringify(parsed).includes('PAID PLANS'))

assert.equal(b.countries[0], 'CI')
assert.equal(b.language, 'fr')
assert.equal(b.desk, 'africa')
assert.equal(b.description, null)

// Same link with tracking or www: same hash.
assert.equal(linkHash('https://www.a.com/x/?utm_source=1'), linkHash('https://a.com/x'))
assert.notEqual(linkHash('https://a.com/x?id=1'), linkHash('https://a.com/x?id=2'))

assert.equal(pubDate('2026-01-02 03:04:05'), '2026-01-02T03:04:05.000Z')
assert.equal(pubDate('nonsense'), null)
assert.deepEqual(countryCodes(['democratic republic of the congo', 'ng', 'atlantis']), ['CD', 'NG'])
assert.equal(deskFor(['sports', 'top'], ['KE']), 'sport')
assert.equal(deskFor(['top'], ['FR']), 'world')
assert.equal(clip('short', 300), 'short')

// Errors: { status: "error", results: { message, code } }
assert.equal(newsDataError(200, { status: 'success', results: [] }), null)
assert.ok(newsDataError(401, { status: 'error', results: { message: 'API key is invalid', code: 'Unauthorized' } }) instanceof KeyRefused)
assert.ok(newsDataError(429, { status: 'error', results: { message: 'Too many requests', code: 'TooManyRequests' } }, '120') instanceof RateLimited)
assert.equal((newsDataError(429, { status: 'error', results: { message: 'x', code: 'RateLimitExceeded' } }, '120') as RateLimited).retryAfterS, 120)
assert.ok(newsDataError(429, { status: 'error', results: { message: 'API credits exceeded', code: 'ApiKeyLimitExceeded' } }) instanceof DayLimit)
const other = newsDataError(422, { status: 'error', results: { message: 'Invalid country', code: 'UnsupportedFilter', invalid_country: 'xx' } })
assert.ok(other && !(other instanceof RateLimited) && !(other instanceof DayLimit) && !(other instanceof KeyRefused))
assert.ok(newsDataError(500, null))

// Queries: at most five countries and five categories each; every country covered.
const qs = allQueries(['rw', 'ke', 'ug', 'tz', 'bi', 'cd', 'et', 'ng'], ['en', 'fr'])
assert.equal(qs.length, 2 * 5)
assert.ok(qs.every((x) => x.countries.length <= 5 && (x.categories?.length ?? 0) <= 5))
assert.notDeepEqual(qs[0].countries, qs[1].countries, 'consecutive queries cover different countries')
const p = queryParams(qs[2])
assert.equal(p.get('country'), 'rw,ke,ug,tz,bi')
assert.equal(p.get('language'), 'en,fr')
assert.equal(p.get('category'), 'politics,world,domestic,crime')
assert.equal(p.get('apikey'), null, 'the key goes in a header, never the URL')

// Budget: 150 a day over 48 half-hour rounds is 4 a round; never more than 6; none when spent.
assert.equal(perRound(150, 86400, 1800, 20), 4)
assert.equal(perRound(150, 1800, 1800, 20), 6)
assert.equal(perRound(0, 86400, 1800, 20), 0)
assert.equal(perRound(5, 86400, 1800, 20), 1)
// A whole day at that pace stays inside the budget.
let used = 0
for (let left = 86400; left > 0; left -= 1800) used += perRound(150 - used, left, 1800, 20)
assert.ok(used <= 150, `a day uses ${used}`)

/* ---------- GNews ---------- */

const gsample = {
  totalArticles: 5321,
  articles: [
    {
      id: '3f1c2a9b8e7d6c5b4a39281706f5e4d3',
      title: 'Nairobi bourse &amp; <i>shilling</i> rally after rate cut',
      description: long,
      content: 'FULL ARTICLE TEXT THAT MUST NEVER BE KEPT ... [1234 chars]',
      url: 'https://www.example-news.co.ke/business/bourse-rally?utm_source=gnews',
      image: 'https://www.example-news.co.ke/img.jpg',
      publishedAt: '2026-11-27T08:15:00Z',
      lang: 'en',
      source: { id: 'b1c2d3', name: 'Example News Kenya', url: 'https://www.example-news.co.ke', country: 'ke' },
    },
    {
      id: 'aa11',
      title: 'Le Kenya et le Rwanda signent un accord',
      description: null,
      content: null,
      url: 'https://exemple.fr/afrique/accord',
      image: null,
      publishedAt: '2026-11-26T21:00:00Z',
      lang: 'fr',
      source: { id: 'x9', name: 'Exemple', url: 'https://exemple.fr', country: 'fr' },
    },
    {
      id: 'zz',
      title: 'Ein Artikel auf Deutsch über Kenia',
      description: 'Kurz.',
      content: 'x',
      url: 'https://beispiel.de/kenia',
      image: null,
      publishedAt: '2026-11-26T20:00:00Z',
      lang: 'de',
      source: { id: 'd1', name: 'Beispiel', url: 'https://beispiel.de', country: 'de' },
    },
    { id: 'bad1', title: 'Not a web link', url: 'ftp://x.example/a', publishedAt: '2026-11-26T20:00:00Z', lang: 'en', source: {} },
    { id: 'bad2', title: '', url: 'https://x.example/b', lang: 'en', source: {} },
  ],
  information: { realTimeArticles: { message: 'Free plan: articles are 12 hours late.' } },
  articlesRemovedFromResponse: 2,
}

const g = parseGNews(gsample)
assert.equal(g.articles.length, 3)
assert.equal(g.skipped, 2)
assert.equal(g.total, 5321)
const [ga, gb] = g.articles
assert.equal(ga.id, '3f1c2a9b8e7d6c5b4a39281706f5e4d3')
assert.equal(ga.title, 'Nairobi bourse & shilling rally after rate cut')
assert.ok(ga.description && ga.description.length <= GNEWS_DESCRIPTION_MAX && ga.description.endsWith('…'), 'description is cut to 300 characters')
assert.equal(ga.publishedAt, '2026-11-27T08:15:00.000Z')
assert.equal(ga.lang, 'en')
assert.deepEqual(ga.source, { id: 'b1c2d3', name: 'Example News Kenya', url: 'https://www.example-news.co.ke/', country: 'ke' })
// Never the article's text or its picture.
assert.deepEqual(Object.keys(ga).sort(), ['description', 'id', 'lang', 'publishedAt', 'source', 'title', 'url'])
assert.ok(!JSON.stringify(g).includes('FULL ARTICLE TEXT'))
assert.ok(!JSON.stringify(g).includes('img.jpg'))
assert.equal(gb.description, null)
assert.deepEqual(parseGNews(null), { articles: [], skipped: 0, total: 0 })

// As leads: the country asked about (not the outlet's), the category asked for, only our languages.
const keBusiness = gnewsQueries(['ke'], ['en', 'fr'], 25).find((x) => x.request.endpoint === 'top-headlines' && x.request.category === 'business')!
const gl = gnewsLeads(g.articles, keBusiness)
assert.equal(gl.length, 2, 'the German article is left out')
assert.deepEqual(gl[0].countries, ['KE'])
assert.deepEqual(gl[1].countries, ['KE'])
assert.deepEqual(gl[0].categories, ['business'])
assert.equal(gl[0].desk, 'business')
assert.equal(gl[0].sourceName, 'Example News Kenya')
assert.equal(gl[0].articleId, ga.id)
assert.deepEqual(Object.keys(gl[0]).sort(), Object.keys(a).sort(), 'a GNews lead keeps exactly what a NewsData lead keeps')
// The same article from both providers is one lead: same link hash, and link_hash is unique in the table.
assert.equal(gl[0].linkHash, linkHash('https://example-news.co.ke/business/bourse-rally'))
const topKe = gnewsQueries(['ke'], ['en', 'fr'])[0]
assert.equal(gnewsLeads(g.articles, topKe)[0].desk, 'africa', 'top news about an African country goes to the Africa desk')

// Queries: headlines where GNews has the country, a search by name where it does not.
const gq = gnewsQueries(['rw', 'ke', 'cd', 'ng'], ['en', 'fr'], 25)
assert.equal(gq.length, 6 * 4)
assert.deepEqual(gq.slice(0, 4).map((x) => x.request.endpoint), ['search', 'top-headlines', 'search', 'top-headlines'])
const rw = gnewsParams(gq[0].request)
assert.equal(rw.get('q'), '"Rwanda"')
assert.equal(rw.get('country'), null, 'search takes no African country but Egypt')
assert.equal(rw.get('in'), 'title,description')
assert.equal(rw.get('sortby'), 'publishedAt')
assert.equal(rw.get('lang'), null, 'several languages: none asked, the others are filtered out')
assert.equal(rw.get('max'), '25')
assert.equal(rw.get('nullable'), 'description,content,image')
assert.ok(gnewsParams(gq[2].request).get('q')!.includes('"DR Congo"'))
const ke = gnewsParams(gq[1].request)
assert.equal(ke.get('country'), 'ke')
assert.equal(ke.get('category'), null, 'the first pass is top news')
assert.equal(ke.get('nullable'), 'description,content,image')
assert.equal(gnewsParams(gq[5].request).get('category'), 'business')
assert.equal(gnewsParams(gnewsQueries(['ke'], ['fr'])[0].request).get('lang'), 'fr', 'one language: asked for')
assert.ok(gq.every((x) => (x.request.q ?? '').length <= GNEWS_Q_MAX))
assert.ok(gnewsUrl(gq[1].request).startsWith('https://gnews.io/api/v4/top-headlines?'))
assert.ok(gnewsUrl(gq[0].request).startsWith('https://gnews.io/api/v4/search?'))
assert.ok(gq.every((x) => !/apikey|token/i.test(gnewsUrl(x.request))), 'the key goes in a header, never the URL')
assert.equal(gnewsParams({ endpoint: 'top-headlines', max: 500 }).get('max'), '100')
assert.throws(() => gnewsParams({ endpoint: 'search', q: ' ' }))
assert.throws(() => gnewsParams({ endpoint: 'search', q: 'x'.repeat(201) }))

// Errors: { errors: [..] } or { errors: { param: msg } }
assert.equal(gnewsError(200, gsample), null)
assert.ok(gnewsError(401, { errors: ['The API key you provided does not match any account.'] }) instanceof KeyRefused)
assert.ok(gnewsError(400, { errors: ['You did not provide an API key. Use the apikey parameter or the X-Api-Key header.'] }) instanceof KeyRefused)
assert.ok(gnewsError(403, { errors: ['You must verify your email address before using the API.'] }) instanceof KeyRefused)
assert.ok(gnewsError(403, { errors: ['Your daily quota of 100 requests is used up. The quota resets at 00:00 UTC.'] }) instanceof DayLimit)
assert.ok(gnewsError(429, { errors: ['Too many requests per second.'] }) instanceof RateLimited)
assert.equal((gnewsError(429, { errors: ['Too many requests.'] }, '3') as RateLimited).retryAfterS, 3)
assert.ok(gnewsError(503, null) instanceof RateLimited, 'service down: back off')
assert.ok(gnewsError(500, { errors: ['Internal error'] }) instanceof RateLimited)
const bad = gnewsError(400, { errors: { q: 'The query has a syntax error.' } })
assert.ok(bad && !(bad instanceof KeyRefused) && !(bad instanceof RateLimited) && !(bad instanceof DayLimit))
assert.ok(bad!.message.includes('q: The query has a syntax error.'))

// A budget two callers can share: each its own share, both inside the account's quota.
assert.equal(budgetLeft(900, 100), 800)
assert.equal(budgetLeft(900, 100, 1000, 950), 50)
assert.equal(budgetLeft(900, 900, 1000, 900), 0)
assert.equal(budgetLeft(900, 10, 1000, 1200), 0)
let gused = 0
for (let left = 86400; left > 0; left -= 1800) gused += perRound(300 - gused, left, 1800, gq.length)
assert.ok(gused <= 300, `a GNews day uses ${gused}`)

console.log(`Leads check passed (${parsed.leads.length} NewsData leads and ${gl.length} GNews leads from the samples; a day uses ${used} of 150 NewsData and ${gused} of 300 GNews requests).`)
