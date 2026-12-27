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
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkDetails } from './check-details'
import { fullTextDomainProblem, fullTextDomains } from './fulltext'
import { loggableQuery, normaliseQuery, searchTerms, tsQueryText } from './search'
import { gnewsSearchQuery } from './engine'
import { indexNowBody } from '../indexnow'
import { DESK_IDLE_S, IDLE_S, KEEP_S, STALE_S, WANTED_S, answer, budgetFactor, merge, sameEvent } from './engine'
import { AFRICAN_EDITIONS, CREDIT, DESCRIPTION_MAX, LIST_MAX, allLists, deskList, editionList, NOT_AN_ARTICLE, cleanItems, isIconImage, isItemId, itemId, listKeyFor, nearSame, publicItem, toItems, trimDescription, EXCERPT_MAX, excerptOf, bodyOf, fullTextAllowed } from './lists'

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

// The leads' parse is unchanged: a description of at most 300 characters, no picture, never the text.
const forLeads = parseGNews(sample)
assert.ok(forLeads.articles.every((a) => !('image' in a) && !('content' in a)), 'the leads keep no picture and no text')
assert.ok(!JSON.stringify(forLeads).includes('FULL ARTICLE TEXT') && !JSON.stringify(forLeads).includes('img.example'))
assert.ok(parseGNews({ articles: [art('x', 'A long description here', 'https://x.example/a', { description: 'word '.repeat(200) })] }).articles[0].description!.length <= 300)

// The headlines' parse: the description read long and the picture's link; the text only when asked for.
const parsed = parseGNews(sample, { descriptionMax: 1000, image: true })
assert.ok(parsed.articles.every((a) => !('content' in a)), 'parseGNews keeps no content unless asked')
assert.equal(parsed.articles[0].image, 'https://img.example/1.jpg')
assert.equal(parseGNews({ articles: [art('y', 'A picture that is not a web link', 'https://y.example/a', { image: 'javascript:alert(1)' })] }, { image: true }).articles[0].image, null, 'only http(s) pictures')
const items = toItems(parsed.articles, ['acme corp'], 'KE')
assert.deepEqual(items.map((i) => i.title), ['Kenya’s central bank cuts its main rate to 9%', 'Floods close the main road between Nairobi and Mombasa'])
assert.deepEqual(Object.keys(items[0]).filter((k) => k !== 'excerpt').sort(), ['country', 'description', 'id', 'image', 'lang', 'publishedAt', 'source', 'title', 'url'])
assert.deepEqual(Object.keys(items[0].source).sort(), ['name', 'url'])
assert.equal(items[0].description, 'A short summary of the article.')
assert.equal(items[0].country, 'KE')
assert.equal(items[0].image, 'https://img.example/1.jpg')
const text = JSON.stringify(items)
assert.ok(!text.includes('FULL ARTICLE TEXT'), 'never the article text')

/* ---------- Ids: stable, from the link ---------- */

assert.ok(isItemId(items[0].id))
assert.equal(items[0].id, itemId('https://outlet-1.example/economy/rate-cut'), 'tracking parameters and www do not change the id')
assert.equal(itemId('https://a.example/x#top'), itemId('https://www.a.example/x'))
assert.notEqual(itemId('https://a.example/x'), itemId('https://a.example/y'))
assert.ok(!isItemId('../etc/passwd') && !isItemId('ABCDEF0123456789'))

/* ---------- The outlet's description, trimmed on a sentence ---------- */

const sentence = (n: number) => `Sentence number ${n} says something about the news of the day in a few words.`
const long = Array.from({ length: 12 }, (_, n) => sentence(n)).join(' ')
const cut = trimDescription(long)!
assert.ok(cut.length <= DESCRIPTION_MAX && cut.endsWith('.') && long.startsWith(cut), `whole sentences: ${cut.length}`)
assert.equal(trimDescription('Short and complete.'), 'Short and complete.')
assert.equal(trimDescription('Ends with feed leftovers [+2345 chars]'), 'Ends with feed leftovers')
assert.equal(trimDescription('Cut by the publisher...'), 'Cut by the publisher…')
assert.equal(trimDescription('   '), null)
assert.equal(trimDescription(null), null)
const oneLong = trimDescription('word '.repeat(150))!
assert.ok(oneLong.length <= DESCRIPTION_MAX && oneLong.endsWith('…'), 'no sentence: cut at a word')

/* ---------- The excerpt ---------- */
{
  const sentence = (n: number) => `Sentence number ${n} of the report says something that takes about eighty characters to say.`
  const para = (from: number, n: number) => Array.from({ length: n }, (_, i) => sentence(from + i)).join(' ')
  const long = [para(1, 4), para(5, 4), para(9, 4), para(13, 4), para(17, 4)].join('\n\n')
  const ex = excerptOf(long, { description: sentence(1), total: long.length })!
  assert.ok(ex.endsWith(' …'), 'the article goes on')
  assert.ok(ex.length <= EXCERPT_MAX + 2 && ex.length > 500, `long text: a real excerpt, capped (${ex.length})`)
  assert.ok(/[.!?] …$/.test(ex), 'cut at the end of a sentence')
  assert.ok(ex.split('\n\n').length <= 4)
  assert.ok(!ex.includes(sentence(12)), 'never the whole text')
  // A short article: never more than half of it.
  const short = para(1, 8)
  assert.ok(excerptOf(short, { total: short.length })!.length <= short.length / 2 + 2, 'half the article at most')
  // The Free plan's cut, with its tail: the tail goes, and the total length is known from it.
  const cut = parseGNews({ articles: [art('c', 'A cut article here', 'https://c.example/a', { content: `${para(1, 3)} [+4200 chars]` })] }, { content: 4000 }).articles[0]
  assert.equal(cut.contentLength, para(1, 3).length + 4200)
  assert.ok(!/chars\]/.test(cut.content!))
  const cutEx = excerptOf(cut.content, { description: 'A short summary of the article.', total: cut.contentLength })!
  assert.equal(cutEx, `${para(1, 3)} …`)
  // The feed's own cut stops mid-sentence: the excerpt stops at the last whole sentence.
  assert.equal(excerptOf(`${para(1, 3)} And then a sentence that the feed cut in the mid [+900 chars]`, { total: 2000 }), `${para(1, 3)} …`)
  // Tags and entities go; paragraphs stay.
  const html = parseGNews({ articles: [art('h', 'An article in HTML here', 'https://h.example/a', { content: `<p>${para(1, 3)}</p><p>Tom &amp; Jerry <b>said</b> so. ${para(4, 3)}</p><script>alert(1)</script>${para(20, 12)}` })] }, { content: 4000 }).articles[0]
  const htmlEx = excerptOf(html.content, { total: html.contentLength })!
  assert.ok(!/[<>]|&amp;|alert/.test(htmlEx) && htmlEx.includes('Tom & Jerry said so.') && htmlEx.includes('\n\n'))
  // Nothing when it only repeats the description, adds little to it, or there is none.
  const d = para(1, 3)
  assert.equal(excerptOf(d, { description: d, total: 5000 }), null, 'the same as the description')
  assert.equal(excerptOf(`${d} ${sentence(4).slice(0, 60)}`, { description: d, total: 5000 }), null, 'hardly more than the description')
  assert.equal(excerptOf(null), null)
  assert.equal(excerptOf('Too short to be worth quoting. [+3000 chars]'), null)
  // A first paragraph that is only the headline is skipped.
  assert.ok(!excerptOf(`A headline of its own\n\n${long}`, { title: 'A headline of its own', total: 9000 })!.startsWith('A headline'))
  // Asked for, the excerpt is on the item; in a list it never is.
  const withText = toItems(parseGNews({ articles: [art('e', 'An article with its opening text', 'https://e.example/a', { content: long })] }, { content: 4000, image: true }).articles, [], 'KE')[0]
  assert.equal(withText.excerpt, excerptOf(long, { total: long.length }))
  // The full text: never without a listed outlet, and only when GNews sent the whole article.
  assert.equal('body' in withText, false, 'no outlet listed: the text is dropped')
  const parsedFull = parseGNews({ articles: [art('e', 'An article with its opening text', 'https://www.e.example/a', { content: long }), art('f', 'Another outlet entirely', 'https://f.example/a', { content: long }), art('g', 'Cut short by the feed', 'https://e.example/b', { content: `${long} [+900 chars]` })] }, { content: 60000, image: true }).articles
  assert.equal(parsedFull[0].contentComplete, true)
  assert.equal(parsedFull[2].contentComplete, false)
  const full = toItems(parsedFull, [], 'KE', ['e.example'])
  assert.equal(full[0].body, long, 'a listed outlet: the whole text, paragraphs kept')
  assert.equal(full[1].body, undefined, 'an outlet that is not listed: nothing')
  assert.equal(full[2].body, null, 'cut by the feed: nothing, the excerpt stands')
  assert.equal(parseGNews({ articles: [art('e', 'An article with its opening text', 'https://e.example/a', { content: long })] }, { content: 500 }).articles[0].contentComplete, false, 'cut by our own limit')
  assert.ok(fullTextAllowed('https://news.e.example/x', ['e.example']) && !fullTextAllowed('https://note.example/x', ['e.example']) && !fullTextAllowed('https://e.example.evil.test/x', ['e.example']) && !fullTextAllowed('not a link', ['e.example']))
  // The list itself: one outlet per entry, never an address many publishers share.
  for (const shared of ['substack.com', 'blogspot.com', 'wordpress.com', 'medium.com', 'co.uk', 'com.ng', 'org.za', 'ac.ke', 'com', 'msn.com', 'https://www.Medium.com/', '10.0.0.1', 'not a domain', '*.example.com', '']) assert.ok(fullTextDomainProblem(shared), `${shared || '(empty)'} must be refused`)
  for (const one of ['example.com', 'news.example.org', 'someone.substack.com', 'theeastafrican.co.ke', 'https://www.example.co.uk/news']) assert.equal(fullTextDomainProblem(one), null, `${one} is one outlet`)
  const sorted = fullTextDomains(' Example.com, https://www.example.co.uk/x ,substack.com, co.uk,example.com,, someone.substack.com')
  assert.deepEqual(sorted.allowed, ['example.com', 'example.co.uk', 'someone.substack.com'])
  assert.deepEqual(sorted.refused.map((r) => r.entry), ['substack.com', 'co.uk'])
  assert.deepEqual(fullTextDomains(undefined), { allowed: [], refused: [] })
  // Even handed a shared address directly, nothing under it is allowed.
  assert.ok(!fullTextAllowed('https://anyone.substack.com/p/x', ['substack.com']) && !fullTextAllowed('https://www.bbc.co.uk/news/1', ['co.uk']) && fullTextAllowed('https://someone.substack.com/p/x', ['someone.substack.com']))
  assert.equal(toItems(parsedFull, [], 'KE', ['example'])[0].body, undefined, 'a bare suffix lists nobody')
  assert.equal(bodyOf(long, { complete: false }), null)
  assert.equal(bodyOf('Too short.', { complete: true }), null)
  assert.ok(!bodyOf(`A headline of its own\n\n${long}`, { title: 'A headline of its own', complete: true })!.startsWith('A headline'))
  assert.ok(!('excerpt' in publicItem(withText, true)), 'a list never carries the excerpt')
  assert.ok(!JSON.stringify(withText).includes(sentence(14)), 'the text beyond the excerpt is dropped')
}

/* ---------- What leaves the server ---------- */

const stored = { ...items[0], content: 'SECRET BODY', image: 'https://img.example/1.jpg', extra: 1 } as any
assert.deepEqual(Object.keys(publicItem(stored, true)).sort(), ['country', 'description', 'id', 'image', 'lang', 'publishedAt', 'source', 'title', 'url'])
assert.ok(!JSON.stringify(publicItem(stored, true)).includes('SECRET'), 'content never leaves')
// IndexNow: the story addresses plus the front page, the key file at the site's root.
{
  const b = indexNowBody(['a-story', 'a-story', ''], 'https://mirroractu.net', 'k'.repeat(32))
  assert.deepEqual(b, { host: 'mirroractu.net', key: 'k'.repeat(32), keyLocation: `https://mirroractu.net/${'k'.repeat(32)}.txt`, urlList: ['https://mirroractu.net/story/a-story', 'https://mirroractu.net/'] })
}
// Bot checks and error pages read instead of an article are not headlines.
for (const t of ['Checking your browser', 'Captcha', 'One moment, please...', 'Just a moment...', 'Access Denied', 'Attention Required! | Cloudflare', '404 Not Found']) assert.ok(NOT_AN_ARTICLE.test(t), t)
for (const t of ['Arsenal check on Saka before Wolves trip', 'Kenya denies access to protesters', 'Just a moment of silence: Kigali remembers', 'Access denied to opposition candidate, party says']) assert.ok(!NOT_AN_ARTICLE.test(t), t)
assert.equal(cleanItems([{ title: 'Checking your browser', url: 'https://a.example/x', source: { name: 'A', url: null } }, { title: 'A real headline about Kigali', url: 'https://b.example/y', source: { name: 'B', url: null } }], []).length, 1)
// Outlet icons and logos sent as the picture are dropped; real photos are kept.
for (const u of ['https://s.yimg.com/cv/apiv2/default/icons/favicon_y24_48x48.svg', 'https://x.example/favicon.ico', 'https://x.example/img/site-logo.png', 'https://x.example/default-image.jpg']) assert.ok(isIconImage(u), u)
for (const u of ['https://www.sportsnet.ca/wp-content/uploads/2026/12/Leafs-1.jpg', 'https://img1.hscicdn.com/image/upload/f_auto/lsci/db/PICTURES/CMS/400700/400758.6.jpg', 'https://x.example/2026/12/catalogue-launch.jpg']) assert.ok(!isIconImage(u), u)
assert.equal(publicItem({ ...stored, image: 'https://s.yimg.com/cv/apiv2/default/icons/favicon_y24_48x48.svg' }, true).image, null)
assert.equal(publicItem(stored, false).image, null, 'HEADLINES_IMAGES off: no picture')
assert.equal(publicItem({ title: 'Old', url: 'https://old.example/a', source: { name: 'Old', url: null } } as any, true).id, itemId('https://old.example/a'), 'items stored before ids get one from their link')

/* ---------- Nothing stores the article's text ---------- */

const here = dirname(fileURLToPath(import.meta.url))
const migrations = join(here, '../../migrations')
const sql = readdirSync(migrations).filter((f) => /headline/.test(f)).map((f) => readFileSync(join(migrations, f), 'utf8').replace(/--.*$/gm, '')).join('\n')
assert.ok(/CREATE TABLE headline_items/.test(sql), 'headline_items exists')
assert.ok(!/\bcontent\b/i.test(sql), 'no column for the article text')
assert.ok(/ADD COLUMN excerpt text CHECK \(excerpt IS NULL OR length\(excerpt\) <= 1000\)/.test(sql), 'the excerpt column is short by constraint')
const engineSrc = readFileSync(join(here, 'engine.ts'), 'utf8')
assert.ok(!/content/.test(engineSrc.match(/INSERT INTO headline_items[\s\S]*?\)/)![0]), 'storeItems writes no content')
assert.ok(items.every((i) => /^https?:\/\//.test(i.url)))
assert.equal(items[0].publishedAt, '2026-12-10T07:30:00.000Z')
assert.ok(nearSame('Floods close the main road', 'Floods close the main road!'))
assert.ok(!nearSame('Floods close the main road', 'Elections set for March'))
const many = parseGNews({ articles: Array.from({ length: 30 }, (_, i) => art(`m${i}`, `${['Harbour', 'Senate', 'Copper', 'Vaccine', 'Drought', 'Striker'][i % 6]} story ${i} ${'abcdefghijklmnopqrstuvwxyzABCD'[i]}${i * 7} unrelated ${String.fromCharCode(65 + i)}${i}x`, `https://m.example/${i}`)) })
assert.equal(toItems(many.articles, []).length, LIST_MAX)
assert.equal(LIST_MAX, 25, 'a whole Essential answer is kept: more headlines for the same requests')

/* ---------- Lists ---------- */

const rw = editionList('RW')!
assert.equal(rw.key, 'ed:RW')
assert.equal(rw.request.endpoint, 'search', 'GNews has no Rwanda headlines: search by name')
assert.equal(gnewsParams(rw.request).get('q'), '"Rwanda"')
assert.equal(gnewsParams(rw.request).get('country'), null)
const ke = editionList('KE')!
assert.equal(ke.request.endpoint, 'search', 'African editions: news that names the country, not GNews\'s country feed')
assert.ok(/Kenya/.test(gnewsParams(ke.request).get('q')!))
assert.equal(gnewsParams(ke.request).get('country'), null)
assert.equal(gnewsParams(ke.request).get('lang'), 'en', 'no Italian or Spanish coverage from abroad')
assert.equal(gnewsParams(editionList('SN')!.request).get('lang'), 'fr', 'Senegal: French-language press')
assert.equal(gnewsParams(editionList('DE')!.request).get('lang'), null, 'outside Africa: the country\'s own languages')
const de = editionList('DE')!
assert.equal(de.request.endpoint, 'top-headlines', 'outside Africa: GNews\'s top headlines for the country')
assert.equal(gnewsParams(de.request).get('country'), 'de')
const int = gnewsParams(editionList('INT')!.request)
assert.equal(int.get('country'), null)
assert.equal(int.get('category'), 'general')
assert.equal(int.get('lang'), 'en')
assert.equal(gnewsParams(editionList('GB')!.request).get('country'), 'gb')
assert.equal(gnewsParams(deskList('business')!.request).get('category'), 'business')
assert.equal(gnewsParams(deskList('tech')!.request).get('category'), 'technology')
assert.equal(gnewsParams(deskList('culture')!.request).get('category'), 'entertainment')
assert.equal(gnewsParams(deskList('sport')!.request).get('country'), null, 'desks are worldwide, not per country')
for (const d of ['climate', 'africa', 'travel', 'hotels', 'lifestyle', 'fashion', 'beauty']) {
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

const fresh = answer('ed:KE', 'Kenya', { items, fetched_at: new Date(Date.now() - 600000), age_s: 600 }, [], { images: true })
assert.deepEqual(Object.keys(fresh).sort(), ['configured', 'credit', 'fetchedAt', 'images', 'items', 'list', 'name', 'stale'])
assert.equal(fresh.items[0].image, 'https://img.example/1.jpg')
assert.equal(answer('ed:KE', 'Kenya', { items, fetched_at: new Date(), age_s: 0 }, [], { images: false }).items[0].image, null)
assert.deepEqual(fresh.credit, { name: 'GNews', url: 'https://gnews.io' })
assert.deepEqual(CREDIT, fresh.credit)
assert.equal(fresh.stale, false)
assert.equal(fresh.items.length, 2)
assert.deepEqual(Object.keys(fresh.items[0]).sort(), ['country', 'description', 'id', 'image', 'lang', 'publishedAt', 'source', 'title', 'url'])
// Stored items with extra fields still leave with only the listed ones.
const leaky = answer('ed:KE', 'in Kenya', { items: [{ ...items[0], content: 'SECRET', image: 'x.jpg' } as any], fetched_at: new Date(), age_s: 0 }, [])
assert.ok(!JSON.stringify(leaky).includes('SECRET') && !JSON.stringify(leaky).includes('x.jpg'))
assert.equal(answer('ed:KE', 'Kenya', { items: many.articles.map((a) => ({ ...publicItem({ title: a.title, url: a.url, source: a.source } as any, false) })), fetched_at: new Date(), age_s: 0 }, [], { limit: 25 }).items.length, 25, 'a desk feed can ask for a whole list')

/* ---------- The Africa desk: its own list and every African edition's, newest first ---------- */

assert.ok(AFRICAN_EDITIONS.includes('RW') && AFRICAN_EDITIONS.includes('KE') && !AFRICAN_EDITIONS.includes('GB') && !AFRICAN_EDITIONS.includes('INT'))
const at = (h: number) => new Date(Date.UTC(2026, 11, 10, h)).toISOString()
const mk = (id: string, title: string, h: number, extra: object = {}) => publicItem({ title, url: `https://${id}.example/a`, source: { name: id, url: null }, publishedAt: at(h), ...extra } as any, true)
const africa = merge('desk:africa', 'africa', [
  { key: 'desk:africa', items: [mk('a', 'African Union summit opens in Addis Ababa', 8), mk('b', 'ECOWAS ministers meet over trade rules', 5)], fetched_at: new Date(), age_s: 300 },
  { key: 'ed:RW', items: [mk('c', 'Rwanda opens a new hospital in Musanze', 9), mk('a', 'African Union summit opens in Addis Ababa', 8)], fetched_at: new Date(), age_s: 900 },
  { key: 'ed:KE', items: [mk('d', 'Kenya rail line reopens after floods', 7)], fetched_at: new Date(), age_s: 1800 },
  { key: 'ed:NG', items: [mk('e', 'Too old to show', 10)], fetched_at: new Date(), age_s: KEEP_S + 1 },
], [], { images: true })
assert.deepEqual(africa.items.map((i) => i.source.name), ['c', 'a', 'd', 'b'], 'newest first, once each, nothing too old')
assert.equal(africa.items[0].country, 'RW', 'each headline names its country')
assert.equal(africa.stale, false)

/* ---------- Same event, other outlets ---------- */

assert.ok(sameEvent('Kenya central bank cuts main lending rate to 9 percent', 'Central Bank of Kenya cuts lending rate to 9%'))
assert.ok(!sameEvent('Kenya central bank cuts main lending rate', 'Floods close main road in Kenya'))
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
const deskCount = lists.filter((l) => l.key.startsWith('desk:')).length
const idlePerDay = (lists.length - deskCount) * (86400 / IDLE_S) + deskCount * (86400 / DESK_IDLE_S)
assert.ok(idlePerDay < 650, `idle lists use ${idlePerDay} a day`)

/* ---------- Site search (search.ts); the SQL itself: CHECK_DATABASE_URL=… npx tsx src/headlines/check-search.ts ---------- */
assert.equal(normaliseQuery('  COP31   Talks!! '), 'cop31 talks')
assert.equal(normaliseQuery('"Nairobi"'), 'nairobi')
assert.equal(normaliseQuery('Ｒｗａｎｄａ'), 'rwanda') // full-width letters folded (NFKC)
assert.equal(normaliseQuery('a'), null)
assert.equal(normaliseQuery('   '), null)
assert.equal(normaliseQuery('x'.repeat(200))!.length, 80)
assert.equal(normaliseQuery('prix du pétrole'), 'prix du pétrole') // accents kept for display; the database folds them
assert.equal(normaliseQuery('⟦rwanda⟧'), 'rwanda') // our highlight markers can never be typed in
// Never counted: emails, handles, phone/card/account numbers, links.
for (const s of ['jane.doe@example.com', 'mail me at jane@x.io', '@someone', '+250 788 123 456', '0788123456', '(415) 555-0199', '4111 1111 1111 1111', 'acct 12345678', 'https://example.com/x', 'www.example.org', 'example.com'])
  assert.equal(loggableQuery(s), null, s)
// Counted: ordinary news searches, years and short numbers included.
for (const [s, n] of [['COP31', 'cop31'], ['Rwanda election 2026', 'rwanda election 2026'], ['élections au Sénégal', 'élections au sénégal'], ['G20 summit', 'g20 summit'], ['inflation 5.4%', 'inflation 5.4%']] as const)
  assert.equal(loggableQuery(s), n, s)
assert.equal(loggableQuery('12'), null) // no letter
assert.equal(loggableQuery('one two three four five six seven eight nine'), null) // a sentence, not a search
assert.equal(loggableQuery('x'.repeat(70)), null)
// Words for the tsquery: letters and digits only (nothing can break out of the quotes), stop words dropped unless that leaves nothing.
assert.deepEqual(searchTerms("The price of oil in Kenya"), ['price', 'oil', 'kenya'])
assert.deepEqual(searchTerms('the who'), ['who'])
assert.deepEqual(searchTerms('the'), ['the'])
assert.deepEqual(searchTerms("l'économie du Sénégal"), ['économie', 'sénégal'])
assert.deepEqual(searchTerms("x' | !y & (z) :* <-> cop31"), ['cop31'])
assert.deepEqual(searchTerms("rob'); DROP TABLE x; --"), ['rob', 'drop', 'table'])
assert.equal(tsQueryText(['kenya', 'oil']), "'kenya' & 'oil':*")
assert.equal(tsQueryText(['g', '7']), "'g' & '7'")
// Modifier letters that unaccent turns into ' or : (ʼ ʹ ʻ ˈ ː, and ŉ, which NFKC makes ʼn) split words; nothing quote-like reaches the tsquery.
assert.deepEqual(searchTerms('\u0149 kenya\u02BCs \u02B9oil\u02D0'), ['kenya', 'oil'])
assert.equal(tsQueryText(["ke'nya", 'o\\il']), "'kenya' & 'oil':*")
assert.ok(searchTerms('a b c d e f g h i j k l').length <= 8)
assert.ok(!/['&|!:()<>\\]/.test(searchTerms(`'"&|!:()<>\\ test`).join('')))

// A reader's search sent on to GNews: every word quoted and required; nothing of GNews's own syntax gets through.
assert.equal(gnewsSearchQuery(['kagame']), '"kagame"')
assert.equal(gnewsSearchQuery(['côte', 'divoire']), '"côte" AND "divoire"')
assert.equal(gnewsSearchQuery(['a"b', 'or', 'x)']), '"ab" AND "or"')
assert.equal(gnewsSearchQuery([]), '')
assert.ok(gnewsSearchQuery('a1 b2 c3 d4 e5 f6 g7 h8'.split(' ')).split(' AND ').length <= 6)

const detailsChecked = await checkDetails()
console.log(`Headlines check passed (${items.length} of ${sample.articles.length} sample articles kept, ${lists.length} lists, idle ${idlePerDay} requests a day, a watched list every ${WANTED_S / 60} min; ${detailsChecked}).`)
