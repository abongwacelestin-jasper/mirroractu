/**
 * A quick check of reader polls and the For you timeline's paging: vote validation, how a stored
 * poll leaves the server, staff's answers, the cursor, and a page cut from rows. No network, no
 * database.
 *
 *   cd server && npx tsx src/polls/check.ts
 */
import assert from 'node:assert/strict'

import { voterId } from '../headlines/details'
import type { HeadlineItem } from '../headlines/lists'
import { AFRICAN_EDITIONS, DESKS } from '../headlines/lists'
import { FOLD_MAX, FOLD_WINDOW_MS, type EventGroup, type Member, fold, foldFields, foldedOf, leadOf, mostReportedOf, outletKey, outletsOf, sameStory } from '../headlines/cluster'
import { MOST_EVENTS, MOST_MIN_OUTLETS, MOST_ROWS, MOST_SQL, TIMELINE_DEFAULT, TIMELINE_MAX, TIMELINE_SQL, cardsOf, decodeCursor, deskLists, desksOf, encodeCursor, mostOf } from '../timeline/service'
import { PULSE_OPTIONS, PULSE_QUESTION, type PollRow, aboutPath, cleanOptions, isClosed, toPoll, voteProblem } from './service'

const now = new Date('2026-12-23T12:00:00Z')
const row = (over: Partial<PollRow> = {}): PollRow => ({
  id: 7,
  kind: 'editor',
  question: 'Should the city ban cars from the centre on Sundays?',
  options: ['Yes', 'No', 'Not sure'],
  about_kind: null,
  about_id: null,
  about_title: null,
  country: null,
  opens_at: '2026-12-23T08:00:00Z',
  closes_at: '2026-12-24T08:00:00Z',
  ...over,
})

/* ---------- Votes ---------- */

assert.equal(voteProblem(row(), 0, now), null)
assert.equal(voteProblem(row(), 2, now), null)
assert.equal(voteProblem(row(), 3, now), 'option', 'past the last answer')
assert.equal(voteProblem(row(), -1, now), 'option')
assert.equal(voteProblem(row(), 1.5, now), 'option')
assert.equal(voteProblem(null, 0, now), 'not_found')
assert.equal(voteProblem(row({ closes_at: '2026-12-23T11:59:59Z' }), 0, now), 'closed', 'closed polls take no votes')
assert.equal(voteProblem(row({ opens_at: '2026-12-23T13:00:00Z' }), 0, now), 'closed', 'nor do polls not yet open')
assert.equal(isClosed(row({ closes_at: now.toISOString() }), now), true, 'closing time itself is closed')

// The voter: the same hashing as headline reactions, never the raw id.
const device = 'abcdefghijklmnop1234'
const v = voterId(null, device)!
assert.match(v, /^d:[a-f0-9]{32}$/)
assert.ok(!v.includes(device))
assert.equal(voterId(null, device), v, 'stable, so voting again changes the vote (upsert on poll_id, voter)')
assert.equal(voterId(12, device), 'r:12', 'a signed-in reader votes as themselves')
assert.equal(voterId(null, 'short'), null)
assert.equal(voterId(null, "bad id'; --"), null)

/* ---------- A poll as it leaves the server ---------- */

const p = toPoll(row(), { 0: 5, 2: 1 }, 2, now)
assert.deepEqual(p.counts, [5, 0, 1])
assert.equal(p.total, 6)
assert.equal(p.mine, 2)
assert.equal(p.closed, false)
assert.equal(p.about, null)
assert.equal(p.opensAt, '2026-12-23T08:00:00.000Z')
assert.deepEqual(Object.keys(p).sort(), ['about', 'closed', 'closesAt', 'counts', 'id', 'kind', 'mine', 'opensAt', 'options', 'question', 'total'].sort(), 'exactly the contract’s fields')
assert.equal(toPoll(row(), {}, 9, now).mine, null, 'a vote for an answer that no longer exists is no vote')
assert.equal(toPoll(row(), {}, null, now).total, 0)
const h = toPoll(row({ kind: 'pulse', about_kind: 'headline', about_id: '0123456789abcdef', about_title: 'A headline' }), {}, null, now)
assert.deepEqual(h.about, { kind: 'headline', id: '0123456789abcdef', title: 'A headline', path: '/news/0123456789abcdef' })
assert.equal(aboutPath('story', 'my-story'), '/story/my-story')

// The daily poll's words are fixed here, not generated.
assert.equal(PULSE_QUESTION, 'How does this news leave you feeling?')
assert.deepEqual(PULSE_OPTIONS, ['Hopeful', 'Worried', 'Angry', 'Unmoved'])

/* ---------- Staff's answers ---------- */

assert.deepEqual(cleanOptions(['  Yes ', 'No']), ['Yes', 'No'])
assert.deepEqual(cleanOptions(['A  lot', 'A little', 'Not at all', 'Unsure']), ['A lot', 'A little', 'Not at all', 'Unsure'])
assert.equal(cleanOptions(['Only one']), null)
assert.equal(cleanOptions(['1', '2', '3', '4', '5']), null)
assert.equal(cleanOptions(['Yes', ' ']), null)
assert.equal(cleanOptions(['Yes', 'yes']), null, 'the same answer twice')
assert.equal(cleanOptions(['Yes', 'x'.repeat(61)]), null)

/* ---------- The timeline's cursor ---------- */

const c = { at: '2026-12-23T10:15:00.123456Z', id: '0123456789abcdef' }
const s = encodeCursor(c)
assert.match(s, /^[A-Za-z0-9_-]+$/, 'opaque and safe in an address')
assert.deepEqual(decodeCursor(s), c)
assert.equal(decodeCursor(''), null)
assert.equal(decodeCursor('not a cursor'), null)
assert.equal(decodeCursor(Buffer.from('2026-12-23T10:15:00Z|0123456789abcdef').toString('base64url')), null, 'microseconds required')
assert.equal(decodeCursor(Buffer.from('2026-12-23T10:15:00.123456Z|0123456789ABCDEF').toString('base64url')), null, 'a headline id is lower-case hex')
assert.equal(decodeCursor(Buffer.from("2026-12-23T10:15:00.123456Z|0123456789abcdef'--").toString('base64url')), null)
assert.equal(decodeCursor(Buffer.from('2026-13-45T10:15:00.123456Z|0123456789abcdef').toString('base64url')), null, 'a real time')
assert.equal(decodeCursor(s + '='), null, 'exactly as made')

/* ---------- A page cut from rows ---------- */

const item = (id: string, title: string, extra: Partial<HeadlineItem> = {}): HeadlineItem => ({ id, title, url: `https://outlet.example/${id}`, source: { name: 'Outlet', url: 'https://outlet.example' }, publishedAt: null, lang: 'en', description: null, image: null, country: null, ...extra })
const rows = [
  { k: '2026-12-23T10:00:00.000000Z', id: 'a'.repeat(16), title: 'Rwanda opens a new solar plant in the east' },
  { k: '2026-12-23T09:00:00.000000Z', id: 'b'.repeat(16), title: 'Just a moment...' },
  { k: '2026-12-23T08:00:00.000000Z', id: 'c'.repeat(16), title: 'Kenya central bank holds its rate' },
  { k: '2026-12-23T07:00:00.000000Z', id: 'd'.repeat(16), title: 'Kenya central bank holds its rate.' },
  { k: '2026-12-23T06:00:00.000000Z', id: 'e'.repeat(16), title: 'Blockedword scandal spreads' },
  { k: '2026-12-23T05:00:00.000000Z', id: 'f'.repeat(16), title: 'Ghana elections: results expected tonight' },
]
const toItem = (r: (typeof rows)[number]) => item(r.id, r.title)
const leads = (gs: EventGroup<{ item: HeadlineItem; at: number }>[]) => gs.map((g) => g.members[0].item.id)
const one = cardsOf(rows, toItem, ['blockedword'], 2, true)
assert.deepEqual(leads(one.groups), ['a'.repeat(16), 'c'.repeat(16)], 'bot checks dropped')
assert.deepEqual(one.last, { at: rows[4].k, id: rows[4].id }, 'the cursor is the last row used: the page is full, and the rows after it are used while they start no new card')
assert.equal(one.done, true)
assert.equal(one.end, false)
const rest = cardsOf(rows.slice(5), toItem, ['blockedword'], 5, false)
assert.deepEqual(leads(rest.groups), ['f'.repeat(16)], 'the next page begins at the row the last one stopped before')
assert.equal(rest.end, true, 'no more rows: the end')
const short = cardsOf(rows, toItem, ['blockedword'], 10, true)
assert.equal(short.groups.length, 3, 'the same outlet\'s near-identical title again is dropped')
assert.equal(short.groups.every((g) => g.members.length === 1), true)
assert.equal(short.done, false, 'filters left the page short and the query had more: read on')
assert.deepEqual(short.last, { at: rows[5].k, id: rows[5].id })
assert.deepEqual(cardsOf([], toItem, [], 5, false), { groups: [], last: null, end: true, done: true })
const exact = cardsOf(rows.slice(5), toItem, [], 1, false)
assert.equal(exact.end, true, 'the last row filled the page and there are no more')
const none = cardsOf(rows.slice(5), toItem, [], 2, true, one.groups)
assert.equal(none.last, null, 'a page already full uses no row that would start a card')
assert.equal(none.done, true)

/* ---------- One card per event ---------- */

assert.equal(sameStory('Stampede at Douala concert kills nine, dozens injured', 'Nine dead after stampede at concert in Douala'), true)
assert.equal(sameStory('Kenya central bank holds its rate', 'Kenya central bank holds its rate.'), true, 'the same headline, as a syndicated story carries it')
assert.equal(sameStory('Cameroon: the president names a new cabinet', 'Cameroon: floods close the road to Kribi'), false, 'the country\'s name alone is not an event')
assert.equal(outletKey({ source: { name: ' Le Jour ', url: null }, url: 'https://lejour.example/a' }), 'le jour')
assert.equal(outletKey({ source: { name: null, url: 'https://www.lejour.example' }, url: 'https://x.example/a' }), 'lejour.example', 'no name: the outlet\'s site')

const hex = (n: number) => n.toString(16).padStart(16, '0')
const T0 = Date.parse('2026-12-23T12:00:00Z')
/** Rows newest first, a minute apart, as the query gives them. */
const feed = (list: { title: string; outlet: string; image?: boolean; minutes?: number }[]) =>
  list.map((x, i) => {
    const at = T0 - (x.minutes ?? i) * 60_000
    return { id: hex(i + 1), k: new Date(at).toISOString().replace('Z', '000Z'), title: x.title, outlet: x.outlet, image: x.image ? `https://pics.example/${i}.jpg` : null }
  })
type FeedRow = ReturnType<typeof feed>[number]
const feedItem = (r: FeedRow) => item(r.id, r.title, { url: `https://${r.outlet}.example/${r.id}`, source: { name: r.outlet, url: `https://${r.outlet}.example` }, image: r.image, publishedAt: `${r.k.slice(0, 23)}Z` })
const stampede = [
  'Stampede at Douala concert kills nine, dozens injured',
  'Nine dead after stampede at concert in Douala',
  'Douala concert stampede: death toll rises to nine',
  'Cameroon mourns nine killed in Douala concert stampede',
]
const mixed = feed([
  { title: stampede[0], outlet: 'alpha' },
  { title: 'Kenya central bank holds its rate', outlet: 'beta', image: true },
  { title: stampede[1], outlet: 'gamma', image: true },
  { title: 'Ghana elections: results expected tonight', outlet: 'alpha' },
  { title: stampede[2], outlet: 'delta' },
  { title: 'Kenya central bank holds its rate.', outlet: 'epsilon' },
  { title: stampede[0], outlet: 'alpha' },
  { title: stampede[3], outlet: 'gamma' },
  { title: 'Rwanda opens a new solar plant in the east', outlet: 'beta' },
  { title: 'Senegal names its squad for the cup of nations', outlet: 'delta' },
])
const all = cardsOf(mixed, feedItem, [], 20, false)
assert.deepEqual(all.groups.map((g) => g.members.map((m) => m.item.id)), [[hex(1), hex(3), hex(5), hex(8)], [hex(2), hex(6)], [hex(4)], [hex(9)], [hex(10)]], 'one group per event, in the order of each event\'s newest report, newest first inside')
const used = all.groups.flatMap((g) => g.members.map((m) => m.item.id))
assert.equal(new Set(used).size, used.length, 'no report twice')
assert.deepEqual([...used].sort(), mixed.map((r) => r.id).filter((id) => id !== hex(7)).sort(), 'every report kept exactly once; only the same outlet\'s same headline again is dropped')
assert.equal(outletsOf(all.groups[0]), 3, 'outlets, not reports: one outlet reporting twice counts once')
assert.equal(outletsOf(all.groups[1]), 2)
assert.equal(outletsOf(all.groups[2]), 1)

// The card: the newest report, or a pictured one close behind it; the others listed under it.
const g0 = all.groups[0]
const lead0 = leadOf(g0)
assert.equal(lead0.item.id, hex(3), 'the newest has no picture: the newest pictured report within hours of it is the card')
assert.equal(leadOf(all.groups[1]).item.id, hex(2), 'the newest has a picture: it is the card')
assert.equal(leadOf(all.groups[2]).item.id, hex(4))
const f0 = foldFields(g0, lead0)
assert.deepEqual(f0.also!.map((x) => x.id), [hex(1), hex(5), hex(8)], 'the other reports, newest first, the card itself not among them')
assert.equal(f0.outlets, 3)
assert.deepEqual(Object.keys(f0.also![0]).sort(), ['country', 'id', 'lang', 'publishedAt', 'source', 'title'], 'a folded report: what names it and links to it, never its picture or text')
assert.deepEqual(foldFields(all.groups[2], leadOf(all.groups[2])), {}, 'an event one report tells of: a plain card')
const far = feed([{ title: stampede[0], outlet: 'alpha', minutes: 0 }, { title: stampede[1], outlet: 'gamma', image: true, minutes: 7 * 60 }])
assert.equal(leadOf(cardsOf(far, feedItem, [], 5, false).groups[0]).item.id, hex(1), 'a picture seven hours older does not displace the newest report')

// The list under a card is capped; the count is not.
const many = feed(Array.from({ length: 14 }, (_, i) => ({ title: stampede[i % 4] + (i % 4 === 0 ? '' : ` (${i})`), outlet: `outlet${i}` })))
const big = cardsOf(many, feedItem, [], 5, false).groups
assert.equal(big.length, 1)
assert.equal(big[0].members.length, 14)
assert.equal(foldedOf(big[0], leadOf(big[0])).length, FOLD_MAX, 'at most this many listed')
assert.equal(outletsOf(big[0]), 14, 'every outlet counted, listed or not')
const twice = feed([{ title: stampede[0], outlet: 'alpha' }, ...Array.from({ length: 5 }, (_, i) => ({ title: `${stampede[1]} update ${i}`, outlet: 'alpha' })), ...Array.from({ length: 7 }, (_, i) => ({ title: `${stampede[2]} ${i}`, outlet: `o${i}` }))])
const tg = cardsOf(twice, feedItem, [], 5, false).groups[0]
assert.equal(new Set(foldedOf(tg, leadOf(tg)).map((x) => x.source.name)).size, 8, 'the listed reports name as many outlets as they can: an outlet\'s second report gives way')

// Far apart in time: not the same event.
const apart = feed([{ title: stampede[0], outlet: 'alpha', minutes: 0 }, { title: stampede[1], outlet: 'gamma', minutes: FOLD_WINDOW_MS / 60_000 + 1 }])
assert.equal(cardsOf(apart, feedItem, [], 5, false).groups.length, 2, 'alike titles further apart than the window are two events')

// Paging: a page is `limit` cards; the cursor moves past exactly the rows used; every report is on exactly one page.
const walk = (rowsIn: FeedRow[], limit: number, batch: number) => {
  const pages: string[][][] = []
  let from = 0
  for (let guard = 0; guard < 50 && from < rowsIn.length; guard++) {
    const groups: EventGroup<{ row: FeedRow; item: HeadlineItem; at: number }>[] = []
    let end = false
    for (let round = 0; round < 5; round++) {
      const slice = rowsIn.slice(from, from + batch)
      const page = cardsOf(slice, feedItem, [], limit, from + slice.length < rowsIn.length, groups)
      if (page.last) from = rowsIn.findIndex((r) => r.id === page.last!.id) + 1
      end = page.end
      if (page.done) break
    }
    pages.push(groups.map((g) => g.members.map((m) => m.item.id)))
    if (end) break
  }
  return pages
}
for (const [limit, batch] of [[2, 3], [1, 2], [3, 10], [2, 1]] as const) {
  const pages = walk(mixed, limit, batch)
  const ids = pages.flat(2)
  assert.equal(new Set(ids).size, ids.length, `limit ${limit}, batch ${batch}: no report on two pages`)
  assert.ok(mixed.every((r) => ids.includes(r.id) || r.id === hex(7)), `limit ${limit}, batch ${batch}: no report lost`)
  assert.ok(pages.every((pg) => pg.length <= limit), 'never more cards than asked for')
  assert.ok(pages.slice(0, -1).every((pg) => pg.length === limit), 'every page but the last is full')
}
const two = walk(mixed, 2, 3)
assert.deepEqual(two[0], [[hex(1), hex(3)], [hex(2)]], 'the page stops before the row that would start a third card')
assert.deepEqual(two[1][0], [hex(4)], 'and the next page begins at that row')
assert.ok(two.flat().some((g) => g[0] === hex(5)), 'an event\'s later reports on the next page make a card of their own there')

// Most reported: a count of outlets, most first, a minimum, a cap.
const ranked = mostOf(mixed, feedItem, [])
assert.deepEqual(ranked.map((g) => g.members[0].item.id), [hex(1)], 'only events at least three separate outlets carry')
assert.deepEqual(mostOf(mixed, feedItem, [], 2).map((g) => outletsOf(g)), [3, 2], 'most outlets first')
assert.deepEqual(mostOf(mixed.filter((r) => r.outlet !== 'delta'), feedItem, [], MOST_MIN_OUTLETS), [], 'nothing reaches the minimum: nothing is given')
const tie: EventGroup<Member>[] = []
for (const [i, t] of ['Alpha beta gamma delta story', 'Epsilon zeta theta iota report'].entries())
  for (const o of ['a', 'b', 'c']) fold(tie, { item: item(hex(100 + i * 10 + o.charCodeAt(0)), `${t} ${o}`, { source: { name: o, url: null } }), at: T0 - i * 1000 })
assert.deepEqual(mostReportedOf(tie, 3, 6).map((g) => g.members[0].item.title.slice(0, 5)), ['Alpha', 'Epsil'], 'as many outlets each: the newer event first')
assert.equal(mostReportedOf(tie, 3, 1).length, 1, 'at most as many as asked')
assert.equal(fold(tie, { item: item(hex(999), 'Something else entirely happened today', { source: { name: 'z', url: null } }), at: T0 }, 2), 'full', 'no room for another event: nothing changes')
assert.equal(tie.length, 2)
assert.ok(MOST_MIN_OUTLETS >= 3 && MOST_EVENTS <= 6 && MOST_ROWS <= 600)
const most = MOST_SQL.replace(/\s+/g, ' ')
assert.ok(most.includes('lists && $1::text[]') && most.includes('>= now() - make_interval(hours => $2::int)') && most.endsWith('ORDER BY coalesce(published_at, first_seen) DESC, id DESC LIMIT $3'), 'a bounded read: a window and a limit, newest first')

assert.deepEqual(desksOf(['ed:RW', 'desk:africa', 'desk:business', 'desk:africa', 'desk:nope']), ['africa', 'business'])
assert.deepEqual(desksOf(['ed:RW']), [], 'edition only: no desks')

/* ---------- One desk's own feed ---------- */

assert.deepEqual(deskLists('world'), ['desk:world'], 'a desk reads its own list only')
assert.deepEqual(deskLists('beauty'), ['desk:beauty'])
const africa = deskLists('africa')
assert.equal(africa[0], 'desk:africa', 'the desk\'s own list first')
assert.deepEqual(africa.slice(1), AFRICAN_EDITIONS.map((c) => `ed:${c}`), 'Africa: with every African edition\'s list, as on its page')
assert.ok(AFRICAN_EDITIONS.length > 0 && !africa.includes('ed:INT'), 'International is not an African edition')
assert.equal(new Set(africa).size, africa.length, 'no list twice')
for (const d of DESKS) {
  const lists = deskLists(d)
  assert.ok(lists.every((l) => /^(desk:[a-z]+|ed:[A-Z]{2})$/.test(l)), `${d}: list keys only`)
  assert.ok(d === 'africa' || lists.length === 1, `${d}: no other desk's or edition's list`)
  assert.deepEqual(desksOf(lists), [d], `${d}: its feed is labelled with that desk alone`)
  assert.match(d, /^[a-z-]+$/, `${d}: passes the route's check of \`cat\``)
  assert.ok(d.length <= 24)
}
assert.ok(DESKS.includes('africa') && DESKS.includes('world'))

/* ---------- The window and the query ---------- */

assert.ok(TIMELINE_DEFAULT <= TIMELINE_MAX)
const sql = TIMELINE_SQL.replace(/\s+/g, ' ')
assert.ok(sql.includes('WHERE lists && $1::text[]') && !/make_interval|last_seen >/.test(sql), 'no window: the feed goes back to the oldest headline stored')
assert.ok(sql.includes('lists && $1::text[]'), 'the lists are a parameter')
assert.ok(sql.endsWith('ORDER BY coalesce(published_at, first_seen) DESC, id DESC LIMIT $4'), 'the order the cursor is cut from')
assert.ok(sql.includes('$5::timestamptz IS NULL OR coalesce(published_at, first_seen) >= $5::timestamptz'), 'a desk feed stops at its oldest headline, not at the start of the table')
assert.ok(!/\$[6-9]/.test(sql), 'five parameters')

console.log('Polls and timeline: all checks passed.')
