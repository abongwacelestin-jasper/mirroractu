/**
 * A quick check of the NewsData parser, the error handling and the budget arithmetic, with a
 * sample answer shaped like NewsData.io's documented /api/1/latest response (openapi.json, v1).
 * No network, no database.
 *
 *   cd server && npx tsx src/leads/check.ts
 */
import assert from 'node:assert/strict'

import { allQueries, perRound } from './engine'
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

console.log(`Leads check passed (${parsed.leads.length} leads from the sample, a day uses ${used} of 150 requests).`)
