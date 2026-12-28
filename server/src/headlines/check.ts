/**
 * A quick check of "Headlines from around the web": the lists asked for, the GNews answer as
 * headlines (filters, duplicates), what the public route answers, and the budget split with the
 * leads. Samples follow GNews's documented v4 response. No network, no database.
 *
 *   cd server && npx tsx src/headlines/check.ts
 */
import assert from 'node:assert/strict'

import { config } from '../config'
import { parseGNews, gnewsError, gnewsParams } from '../leads/gnews'
import { budgetLeft } from '../leads/usage'
import { perRound } from '../leads/engine'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkDetails } from './check-details'
import { checkDeskNav } from './check-desknav'
import { checkQuality } from './check-quality'
import { fullTextDomainProblem, fullTextDomains } from './fulltext'
import { loggableQuery, normaliseQuery, searchTerms, tsQueryText } from './search'
import { gnewsSearchQuery } from './engine'
import { indexNowBody } from '../indexnow'
import { DESK_IDLE_S, FIRST_RETRY_S, IDLE_S, KEEP_S, STALE_S, WANTED_S, answer, budgetFactor, merge, queryRefused, sameEvent } from './engine'
import { GUARDED_DESKS, deskAccepts, deskVerdict, guardItems } from './guard'
import { AFRICAN_EDITIONS, CREDIT, DESCRIPTION_MAX, DESK_SEARCH, LIST_MAX, allLists, deskList, plainQuery, editionList, NOT_AN_ARTICLE, capEvents, cutTitle, cleanItems, isIconImage, isItemId, itemId, listKeyFor, nearSame, publicItem, toItems, trimDescription, EXCERPT_MAX, excerptOf, bodyOf, fullTextAllowed } from './lists'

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
assert.ok(NOT_AN_ARTICLE.test('Verifying Device'), 'a bot wall read as a headline (seen on the live United Kingdom edition)')

// Titles the news index cut at their first hyphen (all seen on the live site, 27 December 2026) are not shown.
for (const t of ['free after 42 days with no new infections', 'bedroom house in Illinois in 2021 and listed it on Airbnb a year later', 'hee Surpasses 50 Billion Won Sales With Gold Bar Welfare', 'style pesto avocado toast recipe for a flavourful party starter', "rae's Wife Kim Song Responds to Malicious Comments", 'wicket win over Proteas, becomes 1st woman to score 1,000 T20 runs'])
  assert.ok(cutTitle(t), `cut title: ${t}`)
for (const t of ['iPhone 18 Pro colours leak', 'eBay to cut 800 jobs', 'mRNA vaccine trial begins in Kigali', 'macOS 27 arrives', 'x86 chips face new rival', 'Kenya declared Ebola-free after 42 days', '« Je reste » : le président répond', '‘My baby cries day and night’: mothers go hungry', '37g protein paneer tikka', 'アラブニュース', 'de Kock hits century as Proteas win'].slice(0, 10)) assert.ok(!cutTitle(t), `whole title: ${t}`)
assert.equal(cleanItems([{ title: 'free after 42 days with no new infections', url: 'https://a.example/1', source: { name: 'A', url: null } }, { title: 'Kenya declared Ebola-free after 42 days', url: 'https://a.example/2', source: { name: 'A', url: null } }], []).length, 1, 'a cut title is left out of a list')

// One event does not fill a list: two headlines about it, the first ones met; the rest are left out.
{
  const maldives = ['Maldives confirms Christmas and New Year celebrations at tourist resorts', 'Maldives rolls back Christmas restrictions after US criticism: Tourism ministry says resorts can continue New Year festivities', 'Maldives allows resort Christmas and New Year celebrations', 'Maldives says Christmas celebrations can continue at resorts', 'Maldives Government Backtracks on Christmas Ban, Confirms Resort Festivities to Proceed as Usual']
  const others = ['Penang hotel on list of world\'s best new luxury hotels', 'Hotels check in a holiday surge as demand runs hot', 'Beijing Luxury Hotels and Restaurants Worth Booking in 2027']
  const kept = capEvents([...maldives, ...others].map((title) => ({ title }))).map((i) => i.title)
  assert.deepEqual(kept.filter((t) => t.includes('Maldives')).slice(0, 2), maldives.slice(0, 2), 'the first two headlines about the Maldives decision stay')
  assert.ok(!kept.includes(maldives[2]) && !kept.includes(maldives[3]), 'the third and fourth, recognised as the same event, are left out')
  assert.deepEqual(kept.filter((t) => !t.includes('Maldives')), others, 'different stories all stay')
  // An edition's titles all name the country: that alone does not make two stories one event.
  const ci = ['Côte d’Ivoire: les activités du PDCI-RDA provisoirement suspendues par la justice', "Côte d'Ivoire: le travail des enfants persiste dans le cacao", 'Côte d’Ivoire : la CAN 2027 se prépare à Abidjan']
  assert.equal(capEvents(ci.map((title) => ({ title }))).length, 3)
  assert.ok(sameEvent('Kenya central bank cuts main lending rate to 9 percent', 'Central Bank of Kenya cuts lending rate to 9%', true))
}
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
const many = parseGNews({ articles: Array.from({ length: 30 }, (_, i) => art(`m${i}`, `${['Harbour', 'Senate', 'Copper', 'Vaccine', 'Drought', 'Striker'][i % 6]} story ${i} ${'abcdefghijklmnopqrstuvwxyzABCD'[i]}${i * 7} unrelated ${String.fromCharCode(65 + i)}${i}x item${i}q topic${i}z`, `https://m.example/${i}`)) })
assert.equal(toItems(many.articles, []).length, LIST_MAX)
assert.equal(LIST_MAX, 25, 'a whole Essential answer is kept: more headlines for the same requests')

/* ---------- Lists ---------- */

const rw = editionList('RW')!
// English-language editions outside Africa ask for their top headlines in English (the live United States edition was a quarter Spanish); others in their own languages.
for (const c of ['US', 'GB', 'AU', 'NZ']) assert.equal((editionList(c)!.request as { lang?: string }).lang, 'en', c)
for (const c of ['FR', 'DE', 'BR', 'JP']) assert.equal((editionList(c)!.request as { lang?: string }).lang, undefined, c)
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

// ---------- The living desks: their searches ----------
// GNews's syntax (gnews.io/docs/query-syntax): capital AND, OR, NOT; a phrase in quotes; any word
// with a character other than a letter or a digit must be quoted; every bracket closed; NOT before
// each word or phrase to leave out; 200 characters at most.
const LIVING = ['travel', 'hotels', 'lifestyle', 'fashion', 'beauty']
assert.deepEqual(GUARDED_DESKS.slice().sort(), LIVING.slice().sort(), 'the guard covers the five living desks and nothing else')
for (const d of LIVING) {
  const query = DESK_SEARCH[d]
  assert.ok(query.length <= 190, `${d}: ${query.length} characters; kept under 190 of GNews's 200`)
  assert.equal(query, query.trim().replace(/\s+/g, ' '), `${d}: single spaces only`)
  assert.equal((query.match(/"/g) ?? []).length % 2, 0, `${d}: every quote closed`)
  // One bracketed group of subjects, then only NOT terms.
  const shape = query.match(/^\((.+)\)((?: NOT (?:"[^"]+"|[A-Za-z0-9]+))+)$/)
  assert.ok(shape, `${d}: (a OR b …) NOT x NOT y`)
  assert.ok(!/[()]/.test(shape![1]), `${d}: one pair of brackets`)
  const term = /^(?:"[A-Za-z0-9]+(?: [A-Za-z0-9]+)+"|[A-Za-z0-9]+)$/
  const subjects = shape![1].split(' OR ')
  assert.ok(subjects.length >= 8, `${d}: several subject words`)
  for (const t of subjects) {
    assert.ok(term.test(t), `${d}: "${t}" is a word of letters and digits, or a quoted phrase of them`)
    assert.ok(!/^(AND|OR|NOT)$/i.test(t), `${d}: no stray operator`)
  }
  const nots = shape![2].trim().split(/ ?NOT /).filter(Boolean)
  assert.ok(nots.length >= 4, `${d}: its false friends are named`)
  for (const t of nots) assert.ok(term.test(t), `${d}: NOT "${t}"`)
  assert.equal(new Set([...subjects, ...nots].map((t) => t.toLowerCase())).size, subjects.length + nots.length, `${d}: no word twice`)
  // Without its NOT words (what is asked if GNews refuses the search): the subjects alone.
  assert.equal(plainQuery(query), shape![1])
  assert.equal(gnewsParams(deskList(d)!.request).get('q'), query)
  // Every subject word of the search is a subject for the guard too, or the desk would refuse its own answers.
  for (const t of subjects) assert.ok(deskAccepts(d, { title: `Report: ${t.replace(/"/g, '')} trends for 2027` }), `${d}: the guard knows "${t}"`)
}
// The words that brought the wrong stories in are gone as subjects.
assert.ok(!/\brunway\b/i.test(DESK_SEARCH.fashion), 'fashion: no "runway" (planes veer off them)')
assert.ok(!/(^|[( ])hotel( |$)/.test(DESK_SEARCH.hotels.replace(/"[^"]+"/g, '')), 'hotels: no bare "hotel" (the scene of a crime)')
assert.ok(!/(^|[( ])(airport|cruise)( |$)/.test(DESK_SEARCH.travel.replace(/"[^"]+"/g, '')), 'travel: no bare "airport" or "cruise"')
assert.equal(plainQuery(DESK_SEARCH.africa), null, 'a search without NOT words has no simpler form')
assert.equal(plainQuery('(a OR "b c") NOT x NOT "y z"'), 'a OR "b c"')
// Only a 400 about the request counts as a refused search: not the key, the quota or GNews being down.
assert.ok(queryRefused(gnewsError(400, { errors: { q: 'Syntax error' } })))
assert.ok(!queryRefused(gnewsError(400, { errors: ['You did not provide an API key.'] })))
assert.ok(!queryRefused(gnewsError(403, { errors: ['You have reached your request limit for today'] })))
assert.ok(!queryRefused(gnewsError(429, { errors: ['Too many requests'] })))
assert.ok(!queryRefused(gnewsError(503, null)))
assert.ok(!queryRefused(new Error('The operation was aborted due to timeout')))
assert.ok(FIRST_RETRY_S < 600, 'a list with nothing yet is retried sooner than ten minutes')

// ---------- The living desks: the relevance guard (guard.ts) ----------
// Titles and descriptions as they were on the live desks on 27 December 2026, minutes after the desks went live.
const refused: Record<string, [string, string?][]> = {
  hotels: [
    ['13-yr-old girl lured on pretext of lift, raped in Ludhiana hotel; 1 held, second on the run', 'The arrested accused has been identified as Honey Chauhan'],
    ['Minor girl gangraped in Ludhiana hotel, one held', 'The police have arrested Honey Chauhan, while efforts are underway to trace'],
    ['New York man found with 70 pounds of weed at Charlottesville hotel gets 21 months'],
    ['Gavin Newsom’s Press Office Posts Weird AI Video of Him Replacing Trump in Home Alone 2 Hotel Cameo, Even Though He Signed Deepfake Crackdowns'],
    ['Tourist found dead in luxury hotel room in Bali'],
    ['Union calls strike a last resort as talks stall'],
    ['Paris Hilton shares family Christmas photos'],
    ['Fire at five-star hotel injures 12 guests'],
    ['Students protest over hostel fees'],
  ],
  fashion: [
    ['Pilot uninjured after plane veers off runway at east San Jose airport', 'The pilot, who was the sole occupant, was uninjured and able to self-extricate'],
    ['Plane carrying 185 people in near miss with delivery van on runway', 'A delivery van came within 22.5 metres of a passenger plane'],
    ['SJ: Propeller Plane Overshoots Runway On Landing At Reid-Hillview County Airport'],
    ['George Kittle kicks off new ‘Harry Potter’ series with teammates in iconic fashion', '49ers star George Kittle partnered with HBO to treat teammates'],
    ['City win the derby in dramatic fashion'],
    ['Vinyl records are back in vogue'],
    ['Kremlin rolls out the red carpet for visiting delegation'],
    ['Gates shut for devotees, red carpet for VIPs at Tirumala, alleges YSRCP'],
    ['Bills beat Broncos in dramatic fashion, close in on AFC\'s No.1 seed'],
    ['Delta plane slides off the runway at Minnesota airport'],
    ['New runway opens at Kigali airport'],
    ['Model town planned for 20,000 residents'],
  ],
  beauty: [
    // Make-up as a film's craft led the live Beauty desk (27 December 2026): screen stories, not beauty.
    ['Aaron Taylor-Johnson Spent Four Hours Putting on His \'Werwulf\' Makeup'],
    ['\'Harry Potter\' Voldemort Hand Actor Teases Makeup Process'],
    ['How the prosthetics team built the creature for the new Frankenstein', 'The make-up department on six months of work'],
    ['The Oscar-winning makeup artist behind the monster makeup of the year'],
    ['Christmas Day tragedy as ‘human remains’ wash up at popular beauty spot', 'Inquiries are ongoing to establish the identity of the deceased'],
    ['Tragedy as body found on shoreline at popular beauty spot', 'A police investigation is under way'],
    ['Salah scores a beauty as Liverpool go top'],
    ['The beauty of the Rwandan hills in the dry season'],
    ['Miss Universe: the beauty queen who became a senator'],
    ['Selectors question the make-up of the squad'],
    ['Serum Institute to supply 10 million vaccine doses'],
    ['Darlington shoplifter admits Boots and Perfume Shop thefts'],
    ['Black beauty spotted in the wild'],
  ],
  travel: [
    ['Mandi tunnel fire: Moving Fortuner goes up in flames, 4 UP tourists jump to safety'],
    ['Beirut airport suspends flights amid Hezbollah blockade', 'Beirut airport suspends flights as Hezbollah supporters block roads'],
    ['KCCI condoles death of 4 tourists in Highway mishap, 3 in Tulail avalanche'],
    ['Brady Tkachuk scores for 500th NHL point, Panthers cruise past Lightning', 'Matthew Tkachuk has three assists for Florida'],
    ['Houthi Cruise Missile Attack On Riyadh Kills Two Women, Injures 24'],
    ['Indian family affected by Riyadh airport attack returns home after treatment'],
    ['Pilot uninjured after plane veers off runway at east San Jose airport'],
    ['Tom Cruise confirms a new Mission: Impossible'],
    ['Visa shares rise after quarterly earnings beat'],
    ['US tightens H-1B visa rules for tech workers'],
    ['Arsenal travel to Anfield without their captain', 'The Premier League leaders are missing three players'],
    ['Tourist bus crash on mountain road'],
  ],
  lifestyle: [
    ['Police investigating after man found dead during a wellbeing check', 'Police in New London are investigating after a man was found dead'],
    ['Dear Annie: Wife thinks bachelor parties are a recipe for disaster. Why am I denied this?'],
    ['One-Day Flash Sale: Up to 25% Off Ivermectin and Other Wellness Products Our Readers Bought Most', '(Note: Thank you for supporting businesses like the one presenting a sponsored message below'],
    ['Minister faces lifestyle audit over undeclared properties'],
    ['Cooking gas prices rise again in Nairobi'],
    ['Officers carry out wellness check, find two bodies'],
    ['More Than 400 Wellness Brands Gather in Haikou, Tapping into Hainan FTP Opportunities', 'HAIKOU, China, Dec. 26, 2026 /PRNewswire/ -- A report from the Hainan International Media Center'],
  ],
}
const accepted: Record<string, [string, string?][]> = {
  hotels: [
    ['Hotels check in a holiday surge as demand runs hot', 'Hotel chains across India are reporting strong leisure demand'],
    ['Where to Stay in Phuket in 2027 for Your Family Holiday: Discover Phuket Marriott Resort & Spa, Merlin Beach'],
    ['California Airbnb offers overnight stays with 13 golden retrievers near Joshua Tree'],
    ['Maldives rolls back Christmas restrictions after US criticism: Tourism ministry says resorts can continue New Year festivities'],
    ['NUSTAR Resort Cebu’s Sto. Niño Garden Offers a Moment of Reflection Amid Sinulog Festivities'],
    ['Accor to open 30 properties across East Africa by 2028'],
    ['New hotel opens on Lake Kivu with 120 rooms'],
    ['Hotel group reports record occupancy for December'],
    ['Review: a boutique hotel in Zanzibar’s Stone Town'],
    ['Hospitality sector adds 4,000 jobs in Rwanda'],
  ],
  fashion: [
    ['Best Boxing Day fashion deals in Canada 2026', 'Shop the best Boxing Day fashion deals in Canada, from Aritzia loungewear'],
    ['Eastbourne menswear business attracts attention from famous faces'],
    ['Estonian fashion designer collaborates with painter to make Venice Biennale collection'],
    ['The silver dollar: why 50-plus influencers are fashion and beauty’s hottest ticket'],
    ['Paris Fashion Week: five collections everyone is talking about'],
    ['Dior names new creative director'],
    ['Lagos designers bring Ankara to the Milan runway show'],
    ['Met Gala 2027 theme announced'],
    ['The best dressed stars on the red carpet at the Golden Globes'],
    ['Margot Robbie’s stylist on a year of red carpet looks'],
  ],
  beauty: [
    ['From Tinted Sunscreens To Peptide Lip Balms: Indie Beauty Trends That Defined 2026'],
    ['Winter-proof your beauty routine', 'Dry skin solutions: Dermatologist shares expert tips on winter make up application'],
    ['Best Boxing Day beauty deals worth adding to cart now', 'Shop the best Boxing Day beauty deals in Canada, from Dyson hair tools and CeraVe skincare'],
    ['Jahn promises Indian beauty. Does its range reflect India?'],
    ['L’Oréal buys a Kenyan haircare brand'],
    ['The five fragrances perfumers wear themselves'],
    ['Does SPF 100 sunscreen protect better? What dermatologists say'],
    ['A beauty brand built on shea butter goes global'],
  ],
  travel: [
    ['Thailand targets $108 billion tourism revenue in 2027', 'Thailand targets 2027 tourism revenue of 2.82 trillion baht'],
    ['Tourists face steep surcharge in Italy amid crackdown on overtourism'],
    ['How Much Southwest Airlines\' New 34-36-Inch Assigned Seats Cost On A Typical Flight'],
    ['Snow disrupts Japan air travel, over 200 flights scrapped', 'Heavy snow in Japan forced airlines to cancel more than 200 flights'],
    ['Post-Christmas travel rush underway as winter storms threaten flight delays'],
    ['Keralam looks to give toddy a new lease of life through tourism'],
    ['Rwanda and Ghana agree visa-free travel'],
    ['RwandAir adds a new route to Paris; airline to fly three times a week'],
    ['The 20 destinations to visit in 2027'],
    ['New cruise ship to call at Mombasa from March'],
  ],
  lifestyle: [
    ['9 Wellness Trends That Shaped India in 2026', 'From running and social sports to gut health and mental healthcare'],
    ['3 recipes for your leftover Christmas ham'],
    ['Nita Ambani’s parenting lesson: ‘Don’t fill your children’s days with packed schedules’'],
    ['A Practical Overview of Survival Gardening for Beginners'],
    ['Throwing A New Year\'s Eve Party? Batch Make These Cocktail Recipes To Ensure The Party Doesn\'t Stop'],
    ['From sugar swaps to patient parenting: 13 wellness hacks that changed our lives in 2026'],
    ['Interior design trends for 2027: warm woods and curved sofas'],
    ['Why your wellbeing improves when you garden'],
    ['A recipe for the perfect jollof rice'],
  ],
}
for (const d of LIVING) {
  for (const [title, description] of refused[d]) assert.ok(!deskAccepts(d, { title, description }), `${d} must refuse: ${title} (${JSON.stringify(deskVerdict(d, { title, description }))})`)
  for (const [title, description] of accepted[d]) assert.ok(deskAccepts(d, { title, description }), `${d} must keep: ${title} (${JSON.stringify(deskVerdict(d, { title, description }))})`)
}
// The two headlines that led the Hotels and Fashion desks, and why each is refused.
assert.deepEqual(deskVerdict('hotels', { title: refused.hotels[0][0] }), { ok: false, why: 'excluded', term: 'lured' })
assert.deepEqual(deskVerdict('fashion', { title: refused.fashion[0][0] }), { ok: false, why: 'excluded', term: 'uninjured' })
// Each alone is enough: the crime words, and (were they not there) the missing subject.
assert.equal(deskVerdict('hotels', { title: 'Home Alone 2 Hotel Cameo' }).why, 'off-topic')
assert.equal(deskVerdict('fashion', { title: 'New runway opens at Kigali airstrip' }).why, 'excluded')
assert.equal(deskVerdict('fashion', { title: 'Runway resurfacing to close for a week' }).why, 'off-topic')
// A distressing word in the outlet's description refuses it too; the subject must be in the title itself.
assert.ok(!deskAccepts('hotels', { title: 'Resort closes its doors', description: 'Police said two guests were killed.' }))
assert.ok(!deskAccepts('beauty', { title: 'What we learned this year', description: 'A look at skincare and beauty.' }))
// Whole words only: grape, skills, Robbie, blazer, seaweed, deadline and terroir are not crimes.
for (const title of ['Grape seed skincare: does it work?', 'Makeup skills every beginner needs', 'The blazer is back: beauty looks to match', 'Seaweed serums and the deadline for the new SPF rules'])
  assert.ok(deskAccepts('beauty', { title }), `beauty must keep: ${title}`)
// Other desks and the editions are not guarded.
assert.deepEqual(deskVerdict('world', { title: 'Police arrest three after hotel shooting' }), { ok: true, why: 'unguarded' })
assert.ok(deskAccepts(null, { title: 'Anything' }))
assert.equal(guardItems('africa', [{ title: 'Police arrest three' }]).length, 1)
assert.equal(guardItems('hotels', [{ title: refused.hotels[0][0] }, { title: accepted.hotels[0][0] }]).length, 1)

// As served: a stored living-desk list passes the guard again, so a headline stored before the guard never shows.
{
  const stored = [
    { title: refused.hotels[0][0], url: 'https://ht.example/ludhiana', source: { name: 'Hindustan Times', url: null }, description: refused.hotels[0][1] ?? null },
    { title: accepted.hotels[0][0], url: 'https://et.example/hotels-surge', source: { name: 'Economic Times', url: null }, description: accepted.hotels[0][1] ?? null },
  ] as any
  const served = answer('desk:hotels', 'hotels', { items: stored, fetched_at: new Date(), age_s: 60 }, [], { limit: 10 })
  assert.deepEqual(served.items.map((i) => i.title), [accepted.hotels[0][0]], 'the crime story stored for the Hotels desk is not served')
  // A desk left with nothing answers like a desk with no headlines yet: no items, nothing broken.
  const none = answer('desk:fashion', 'fashion', { items: [{ title: refused.fashion[0][0], url: 'https://mn.example/plane', source: { name: 'The Mercury News', url: null } }] as any, fetched_at: new Date(), age_s: 60 }, [], { limit: 10 })
  assert.deepEqual(none.items, [])
  // The same stored rows on an unguarded list are served as before.
  assert.equal(answer('desk:world', 'world', { items: stored, fetched_at: new Date(), age_s: 60 }, [], { limit: 10 }).items.length, 2)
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
const deskNavChecked = checkDeskNav()
const qualityChecked = checkQuality()
console.log(`Headlines check passed (${items.length} of ${sample.articles.length} sample articles kept, ${lists.length} lists, idle ${idlePerDay} requests a day, a watched list every ${WANTED_S / 60} min; ${detailsChecked}; ${deskNavChecked}; ${qualityChecked}).`)
