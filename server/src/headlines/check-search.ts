/**
 * Site search against a THROWAWAY database: every migration is applied and rows are written.
 * Never point it at a real database.
 *
 *   CHECK_DATABASE_URL=postgres://… npx tsx src/headlines/check-search.ts
 *
 * Checks: headlines and stories found by full-text search (accents folded, prefix of the last
 * word, title above description above outlet, fresher first among equals), filters, paging,
 * highlighting, close matches by trigram, that headlines are no longer pruned, and the private
 * search counts (distinct people per day, nothing private stored, the 5-address threshold, the top-up allowance per address).
 * The pure parts (normalising, what is never counted) are in check.ts.
 */
import assert from 'node:assert/strict'

const dbUrl = process.env.CHECK_DATABASE_URL
if (!dbUrl) {
  console.log('Set CHECK_DATABASE_URL to a throwaway database to run the search check.')
  process.exit(0)
}
process.env.DATABASE_URL = dbUrl
process.env.REDIS_URL = ''
process.env.GNEWS_API_KEY ||= 'check-only'
process.env.HEADLINES ||= 'on'

const { migrate, one, q, pool } = await import('../db')
const S = await import('./search')
const E = await import('./engine')

await migrate()
const ext = await q<{ extname: string }>("SELECT extname FROM pg_extension WHERE extname IN ('unaccent', 'pg_trgm')")
const has = new Set(ext.map((e) => e.extname))

const run = Date.now().toString(36)
const id = (n: number) => (run + n.toString(16)).replace(/[^a-f0-9]/g, 'a').padStart(16, '0').slice(-16)
const ins = (n: number, title: string, description: string | null, outlet: string, hoursAgo: number, lists: string[], country: string | null = null, lastSeenDaysAgo = 0) =>
  q(
    `INSERT INTO headline_items (id, url, title, description, source_name, published_at, lists, country, first_seen, last_seen)
     VALUES ($1, $2, $3, $4, $5, now() - make_interval(hours => $6), $7, $8, now() - make_interval(hours => $6), now() - make_interval(days => $9))`,
    [id(n), `https://news-${n}.example/${run}`, title, description, outlet, hoursAgo, lists, country, lastSeenDaysAgo]
  )
const tag = `zq${run}` // a word only this run's rows have
const w2 = `yk${run}` // only in the first three
await ins(1, `Kenya cuts its main ${tag} ${w2} rate`, 'The central bank lowered borrowing costs.', 'Daily Nation', 2, ['desk:business', 'ed:KE'], 'KE')
await ins(2, `Markets react`, `Investors weigh the ${tag} ${w2} decision in Nairobi.`, 'Reuters', 1, ['desk:business'])
await ins(3, `Weather today`, 'Sunny.', `${tag} ${w2} Radio`, 1, ['ed:INT'])
await ins(4, `Élections au Sénégal ${tag}`, 'Le scrutin présidentiel.', 'Le Monde', 5, ['desk:africa', 'ed:SN'], 'SN')
await ins(5, `Old ${tag} story from last year`, null, 'BBC', 24 * 400, ['desk:world'], null, 380)
for (let i = 0; i < 45; i++) await ins(100 + i, `${tag} p${i}a p${i}b p${i}c p${i}d p${i}e`, null, `Outlet ${i % 3}`, 10 + i, ['desk:tech'])

// Every word must match; title (A) above description (B) above outlet (C).
const trio = (await S.search({ q: w2, sort: 'relevance' })).items.map((i) => i.id)
assert.deepEqual(trio, [id(1), id(2), id(3)], 'title > description > outlet')
let r = await S.search({ q: tag, sort: 'relevance' })
assert.equal(r.items.length, S.PAGE)
assert.ok(r.next, 'more pages')
// Highlighting: markers around the matched word only, nothing else changed.
const k = r.items.find((i) => i.id === id(1))!
assert.ok(k.titleHl.includes(`${S.HL_START}${tag}${S.HL_END}`) && k.titleHl.replace(/[⟦⟧]/g, '') === k.title)
assert.ok(k.desks.includes('business'))
// Outlet facets on the first page.
assert.ok(r.outlets.some((o) => o.name === 'Outlet 0' && o.n >= 15))
// One true total over every match, and facets that agree with it.
const realTotal = (await one<{ n: number }>("SELECT count(*)::int AS n FROM headline_items WHERE search_tsv @@ to_tsquery('simple', ma_unaccent($1))", [S.tsQueryText(S.searchTerms(tag))]))!.n
assert.equal(r.total, realTotal, 'total counts every match')
assert.ok(r.total! > r.items.length, 'total is more than the first page')
assert.equal(r.outlets.reduce((a, o) => a + o.n, 0) <= r.total!, true)
assert.ok(r.desks.every((d) => d.n <= r.total!) && r.desks.some((d) => d.id === 'business'))
assert.equal((await S.search({ q: tag, sort: 'relevance', cursor: String(S.PAGE) })).total, null, 'later pages carry no total')

// The prefix of the last word, and two words together.
r = await S.search({ q: `kenya ${tag.slice(0, -2)}` })
assert.deepEqual(r.items.map((i) => i.id), [id(1)])
// Accents folded both ways (needs unaccent).
if (has.has('unaccent')) {
  assert.ok((await S.search({ q: `elections senegal ${tag}` })).items.some((i) => i.id === id(4)))
  assert.ok((await S.search({ q: `sénégal ${tag}` })).items.some((i) => i.id === id(4)))
}
// Filters: desk, country, outlet, dates.
assert.deepEqual((await S.search({ q: tag, desk: 'africa' })).items.map((i) => i.id), [id(4)])
assert.deepEqual((await S.search({ q: tag, country: 'KE' })).items.map((i) => i.id), [id(1)])
assert.deepEqual((await S.search({ q: tag, outlet: 'Reuters' })).items.map((i) => i.id), [id(2)])
const yearAgo = new Date(Date.now() - 300 * 86400_000).toISOString().slice(0, 10)
assert.deepEqual((await S.search({ q: tag, to: yearAgo })).items.map((i) => i.id), [id(5)])
// Newest first.
const newest = (await S.search({ q: tag, sort: 'newest' })).items
assert.ok(newest.every((x, i) => i === 0 || (newest[i - 1].publishedAt ?? '') >= (x.publishedAt ?? '')))
// Paging: no repeats, and it ends.
const seen = new Set<string>()
let cursor: string | undefined
let pages = 0
do {
  const page = await S.search({ q: tag, sort: 'newest', cursor })
  for (const i of page.items) {
    assert.ok(!seen.has(i.id), 'no repeats across pages')
    seen.add(i.id)
  }
  cursor = page.next ?? undefined
  pages++
} while (cursor && pages < 10)
assert.equal(seen.size, 50)
assert.equal(pages, 3)
// Anything typed is safe: tsquery syntax and SQL never reach the database as code.
for (const nasty of ["'); DROP TABLE headline_items; --", "a & | ! :* <-> b", '\\', `${tag}'`, '((('])
  await S.search({ q: nasty })
assert.ok(Number((await one('SELECT count(*) AS n FROM headline_items'))!.n) >= 50)

// Close matches when nothing matches exactly (needs pg_trgm).
if (has.has('pg_trgm')) {
  await ins(7, `Floods hit Mombasa ${run}`, null, 'The Star', 3, ['desk:africa'])
  const fz = await S.search({ q: 'mombassa floods' })
  assert.ok(fz.fuzzy && fz.items.some((i) => i.id === id(7)), 'close match')
}

// Our own stories come back with the newsroom: found, highlighted, with their address.
await q("INSERT INTO stories (id, slug, data, cats, tier, story_date) VALUES ($1, $1, $2, '{business}', 'low', current_date)", [`s-${run}`, JSON.stringify({ h: `Inside the ${tag} decision`, st: 'What the rate cut means for borrowers.', what: 'x' })])
await q("INSERT INTO stories (id, slug, data, cats, tier, story_date, published) VALUES ($1, $1, $2, '{business}', 'low', current_date, false)", [`d-${run}`, JSON.stringify({ h: `Draft ${tag}`, st: '' })])
// (Answers are cached 30 seconds per question, so ask a new one.)
r = await S.search({ q: `inside ${tag}` })
assert.deepEqual(r.stories.map((s) => s.id), [`s-${run}`], 'published stories only')
assert.equal(r.stories[0].path, `/story/s-${run}`)
assert.ok(r.stories[0].titleHl.includes(S.HL_START))
assert.equal((await S.search({ q: `inside ${tag}`, desk: 'africa' })).stories.length, 0)

// No prune: the engine has no item prune, and a headline last seen over a year ago still opens.
assert.equal((E as Record<string, unknown>).pruneItems, undefined)
assert.ok((await E.findItem(id(5)))?.title.startsWith('Old'))

// Counting searches: distinct people per day, nothing that could name anyone.
const word = `kigali ${run.replace(/\d/g, 'x')}`
for (const who of ['a', 'a', 'b']) assert.equal(await S.recordSearch(word, who), true)
let row = await one('SELECT sessions, searches FROM search_queries WHERE day = current_date AND query = $1', [word])
assert.deepEqual([row!.sessions, row!.searches], [2, 3])
assert.ok(!(await S.popularSearches()).some((p) => p.q === word), 'two people is not enough')
await S.recordSearch(`  ${word.toUpperCase()}!! `, 'c')
row = await one('SELECT sessions FROM search_queries WHERE day = current_date AND query = $1', [word])
assert.equal(row!.sessions, 3)
assert.equal(S.POPULAR_MIN_SESSIONS, 5)
assert.ok(!(await q('SELECT 1 FROM search_queries WHERE day = current_date AND query = $1 AND sessions >= $2', [word, S.POPULAR_MIN_SESSIONS])).length, 'three is not enough either')
for (const who of ['d', 'e']) await S.recordSearch(word, who)
// One network address is one searcher, whatever browser it says it is (regression: it was address + User-Agent).
{
  const D = await import('./details')
  const seeded = `musanze ${run.replace(/\d/g, 'x')}`
  for (let i = 0; i < 12; i++) await S.recordSearch(seeded, D.reactionOrigin('198.51.100.7'))
  for (let i = 0; i < 3; i++) await S.recordSearch(seeded, D.reactionOrigin(`2001:db8:1:2:${i}::1`))
  const s = await one('SELECT sessions, searches FROM search_queries WHERE day = current_date AND query = $1', [seeded])
  assert.deepEqual([s!.sessions, s!.searches], [2, 15], 'one IPv4 address and one IPv6 /64 are two searchers')
}
// Paid top-ups: an allowance per network address a day.
{
  const who = `check-${run}`.slice(0, 24)
  for (let i = 0; i < E.SEARCH_TOPUPS_PER_ADDRESS; i++) assert.equal(await E.topUpAllowed(who), true)
  assert.equal(await E.topUpAllowed(who), false, 'past the allowance, nothing more is asked for this address')
  assert.equal(await E.topUpAllowed(`other-${run}`.slice(0, 24)), true, 'another address is not affected')
  await q("DELETE FROM leads_usage WHERE provider LIKE 'search-origin:%' AND provider LIKE $1", [`%${run}%`])
}
// (popularSearches is cached a minute; ask the table the way it does.)
const hot = await q('SELECT query FROM search_queries WHERE day >= current_date - 1 AND sessions >= $1', [S.POPULAR_MIN_SESSIONS])
assert.ok(hot.some((h) => h.query === word))
for (const bad of ['me@example.com', '+250 788 123 456', 'https://x.example'])
  assert.equal(await S.recordSearch(bad, 'a'), false)
const leaked = await q("SELECT query FROM search_queries WHERE query ~ '@|https?:|[0-9]{7,}'")
assert.equal(leaked.length, 0)
const cols = (await q<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name = 'search_queries'")).map((c) => c.column_name).sort()
assert.deepEqual(cols, ['day', 'query', 'searches', 'sessions'], 'no column that could hold who searched')

// Letters that unaccent turns into quotes once made to_tsquery fail (a 500 for the reader).
for (const odd of ['\u0149', 'kenya\u02BC', '\u02B9\u02BB\u02BC\u02BD\u02C8\u02D0 nairobi', `${tag}\u02BC`]) {
  const a = await S.search({ q: odd })
  assert.ok(Array.isArray(a.items), odd)
}

// Reactions: device ids are the caller's own word, so anonymous votes count once per origin (regression).
{
  const D = await import('./details')
  const item = id(1)
  const here = D.reactionOrigin('198.51.100.7')
  for (let i = 0; i < 12; i++) await D.setReaction(item, D.voterId(null, `fake-device-${run}-${i}`.padEnd(16, 'x'))!, 1, here)
  assert.deepEqual(await D.reactionCounts(item), { up: 1, down: 0 }, 'a dozen made-up devices on one address are one like')
  await D.setReaction(item, D.voterId(null, `other-device-${run}`.padEnd(16, 'x'))!, 1, D.reactionOrigin('198.51.100.8'))
  await D.setReaction(item, 'r:987654', 1, here)
  assert.deepEqual(await D.reactionCounts(item), { up: 3, down: 0 }, 'another address and a signed-in reader count')
  await D.setReaction(item, D.voterId(null, `down-device-${run}`.padEnd(16, 'x'))!, -1, here)
  assert.deepEqual(await D.reactionCounts(item), { up: 3, down: 1 })
  await q('INSERT INTO headline_reactions (item_id, voter, value) VALUES ($1, $2, 1)', [item, D.voterId(null, `legacy-device-${run}`.padEnd(16, 'x'))])
  assert.equal((await D.reactionCounts(item)).up, 4, 'votes from before origins count one each')
  const stored = await q("SELECT origin FROM headline_reactions WHERE item_id = $1 AND voter = 'r:987654'", [item])
  assert.equal(stored[0].origin, null, 'a signed-in reader has no origin stored')
  const liked = await D.mostLiked(5)
  assert.ok(Array.isArray(liked.items))
}

// SEO fragments (seo.ts): an address in other letter case must not be cached as the real page's
// answer, and an editor's source link that is not http(s) never becomes a link (regression).
{
  const SEO = await import('../seo')
  const slug = `sec-${run}-story`
  await q(
    `INSERT INTO stories (id, slug, data, cats, tier, story_date) VALUES ($1, $1, $2, '{world}', 'low', current_date)`,
    [slug, JSON.stringify({ h: 'A </script><script>alert(1)</script> headline', st: 'Short <b>text</b>', what: 'What', why: 'Why', ok: [], un: [], cats: ['world'], src: [['Agency', 'Label', 'javascript:alert(1)'], ['Agency', 'Real', 'https://src.example/a']] })]
  )
  const wrongCase = await SEO.headHtml(`/story/${slug.toUpperCase()}`)
  assert.ok(wrongCase.includes('noindex'), 'the upper-case address is not a page')
  const head = await SEO.headHtml(`/story/${slug}`)
  assert.ok(!head.includes('content="noindex'), 'the real page is not served the not-found answer cached for another case')
  assert.ok(head.includes('A &lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt; headline'), 'titles escaped in tags')
  assert.ok(!/<\/script><script>alert/i.test(head), 'nothing closes the JSON-LD script early')
  assert.ok(!head.includes('javascript:') && head.includes('https://src.example/a'), 'only http(s) sources in isBasedOn')
  const bodyHtml = await SEO.bodyHtml(`/story/${slug}`)
  assert.ok(!bodyHtml.includes('<b>') && !bodyHtml.includes('href="javascript'), 'body escaped')
  assert.equal(SEO.webLink('javascript:alert(1)'), false)
  assert.equal(SEO.webLink('//evil.example'), false)
  assert.equal(SEO.webLink('/story/x'), true)
  await q('DELETE FROM stories WHERE id = $1', [slug])
}

// The in-memory cache has a ceiling, however many new keys callers make (regression).
{
  const C = await import('../cache')
  for (let i = 0; i < C.MEMORY_MAX + 500; i++) await C.cached('check', `flood:${run}:${i}`, 600, async () => i)
  assert.ok(C.memorySize() <= C.MEMORY_MAX, `memory cache holds ${C.memorySize()}`)
}

// The engine's start-up (engine.ts, ensureRows): new lists first, unfetched lists brought forward, and
// the living desks' stored headlines put through the guard (guard.ts). Database only.
{
  const hotel = { title: '13-yr-old girl lured on pretext of lift, raped in Ludhiana hotel; 1 held, second on the run', url: `https://ht.example/${run}/ludhiana`, source: { name: 'Hindustan Times', url: null }, description: 'The arrested accused has been identified.' }
  const good = { title: 'Hotels check in a holiday surge as demand runs hot', url: `https://et.example/${run}/surge`, source: { name: 'Economic Times', url: null }, description: 'Hotel chains across India are reporting strong leisure demand.' }
  const plane = { title: 'Pilot uninjured after plane veers off runway at east San Jose airport', url: `https://mn.example/${run}/plane`, source: { name: 'The Mercury News', url: null }, description: null }
  const worldStory = { title: 'Police arrest three after hotel shooting', url: `https://w.example/${run}/shooting`, source: { name: 'World Outlet', url: null }, description: 'Three people were arrested on Saturday.' }
  await q('DELETE FROM headline_lists')
  // An older deploy's lists: fetched, and not due for hours. Hotels and Fashion hold a wrong story each; World holds a crime story, rightly.
  await q(
    `INSERT INTO headline_lists (key, items, status, fetched_at, next_at) VALUES
       ('ed:INT', '[]', 'ok', now(), now() + interval '3 hours'),
       ('desk:world', $1::jsonb, 'ok', now(), now() + interval '3 hours'),
       ('desk:hotels', $2::jsonb, 'ok', now(), now() + interval '3 hours'),
       ('desk:fashion', $3::jsonb, 'ok', now(), now() + interval '3 hours'),
       ('desk:beauty', '[]', 'error', NULL, now() + interval '5 hours')`,
    [JSON.stringify([worldStory]), JSON.stringify([hotel, good]), JSON.stringify([plane])]
  )
  const L = await import('./lists')
  const item = (i: { title: string; url: string; description: string | null; source: { name: string } }, lists: string[]) =>
    q('INSERT INTO headline_items (id, url, title, description, source_name, lists) VALUES ($1, $2, $3, $4, $5, $6)', [L.itemId(i.url), i.url, i.title, i.description, i.source.name, lists])
  await item(hotel, ['desk:hotels', 'ed:IN'])
  await item(good, ['desk:hotels'])
  await item(plane, ['desk:fashion'])
  await item(worldStory, ['desk:world'])
  await E.ensureRows()
  const rows = await q<{ key: string; n: number; due_s: number; fetched: boolean }>('SELECT key, jsonb_array_length(items) AS n, extract(epoch FROM next_at - now())::int AS due_s, fetched_at IS NOT NULL AS fetched FROM headline_lists')
  const by = new Map(rows.map((r) => [r.key, r]))
  assert.equal(rows.length, L.allLists().length, 'every list has its row')
  // Lists that were not there: numbered among themselves, 20 seconds apart, whatever their place in the whole list.
  const fresh = rows.filter((r) => !['ed:INT', 'desk:world', 'desk:hotels', 'desk:fashion', 'desk:beauty'].includes(r.key))
  assert.ok(Math.min(...fresh.map((r) => r.due_s)) <= 20, 'the first new list is due within 20 seconds')
  assert.ok(Math.max(...fresh.map((r) => r.due_s)) <= fresh.length * 20, 'the last new list is due after only the new ones before it')
  assert.ok(by.get('desk:travel')!.due_s <= fresh.length * 20)
  // A list that never had an answer does not sit out its backoff across a restart.
  assert.ok(by.get('desk:beauty')!.due_s <= rows.length * 20, `the unfetched list is due soon (${by.get('desk:beauty')!.due_s}s)`)
  // The guard: the wrong stories leave the Hotels and Fashion lists, and those lists are fetched again soon.
  const hotels = (await one<{ items: { title: string }[] }>("SELECT items FROM headline_lists WHERE key = 'desk:hotels'"))!.items
  assert.deepEqual(hotels.map((i) => i.title), [good.title])
  assert.equal(by.get('desk:fashion')!.n, 0)
  assert.ok(by.get('desk:hotels')!.due_s <= 60 && by.get('desk:fashion')!.due_s <= 60, 'guarded lists that lost a headline are due within a minute')
  assert.ok(by.get('desk:hotels')!.fetched, 'the list keeps its age')
  // Other lists are untouched: World keeps its crime story and its turn.
  assert.equal(by.get('desk:world')!.n, 1)
  assert.ok(by.get('desk:world')!.due_s > 2 * 3600)
  assert.ok(by.get('ed:INT')!.due_s > 2 * 3600)
  // The refused headlines are no longer filed under the desk; they stay in their other lists, and their pages stay.
  const listsOf = async (i: { url: string }) => (await one<{ lists: string[] }>('SELECT lists FROM headline_items WHERE id = $1', [L.itemId(i.url)]))!.lists
  assert.deepEqual(await listsOf(hotel), ['ed:IN'])
  assert.deepEqual(await listsOf(plane), [])
  assert.deepEqual(await listsOf(good), ['desk:hotels'])
  assert.deepEqual(await listsOf(worldStory), ['desk:world'])
  // As served: Hotels without the crime story; a desk with nothing left answers as one with no headlines.
  assert.deepEqual((await E.headlines(null, 'hotels', 10, { hurry: false })).items.map((i) => i.title), [good.title])
  assert.deepEqual((await E.headlines(null, 'fashion', 10, { hurry: false })).items, [])
  const tops = await E.deskTops()
  assert.deepEqual(tops.desks.hotels.items.map((i) => i.title), [good.title])
  assert.equal(tops.desks.fashion, undefined, 'a desk with nothing fit to show is left out of the desk grid, as before its first fetch')
  // A second start changes nothing more.
  assert.equal(await E.guardStored(), 0)
  await q('DELETE FROM headline_lists')
  await q('DELETE FROM headline_items WHERE id = ANY($1)', [[hotel, good, plane, worldStory].map((i) => L.itemId(i.url))])
}

await pool.end()
console.log(`Search check passed (unaccent ${has.has('unaccent') ? 'on' : 'off'}, pg_trgm ${has.has('pg_trgm') ? 'on' : 'off'}).`)
