/**
 * A quick check of the rules that join two copies of a signed-in reader's habits (saved stories
 * and headlines, followed desks, For you's tuning, the streak), and of what the API accepts.
 * No network, no database.
 *
 *   cd server && npx tsx src/readers/check.ts
 */
import assert from 'node:assert/strict'

import { type Headline, type HeadlinesDoc, KINDS, MAX_CHARS, type SetDoc, type StreakDoc, TOMBSTONE_MS, type TuningDoc, canonical, cleanDoc, emptyDoc, isKind, listOfHeadlines, listOfSet, mergeDoc, observeHeadlines, observeSet, same } from '../../../src/lib/readerState'

const now = Date.parse('2026-12-23T12:00:00Z')
const min = 60_000
const day = 864e5
function set(items: Record<string, number> = {}, removed: Record<string, number> = {}): SetDoc {
  return { v: 1, items, removed }
}

/* ---------- Saved stories and followed desks ---------- */

// Two devices each saved something: both are kept, with the newest time for one saved on both.
{
  const m = mergeDoc('saved', set({ a: now - 9 * min, b: now - 5 * min }), set({ b: now - 2 * min, c: now - min }), now)
  assert.deepEqual(m.items, { a: now - 9 * min, b: now - 2 * min, c: now - min })
  assert.deepEqual(listOfSet(m), ['a', 'b', 'c'])
}
// Removed on one device after it was saved: gone on both, and the removal is remembered.
{
  const m = mergeDoc('saved', set({ a: now - 9 * min, b: now - 5 * min }), set({ b: now - 5 * min }, { a: now - min }), now)
  assert.deepEqual(m.items, { b: now - 5 * min })
  assert.deepEqual(m.removed, { a: now - min })
  // A third device that still holds it does not bring it back.
  assert.deepEqual(mergeDoc('saved', m, set({ a: now - 20 * min }), now).items, { b: now - 5 * min })
}
// Saved again after the removal: kept, and the removal is forgotten. A tie keeps the item.
{
  const m = mergeDoc('saved', set({}, { a: now - 5 * min }), set({ a: now - min }), now)
  assert.deepEqual(m, set({ a: now - min }))
  assert.deepEqual(mergeDoc('saved', set({}, { a: now - min }), set({ a: now - min }), now).items, { a: now - min })
}
// A removal is remembered for 30 days, then dropped.
{
  const old = set({}, { a: now - TOMBSTONE_MS - min, b: now - TOMBSTONE_MS + min })
  assert.deepEqual(mergeDoc('follows', old, emptyDoc('follows'), now).removed, { b: now - TOMBSTONE_MS + min })
  assert.deepEqual(cleanDoc('follows', old, now)?.removed, { b: now - TOMBSTONE_MS + min })
}
// The order of the two copies does not matter; joining again changes nothing; nothing is lost against an empty copy.
{
  const a = set({ a: 5, b: 9, x: 3 }, { c: now - min })
  const b = set({ b: 7, c: now - 2 * min, d: 1 }, { x: now - 3 * min })
  const m = mergeDoc('saved', a, b, now)
  assert.ok(same(m, mergeDoc('saved', b, a, now)))
  assert.ok(same(m, mergeDoc('saved', m, a, now)))
  assert.ok(same(m, mergeDoc('saved', m, m, now)))
  assert.ok(same(mergeDoc('saved', a, emptyDoc('saved'), now), a))
}

// From the plain list on a device: new ids are added now in list order, missing ones removed now.
{
  const first = observeSet(emptyDoc('saved'), ['s2', 's1', 's3'], now)
  assert.deepEqual(listOfSet(first), ['s2', 's1', 's3'])
  assert.deepEqual(first.removed, {})
  const next = observeSet(first, ['s2', 's3', 's4'], now + min)
  assert.deepEqual(listOfSet(next), ['s2', 's3', 's4'])
  assert.deepEqual(next.removed, { s1: now + min })
  // Back in the same instant it was removed: still counted as the newer of the two.
  const back = observeSet(next, ['s2', 's3', 's4', 's1'], now + min)
  assert.ok(back.items.s1 > now + min && !('s1' in back.removed))
  // Nothing changed: the same document.
  assert.ok(same(observeSet(next, ['s2', 's3', 's4'], now + 9 * min), next))
}
// Two devices end to end: A saves two, B (new, empty) joins and gets both, B removes one, A loses it.
{
  const a1 = observeSet(emptyDoc('saved'), ['one', 'two'], now)
  const server1 = mergeDoc('saved', emptyDoc('saved'), a1, now)
  const b1 = mergeDoc('saved', observeSet(emptyDoc('saved'), [], now + min), server1, now + min)
  assert.deepEqual(listOfSet(b1), ['one', 'two'])
  const b2 = observeSet(b1, ['two'], now + 2 * min)
  const server2 = mergeDoc('saved', server1, b2, now + 2 * min)
  const a2 = mergeDoc('saved', observeSet(a1, ['one', 'two'], now + 3 * min), server2, now + 3 * min)
  assert.deepEqual(listOfSet(a2), ['two'])
  assert.ok(same(a2, server2))
}

/* ---------- Saved headlines ---------- */

const headline = (id: string, savedAt: number, over: Partial<Headline> = {}): Headline => ({ id, title: `Headline ${id}`, url: `https://example.org/${id}`, source: { name: 'Example', url: 'https://example.org' }, publishedAt: '2026-12-23T08:00:00Z', image: null, country: 'RW', lang: 'en', savedAt: new Date(savedAt).toISOString(), ...over })
const heads = (list: Headline[], removed: Record<string, number> = {}): HeadlinesDoc => ({ v: 1, items: Object.fromEntries(list.map((h) => [h.id, h])), removed })
{
  const m = mergeDoc('headlines', heads([headline('h1', now - 9 * min), headline('h2', now - 5 * min)]), heads([headline('h2', now - min, { title: 'Newer copy' }), headline('h3', now - 2 * min)]), now)
  assert.deepEqual(listOfHeadlines(m).map((h) => h.id), ['h2', 'h3', 'h1'])
  assert.equal(m.items.h2.title, 'Newer copy')
  // Removed after it was saved: gone. Saved again later: back.
  const gone = mergeDoc('headlines', m, heads([], { h1: now - min }), now)
  assert.deepEqual(Object.keys(gone.items), ['h2', 'h3'])
  assert.deepEqual(Object.keys(mergeDoc('headlines', gone, heads([headline('h1', now)]), now).items), ['h1', 'h2', 'h3'])
  assert.ok(same(gone, mergeDoc('headlines', heads([], { h1: now - min }), m, now)))
}
{
  const first = observeHeadlines(emptyDoc('headlines'), [headline('h2', now - min), headline('h1', now - 5 * min)], now)
  assert.deepEqual(listOfHeadlines(first).map((h) => h.id), ['h2', 'h1'])
  const next = observeHeadlines(first, [headline('h2', now - min)], now + min)
  assert.deepEqual(next.removed, { h1: now + min })
  // A link that is not a web address, or a copy with no headline, is not kept.
  assert.equal(cleanDoc('headlines', { v: 1, items: { x: { ...headline('x', now), url: 'javascript:alert(1)' }, y: { ...headline('y', now), title: '' }, z: headline('z', now) }, removed: {} }, now)?.items.z.id, 'z')
  assert.deepEqual(Object.keys(cleanDoc('headlines', { v: 1, items: { x: { ...headline('x', now), url: 'javascript:alert(1)' }, y: { ...headline('y', now), title: '' } }, removed: {} }, now)!.items), [])
}
// Too many, or too heavy to send: the newest are kept and the document fits.
{
  const many = heads(Array.from({ length: 260 }, (_, i) => headline(`h${i}`, now - i * min, { url: `https://example.org/${'p'.repeat(700)}${i}`, image: `https://example.org/${'i'.repeat(700)}${i}` })))
  const fit = cleanDoc('headlines', many, now)!
  assert.ok(canonical(fit).length <= MAX_CHARS.headlines)
  assert.ok('h0' in fit.items && !('h259' in fit.items))
}

/* ---------- For you's tuning ---------- */

function tuning(over: Partial<TuningDoc> = {}): TuningDoc {
  return { v: 1, desk: {}, outlet: {}, at: now, set: {}, resetAt: 0, ...over }
}
// Learned scores: the stronger of the two, whichever way it points; never the sum.
{
  const m = mergeDoc('tuning', tuning({ desk: { sport: 6, world: -4, tech: 1 }, outlet: { BBC: 3 } }), tuning({ desk: { sport: 4, world: 2, health: 5 }, outlet: { BBC: 5, RFI: -2 } }), now)
  assert.deepEqual(m.desk, { health: 5, sport: 6, tech: 1, world: -4 })
  assert.deepEqual(m.outlet, { BBC: 5, RFI: -2 })
}
// A desk set by hand: the newest such choice wins, even when the other score is stronger.
{
  const a = tuning({ desk: { sport: 2 }, set: { sport: now - min } })
  const b = tuning({ desk: { sport: 12 }, set: { sport: now - 9 * min } })
  assert.equal(mergeDoc('tuning', a, b, now).desk.sport, 2)
  assert.equal(mergeDoc('tuning', b, a, now).desk.sport, 2)
  assert.equal(mergeDoc('tuning', a, tuning({ desk: { sport: 12 } }), now).desk.sport, 2)
  assert.deepEqual(mergeDoc('tuning', a, b, now).set, { sport: now - min })
  // Set by hand to nothing: it stays nothing.
  assert.equal(mergeDoc('tuning', tuning({ set: { sport: now } }), tuning({ desk: { sport: 9 } }), now).desk.sport, undefined)
}
// Scores fade by half every two weeks: an older copy is faded to the newer one's moment first.
{
  const m = mergeDoc('tuning', tuning({ desk: { sport: 8 }, at: now - 14 * day }), tuning({ desk: { sport: 5, world: 1 }, at: now }), now)
  assert.deepEqual(m.desk, { sport: 5, world: 1 })
  assert.equal(m.at, now)
  const n = mergeDoc('tuning', tuning({ desk: { sport: 12 }, at: now - 14 * day }), tuning({ desk: { sport: 5 }, at: now }), now)
  assert.ok(Math.abs(n.desk.sport - 6) < 1e-9)
  // The newer copy already holds everything: joining changes nothing, so nothing is sent again.
  assert.ok(same(mergeDoc('tuning', n, tuning({ desk: { sport: 12 }, at: now - 14 * day }), now), n))
}
// A reset empties a copy written before it, on every device; what was learned after it stays.
{
  const reset = tuning({ at: now, resetAt: now })
  const old = tuning({ desk: { sport: 9 }, outlet: { BBC: 4 }, set: { sport: now - day }, at: now - min })
  assert.deepEqual(mergeDoc('tuning', old, reset, now), tuning({ at: now, resetAt: now }))
  const after = tuning({ desk: { tech: 3 }, at: now + min })
  assert.deepEqual(mergeDoc('tuning', reset, after, now + min).desk, { tech: 3 })
}
{
  const c = cleanDoc('tuning', { v: 1, desk: { sport: 99, world: 'x', tiny: 0.01, low: -50 }, outlet: null, at: now + day, set: { sport: now }, resetAt: 0, extra: 1 }, now)!
  assert.deepEqual(c.desk, { low: -20, sport: 20 })
  assert.ok(c.at <= now + 5 * min && !('extra' in c))
}

/* ---------- The streak ---------- */

const streak = (days: number, last: string, best = days): StreakDoc => ({ v: 1, days, last, best })
const join = (a: StreakDoc, b: StreakDoc) => {
  const m = mergeDoc('streak', a, b, now)
  assert.deepEqual(m, mergeDoc('streak', b, a, now))
  return m
}
// The same day on two devices counts once: the longer run stands.
assert.deepEqual(join(streak(5, '2026-12-23'), streak(5, '2026-12-23')), streak(5, '2026-12-23'))
assert.deepEqual(join(streak(1, '2026-12-23'), streak(5, '2026-12-23')), streak(5, '2026-12-23'))
// A new phone today (1 day) and the old phone's five days up to yesterday: six in a row.
assert.deepEqual(join(streak(1, '2026-12-23'), streak(5, '2026-12-22')), streak(6, '2026-12-23'))
// The account already has today counted: the old phone's copy from yesterday adds nothing.
assert.deepEqual(join(streak(6, '2026-12-23'), streak(5, '2026-12-22')), streak(6, '2026-12-23'))
// Runs that overlap are one run from the earliest first day; each day once.
assert.deepEqual(join(streak(3, '2026-12-23'), streak(4, '2026-12-22')), streak(5, '2026-12-23'))
// A gap of a day: the earlier run ended. The best is still remembered.
assert.deepEqual(join(streak(1, '2026-12-23'), streak(9, '2026-12-21')), streak(1, '2026-12-23', 9))
// Across a month and a year end.
assert.deepEqual(join(streak(2, '2027-01-01'), streak(3, '2026-12-30')), streak(5, '2027-01-01'))
assert.deepEqual(join(streak(1, '2026-03-01'), streak(2, '2026-02-28')), streak(3, '2026-03-01'))
// Nothing on one side.
assert.deepEqual(join(emptyDoc('streak'), streak(4, '2026-12-23', 7)), streak(4, '2026-12-23', 7))
assert.deepEqual(join(emptyDoc('streak'), emptyDoc('streak')), emptyDoc('streak'))
// Joining again with what was already joined changes nothing.
{
  const m = join(streak(1, '2026-12-23'), streak(5, '2026-12-22'))
  assert.deepEqual(join(m, streak(5, '2026-12-22')), m)
  assert.deepEqual(join(m, streak(1, '2026-12-23')), m)
}
// Not a date, a date far ahead, or no days: no streak.
assert.equal(cleanDoc('streak', { v: 1, days: 4, last: '2026-02-31', best: 4 }, now)?.days, 0)
assert.equal(cleanDoc('streak', { v: 1, days: 4, last: '2027-06-01', best: 4 }, now)?.days, 0)
assert.deepEqual(cleanDoc('streak', { v: 1, days: 4.9, last: '2026-12-24', best: 2 }, now), streak(4, '2026-12-24'))

/* ---------- What the API accepts ---------- */

assert.ok(isKind('saved') && !isKind('likes') && !isKind('__proto__') && !isKind(undefined))
for (const kind of KINDS) {
  // Not a document at all, or another version: refused.
  for (const bad of [null, undefined, 'x', 7, [], { v: 2 }, { items: {} }]) assert.equal(cleanDoc(kind, bad, now), null)
  // The empty document is valid, weighs little, and survives checking unchanged.
  assert.ok(same(cleanDoc(kind, emptyDoc(kind), now), emptyDoc(kind)))
  assert.ok(canonical(emptyDoc(kind)).length < MAX_CHARS[kind])
}
// Times from a clock far ahead are pulled back; ids that are not text ids, and junk times, are dropped.
{
  const c = cleanDoc('saved', { v: 1, items: { a: now + day, b: 'soon', '': 5, c: -1, d: now - min }, removed: { d: now - 2 * min, e: now - min }, other: true }, now)!
  assert.deepEqual(Object.keys(c.items), ['a', 'd'])
  assert.equal(c.items.a, now + 5 * min)
  assert.deepEqual(c.removed, { e: now - min })
}
// More than an account keeps: the newest stay.
{
  const c = cleanDoc('follows', set(Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`d${i}`, now - i * min]))), now)!
  assert.equal(Object.keys(c.items).length, 100)
  assert.ok('d0' in c.items && !('d149' in c.items))
}

console.log('Reader state: joining rules and checks pass.')
