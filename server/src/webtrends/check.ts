/**
 * A quick check of "More on this trend": what is kept from each source's answer about one trend,
 * and how the stored lists are gathered into its detail. No network, no database.
 *
 *   cd server && npx tsx src/webtrends/check.ts
 */
import assert from 'node:assert/strict'

import { gather, viewDays, wikiArticle } from './detail'
import { clean } from './engine'
import { TREND_ARTICLES, clusterArticles, sameStory } from './sources'

/* GDELT: reports grouped into a story keep one article per outlet, with the time each was seen. */
const reports = [
  { title: 'Kenya central bank cuts its main lending rate to nine percent', url: 'https://a.example/1', domain: 'a.example', language: 'English', seendate: '20261224T060000Z' },
  { title: 'Central bank of Kenya cuts main lending rate to nine percent again', url: 'https://b.example/1', domain: 'www.b.example', language: 'English', seendate: '20261224T081500Z' },
  { title: 'Kenya central bank cuts main lending rate, nine percent now', url: 'https://a.example/2', domain: 'a.example', seendate: '20261224T090000Z' },
  { title: 'Floods close the road between Nairobi and Mombasa for a day', url: 'https://c.example/1', domain: 'c.example', seendate: '20261224T070000Z' },
]
const stories = clusterArticles(reports)
assert.equal(stories[0].outlets, 2)
assert.equal(stories[0].reports, 3)
assert.deepEqual(stories[0].articles!.map((a) => a.publisher), ['a.example', 'b.example'], 'one per outlet, newest first')
assert.equal(stories[0].articles![0].seenAt, '2026-12-24T09:00:00.000Z')
assert.ok(stories.every((s) => (s.articles ?? []).length <= TREND_ARTICLES))
assert.ok(sameStory(reports[0].title, reports[1].title) && !sameStory(reports[0].title, reports[3].title))

/* Betting sites' links never show, in the articles either. */
const cleaned = clean([{ title: 'ross county', url: 'https://trends.google.com/x', note: '200+ searches', weight: 200, articles: [{ title: 'Preview: Ross County vs Montrose', url: 'https://sports.example/p', publisher: 'Sports Example' }, { title: 'Ross County betting tips', url: 'https://bettingtips4you.com/x', publisher: 'BettingTips4you.com' }] }], [])
assert.deepEqual(cleaned[0].articles!.map((a) => a.publisher), ['Sports Example'])

/* The detail: every place with its own figure, the articles without repeats, the earliest start. */
const now = new Date('2026-12-24T10:00:00Z')
const row = (source: string, country: string, items: any[], minutesAgo = 10) => ({ source, country, items, fetched_at: new Date(now.getTime() - minutesAgo * 60000), age_s: minutesAgo * 60 })
const g = gather('google', 'Ross County', [
  row('google', 'KE', [{ title: 'ross county', url: 'https://trends.google.com/ke', note: '200+ searches', weight: 200, startedAt: '2026-12-23T20:40:00.000Z', articles: [{ title: 'Preview', url: 'https://sports.example/p', publisher: 'Sports Example' }] }]),
  row('google', 'UG', [{ title: 'Ross County', url: 'https://trends.google.com/ug', note: '2,000+ searches', weight: 2000, startedAt: '2026-12-23T18:00:00.000Z', articles: [{ title: 'Preview', url: 'https://sports.example/p', publisher: 'Sports Example' }, { title: 'Report', url: 'https://other.example/r', publisher: 'Other' }] }], 40),
  row('google', 'TZ', [{ title: 'something else', url: 'https://trends.google.com/tz', note: '100+ searches', weight: 100 }]),
  row('wikimedia', '', [{ title: 'Ross County', url: 'https://en.wikipedia.org/wiki/Ross_County', note: '9 views yesterday', weight: 9 }]),
])!
assert.deepEqual(g.places.map((p) => [p.code, p.weight]), [['UG', 2000], ['KE', 200]], 'the places it is on, the largest first; other sources are not mixed in')
assert.equal(g.weight, 2200)
assert.equal(g.startedAt, '2026-12-23T18:00:00.000Z')
assert.equal(g.articles.length, 2, 'the same article once')
assert.equal(g.fetchedAt, new Date(now.getTime() - 10 * 60000).toISOString(), 'the newest list')
assert.equal(gather('google', 'nothing like it', [row('google', 'KE', [])]), null)
const wv = gather('wikimedia', 'Kenya', [row('wikimedia', '', [{ title: 'Kenya', url: 'https://en.wikipedia.org/wiki/Kenya', note: '', weight: 90000 }]), row('wikimedia', 'KE', [{ title: 'Kenya', url: 'https://en.wikipedia.org/wiki/Kenya', note: '', weight: 3000 }])])!
assert.equal(wv.weight, 90000, 'the worldwide figure is not added to the countries inside it')
// A GDELT story is found in another country's list by the story, not the exact words.
const gd = gather('gdelt', reports[1].title, [row('gdelt', 'KE', stories), row('gdelt', 'UG', clusterArticles([reports[3]]))])!
assert.equal(gd.places.length, 1)
assert.equal(gd.outlets, 2)
assert.equal(gd.weight, 0, 'the ranking score is not shown as a figure')

/* Wikipedia: the article behind a link, and the daily views as days. */
assert.deepEqual(wikiArticle('https://fr.wikipedia.org/wiki/C%C3%B4te_d%27Ivoire'), { project: 'fr.wikipedia', article: "Côte_d'Ivoire" })
assert.equal(wikiArticle('https://evil.example/wiki/Kenya'), null)
assert.equal(wikiArticle('https://en.wikipedia.org.evil.example/wiki/Kenya'), null)
assert.deepEqual(viewDays({ items: [{ timestamp: '2026122200', views: 3226 }, { timestamp: 'bad', views: 1 }, { timestamp: '2026122300', views: 2979 }] }), [{ date: '2026-12-22', views: 3226 }, { date: '2026-12-23', views: 2979 }])

console.log(`Web trends check passed (${stories.length} stories from ${reports.length} reports, ${g.places.length} places gathered).`)
process.exit(0)
