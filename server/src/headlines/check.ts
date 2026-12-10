/**
 * A quick check of "Headlines from around the web": the lists asked for, the GNews answer as
 * headlines (filters, duplicates), what the public route answers, and the budget split with the
 * leads. Samples follow GNews's documented v4 response. No network, no database.
 *
 *   cd server && npx tsx src/headlines/check.ts
 */
import assert from 'node:assert/strict'

import { config } from '../config'
import { parseGNews, gnewsParams } from '../leads/gnews'
import { budgetLeft } from '../leads/usage'
import { perRound } from '../leads/engine'
import { IDLE_S, KEEP_S, STALE_S, WANTED_S, answer, budgetFactor } from './engine'
import { CREDIT, LIST_MAX, allLists, deskList, editionList, listKeyFor, nearSame, toItems } from './lists'

const art = (id: string, title: string, url: string, extra: Record<string, unknown> = {}) => ({
  id,
  title,
  description: 'A short summary of the article.',
  content: 'FULL ARTICLE TEXT THAT MUST NEVER LEAVE THE SERVER ... [2345 chars]',
  url,
  image: `https://img.example/${id}.jpg`,
  publishedAt: '2026-12-10T07:30:00Z',
  lang: 'en',
  source: { id: `s-${id}`, name: `Outlet ${id}`, url: `https://outlet-${id}.example`, country: 'ke' },
  ...extra,
})

const sample = {
  totalArticles: 120,
  articles: [
    art('1', 'Kenya’s central bank cuts its main rate to 9%', 'https://www.outlet-1.example/economy/rate-cut?utm_source=gnews'),
    // The same article again (tracking and www differ): dropped.
    art('2', 'Kenya central bank cuts rate', 'https://outlet-1.example/economy/rate-cut'),
    // Nearly the same headline from another outlet: dropped.
    art('3', 'Kenya’s central bank cuts its main rate to 9 %', 'https://outlet-3.example/news/cbk'),
    art('4', 'Floods close the main road between Nairobi and Mombasa', 'https://outlet-4.example/floods'),
    art('5', 'Best casino bonuses this weekend', 'https://outlet-5.example/promo'),
    art('6', 'Weekend football: who wins the derby?', 'https://www.betway.example/derby'),
    art('7', 'Minister named in Acme Corp bribery inquiry', 'https://outlet-7.example/acme'),
    art('8', 'No web link here', 'ftp://outlet-8.example/x'),
    art('9', '', 'https://outlet-9.example/empty-title'),
    art('10', 'Sportpesa sponsors the league again', 'https://outlet-10.example/sponsor', { source: { name: 'SportPesa News', url: 'https://sportpesa.example' } }),
  ],
  information: { realTimeArticles: { message: '' } },
}

/* ---------- The answer as headlines ---------- */

const parsed = parseGNews(sample)
const items = toItems(parsed.articles, ['acme corp'])
assert.deepEqual(items.map((i) => i.title), ['Kenya’s central bank cuts its main rate to 9%', 'Floods close the main road between Nairobi and Mombasa'])
assert.deepEqual(Object.keys(items[0]).sort(), ['lang', 'publishedAt', 'source', 'title', 'url'])
assert.deepEqual(Object.keys(items[0].source).sort(), ['name', 'url'])
const text = JSON.stringify(items)
assert.ok(!text.includes('FULL ARTICLE TEXT'), 'never the article text')
assert.ok(!text.includes('img.example'), 'never a picture')
assert.ok(!text.includes('short summary'), 'no description')
assert.ok(items.every((i) => /^https?:\/\//.test(i.url)))
assert.equal(items[0].publishedAt, '2026-12-10T07:30:00.000Z')
assert.ok(nearSame('Floods close the main road', 'Floods close the main road!'))
assert.ok(!nearSame('Floods close the main road', 'Elections set for March'))
const many = parseGNews({ articles: Array.from({ length: 30 }, (_, i) => art(`m${i}`, `Distinct headline number ${i} about topic ${i * 7}`, `https://m.example/${i}`)) })
assert.equal(toItems(many.articles, []).length, LIST_MAX)

/* ---------- Lists ---------- */

const rw = editionList('RW')!
assert.equal(rw.key, 'ed:RW')
assert.equal(rw.request.endpoint, 'search', 'GNews has no Rwanda headlines: search by name')
assert.equal(gnewsParams(rw.request).get('q'), '"Rwanda"')
assert.equal(gnewsParams(rw.request).get('country'), null)
const ke = editionList('KE')!
assert.equal(ke.request.endpoint, 'top-headlines')
assert.equal(gnewsParams(ke.request).get('country'), 'ke')
assert.equal(gnewsParams(ke.request).get('lang'), null, 'local outlets, in their own languages')
const int = gnewsParams(editionList('INT')!.request)
assert.equal(int.get('country'), null)
assert.equal(int.get('category'), 'general')
assert.equal(int.get('lang'), 'en')
assert.equal(gnewsParams(editionList('GB')!.request).get('country'), 'gb')
assert.equal(gnewsParams(deskList('business')!.request).get('category'), 'business')
assert.equal(gnewsParams(deskList('tech')!.request).get('category'), 'technology')
assert.equal(gnewsParams(deskList('culture')!.request).get('category'), 'entertainment')
assert.equal(gnewsParams(deskList('sport')!.request).get('country'), null, 'desks are worldwide, not per country')
for (const d of ['climate', 'africa']) {
  const r = deskList(d)!.request
  assert.equal(r.endpoint, 'search', `${d} has no GNews category: search`)
  const p = gnewsParams(r)
  assert.ok(p.get('q')!.length <= 200, `${d}: GNews allows 200 characters in q`)
  assert.equal(p.get('lang'), 'en')
  assert.equal(p.get('sortby'), 'publishedAt')
  assert.equal(p.get('in'), 'title', `${d}: titles only`)
}
assert.equal(deskList('nowhere'), null)
assert.equal(listKeyFor('rw', null), 'ed:RW')
assert.equal(listKeyFor(null, null), 'ed:INT')
assert.equal(listKeyFor('XX', null), 'ed:INT')
assert.equal(listKeyFor('RW', 'business'), 'desk:business')
assert.equal(listKeyFor('RW', 'climate'), 'desk:climate')
assert.equal(listKeyFor('RW', 'nowhere'), null)
const lists = allLists()
assert.equal(new Set(lists.map((l) => l.key)).size, lists.length)
assert.ok(lists.every((l) => !/apikey/i.test(gnewsParams(l.request).toString())))
assert.ok(lists.every((l) => gnewsParams(l.request).get('nullable') === 'description,content,image'))

/* ---------- What the route answers ---------- */

const fresh = answer('ed:KE', 'Kenya', { items, fetched_at: new Date(Date.now() - 600000), age_s: 600 }, [])
assert.deepEqual(Object.keys(fresh).sort(), ['configured', 'credit', 'fetchedAt', 'items', 'list', 'name', 'stale'])
assert.deepEqual(fresh.credit, { name: 'GNews', url: 'https://gnews.io' })
assert.deepEqual(CREDIT, fresh.credit)
assert.equal(fresh.stale, false)
assert.equal(fresh.items.length, 2)
assert.deepEqual(Object.keys(fresh.items[0]).sort(), ['lang', 'publishedAt', 'source', 'title', 'url'])
// Stored items with extra fields still leave with only the five.
const leaky = answer('ed:KE', 'in Kenya', { items: [{ ...items[0], content: 'SECRET', image: 'x.jpg' } as any], fetched_at: new Date(), age_s: 0 }, [])
assert.ok(!JSON.stringify(leaky).includes('SECRET') && !JSON.stringify(leaky).includes('x.jpg'))
assert.equal(answer('ed:KE', 'in Kenya', { items, fetched_at: new Date(), age_s: STALE_S + 60 }, []).stale, true, 'an old list is served, marked stale')
assert.equal(answer('ed:KE', 'in Kenya', { items, fetched_at: new Date(), age_s: KEEP_S + 60 }, []).items.length, 0, 'too old: not shown')
assert.equal(answer('ed:KE', 'in Kenya', null, []).items.length, 0)
// The editors' words apply when a list is served, not only when it is fetched.
assert.equal(answer('ed:KE', 'in Kenya', { items, fetched_at: new Date(), age_s: 0 }, ['floods']).items.length, 1)

/* ---------- Budget: leads and headlines share one quota ---------- */

if (!process.env.GNEWS_BUDGET && !process.env.GNEWS_HEADLINES_BUDGET && !process.env.GNEWS_DAILY_QUOTA) {
  assert.equal(config.leads.gnews.quota, 1000)
  assert.equal(config.leads.gnews.budget, 300)
  assert.equal(config.headlines.budget, 650)
  assert.ok(config.leads.gnews.budget + config.headlines.budget <= config.leads.gnews.quota, 'the defaults fit the quota')
}
// A whole day with both asking as hard as they can, even with shares that add up to more than
// the quota: neither passes its own share, and together they never pass the quota.
for (const [leadShare, headShare, quota] of [[300, 650, 1000], [900, 900, 1000], [90, 60, 100]]) {
  let leads = 0
  let heads = 0
  for (let minute = 0; minute < 1440; minute++) {
    if (budgetLeft(leadShare, leads, quota, leads + heads) > 0) leads++
    if (budgetLeft(headShare, heads, quota, leads + heads) > 0) heads++
  }
  assert.ok(leads <= leadShare && heads <= headShare && leads + heads <= quota, `${leads} + ${heads} within ${quota}`)
}
// The leads engine's own pace stays well under its share.
let used = 0
for (let left = 86400; left > 0; left -= 1800) used += perRound(300 - used, left, 1800, 100)
assert.ok(used <= 300)
// Pace: on time is 1; well ahead of the clock slows down; nothing left stops.
const noon = new Date('2026-12-10T12:00:00Z')
assert.equal(budgetFactor(300, 350, 650, noon), 1)
assert.ok(budgetFactor(600, 50, 650, noon) > 1)
assert.equal(budgetFactor(650, 0, 650, noon), Infinity)
// Idle lists alone stay well inside the share.
const idlePerDay = lists.length * (86400 / IDLE_S)
assert.ok(idlePerDay < 650, `idle lists use ${idlePerDay} a day`)

console.log(`Headlines check passed (${items.length} of ${sample.articles.length} sample articles kept, ${lists.length} lists, idle ${idlePerDay} requests a day, a watched list every ${WANTED_S / 60} min).`)
