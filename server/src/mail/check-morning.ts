/**
 * A quick check of the morning email sent by itself (schedule.ts): when each edition is due, how
 * outside headlines fill a thin edition, and that the email labels them as other outlets' and
 * never carries more than their own short summary. No network, no database, nothing sent.
 *
 * With DATABASE_URL set, it also builds the international edition and Rwanda's from the real
 * database (still sending nothing) and prints what they would contain.
 *
 *   cd server && npx tsx src/mail/check-morning.ts
 */
import assert from 'node:assert/strict'

import { DEFAULT_ZONE, EDITION_SIZE, dueDay, editionOf, fillWith, localClock, subjectFor, zoneOf } from './schedule'
import * as T from './templates'

/* ---------- When ---------- */

assert.equal(editionOf('rw'), 'RW')
assert.equal(editionOf(null), 'INT')
assert.equal(editionOf('XX'), 'INT')
assert.equal(zoneOf('RW'), 'Africa/Kigali')
assert.equal(zoneOf('US'), 'America/New_York')
assert.equal(zoneOf('INT'), DEFAULT_ZONE)

// 04:29 UTC is 06:29 in Kigali (UTC+2): not yet. 04:30 is 06:30: due, for that local day.
assert.equal(dueDay('Africa/Kigali', new Date('2026-12-23T04:29:00Z')), null)
assert.equal(dueDay('Africa/Kigali', new Date('2026-12-23T04:30:00Z')), '2026-12-23')
// 11:00 local is too late: the next morning instead.
assert.equal(dueDay('Africa/Kigali', new Date('2026-12-23T09:00:00Z')), null)
// Lagos is UTC+1; Auckland's 06:30 is the previous evening in UTC, on its own local day.
assert.equal(dueDay(DEFAULT_ZONE, new Date('2026-12-23T05:30:00Z')), '2026-12-23')
assert.equal(dueDay('Pacific/Auckland', new Date('2026-12-22T17:45:00Z')), '2026-12-23')
// Summer time is followed: 06:30 in London is 05:30 UTC in July.
assert.equal(localClock('Europe/London', new Date('2026-07-01T05:30:00Z')).minutes, 6 * 60 + 30)

/* ---------- What ---------- */

const now = new Date('2026-12-23T05:00:00Z')
const h = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id: id.padEnd(16, '0'),
  title,
  url: `https://outlet.example/${id}`,
  source: { name: `Outlet ${id}` },
  description: `The outlet's own summary of ${title}.`,
  publishedAt: '2026-12-23T03:00:00Z',
  ...extra,
})
const local = [h('a1', 'Kigali opens a new bus terminal'), h('a2', 'Rwanda central bank holds rates'), h('a3', 'Old story', { publishedAt: '2026-12-20T03:00:00Z' })]
const world = [h('a1', 'Kigali opens a new bus terminal'), h('b1', 'Kigali opens new bus terminal!'), h('b2', 'Unnamed outlet', { source: { name: null }, url: 'https://www.paper.example/x' }), h('b3', 'Bad link', { url: 'javascript:alert(1)' }), ...['Floods in Valencia', 'Tokyo markets rally', 'Elections in Ghana', 'New vaccine trial', 'Storm hits Manila', 'Oil prices slide', 'Chess final drawn', 'Rail strike ends'].map((t, i) => h(`c${i}`, t))]

assert.deepEqual(fillWith(EDITION_SIZE, [local, world], 'https://site', now), [], 'enough own stories: no outside headlines')
const filled = fillWith(5, [local, world], 'https://site', now)
assert.equal(filled.length, 3)
assert.deepEqual(filled.map((x) => x.title), ['Kigali opens a new bus terminal', 'Rwanda central bank holds rates', 'Unnamed outlet'], 'own edition first, stale and duplicate (same id or near-same title) left out')
assert.equal(filled[0].url, `https://site/news/${'a1'.padEnd(16, '0')}`, 'links to its page on MirrorActu')
assert.equal(filled[0].source, 'https://outlet.example/a1')
assert.equal(filled[2].outlet, 'paper.example', 'no outlet name: its web address names it')
const full = fillWith(0, [local, world], 'https://site', now)
assert.equal(full.length, EDITION_SIZE)
assert.ok(!full.some((x) => x.title === 'Bad link'), 'only http(s) links')

const story: T.EditionStory = { h: 'Our lead <story>', st: 'Standfirst', what: 'What happened', why: 'Why it matters', ok: ['Known'], un: [], url: 'https://site/story/lead', section: 'Africa' }
assert.equal(subjectFor([story], filled), 'MirrorActu morning: Our lead <story>')
assert.equal(subjectFor([], filled), 'MirrorActu morning: Kigali opens a new bus terminal (Outlet a1)')

/* ---------- The email ---------- */

const long = 'A'.repeat(300) + ' end'
const outside: T.OutsideLine[] = [...filled, { title: 'Tags <b>here</b>', outlet: 'The "Times"', summary: long, url: 'https://site/news/ffffffffffffffff', source: 'https://times.example/a' }]
const mixed = T.newsletter({ site: 'https://site' }, { subject: 's', stories: [story], outside, trendsTitle: 'Trending', trends: [], unsubscribeUrl: 'https://u', date: 'Wednesday 23 December 2026' })
assert.ok(mixed.html.includes('From other newsrooms') && mixed.html.includes('not MirrorActu reporting'), 'outside headlines are labelled')
assert.ok(mixed.html.includes('Reported by Outlet a1') && mixed.html.includes('Read it at Outlet a1'))
assert.ok(mixed.html.includes('https://outlet.example/a1') && mixed.html.includes(`https://site/news/${'a1'.padEnd(16, '0')}`))
assert.ok(mixed.html.indexOf('Our lead') < mixed.html.indexOf('From other newsrooms'), 'our own stories come first')
assert.ok(!mixed.html.includes('<b>here</b>') && mixed.html.includes('Tags &lt;b&gt;here&lt;/b&gt;') && mixed.html.includes('The &quot;Times&quot;'), 'escaped')
assert.ok(!mixed.html.includes('A'.repeat(241)) && mixed.html.includes('…'), 'summaries are clipped')
assert.ok(mixed.html.includes('Wednesday 23 December 2026') && mixed.text.includes('Wednesday 23 December 2026'))
assert.ok(mixed.text.includes('FROM OTHER NEWSROOMS (not MirrorActu reporting)') && mixed.text.includes('- Kigali opens a new bus terminal (Outlet a1)'))

const only = T.newsletter({ site: 'https://site' }, { subject: 's', stories: [], outside: filled, trendsTitle: 'Trending', trends: [], unsubscribeUrl: 'https://u' })
assert.ok(only.html.includes('From other newsrooms') && only.html.includes('Kigali opens a new bus terminal (Outlet a1), and more'), 'outside-only edition still labelled, preheader names the outlet')

console.log('Morning email: schedule, fill and template checks passed')

/* ---------- Optional: build from the real database, send nothing ---------- */

if (process.env.DATABASE_URL) {
  const { buildMorning } = await import('./schedule')
  const { pool } = await import('../db')
  for (const edition of ['INT', 'RW']) {
    const built = await buildMorning(edition)
    console.log(built ? `  ${edition}: "${built.mail.subject}" (${built.own} own stories, ${built.outside} outside headlines, ${built.mail.html.length} bytes)` : `  ${edition}: nothing to send`)
    if (built) assert.ok(built.own + built.outside <= EDITION_SIZE || built.outside === 0)
  }
  await pool.end()
}
process.exit(0)
