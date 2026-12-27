/**
 * Checks for analytics.
 *
 *   npx tsx src/analytics/check.ts
 *       No database: crawlers and scripts told from browsers, kinds of page, kinds of source,
 *       which presses and calls are actions, an incoming event checked and cut down, periods
 *       and the period before, unique visitors from gaps, CSV cells, and the browser's own
 *       arithmetic (when a visit ends, days since the last visit, engaged seconds, scroll steps).
 *
 *   CHECK_DATABASE_URL=postgres://… npx tsx src/analytics/check.ts
 *       Also against a THROWAWAY database (every migration is applied, rows are written): the
 *       page, source and action rules give the same answer in SQL as here; visits, page views,
 *       unique visitors over a day and over a range, new and returning, engaged visits, filters,
 *       entry and exit pages, the funnel, scroll depth; the daily totals agree with the events
 *       and outlive them; retention by first-visit week; pruning. Never point it at a real database.
 */
import assert from 'node:assert/strict'

const dbUrl = process.env.CHECK_DATABASE_URL
if (dbUrl) process.env.DATABASE_URL = dbUrl
process.env.REDIS_URL = ''
process.env.ANALYTICS_SALT = process.env.ANALYTICS_SALT || 'check-salt-check-salt-check-salt'

const L = await import('./logic')
const C = await import('../../../src/lib/trackCore')

/* ---------- Programs, not readers ---------- */

for (const ua of ['', 'curl/8.4.0', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36', 'facebookexternalhit/1.1', 'python-requests/2.31', 'Mozilla/5.0 (compatible; UptimeRobot/2.0)', 'WhatsApp/2.23.20 A', 'Mozilla/5.0 (compatible; bingbot/2.0)', 'node-fetch/1.0', 'Mozilla/5.0 Chrome-Lighthouse', 'short']) assert.equal(L.isBot(ua), true, ua)
for (const ua of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36', 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0']) assert.equal(L.isBot(ua), false, ua)
assert.equal(L.isBot(undefined), true, 'no user agent at all is not a browser')

/* ---------- Pages, sources, actions ---------- */

const PAGES: [string, string, string | null][] = [
  ['/', 'front', null], ['/story/rwanda-budget', 'story', null], ['/news/ab12cd', 'headline', null], ['/world', 'desk', 'world'], ['/hotels', 'desk', 'hotels'], ['/world/', 'desk', 'world'],
  ['/search', 'search', null], ['/for-you', 'for-you', null], ['/live', 'live', null], ['/brief', 'brief', null], ['/trends', 'trends', null], ['/flights', 'flights', null],
  ['/offers/travel/akagera', 'offers', null], ['/account/verify', 'account', null], ['/saved', 'account', null], ['/newsletter/confirm', 'account', null], ['/reviews', 'community', null],
  ['/legal', 'about', null], ['/a/b/c', 'other', null], ['/World', 'other', null],
]
for (const [path, kind, desk] of PAGES) {
  assert.equal(L.pageType(path), kind, path)
  assert.equal(L.deskOf(path), desk, path)
}
const SOURCES: [string | null, string | null, string][] = [
  [null, null, 'direct'], ['google.com', null, 'search'], ['news.google.com', null, 'search'], ['google', null, 'search'], ['duckduckgo.com', null, 'search'], ['l.facebook.com', null, 'social'], ['t.co', null, 'social'],
  ['x.com', null, 'social'], ['wa.me', null, 'social'], ['linkedin', null, 'social'], ['bbc.co.uk', null, 'referral'], ['x.example.org', null, 'referral'], ['notgoogle.com', null, 'referral'],
  ['newsletter', null, 'email'], ['morning', 'email', 'email'], ['facebook.com', 'email', 'email'],
]
for (const [ref, medium, kind] of SOURCES) assert.equal(L.sourceKind(ref, medium), kind, `${ref} / ${medium}`)
const ACTS: [string, string | null, string | null][] = [
  ['action', 'listen-start', 'listen-start'], ['action', 'newsletter', 'newsletter'], ['action', 'made-up', null], ['action', null, null], ['search', 'kigali rain', 'search'],
  ['click', 'news:save', 'save'], ['click', 'news:saved', null], ['click', 'story:save', 'save'], ['click', 'news:share', 'share'], ['click', 'share:whatsapp', null],
  ['click', 'out:bbc.co.uk', 'outbound'], ['click', 'headline:out:article', 'outbound'], ['click', 'hotel:book', 'hotel-book'], ['click', 'hotel:booking', null], ['click', 'home:brief', null], ['page', null, null],
]
for (const [type, label, act] of ACTS) assert.equal(L.actionOf(type, label), act, `${type} ${label}`)
assert.equal(new Set(L.ACTIONS.map((a) => a.id)).size, L.ACTIONS.length)
for (const a of L.ACTIONS) assert.ok(a.sent !== !!a.click || a.id === 'search', `${a.id} is either sent or read off a click`)

// What the site's own API calls count as (src/lib/trackCore.ts): every id is one the API accepts.
const CALLS: [string, string, unknown, string | null][] = [
  ['POST', '/subscribe', {}, 'newsletter'], ['POST', '/polls/12/vote', {}, 'poll-vote'], ['POST', '/headlines/item/ab12/reaction', { value: 1 }, 'reaction'], ['POST', '/headlines/item/ab12/reaction', { value: 0 }, null],
  ['POST', '/stories/x/comments', {}, 'comment'], ['POST', '/headlines/item/x/comments', {}, 'comment'], ['POST', '/comments/5/report', {}, null], ['PUT', '/reviews/mine', {}, 'review'], ['DELETE', '/reviews/mine', undefined, null],
  ['POST', '/account/verify-code', {}, 'signin'], ['POST', '/account/signin', {}, null], ['GET', '/hotels/search?place=1', undefined, 'hotel-search'], ['GET', '/flights/search?q=kgl', undefined, 'flight-search'],
  ['GET', '/style/products?q=x', undefined, 'style-lookup'], ['GET', '/stories', undefined, null], ['POST', '/events', {}, null],
]
for (const [method, path, body, act] of CALLS) {
  assert.equal(C.actionForApi(method, path, body), act, `${method} ${path}`)
  if (act) assert.ok(L.SENT_ACTIONS.includes(act), `${act} is an action the API accepts`)
}

/* ---------- An incoming event ---------- */

{
  const now = Date.UTC(2026, 11, 27, 10, 0, 0) // a Sunday
  const ctx = { country: 'RW', now }
  const parse = (e: unknown) => {
    const p = L.eventSchema.safeParse(e)
    return p.success ? L.normalizeEvent(p.data, ctx) : null
  }
  const page = parse({ type: 'page', path: '/world?utm_source=x#top', country: 'FR', ref: 'Google.com', gap: 9999, cohort: '2026-12-21', campaign: 'Launch_1', medium: 'Email', visit: 'abcdefghij12', ago: 5000 })!
  assert.equal(page.path, '/world', 'nothing after ? or # is kept')
  assert.equal(page.country, 'RW', 'the country the network says wins over the one the page says')
  assert.equal(page.ref, 'google.com')
  assert.equal(page.gap, L.GAP_MAX, 'the gap is capped')
  assert.equal(page.cohort, '2026-12-21')
  assert.equal(page.campaign, 'launch_1')
  assert.equal(page.medium, 'email')
  assert.equal(page.at, new Date(now - 5000).toISOString(), 'an event that waited is dated when it happened')
  assert.equal(parse({ type: 'page', path: '/', ago: 86400000 })!.at, new Date(now - L.AGO_MAX_MS).toISOString(), 'but never further back than a quarter of an hour')
  assert.equal(parse({ type: 'page', path: '/', cohort: '2026-12-22' })!.cohort, null, 'a first week that is not a Monday is dropped')
  assert.equal(parse({ type: 'page', path: '/', cohort: '2027-01-04' })!.cohort, null, 'so is one in the future')
  assert.equal(parse({ type: 'page', path: '/', cohort: '2026-13-40' })!.cohort, null)
  const click = parse({ type: 'click', path: '/', label: 'news:save', gap: 3, cohort: '2026-12-21', ref: 'google.com', campaign: 'x' })!
  assert.deepEqual([click.gap, click.cohort, click.ref, click.campaign], [null, null, null, null], 'the visit facts only go with a page')
  const time = parse({ type: 'time', path: '/story/a', value: 99999, engaged: 99999, depth: 80 })!
  assert.deepEqual([time.value, time.engaged, time.depth], [3600, 3600, 75], 'time is capped at an hour; depth is one of four steps')
  assert.equal(parse({ type: 'time', path: '/', value: 20, engaged: 50 })!.engaged, 20, 'engaged time is never more than time on screen')
  assert.equal(parse({ type: 'time', path: '/', value: 20, depth: 10 })!.depth, 0)
  assert.equal(parse({ type: 'page', path: '/', depth: 100, engaged: 5 })!.depth, null, 'depth and engaged time only go with a time event')
  assert.equal(parse({ type: 'action', path: '/', label: 'listen-start' })!.label, 'listen-start')
  assert.equal(parse({ type: 'action', path: '/', label: 'anything a page likes' }), null, 'an action must be one of the list')
  assert.equal(parse({ type: 'action', path: '/' }), null)
  assert.equal(parse({ type: 'page', path: 'https://evil.example/' }), null, 'a path starts with /')
  for (const bad of [{ type: 'page' }, { type: 'nope', path: '/' }, { type: 'page', path: '/'.repeat(301) }, { type: 'page', path: '/', visit: 'SHORT' }, { type: 'page', path: '/', ref: 'https://a.b/c' }, { type: 'page', path: '/', device: 'fridge' }, { type: 'page', path: '/', campaign: 'has spaces' }, { type: 'page', path: '/', gap: -2 }, { type: 'click', path: '/', label: 'x'.repeat(81) }, { type: 'time', path: '/', value: -1 }, 'text', null]) assert.equal(parse(bad), null, JSON.stringify(bad))
}

/* ---------- Periods ---------- */

assert.deepEqual(L.parseRange({ range: 'today' }, '2026-12-27'), { from: '2026-12-27', to: '2026-12-27' })
assert.deepEqual(L.parseRange({ range: '7d' }, '2026-12-27'), { from: '2026-12-21', to: '2026-12-27' })
assert.deepEqual(L.parseRange({ range: '28d' }, '2026-12-27'), { from: '2026-11-30', to: '2026-12-27' })
assert.deepEqual(L.parseRange({ range: '90d' }, '2026-12-27'), { from: '2026-09-29', to: '2026-12-27' })
assert.deepEqual(L.parseRange({ from: '2026-02-27', to: '2026-03-01' }, '2026-12-27'), { from: '2026-02-27', to: '2026-03-01' })
assert.deepEqual(L.parseRange({ from: '2026-12-20', to: '2027-01-05' }, '2026-12-27'), { from: '2026-12-20', to: '2026-12-27' }, 'a range cannot run past today')
for (const bad of [{}, { from: '2026-12-20' }, { from: '2026-12-21', to: '2026-12-20' }, { from: '2026-02-30', to: '2026-03-01' }, { from: 'x', to: 'y' }, { from: '2020-01-01', to: '2026-12-27' }, { range: '1y' }, { from: '2026-12-28', to: '2026-12-29' }]) assert.equal(L.parseRange(bad, '2026-12-27'), null, JSON.stringify(bad))
assert.equal(L.rangeDays({ from: '2026-12-21', to: '2026-12-27' }), 7)
assert.deepEqual(L.previousRange({ from: '2026-12-21', to: '2026-12-27' }), { from: '2026-12-14', to: '2026-12-20' })
assert.deepEqual(L.previousRange({ from: '2026-03-01', to: '2026-03-01' }), { from: '2026-02-28', to: '2026-02-28' })
assert.deepEqual(L.previousRange({ from: '2026-01-01', to: '2026-01-31' }), { from: '2025-12-01', to: '2025-12-31' })
assert.deepEqual(L.daysIn({ from: '2026-02-27', to: '2026-03-01' }), ['2026-02-27', '2026-02-28', '2026-03-01'])
assert.equal(L.change(150, 100), 0.5)
assert.equal(L.change(50, 100), -0.5)
assert.equal(L.change(10, 0), null, 'nothing before: no percentage, not "infinitely up"')
assert.equal(L.mondayOf('2026-12-27'), '2026-12-21')
assert.equal(L.mondayOf('2026-12-21'), '2026-12-21')

/* ---------- Unique visitors ---------- */

{
  // One reader, five visits in a week: day 1 (first ever), day 1 again, day 2, day 4, day 4 again.
  const one = [
    { day: '2026-12-21', gap: -1, visits: 1 }, { day: '2026-12-21', gap: 0, visits: 1 }, { day: '2026-12-22', gap: 1, visits: 1 }, { day: '2026-12-24', gap: 2, visits: 1 }, { day: '2026-12-24', gap: 0, visits: 1 },
  ]
  assert.deepEqual(L.uniquesFromGaps(one, '2026-12-21'), { exact: 1, estimated: 0 }, 'five visits, one visitor over the week')
  assert.deepEqual(L.uniquesFromGaps(one, '2026-12-22'), { exact: 1, estimated: 0 }, 'from day 2: still one')
  assert.deepEqual(L.uniquesFromGaps(one, '2026-12-23'), { exact: 1, estimated: 0 }, 'from day 3: counted on day 4, last seen before the stretch')
  assert.deepEqual(L.uniquesFromGaps(one, '2026-12-25'), { exact: 0, estimated: 0 })
  // Each day on its own: three days with a visit.
  assert.equal(['2026-12-21', '2026-12-22', '2026-12-24'].reduce((n, d) => n + L.uniquesFromGaps(one.filter((r) => r.day === d), d).exact, 0), 3)
  // A second reader who last came 40 days ago, and visits that sent no gap.
  const more = [...one, { day: '2026-12-23', gap: 40, visits: 1 }, { day: '2026-12-22', gap: -2, visits: 4 }, { day: '2026-12-23', gap: -2, visits: 3 }]
  assert.deepEqual(L.uniquesFromGaps(more, '2026-12-21'), { exact: 2, estimated: 7 })
}

/* ---------- CSV ---------- */

assert.equal(L.csvCell('=HYPERLINK("http://evil","x")'), `"'=HYPERLINK(""http://evil"",""x"")"`)
for (const start of ['=', '+', '-', '@', '\t', '\r']) assert.ok(L.csvCell(`${start}cmd`).startsWith(`"'${start}`), JSON.stringify(start))
assert.equal(L.csvCell('/world'), '"/world"')
assert.equal(L.csvCell('say "hi", then go'), '"say ""hi"", then go"')
assert.equal(L.csvCell(42), '42')
assert.equal(L.csvCell(-3), '-3', 'a number is a number, not a formula')
assert.equal(L.csvCell('-3'), `"'-3"`, 'text that looks like one is still guarded')
assert.equal(L.csvCell(null), '""')
assert.equal(L.toCsv(['page', 'views'], [['/a', 3], ['@b', 1]]), '"page","views"\n"/a",3\n"\'@b",1')

/* ---------- The browser's own arithmetic ---------- */

{
  let n = 0
  const id = () => `visit${String(++n).padStart(7, '0')}`
  const t0 = 1_800_000_000_000
  const a = C.nextVisit(null, t0, id)
  assert.equal(a.started, true)
  const b = C.nextVisit(a.state, t0 + 29 * 60_000, id)
  assert.deepEqual([b.started, b.state.id], [false, a.state.id], '29 minutes later: the same visit')
  const c = C.nextVisit(b.state, t0 + 29 * 60_000 + 29 * 60_000, id)
  assert.equal(c.started, false, 'the half hour runs from the last activity, not the start')
  const d = C.nextVisit(c.state, c.state.lastAt + C.VISIT_IDLE_MS, id)
  assert.deepEqual([d.started, d.state.id !== a.state.id], [true, true], 'half an hour of nothing: a new visit')
  assert.equal(C.nextVisit({ id: 'BAD ID', lastAt: t0 }, t0 + 1, id).started, true, 'a code that is not ours is replaced')
  assert.equal(C.nextVisit({ id: a.state.id, lastAt: t0 + 10_000 }, t0, id).started, true, 'a clock that went backwards starts afresh')

  assert.deepEqual(C.seenState(null, '2026-12-27'), { gap: -1, cohort: '2026-12-21', keep: '2026-12-27|2026-12-27' })
  assert.deepEqual(C.seenState('2026-12-27|2026-12-27', '2026-12-27'), { gap: 0, cohort: '2026-12-21', keep: '2026-12-27|2026-12-27' })
  assert.deepEqual(C.seenState('2026-11-03|2026-12-20', '2026-12-27'), { gap: 7, cohort: '2026-11-02', keep: '2026-11-03|2026-12-27' })
  assert.equal(C.seenState('2020-01-01|2020-01-02', '2026-12-27').gap, C.GAP_CAP)
  for (const junk of ['', 'x|y', '2026-12-27', '2027-01-01|2027-01-01', '2026-12-20|2026-12-10', '2026-13-01|2026-12-01']) assert.equal(C.seenState(junk, '2026-12-27').gap, -1, junk)
  // The browser and the API agree on what a Monday is, and the API accepts what the browser sends.
  for (const day of ['2026-12-27', '2026-12-21', '2027-01-01', '2024-02-29']) assert.equal(C.mondayOf(day), L.mondayOf(day))
  assert.ok(C.GAP_CAP === L.GAP_MAX)

  assert.deepEqual([0, 0.2, 0.25, 0.5, 0.74, 0.76, 0.999, 1].map(C.depthStep), [0, 0, 25, 50, 50, 75, 100, 100])

  // Engaged seconds: on screen and active in the last half minute.
  const clock = C.engagedClock(0, true)
  assert.equal(clock.seconds(10_000), 10)
  assert.equal(clock.seconds(100_000), 30, 'nothing done: counting stops half a minute after the page opened')
  clock.activity(100_000)
  assert.equal(clock.seconds(110_000), 40, 'a scroll starts it again')
  clock.visible(115_000, false)
  assert.equal(clock.seconds(200_000), 45, 'a hidden tab counts nothing')
  clock.activity(150_000 + 60_000)
  assert.equal(clock.seconds(260_000), 45, 'activity in a hidden tab does not either')
  clock.visible(300_000, true)
  assert.equal(clock.seconds(310_000), 55)
  const hidden = C.engagedClock(0, false)
  assert.equal(hidden.seconds(50_000), 0, 'a page opened in the background')
}

console.log('analytics: logic checks passed')

/* ---------- With a database ---------- */

if (dbUrl) {
  const { migrate, pool, q, one } = await import('../db')
  const Q = await import('./queries')
  const { storeEvents } = await import('./collect')
  const { config } = await import('../config')
  await migrate()
  await q('TRUNCATE events, analytics_daily, analytics_gaps, analytics_cohorts, analytics_since')

  // The rules in SQL say what they say in TypeScript.
  for (const [path, kind, desk] of PAGES) {
    const r = await one(`SELECT ${L.pageTypeSql('$1::text')} AS kind, ${L.deskSql('$1::text')} AS desk`, [path])
    assert.deepEqual([r!.kind, r!.desk], [kind, desk], `SQL: ${path}`)
  }
  for (const [ref, medium, kind] of SOURCES) assert.equal((await one(`SELECT ${L.sourceSql('$1::text', '$2::text')} AS kind`, [ref, medium]))!.kind, kind, `SQL: ${ref} / ${medium}`)
  for (const [type, label, act] of ACTS) assert.equal((await one(`SELECT ${L.actionSql('$1::text', '$2::text')} AS act`, [type, label]))!.act, act, `SQL: ${type} ${label}`)

  // A small world. Days: D0 = today, D1 = yesterday… All at midday UTC so nothing straddles midnight.
  const today = Q.today()
  const D = (n: number) => L.addDays(today, -n)
  const noonToday = Date.parse(`${today}T00:00:01Z`)
  let seq = 0
  const at = (day: string, minute: number) => (day === today ? new Date(noonToday + minute * 1000) : new Date(Date.parse(`${day}T12:00:00Z`) + minute * 60_000)).toISOString()
  type E = Partial<import('./logic').EventRow> & { type: string; path: string }
  const visit = async (day: string, who: string, base: Partial<E>, events: E[]) => {
    const id = `v${String(++seq).padStart(11, '0')}`
    const rows = events.map((e, i) => ({ story_id: null, country: 'RW', lang: 'en', label: null, ref: null, value: null, device: 'phone', os: 'Android', browser: 'Chrome', engaged: null, depth: null, gap: null, cohort: null, campaign: null, medium: null, ...base, ...e, visit: id, at: at(day, i) })) as import('./logic').EventRow[]
    // The visit facts go with the first page only, as the API stores them.
    rows.slice(1).forEach((r) => Object.assign(r, { gap: null, cohort: null, ref: null, campaign: null, medium: null }))
    await storeEvents(rows, who)
    return id
  }
  const wk = (day: string) => L.mondayOf(day)
  // Reader A: first ever visit 3 days ago (search, phone, RW), reads a story for 40 engaged seconds, saves it, signs up.
  await visit(D(3), 'hashA3', { gap: -1, cohort: wk(D(3)), ref: 'google.com' }, [
    { type: 'page', path: '/' }, { type: 'page', path: '/story/budget' }, { type: 'time', path: '/story/budget', value: 60, engaged: 40, depth: 75 }, { type: 'click', path: '/story/budget', label: 'story:save' }, { type: 'action', path: '/story/budget', label: 'newsletter' },
  ])
  // A again later the same day: one page, three seconds. A bounce.
  await visit(D(3), 'hashA3', { gap: 0, cohort: wk(D(3)) }, [{ type: 'page', path: '/world' }, { type: 'time', path: '/world', value: 3, engaged: 3, depth: 25 }])
  // A again yesterday.
  await visit(D(1), 'hashA1', { gap: 2, cohort: wk(D(3)) }, [{ type: 'page', path: '/world' }, { type: 'page', path: '/news/ab12' }, { type: 'action', path: '/news/ab12', label: 'listen-start' }])
  // Reader B: desktop, France, from Facebook via a tagged link, first visit yesterday; one page, no time. A bounce.
  await visit(D(1), 'hashB1', { gap: -1, cohort: wk(D(1)), ref: 'facebook.com', campaign: 'launch', medium: 'social', country: 'FR', device: 'desktop', os: 'Windows', browser: 'Edge' }, [{ type: 'page', path: '/' }])
  // Reader C: last here 40 days ago, comes today; searches.
  await visit(D(0), 'hashC0', { gap: 40, cohort: wk(D(60)), country: 'KE' }, [{ type: 'page', path: '/search' }, { type: 'search', path: '/search', label: 'kigali', value: 4 }, { type: 'time', path: '/search', value: 15, engaged: 12 }])
  // Two visits two days ago from a page that sends no gap (an older copy of the site), same daily reader code.
  await visit(D(2), 'hashOld', {}, [{ type: 'page', path: '/' }])
  await visit(D(2), 'hashOld', {}, [{ type: 'page', path: '/brief' }])
  // An event with no visit code at all is not part of any visit.
  await storeEvents([{ at: at(D(1), 0), type: 'page', path: '/', story_id: null, country: null, lang: null, label: null, ref: null, value: null, device: null, os: null, browser: null, visit: null, engaged: null, depth: null, gap: null, cohort: null, campaign: null, medium: null }], 'hashNone')

  const week = { from: D(6), to: D(0) }
  const t = await Q.totals(week)
  assert.equal(t.visits, 7)
  assert.equal(t.pageviews, 9)
  assert.equal(t.newVisitors, 2, 'A and B')
  assert.equal(t.uniques, 4, 'A, B and C exactly, plus the one daily code of the older pages')
  assert.equal(t.uniquesEstimated, 1)
  assert.equal(t.engagedVisits, 3, "A's first visit, A's third (two pages and an action), C's (twelve engaged seconds and a search)")
  assert.equal(t.seconds, 55)
  // Narrower ranges: who counts depends on when they were last seen.
  assert.equal((await Q.totals({ from: D(1), to: D(0) })).uniques, 3, 'A (last seen before the range), B, C')
  assert.equal((await Q.totals({ from: D(3), to: D(3) })).uniques, 1, 'two visits that day, one visitor')
  assert.equal((await Q.totals({ from: D(0), to: D(0) })).uniques, 1)
  assert.equal((await Q.totals({ from: D(30), to: D(20) })).visits, 0)

  const days = await Q.series(week)
  assert.equal(days.length, 7, 'every day is there, the empty ones as zeros')
  assert.deepEqual(days.map((d) => d.visits), [0, 0, 0, 2, 2, 2, 1])
  assert.deepEqual(days.map((d) => d.uniques), [0, 0, 0, 1, 1, 2, 1], 'each day counts its own visitors once')
  const hours = await Q.hoursFromEvents(D(1))
  assert.equal(hours.length, 24)
  assert.equal(hours.find((h) => h.key === '12')!.visits, 2)
  assert.equal(hours.reduce((n, h) => n + h.visits, 0), 2)

  const by = async (dim: import('./queries').Dim, f: import('./queries').Filters = {}, range = week) => Object.fromEntries((await Q.breakdownFromEvents(dim, range, f)).map((r) => [r.key, r]))
  const countries = await by('country')
  assert.deepEqual([countries.RW.visits, countries.FR.visits, countries.KE.visits], [5, 1, 1])
  assert.equal(countries.RW.uniques, 2, 'A and the older pages')
  const sources = await by('source')
  assert.deepEqual([sources.search.visits, sources.social.visits, sources.direct.visits], [1, 1, 5])
  assert.equal((await by('campaign')).launch.visits, 1)
  assert.equal((await by('ref'))['google.com'].visits, 1)
  const devices = await by('device')
  assert.deepEqual([devices.phone.visits, devices.desktop.visits], [6, 1])
  const newret = await by('newret')
  assert.deepEqual([newret.new.visits, newret.returning.visits, newret.unknown.visits], [2, 3, 2])
  assert.equal(newret.returning.uniques, 1, 'C; A is already counted once, as new')
  const entry = await by('entry')
  const exit = await by('exit')
  assert.deepEqual([entry['/'].visits, entry['/world'].visits, exit['/story/budget'].visits, exit['/news/ab12'].visits, exit['/'].visits], [3, 2, 1, 1, 2])
  const pages = await by('page')
  assert.deepEqual([pages['/'].pageviews, pages['/world'].pageviews, pages['/story/budget'].pageviews], [3, 2, 1])
  assert.deepEqual([pages['/story/budget'].seconds, pages['/story/budget'].n], [40, 1], 'engaged seconds on the story, measured once')
  const ptypes = await by('ptype')
  assert.deepEqual([ptypes.front.pageviews, ptypes.desk.pageviews, ptypes.story.pageviews, ptypes.headline.pageviews, ptypes.search.pageviews, ptypes.brief.pageviews], [3, 2, 1, 1, 1, 1])
  assert.equal((await by('desk')).world.pageviews, 2)
  const actions = await by('action')
  assert.deepEqual([actions.save.n, actions.newsletter.n, actions['listen-start'].n, actions.search.n], [1, 1, 1, 1])
  const depth = await by('depth')
  assert.deepEqual([depth['story:075'].n, depth['desk:025'].n], [1, 1])
  const funnel = await by('funnel')
  assert.deepEqual([funnel['1-visit'].visits, funnel['2-read'].visits, funnel['3-act'].visits, funnel['4-signup'].visits], [7, 2, 2, 1])

  // Filters.
  assert.equal((await Q.totals(week, { country: 'rw' })).visits, 5)
  assert.equal((await Q.totals(week, { device: 'desktop' })).visits, 1)
  assert.equal((await Q.totals(week, { source: 'search' })).visits, 1)
  assert.equal((await Q.totals(week, { desk: 'world' })).visits, 2)
  assert.equal((await Q.totals(week, { ptype: 'story' })).visits, 1)
  assert.equal((await Q.totals(week, { country: 'RW', source: 'search', ptype: 'story' })).visits, 1)
  assert.equal((await Q.totals(week, { country: 'FR', source: 'search' })).visits, 0)
  assert.deepEqual(Object.keys(await by('page', { desk: 'world' })), ['/world'], 'a desk filter narrows the pages too')
  assert.equal((await by('country', { source: "search' OR '1'='1" })).RW, undefined, 'a filter is a value, never SQL')

  // The daily totals: the same answers as the events, day by day and over the range.
  assert.ok((await Q.ensureRollups(true)) >= 4)
  assert.equal(Number((await one("SELECT count(*) AS n FROM analytics_daily WHERE dim = 'all'"))!.n), 4, 'a marker for each day from the first event to today')
  for (const dim of ['all', 'country', 'device', 'source', 'campaign', 'entry', 'exit', 'newret', 'page', 'ptype', 'desk', 'action', 'depth', 'funnel'] as const) {
    const fromEvents = await Q.breakdownFromEvents(dim, week, {}, { daily: true, limit: 200 })
    const fromTotals = await Q.breakdownFromTotals(dim, week, { daily: true })
    const sort = (rows: import('./queries').Row[]) => rows.filter((r) => dim !== 'all' || r.visits > 0).map((r) => JSON.stringify(r)).sort()
    assert.deepEqual(sort(fromTotals), sort(fromEvents), `daily totals: ${dim}`)
  }
  const gaps = await q<{ day: string; gap: number; visits: number }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day, gap, visits FROM analytics_gaps`)
  assert.deepEqual(L.uniquesFromGaps(gaps, week.from), { exact: 3, estimated: 1 }, 'unique visitors from the totals match the events')
  assert.deepEqual(L.uniquesFromGaps(gaps, D(1)), { exact: 3, estimated: 0 })
  // Running it again changes nothing.
  const before = await q('SELECT * FROM analytics_daily ORDER BY day, dim, key')
  await Q.ensureRollups(true)
  assert.deepEqual(await q('SELECT * FROM analytics_daily ORDER BY day, dim, key'), before)
  const since = (await Q.meta()).since
  assert.deepEqual([since.events, since.gap, since.engaged, since['action:newsletter']], [D(3), D(3), D(3), D(3)])
  assert.equal(since['action:listen-start'], D(1))

  // Retention: A first came in D3's week and was back yesterday; B is new in D1's week.
  const cohorts = await Q.retention(8)
  assert.equal(cohorts.length, 8)
  const wA = wk(D(3))
  const cA = cohorts.find((c) => c.cohort === wA)!
  const sameWeek = wk(D(1)) === wA
  // A and B are both that week's new readers if D1 and D3 share a week; A coming back the same week is not counted twice.
  assert.equal(cA.size, sameWeek ? 2 : 1)
  if (!sameWeek) assert.equal(cA.weeks[1], 1, 'A came back the week after')
  assert.equal(cohorts.at(-1)!.weeks.slice(1).every((w) => w === null), true, 'weeks still to come are blank, not zero')

  // A long range, past what the events cover, is answered from the totals: same figures.
  const old = L.addDays(today, -(config.eventsRetentionDays + 30))
  const long = { from: old, to: today }
  assert.equal(Q.answeredFromEvents(long), false)
  assert.equal(Q.answeredFromEvents(week), true)
  const lt = await Q.totals(long)
  // C's previous visit, 40 days ago, falls inside this long range (it belongs to whichever day it was on), so C is not counted again today.
  assert.deepEqual([lt.visits, lt.pageviews, lt.newVisitors, lt.uniques, lt.uniquesEstimated, lt.engagedVisits, lt.seconds], [7, 9, 2, 3, 1, 3, 55])
  assert.equal((await Q.series(long)).length, config.eventsRetentionDays + 31)
  assert.equal(Object.fromEntries((await Q.breakdown('country', long)).map((r) => [r.key, r.visits])).RW, 5)

  // The totals outlive the events.
  await q('DELETE FROM events')
  await Q.ensureRollups(true)
  const kept = await Q.breakdownFromTotals('all', { from: D(6), to: D(2) })
  assert.equal(kept[0].visits, 4, 'days already worked out are not worked out again from nothing')
  assert.ok((await Q.retention(8)).find((c) => c.cohort === wA)!.size >= 1)

  // Right now: nothing breaks on an empty table.
  const rt = await Q.realtime()
  assert.equal(rt.minutes.length, 30)
  assert.equal(rt.activeVisits, 0)

  // Pruning the totals.
  await q(`INSERT INTO analytics_daily (day, dim, key, visits) VALUES (current_date - 900, 'all', 'all', 5)`)
  assert.equal(await Q.pruneTotals(800), 1)
  assert.equal(await Q.pruneTotals(800), 0)

  await pool.end()
  console.log('analytics: database checks passed')
}
