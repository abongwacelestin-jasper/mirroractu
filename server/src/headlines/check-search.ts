/**
 * Site search against a THROWAWAY database: every migration is applied and rows are written.
 * Never point it at a real database.
 *
 *   CHECK_DATABASE_URL=postgres://… npx tsx src/headlines/check-search.ts
 *
 * Checks: headlines and stories found by full-text search (accents folded, prefix of the last
 * word, title above description above outlet, fresher first among equals), filters, paging,
 * highlighting, close matches by trigram, that headlines are no longer pruned, and the private
 * search counts (distinct people per day, nothing private stored, the 3-person threshold).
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
// (popularSearches is cached a minute; ask the table the way it does.)
const hot = await q('SELECT query FROM search_queries WHERE day >= current_date - 1 AND sessions >= $1', [S.POPULAR_MIN_SESSIONS])
assert.ok(hot.some((h) => h.query === word))
for (const bad of ['me@example.com', '+250 788 123 456', 'https://x.example'])
  assert.equal(await S.recordSearch(bad, 'a'), false)
const leaked = await q("SELECT query FROM search_queries WHERE query ~ '@|https?:|[0-9]{7,}'")
assert.equal(leaked.length, 0)
const cols = (await q<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name = 'search_queries'")).map((c) => c.column_name).sort()
assert.deepEqual(cols, ['day', 'query', 'searches', 'sessions'], 'no column that could hold who searched')

await pool.end()
console.log(`Search check passed (unaccent ${has.has('unaccent') ? 'on' : 'off'}, pg_trgm ${has.has('pg_trgm') ? 'on' : 'off'}).`)
