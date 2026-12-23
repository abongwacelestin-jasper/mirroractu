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
import { decodeCursor, desksOf, encodeCursor, pageOf } from '../timeline/service'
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
const one = pageOf(rows, toItem, ['blockedword'], 2, true)
assert.deepEqual(one.picked.map((x) => x.item.id), ['a'.repeat(16), 'c'.repeat(16)], 'bot checks dropped')
assert.deepEqual(one.next, { at: rows[2].k, id: rows[2].id }, 'the cursor is the last row looked at')
assert.equal(one.done, true)
const rest = pageOf(rows.slice(3), toItem, ['blockedword'], 5, false)
assert.deepEqual(rest.picked.map((x) => x.item.id), ['d'.repeat(16), 'f'.repeat(16)], 'blocked words dropped')
assert.equal(rest.next, null, 'no more rows: the end')
const short = pageOf(rows, toItem, ['blockedword'], 10, true)
assert.equal(short.picked.length, 3, 'a near-identical title on the same page is dropped')
assert.equal(short.done, false, 'filters left the page short and the query had more: read on')
assert.deepEqual(short.next, { at: rows[5].k, id: rows[5].id })
assert.deepEqual(pageOf([], toItem, [], 5, false), { picked: [], next: null, done: true })
const exact = pageOf(rows.slice(5), toItem, [], 1, false)
assert.equal(exact.next, null, 'the last row filled the page and there are no more')

assert.deepEqual(desksOf(['ed:RW', 'desk:africa', 'desk:business', 'desk:africa', 'desk:nope']), ['africa', 'business'])
assert.deepEqual(desksOf(['ed:RW']), [], 'edition only: no desks')

console.log('Polls and timeline: all checks passed.')
