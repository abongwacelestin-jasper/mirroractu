/**
 * A check of the masthead's desks (src/lib/deskNav.ts, the rules the website runs in the reader's
 * browser): what counts as a new headline, how use becomes a score and fades, and the order with
 * its guard against desks swapping back and forth. With the API's brief list they are counted
 * from (engine.ts, recentBrief). No network, no database. Run by check.ts, or on its own:
 *
 *   cd server && npx tsx src/headlines/check-desknav.ts
 */
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

import { FOLLOW_POINTS, HALF_LIFE_MS, OPEN_EVERY_MS, QUALIFY, complete, countText, countWords, emptyUse, loadUse, markHeadline, markOpened, markerFor, newCount, noteHeadline, noteOpen, rank, recentOf, seedSeen, togglePin, weights, withPins } from '../../../src/lib/deskNav'
import { RECENT_MAX, recentBrief } from './engine'
import type { HeadlineItem } from './lists'

export function checkDeskNav(): string {
  const now = Date.UTC(2026, 11, 27, 12)
  const min = 60_000
  const item = (id: string, minutesAgo: number | null, outlet = 'Outlet'): HeadlineItem => ({ id, title: id, url: `https://o.example/${id}`, source: { name: outlet, url: null }, publishedAt: minutesAgo === null ? null : new Date(now - minutesAgo * min).toISOString(), lang: 'en', description: null, image: null, country: null })

  /* ---------- What the API sends ---------- */
  const stored = [item('c', 30), item('a', 5), item('z', null), item('b', 10, 'Hidden Daily'), ...Array.from({ length: 12 }, (_, i) => item(`old${i}`, 100 + i))]
  const brief = recentBrief(stored)
  assert.equal(brief.length, RECENT_MAX)
  assert.deepEqual(brief.slice(0, 3), [['a', Math.floor((now - 5 * min) / 1000), 'Outlet'], ['b', Math.floor((now - 10 * min) / 1000), 'Hidden Daily'], ['c', Math.floor((now - 30 * min) / 1000), 'Outlet']])
  assert.ok(!brief.some((r) => r[0] === 'z'), 'a headline with no time is the oldest: past the tenth it is left out')
  assert.ok(JSON.stringify(brief[0]).length < 60, 'brief stays brief')

  /* ---------- What the site reads ---------- */
  const desk = { items: stored.slice(0, 3), recent: brief }
  assert.deepEqual(recentOf(desk).slice(0, 2).map((r) => r.id), ['a', 'b'])
  assert.deepEqual(recentOf(desk, ['Hidden Daily']).slice(0, 2).map((r) => r.id), ['a', 'c'], 'a hidden outlet is never counted')
  // An API from before this change sends no `recent`: the three whole headlines stand in.
  assert.deepEqual(recentOf({ items: stored.slice(0, 3) }).map((r) => r.id), ['a', 'c', 'z'])
  assert.deepEqual(recentOf(undefined), [])
  assert.deepEqual(recentOf({ items: [], recent: 'nonsense' }), [])

  /* ---------- New headlines ---------- */
  const then = recentOf(desk)
  const opened = markOpened({}, 'travel', then, now)
  assert.deepEqual(newCount(then, opened.travel), { n: 0, more: false }, 'opening a desk clears its count')
  assert.deepEqual(newCount(then, undefined), { n: 0, more: false }, 'no marker, no count')
  // Two arrive; one older headline moves up into view because another was withdrawn.
  const later = [{ id: 'n1', at: now + 5 * min, src: 'Outlet' }, { id: 'n2', at: now + 2 * min, src: 'Outlet' }, ...then.slice(1), { id: 'deep', at: now - 600 * min, src: 'Outlet' }]
  assert.deepEqual(newCount(later, opened.travel), { n: 2, more: false }, 'only headlines published after the floor and not seen before')
  assert.equal(countText(newCount(later, opened.travel)), '2')
  assert.equal(countWords(newCount(later, opened.travel)), '2 new headlines')
  assert.equal(countWords({ n: 1, more: false }), '1 new headline')
  // A headline published before the visit but stored after it still counts: it was not there to be seen.
  assert.equal(newCount([{ id: 'late', at: now - 7 * min, src: null }, ...then], opened.travel).n, 1)
  // The reader opens one of the two on its own page.
  const one = markHeadline(opened, 'n1', ['travel', 'hotels'])
  assert.equal(newCount(later, one.travel).n, 1)
  assert.equal(markHeadline(one, 'n1', ['travel']), one, 'nothing rewritten when nothing changed')
  // Everything in view is new: there may be more behind it.
  const allNew = Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, at: now + (20 - i) * min, src: null }))
  assert.deepEqual(newCount(allNew, opened.travel), { n: 10, more: true })
  assert.equal(countText({ n: 10, more: true }), '9+')
  assert.equal(countText({ n: 3, more: true }), '3+')
  assert.equal(countWords({ n: 3, more: true }), '3 or more new headlines')
  assert.equal(countText({ n: 0, more: false }), '')
  // What the desk's own page showed counts as seen too.
  assert.equal(newCount(later, markOpened({}, 'travel', then, now, ['n1', 'n2']).travel).n, 0)
  // Opened before its headlines were known: nothing already published can be new.
  assert.equal(newCount(then, markerFor([], true, now)).n, 0)

  // A first visit: every desk starts from now, so there is not one number.
  const recents = { travel: then, world: then, sport: [] }
  const first = seedSeen({}, recents, now, true)
  assert.deepEqual(Object.keys(first).sort(), ['travel', 'world'])
  assert.ok(Object.values(first).every((m) => !m.opened))
  assert.equal(newCount(then, first.world).n, 0)
  assert.equal(newCount(later, first.world).n, 2, 'what arrives during the visit is counted')
  assert.equal(seedSeen(first, recents, now, false), first, 'later answers in the same visit leave the markers alone')
  // The next visit: a desk never opened starts again; an opened, followed or pinned one keeps its marker.
  const next = seedSeen({ ...first, travel: opened.travel }, { travel: later, world: later, africa: later }, now + 90 * min, true, ['africa'])
  assert.equal(newCount(later, next.world).n, 0)
  assert.equal(newCount(later, next.travel).n, 2)
  assert.equal(next.africa.opened, false)
  const followedLater = seedSeen(next, { africa: [{ id: 'f1', at: now + 200 * min, src: null }, ...later] }, now + 300 * min, true, ['africa'])
  assert.equal(newCount([{ id: 'f1', at: now + 200 * min, src: null }, ...later], followedLater.africa).n, 1, 'a followed desk keeps counting across visits')

  /* ---------- Scores ---------- */
  let use = emptyUse(now)
  use = noteOpen(use, 'travel', now)
  assert.equal(use.score.travel, 3)
  assert.equal(noteOpen(use, 'travel', now + OPEN_EVERY_MS - 1), use, 'paging about one desk is one visit')
  use = noteOpen(use, 'travel', now + OPEN_EVERY_MS)
  assert.equal(use.score.travel, 6)
  use = noteHeadline(use, ['tech', 'business'])
  assert.equal(use.score.tech, 0.5)
  assert.equal(noteHeadline(use, []), use)
  for (let i = 0; i < 40; i++) use = noteOpen(use, 'sport', now + i * OPEN_EVERY_MS)
  assert.equal(use.score.sport, 30, 'a score has a ceiling')
  // Fading: half after two weeks, gone in the end; rubbish in storage is an empty record.
  const faded = loadUse(JSON.parse(JSON.stringify(use)), now + HALF_LIFE_MS)
  assert.ok(Math.abs(faded.score.travel - 3) < 1e-9)
  assert.deepEqual(loadUse(JSON.parse(JSON.stringify(use)), now + 20 * HALF_LIFE_MS).score, {})
  assert.deepEqual(loadUse('x', now), emptyUse(now))
  assert.deepEqual(loadUse({ v: 1, score: { a: 'b' }, order: [1, 'world'], pins: 'no' }, now), { ...emptyUse(now), order: ['world'] })

  /* ---------- Order ---------- */
  const D = ['world', 'africa', 'business', 'tech', 'climate', 'health', 'culture', 'sport', 'travel', 'hotels']
  const w = (score: Record<string, number>, follows: string[] = [], tuning: Record<string, number> = {}) => weights(D, { ...emptyUse(now), score }, follows, tuning)
  assert.deepEqual(rank(D, [], w({})), D, 'a new reader gets the edition’s order')
  assert.deepEqual(rank(D, [], w({ travel: 3 })), D, 'one visit moves nothing')
  assert.ok(QUALIFY <= 6)
  const a = rank(D, [], w({ travel: 6 }))
  assert.equal(a[0], 'travel', 'two visits bring a desk out of More to the front')
  assert.deepEqual(a.slice(1), D.filter((d) => d !== 'travel'), 'and nothing else moves')
  assert.equal(rank(D, [], w({}, ['hotels']))[0], 'hotels', 'a followed desk leads')
  assert.equal(w({}, ['hotels']).hotels, FOLLOW_POINTS)
  assert.equal(rank(D, [], w({ sport: 4 }, [], { sport: 10 }))[0], 'sport', 'For you’s learning counts for a share')
  assert.equal(w({ sport: 2 }, [], { sport: -20 }).sport, 0, 'never below zero')
  // No swapping back and forth: a near tie keeps the order already shown, either way round.
  assert.deepEqual(rank(D, a, w({ travel: 6, world: 7 })).slice(0, 2), ['travel', 'world'])
  assert.deepEqual(rank(D, D, w({ travel: 8, world: 7 })).slice(0, 2), ['world', 'travel'])
  assert.deepEqual(rank(D, a, w({ travel: 6, world: 9 })).slice(0, 2), ['world', 'travel'], 'a clear lead does pass')
  // Promoted at 6, kept until it fades below 1, then back to its place in the edition's order.
  assert.equal(rank(D, a, w({ travel: 1.2 }))[0], 'travel')
  assert.deepEqual(rank(D, a, w({ travel: 0.9 })), D)
  // The same answer however often it is worked out.
  const b = rank(D, a, w({ travel: 7, sport: 12, tech: 6.5 }))
  assert.deepEqual(rank(D, b, w({ travel: 7, sport: 12, tech: 6.5 })), b)
  assert.deepEqual(b.slice(0, 3), ['sport', 'travel', 'tech'])
  // A desk added by a later deploy takes its place after the desk it follows; one that has gone is dropped.
  assert.deepEqual(complete([...D.slice(0, 8), 'video', ...D.slice(8)], ['travel', 'gone', ...D.filter((d) => d !== 'travel')]), ['travel', ...D.slice(0, 8), 'video', 'hotels'])
  assert.deepEqual(complete(D, []), D)
  // Pins lead, as pinned; four at most, the oldest giving way.
  let pinned = togglePin(togglePin(emptyUse(now), 'sport'), 'hotels')
  assert.deepEqual(withPins(D, pinned.pins).slice(0, 3), ['sport', 'hotels', 'world'])
  assert.deepEqual(togglePin(pinned, 'sport').pins, ['hotels'])
  for (const d of ['tech', 'health', 'culture']) pinned = togglePin(pinned, d)
  assert.deepEqual(pinned.pins, ['hotels', 'tech', 'health', 'culture'])
  // Always every desk, each once, and always an end, whatever the scores.
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 300; i++) {
    const score = Object.fromEntries(D.map((d) => [d, rnd() < 0.4 ? 0 : rnd() * 30]))
    const beforeOrder = [...D].sort(() => rnd() - 0.5)
    const out = rank(D, beforeOrder, w(score))
    assert.deepEqual([...out].sort(), [...D].sort())
    assert.deepEqual(rank(D, out, w(score)), out)
  }
  return 'the masthead’s desks: counts, scores and order'
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(`Desk navigation check passed (${checkDeskNav()}).`)
