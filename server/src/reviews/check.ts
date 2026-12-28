/**
 * Checks for readers' reviews and ratings of MirrorActu.
 *
 *   npx tsx src/reviews/check.ts
 *       No database: what a reader may send, when a review is published or held, the paging
 *       cursor, a review as it leaves the server (no email, no reader id), and the rule for
 *       structured data (nothing below five real ratings).
 *
 *   CHECK_DATABASE_URL=postgres://… npx tsx src/reviews/check.ts
 *       Also against a THROWAWAY database (every migration is applied, rows are written): an empty
 *       summary, one review per reader, the summary's arithmetic, held reviews not counted, the
 *       helpful toggle, reports sending a review back to moderators, paging in every order, staff
 *       publishing, hiding and replying, and the account export and deletion. Never point it at a
 *       real database. The readers and reviews it writes are test rows in that throwaway database.
 */
import assert from 'node:assert/strict'

const dbUrl = process.env.CHECK_DATABASE_URL
if (dbUrl) process.env.DATABASE_URL = dbUrl
process.env.REDIS_URL = ''

const S = await import('./service')
const { aggregateRating } = await import('../seo')

/* ---------- Without a database ---------- */

// What a reader may send.
const ok = (b: unknown) => {
  const r = S.cleanInput(b)
  assert.ok(r.ok, JSON.stringify(b))
  return r.value
}
const bad = (b: unknown) => assert.equal(S.cleanInput(b).ok, false, JSON.stringify(b))
assert.deepEqual(ok({ rating: 5 }), { rating: 5, aspects: {}, text: '' })
assert.deepEqual(ok({ rating: 1, aspects: { trust: 5, speed: 1 }, text: '  Clear and quick.  ' }), { rating: 1, aspects: { trust: 5, speed: 1 }, text: 'Clear and quick.' })
assert.deepEqual(ok({ rating: 3, aspects: { design: null }, text: null }).aspects, {}, 'an aspect left empty is simply not rated')
for (const rating of [0, 6, 4.5, '5', null, undefined, NaN]) bad({ rating })
bad({ rating: 4, aspects: { trust: 6 } })
bad({ rating: 4, aspects: { trust: 2.5 } })
bad({ rating: 4, aspects: { honesty: 4 } })
bad({ rating: 4, aspects: [4] })
bad({ rating: 4, text: 42 })
bad({ rating: 4, text: 'x'.repeat(S.TEXT_MAX + 1) })
bad(null)
assert.equal(ok({ rating: 4, text: 'x'.repeat(S.TEXT_MAX) }).text.length, S.TEXT_MAX)
// Control characters and invisible direction marks go; line breaks stay, at most one empty line.
assert.equal(ok({ rating: 4, text: 'Good\u0000 news\u0007\u202E site\r\n\r\n\r\n\r\nReally.' }).text, 'Good news site\n\nReally.')
assert.equal(ok({ rating: 4, text: ' \n\t ' }).text, '', 'only white space is a rating without words')

// Published or held.
const decide = (o: Partial<Parameters<typeof S.decideStatus>[0]>) => S.decideStatus({ previous: null, previousText: '', text: '', filterReasons: [], trusted: false, ...o })
assert.deepEqual(decide({}), { status: 'published', reasons: [] }, 'a rating alone is published at once, new reader or not')
assert.deepEqual(decide({ text: 'Fine.', trusted: true }), { status: 'published', reasons: [] })
assert.deepEqual(decide({ text: 'Fine.' }), { status: 'pending', reasons: ['new_reader'] }, 'with pre-moderation on, a new reader’s words wait (the caller passes trusted for everyone when it is off)')
assert.deepEqual(decide({ text: 'See example.com', filterReasons: ['link'], trusted: true }), { status: 'pending', reasons: ['link'] })
assert.deepEqual(decide({ previous: 'published', previousText: 'Fine.', text: 'Fine.' }), { status: 'published', reasons: [] }, 'changing only the stars keeps public words public')
assert.equal(decide({ previous: 'published', previousText: 'Fine.', text: 'Finer.' }).status, 'pending', 'new words from a new reader wait again')
assert.deepEqual(decide({ previous: 'pending', previousText: 'a', previousReasons: ['reported'], text: 'b', trusted: true }), { status: 'pending', reasons: ['reported'] }, 'editing does not slip a held review past the moderators')
assert.deepEqual(decide({ previous: 'pending', previousText: 'a', previousReasons: ['new_reader'], text: '' }), { status: 'published', reasons: [] }, 'taking the words out leaves a plain rating')
assert.deepEqual(decide({ previous: 'hidden', previousText: 'a', text: '', trusted: true }), { status: 'pending', reasons: ['was_hidden'] }, 'what staff took down comes back only through staff')

// The cursor.
for (const c of [{ t: 1, k: 12, id: 99 }, { t: 0, k: -3, id: 1 }, { t: 1, k: 0, id: 123456789012 }] as const) assert.deepEqual(S.decodeCursor(S.encodeCursor(c)), c)
for (const s of ['', 'x', Buffer.from('2.1.1').toString('base64url'), Buffer.from('1.1').toString('base64url'), Buffer.from("1.1.1; DROP TABLE").toString('base64url'), 'a'.repeat(200)]) assert.equal(S.decodeCursor(s), null, s)
assert.equal(S.keyOf('helpful', { helpful: 7, rating: 2 }), 7)
assert.equal(S.keyOf('lowest', { helpful: 7, rating: 2 }), -2)
assert.equal(S.keyOf('newest', { helpful: 7, rating: 2 }), 0)

// A review as it leaves the server: the contract's fields and nothing about the reader's account.
const row = { id: '41', rating: 4, aspects: { trust: 5, bogus: 9, speed: 0 }, text: 'Clear.', country: 'RW', status: 'pending' as const, helpful_count: 3, created_at: '2026-12-24T08:00:00Z', edited_at: null, staff_reply: null, staff_reply_at: null, author: null, reader_id: 7, email: 'a@b.c' }
const out = S.toReview(row)
assert.deepEqual(out, { id: '41', rating: 4, aspects: { trust: 5 }, text: 'Clear.', author: null, country: 'RW', createdAt: '2026-12-24T08:00:00.000Z', editedAt: null, helpful: 3, reply: null })
assert.ok(!JSON.stringify(out).includes('a@b.c') && !('reader_id' in out) && !('status' in out))
assert.equal(S.toReview(row, { own: true }).status, 'pending', 'only the author is told the status')
assert.deepEqual(S.toReview({ ...row, staff_reply: 'Thank you.', staff_reply_at: '2026-12-24T09:00:00Z' }).reply, { text: 'Thank you.', at: '2026-12-24T09:00:00.000Z' })

// Structured data: nothing at all below five real ratings.
assert.equal(S.MIN_FOR_STRUCTURED_DATA, 5)
assert.equal(aggregateRating({ count: 0, average: null, withText: 0 }), null)
assert.equal(aggregateRating({ count: 4, average: 5, withText: 4 }), null)
const ld = aggregateRating({ count: 5, average: 4.2, withText: 0 }) as Record<string, unknown>
assert.equal(ld['@type'], 'AggregateRating')
assert.equal(ld.ratingValue, 4.2)
assert.equal(ld.ratingCount, 5)
assert.ok(!('reviewCount' in ld))
assert.equal((aggregateRating({ count: 9, average: 3.9, withText: 6 }) as Record<string, unknown>).reviewCount, 6)

console.log('Reviews: rules without a database are right.')

/* ---------- With a throwaway database ---------- */

if (dbUrl) {
  const { migrate, one, pool, q, waitForDb } = await import('../db')
  const { deleteAccount, exportAccount } = await import('../readers/service')
  await waitForDb()
  await migrate()
  await q('DELETE FROM platform_reviews')
  await q("DELETE FROM readers WHERE email LIKE '%@reviews-check.invalid'")

  // Nothing written yet: the summary says so, with no average.
  const empty = await S.computeSummary()
  assert.equal(empty.count, 0)
  assert.equal(empty.average, null)
  assert.deepEqual(empty.distribution, [0, 0, 0, 0, 0])
  assert.deepEqual(empty.aspects, {})
  assert.equal(empty.withText, 0)
  assert.deepEqual(await S.listPage('helpful', null, 10), { reviews: [], next: null })

  const reader = async (name: string | null, trust: 'new' | 'trusted' = 'trusted') => {
    const r = await one<{ id: string }>('INSERT INTO readers (email, display_name, trust) VALUES ($1, $2, $3) RETURNING id', [`${(name ?? 'nameless').toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@reviews-check.invalid`, name, trust])
    return { id: Number(r!.id), trust }
  }
  const save = async (who: { id: number; trust: 'new' | 'trusted' }, body: unknown, country: string | null = 'RW') => {
    const r = await S.saveReview(who, ok(body), country)
    assert.ok('review' in r, JSON.stringify(r))
    return r.review
  }

  const [a, b, c, d, e, f] = [await reader('CheckA'), await reader('CheckB'), await reader(null), await reader('CheckD', 'new'), await reader('CheckE'), await reader('CheckF')]

  // One review per reader: writing again changes it.
  const first = await save(a, { rating: 2 })
  assert.equal(first.status, 'published')
  assert.equal(first.editedAt, null)
  const again = await save(a, { rating: 5, aspects: { trust: 5, speed: 4 }, text: 'Shows its sources.' }, null)
  assert.equal(again.id, first.id)
  assert.ok(again.editedAt)
  assert.equal(again.country, 'RW', 'the edition is kept when a later write does not say')
  assert.equal(again.author, 'CheckA')
  assert.equal(Number((await one('SELECT count(*) AS n FROM platform_reviews WHERE reader_id = $1', [a.id]))!.n), 1)
  await assert.rejects(q('INSERT INTO platform_reviews (reader_id, rating) VALUES ($1, 3)', [a.id]), /duplicate key/, 'the database refuses a second review')
  await assert.rejects(q('INSERT INTO platform_reviews (reader_id, rating) VALUES ($1, 6)', [b.id]), /check constraint/)

  await save(b, { rating: 4, aspects: { trust: 4 }, text: 'Fast and tidy.' })
  const nameless = await save(c, { rating: 4 })
  assert.equal(nameless.author, null, 'no display name: no name')
  // A new reader's words wait; their rating is not counted until a moderator publishes it.
  const held = await save(d, { rating: 1, aspects: { trust: 1 }, text: 'Not for me.' })
  assert.equal(held.status, 'pending')
  // A trusted reader's link waits too.
  assert.equal((await save(e, { rating: 1, text: 'Better news at example.com' })).status, 'pending')
  // Words the guidelines never allow are refused, and nothing is stored.
  const refused = await S.saveReview(f, ok({ rating: 5, text: 'visit onlyfans now' }), null)
  assert.ok('error' in refused && refused.status === 400 && refused.code === 'rejected')
  assert.equal(await S.myReview(f.id), null)

  // The arithmetic, over published reviews only: 5, 4, 4.
  let s = await S.computeSummary()
  assert.equal(s.count, 3)
  assert.equal(s.average, 4.3)
  assert.deepEqual(s.distribution, [0, 0, 0, 2, 1])
  assert.deepEqual(s.aspects, { trust: { average: 4.5, count: 2 }, speed: { average: 4, count: 1 } })
  assert.equal(s.withText, 2)
  const listed = (await S.listPage('newest', null, 30)).reviews
  assert.deepEqual(listed.map((r) => r.rating), [4, 5, 4], 'those with words first (newest first), then the rating alone')
  assert.ok(listed.every((r) => !('status' in r)) && !JSON.stringify(listed).includes('reviews-check.invalid'), 'no status, no email in the public list')
  assert.ok(!listed.some((r) => r.id === held.id), 'a held review is not listed')

  // A moderator publishes the held one: now it counts.
  assert.equal((await S.reviewQueue({ status: 'pending', limit: 50 })).counts.pending, 2)
  assert.equal(await S.setStatus(Number(held.id), 'published', null as unknown as number), true)
  s = await S.computeSummary()
  assert.equal(s.count, 4)
  assert.equal(s.average, 3.5)
  assert.deepEqual(s.distribution, [1, 0, 0, 2, 1])
  assert.equal(s.aspects.trust?.average, 3.3, '(5 + 4 + 1) / 3, to one decimal')
  // And hides it again.
  assert.equal(await S.setStatus(Number(held.id), 'hidden', null as unknown as number), true)
  assert.equal((await S.computeSummary()).count, 3)
  assert.equal((await S.myReview(d.id))!.status, 'hidden')
  assert.equal((await save(d, { rating: 5 })).status, 'pending', 'what staff hid does not come back by editing')

  // Helpful: a toggle, never on your own, only on published reviews.
  const target = Number(again.id)
  assert.deepEqual(await S.toggleHelpful(target, a.id), { error: 'own' })
  assert.deepEqual(await S.toggleHelpful(target, b.id), { helpful: 1, mine: true })
  assert.deepEqual(await S.toggleHelpful(target, c.id), { helpful: 2, mine: true })
  assert.deepEqual(await S.toggleHelpful(target, b.id), { helpful: 1, mine: false })
  assert.deepEqual(await S.toggleHelpful(target, b.id), { helpful: 2, mine: true })
  assert.deepEqual(await S.toggleHelpful(Number(held.id), b.id), { error: 'gone' })
  assert.deepEqual(await S.toggleHelpful(999999, b.id), { error: 'gone' })
  assert.deepEqual([...(await S.helpfulMarks(b.id, [again.id, nameless.id]))], [again.id])
  assert.equal((await S.listPage('helpful', null, 1)).reviews[0].id, again.id, 'the most helpful comes first')

  // Reports: one per reporter; visitors together count once; three different reporters hold it.
  const bReview = Number((await S.myReview(b.id))!.id)
  assert.equal(await S.reportReview(bReview, 'v:aaa', 'spam', 3), 'ok')
  assert.equal(await S.reportReview(bReview, 'v:bbb', 'spam', 3), 'ok')
  assert.equal(await S.reportReview(bReview, 'v:ccc', 'spam', 3), 'ok')
  assert.equal(await S.reportReview(bReview, `r:${a.id}`, 'spam', 3), 'ok')
  assert.equal(await S.reportReview(bReview, `r:${a.id}`, 'again', 3), 'ok')
  assert.equal((await S.myReview(b.id))!.status, 'published', 'three visitors and one reader are two reporters')
  assert.equal(await S.reportReview(bReview, `r:${c.id}`, 'not a review', 3), 'ok')
  assert.equal((await S.myReview(b.id))!.status, 'pending')
  assert.equal((await S.computeSummary()).count, 2, 'held after reports: no longer counted')
  assert.equal(await S.reportReview(bReview, `r:${e.id}`, 'late', 3), 'gone')
  const queue = await S.reviewQueue({ status: 'reported', limit: 50 })
  assert.equal(queue.counts.reported, 1)
  assert.equal(queue.reviews[0].reports.length, 5)
  assert.equal((await save(b, { rating: 4, aspects: { trust: 4 }, text: 'Fast, tidy and edited.' })).status, 'pending', 'editing does not undo the hold')
  await S.setStatus(bReview, 'published', null as unknown as number)
  assert.equal(Number((await one('SELECT count(*) AS n FROM platform_review_reports WHERE review_id = $1', [bReview]))!.n), 0, 'published by staff: it starts clean')
  // A rating without words is never held by reports.
  const cReview = Number(nameless.id)
  for (const who of [a, b, e]) await S.reportReview(cReview, `r:${who.id}`, 'unfair', 3)
  assert.equal((await S.myReview(c.id))!.status, 'published')

  // Staff reply.
  assert.equal(await S.setReply(target, 'Thank you for reading.'), true)
  assert.equal((await S.listPage('helpful', null, 1)).reviews[0].reply?.text, 'Thank you for reading.')
  assert.equal(await S.setReply(target, ''), true)
  assert.equal((await S.listPage('helpful', null, 1)).reviews[0].reply, null)
  assert.equal(await S.setReply(999999, 'x'), false)

  // Paging: many reviews, every order, no review twice and none missed.
  const many: { id: number; trust: 'trusted' }[] = []
  for (let i = 0; i < 23; i++) many.push((await reader(`CheckPage${i}`)) as { id: number; trust: 'trusted' })
  for (const [i, who] of many.entries()) await save(who, { rating: (i % 5) + 1, ...(i % 3 ? { text: `Page check ${i}.` } : {}) })
  for (const [i, who] of many.entries()) if (i % 4 === 0) await S.toggleHelpful(target, who.id)
  for (const who of many.slice(0, 6)) await S.toggleHelpful(bReview, who.id)
  const total = (await S.computeSummary()).count
  assert.equal(total, 3 + 23)
  for (const sort of S.SORTS) {
    const seen: (typeof listed)[number][] = []
    let before: string | null = null
    let pages = 0
    do {
      const page: Awaited<ReturnType<typeof S.listPage>> = await S.listPage(sort, before ? S.decodeCursor(before) : null, 7)
      assert.ok(page.reviews.length <= 7)
      seen.push(...page.reviews)
      before = page.next
      pages++
    } while (before && pages < 20)
    assert.equal(seen.length, total, `${sort}: every published review once`)
    assert.equal(new Set(seen.map((r) => r.id)).size, total, `${sort}: none twice`)
    const firstBare = seen.findIndex((r) => !r.text)
    assert.ok(seen.slice(firstBare).every((r) => !r.text), `${sort}: those with words first`)
    for (const part of [seen.slice(0, firstBare), seen.slice(firstBare)]) {
      for (let i = 1; i < part.length; i++) {
        const [x, y] = [part[i - 1], part[i]]
        const [kx, ky] = [S.keyOf(sort, x), S.keyOf(sort, y)]
        assert.ok(kx > ky || (kx === ky && Number(x.id) > Number(y.id)), `${sort}: in order at ${i}`)
      }
    }
  }
  assert.equal((await S.listPage('helpful', null, 1000)).reviews.length, total, 'a page is never more than 30, so here everything')
  assert.equal((await S.listPage('helpful', null, 30)).reviews.length, total)

  // With the account: exported, and deleted with it, helpful marks off the counts.
  const exported = (await exportAccount(b.id)) as any
  assert.equal(exported.platformReviews.review.text, 'Fast, tidy and edited.')
  assert.equal(exported.platformReviews.markedHelpful.length, 1)
  const helpfulBefore = (await S.listPage('helpful', null, 1)).reviews[0].helpful
  await deleteAccount(b.id)
  assert.equal(await S.myReview(b.id), null)
  assert.equal((await S.listPage('helpful', null, 1)).reviews[0].helpful, helpfulBefore - 1)
  assert.equal((await S.computeSummary()).count, total - 1)
  // The reader takes their own review back.
  assert.equal(await S.deleteReview(a.id), true)
  assert.equal(await S.deleteReview(a.id), false)
  assert.equal(Number((await one('SELECT count(*) AS n FROM platform_review_helpful WHERE review_id = $1', [target]))!.n), 0)

  // Leave the throwaway database as it was found.
  await q("DELETE FROM readers WHERE email LIKE '%@reviews-check.invalid'")
  assert.equal((await S.computeSummary()).count, 0)
  console.log('Reviews: one per reader, summary, moderation, helpful, reports, paging and account data are right.')
  await pool.end()
}
