/**
 * Checks for comments on stories and on other outlets' headlines.
 *
 *   npx tsx src/comments/check.ts
 *       No database: which page a comment belongs to (exactly one of story or headline), which
 *       replies of a deep thread readers see (markers kept only above published replies), live
 *       keys, and hold reasons.
 *
 *   CHECK_DATABASE_URL=postgres://… npx tsx src/comments/check.ts
 *       Also against a THROWAWAY database (every migration is applied, rows are written): the
 *       exactly-one-target constraint, a headline comment and its thread copy, a deep reply tree
 *       with a deleted comment in the middle, old headlines keeping their pages (no prune)
 *       (and its copy standing in when the headline row is gone), likes, the moderation queue
 *       listing both kinds, and active discussions. Never point it at a real database.
 */
import assert from 'node:assert/strict'

const dbUrl = process.env.CHECK_DATABASE_URL
if (dbUrl) process.env.DATABASE_URL = dbUrl
process.env.REDIS_URL = ''

const S = await import('./service')

/* ---------- Without a database ---------- */

// Exactly one target.
assert.deepEqual(S.targetColumns({ kind: 'story', id: 's-abc' }), { story_id: 's-abc', headline_id: null })
assert.deepEqual(S.targetColumns({ kind: 'headline', id: '0123456789abcdef' }), { story_id: null, headline_id: '0123456789abcdef' })
assert.throws(() => S.targetColumns({ kind: 'headline', id: 'not-an-id' }))
assert.throws(() => S.targetColumns({ kind: 'story', id: '' }))
for (const t of [{ kind: 'story' as const, id: 'x' }, { kind: 'headline' as const, id: 'fedcba9876543210' }]) {
  const cols = S.targetColumns(t)
  assert.equal([cols.story_id, cols.headline_id].filter((v) => v !== null).length, 1)
}

// Live keys: a story by its id, a headline thread as h:<id>, never mixed up.
assert.equal(S.liveKey('story', 's-1'), 's-1')
assert.equal(S.liveKey('headline', '0123456789abcdef'), 'h:0123456789abcdef')
assert.equal(S.liveKeyOf({ story_id: null, headline_id: '0123456789abcdef' }), 'h:0123456789abcdef')
assert.equal(S.liveKeyOf({ story_id: 's-1', headline_id: null }), 's-1')

// Hold reasons: same rules for headlines as for an ordinary story.
// The daily limit without pre-moderation: 5 until a few comments stand published, and after a recent refusal.
assert.equal(S.dailyLimit('trusted', 0, 0, false), 40)
assert.equal(S.dailyLimit('new', 0, 0, false), 5)
assert.equal(S.dailyLimit('new', 50, 0, false), 40)
assert.equal(S.dailyLimit('new', 50, 1, false), 5, 'a comment rejected or removed in the last month keeps the lower limit')
assert.equal(S.dailyLimit('new', 50, 0, true), 5, 'with pre-moderation, only a moderator\'s approvals raise it')
// By default nothing waits beyond what the filter flags: a clean comment is published at once.
assert.deepEqual(S.holdReasons({ trust: 'new' }, { tier: 'high' }, false), [])
// With pre-moderation switched on, the earlier rule applies.
assert.deepEqual(S.holdReasons({ trust: 'new' }, { tier: 'normal' }, true), ['new_reader'])
assert.deepEqual(S.holdReasons({ trust: 'trusted' }, { tier: 'normal' }, true), [])
assert.deepEqual(S.holdReasons({ trust: 'trusted' }, { tier: 'high' }, true), ['high_tier'])

// Which replies of a thread readers see. Root 1:
//   2 published ─ 3 deleted ─ 4 published ─ 5 removed (leaf)
//   6 removed (leaf)    7 pending (held after reports) ─ 8 published
const rows = [
  { id: 2, parent_id: 1, status: 'published' },
  { id: 3, parent_id: 2, status: 'deleted' },
  { id: 4, parent_id: 3, status: 'published' },
  { id: 5, parent_id: 4, status: 'removed' },
  { id: 6, parent_id: 1, status: 'removed' },
  { id: 7, parent_id: 1, status: 'pending' },
  { id: 8, parent_id: 7, status: 'published' },
]
assert.deepEqual(S.visibleReplies(1, rows).map((r) => r.id), [2, 3, 4, 7, 8])
// A very deep thread (5,000 levels) does not overflow the stack: every deleted comment above a
// published one stays as a marker, and the two deleted ones at the very end go.
const deep = Array.from({ length: 5000 }, (_, i) => ({ id: i + 2, parent_id: i + 1, status: i % 3 === 0 || i === 4999 ? 'deleted' : 'published' }))
assert.equal(S.visibleReplies(1, deep).length, 4998)
// A marker with nothing published under it is dropped, at any depth.
assert.deepEqual(S.visibleReplies(1, [{ id: 2, parent_id: 1, status: 'deleted' }, { id: 3, parent_id: 2, status: 'removed' }]), [])

let dbChecked = 'no database (set CHECK_DATABASE_URL to a throwaway database for more)'

/* ---------- With a throwaway database ---------- */

if (dbUrl) {
  const { migrate, one, q, pool } = await import('../db')
  const E = await import('../headlines/engine')
  await migrate()
  const run = Date.now().toString(36)

  const staff = await one<{ id: string }>("INSERT INTO users (email, name, role, password_hash) VALUES ($1, 'Check Moderator', 'admin', 'x') RETURNING id", [`mod-${run}@example.com`])
  const readerA = await one<{ id: string }>("INSERT INTO readers (email, display_name, trust) VALUES ($1, $2, 'trusted') RETURNING id", [`a-${run}@example.com`, `Ama ${run}`])
  const readerB = await one<{ id: string }>("INSERT INTO readers (email, display_name, trust) VALUES ($1, $2, 'new') RETURNING id", [`b-${run}@example.com`, `Kofi ${run}`])
  const storyId = `check-${run}`
  await q("INSERT INTO stories (id, slug, data, cats, tier, story_date) VALUES ($1, $1, $2, '{world}', 'low', current_date)", [storyId, JSON.stringify({ h: 'A check story' })])
  const hid = run.padStart(16, '0').slice(-16).replace(/[^a-f0-9]/g, 'a')
  // A headline last seen 20 days ago: headlines are kept for good now (migration 021).
  await q("INSERT INTO headline_items (id, url, title, source_name, last_seen, first_seen) VALUES ($1, 'https://example.com/a', 'Rains return to the Sahel after a long drought', 'Example Times', now() - interval '20 days', now() - interval '21 days')", [hid])
  const stale = '9'.repeat(16)
  await q("INSERT INTO headline_items (id, url, title, last_seen) VALUES ($1, 'https://example.com/b', 'An undiscussed old headline', now() - interval '20 days') ON CONFLICT (id) DO UPDATE SET last_seen = EXCLUDED.last_seen", [stale])

  // Before anyone comments, an old headline still has its page.
  assert.ok((await E.findItem(hid))?.title.startsWith('Rains return'))
  // Bring it back into the window, comment on it, then let it age past the window again.
  await q("UPDATE headline_items SET last_seen = now() WHERE id = $1", [hid])
  const target = await S.headlineTarget(hid)
  assert.ok(target && target.kind === 'headline' && target.live === `h:${hid}` && target.mode === 'open')
  assert.equal(await S.ensureHeadlineThread(hid), true)

  // Exactly one target, enforced by the database.
  await assert.rejects(q("INSERT INTO comments (reader_id, body, status) VALUES ($1, 'neither page', 'published')", [readerA!.id]), /comments_one_target/)
  await assert.rejects(q("INSERT INTO comments (story_id, headline_id, reader_id, body, status) VALUES ($1, $2, $3, 'both pages', 'published')", [storyId, hid, readerA!.id]), /comments_one_target/)
  await assert.rejects(q("INSERT INTO comments (headline_id, reader_id, body) VALUES ('bad', $1, 'bad id')", [readerA!.id]))

  // A thread on the headline: root ← reply ← reply-to-reply (deleted later) ← deeper reply.
  const add = async (where: { story_id: string | null; headline_id: string | null }, reader: string, body: string, parent?: { id: string; root_id: string | null }, status = 'published') =>
    (await one<{ id: string; root_id: string | null }>('INSERT INTO comments (story_id, headline_id, parent_id, root_id, reader_id, body, status) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, root_id', [
      where.story_id, where.headline_id, parent?.id ?? null, parent ? (parent.root_id ?? parent.id) : null, reader, body, status,
    ]))!
  const H = S.targetColumns({ kind: 'headline', id: hid })
  const root = await add(H, readerA!.id, 'Is this the first rain since March?')
  const r1 = await add(H, readerB!.id, 'Yes, in the north at least.', root)
  const r2 = await add(H, readerA!.id, 'Thanks, that matches what I heard.', r1)
  const r3 = await add(H, readerB!.id, 'The south had some in June.', r2)
  await add(H, readerB!.id, 'Waiting for a moderator', root, 'pending')
  assert.equal(String(r3.root_id), String(root.id))
  await q("UPDATE comments SET status = 'deleted' WHERE id = $1", [r2.id])

  const page = await S.thread({ kind: 'headline', id: hid }, 'newest')
  assert.equal(page.total, 3)
  assert.equal(page.comments.length, 1)
  const replies = page.comments[0].replies!
  assert.deepEqual(replies.map((r) => r.status), ['published', 'deleted', 'published'])
  assert.equal(replies.find((r) => r.status === 'deleted')!.body, '')
  assert.equal(replies.find((r) => r.id === Number(r3.id))!.parentId, Number(r2.id))
  assert.equal(page.comments[0].replyCount, 2)
  // A permalink to the deep reply opens its whole thread.
  const ctx = await S.commentContext(Number(r3.id))
  assert.ok(ctx && ctx.target.path === `/news/${hid}` && ctx.thread.id === Number(root.id))
  assert.equal(await S.commentContext(Number(r2.id)).then((c) => !!c), true, 'a deleted comment with replies is still a place in the thread')

  // A story thread, for the listings.
  const St = S.targetColumns({ kind: 'story', id: storyId })
  const sroot = await add(St, readerB!.id, 'Held for a moderator on the story', undefined, 'pending')
  await add(St, readerA!.id, 'Published on the story')

  // Likes: once per reader, never your own; Top puts the liked comment first.
  assert.deepEqual(await S.setLike(Number(r1.id), Number(readerA!.id), true), { likes: 1 })
  assert.deepEqual(await S.setLike(Number(r1.id), Number(readerA!.id), true), { likes: 1 })
  assert.deepEqual(await S.setLike(Number(r1.id), Number(readerB!.id), true), { error: 'own' })
  assert.deepEqual(await S.setLike(Number(r1.id), Number(readerA!.id), false), { likes: 0 })
  const mineA = await S.mine({ kind: 'headline', id: hid }, Number(readerA!.id))
  assert.ok(mineA.comments.some((c) => c.id === Number(root.id)))

  // The moderation queue lists both kinds, each with its page.
  const queue = await S.moderationQueue({ status: 'pending', limit: 200 })
  const kinds = new Set(queue.comments.filter((c: any) => c.story_id === storyId || c.headline_id === hid).map((c: any) => `${c.page_kind}:${c.page_path}`))
  assert.ok(kinds.has(`story:/story/${storyId}`) && kinds.has(`headline:/news/${hid}`), [...kinds].join(', '))
  const onlyHeadlines = await S.moderationQueue({ status: 'pending', kind: 'headline', limit: 200 })
  assert.ok(onlyHeadlines.comments.every((c: any) => c.page_kind === 'headline'))
  const approved = await S.moderate([Number(sroot.id)], 'approve', null, Number(staff!.id))
  assert.equal(approved.changed, 1)
  assert.deepEqual(approved.stories, [storyId])

  // Active discussions: both kinds, with their pages.
  const active = await S.discussions('active', 30)
  assert.ok(active.some((d) => d.kind === 'headline' && d.path === `/news/${hid}` && d.comments === 3 && d.outlet === 'Example Times'))
  assert.ok(active.some((d) => d.kind === 'story' && d.path === `/story/${storyId}` && d.comments === 2))

  // No prune any more: discussed or not, old headlines keep their pages.
  await q("UPDATE headline_items SET last_seen = now() - interval '30 days' WHERE id = $1", [hid])
  assert.equal((E as Record<string, unknown>).pruneItems, undefined)
  assert.ok((await E.findItem(stale))?.title === 'An undiscussed old headline')
  const kept = await E.findItem(hid)
  assert.ok(kept && kept.title.startsWith('Rains return') && !kept.archived)
  // Even with the headline's own row gone, the discussion's copy keeps its page working.
  await q('DELETE FROM headline_items WHERE id = $1', [hid])
  const copy = await E.findItem(hid)
  assert.ok(copy && copy.archived && copy.url === 'https://example.com/a' && copy.source.name === 'Example Times')
  assert.equal((await S.thread({ kind: 'headline', id: hid }, 'oldest')).total, 3)

  // Exactly-one-target holds for every row written.
  const bad = await one<{ n: string }>('SELECT count(*) AS n FROM comments WHERE num_nonnulls(story_id, headline_id) <> 1')
  assert.equal(Number(bad?.n), 0)

  /* ---------- Abuse: reports, sign-in codes, staff sign-in ---------- */
  const { config } = await import('../config')
  const { createHash } = await import('node:crypto')
  const statusOf = async (cid: string) => (await one<{ status: string }>('SELECT status FROM comments WHERE id = $1', [cid]))!.status

  // Visitors who are not signed in count once together: one person varying their browser
  // cannot take a comment down alone. Signed-in readers each count.
  assert.equal(config.commentsReportsToHide, 3)
  const target1 = await add(St, readerA!.id, 'A comment someone wants gone')
  for (let i = 0; i < 6; i++) await S.report(Number(target1.id), `v:anon-${run}-${i}`, 'spam')
  assert.equal(await statusOf(target1.id), 'published', 'anonymous reports alone must not hide a comment')
  await S.report(Number(target1.id), `r:${readerB!.id}`, 'abuse')
  assert.equal(await statusOf(target1.id), 'published')
  await S.report(Number(target1.id), 'r:999999999', 'abuse')
  assert.equal(await statusOf(target1.id), 'pending', 'two readers and the visitors together reach the threshold')
  const target2 = await add(St, readerA!.id, 'Another comment, reported by readers only')
  for (const r of [readerB!.id, '999999998', '999999997']) await S.report(Number(target2.id), `r:${r}`, 'spam')
  assert.equal(await statusOf(target2.id), 'pending', 'three signed-in readers still hide it')

  // Sign-in codes: tries are counted before comparing, so a burst cannot get past five; the
  // right code after that does nothing; and the address has a daily cap across codes.
  const R = await import('../readers/service')
  const sha = (s: string) => createHash('sha256').update(s).digest('hex')
  const codeFor = async (address: string, code: string, attempts = 0, age = '0 minutes') => {
    const token = `tok-${run}-${Math.random().toString(36).slice(2)}`
    await q("INSERT INTO reader_tokens (token_hash, email, next_path, terms_version, expires_at, code_hash, code_attempts, created_at) VALUES ($1, $2, '/', 'v', now() + interval '15 minutes', $3, $4, now() - $5::interval)", [sha(token), address, sha(`${address}:${code}`), attempts, age])
    return token
  }
  const victim = `code-${run}@example.com`
  await codeFor(victim, '424242')
  const burst = await Promise.all(Array.from({ length: 25 }, (_, i) => R.verifySignInCode(victim, String(100000 + i))))
  assert.ok(burst.every((x) => x === null))
  assert.equal(Number((await one<{ n: number }>('SELECT max(code_attempts) AS n FROM reader_tokens WHERE email = $1', [victim]))!.n), 5, 'a burst of guesses stops at five')
  assert.equal(await R.verifySignInCode(victim, '424242'), null, 'the right code after five wrong ones does nothing')
  // A new code works, and signing in ends every other link still waiting for the address.
  const waiting = await codeFor(victim, '111111', 0, '1 minute')
  await codeFor(victim, '515151')
  const ok = await R.verifySignInCode(victim, '515151')
  assert.ok(ok && ok.readerId > 0)
  assert.equal(await R.verifySignIn(waiting), null, 'an older link stops working once the reader has signed in')
  // The daily cap: enough wrong tries across earlier codes, and even a right code is refused.
  const capped = `cap-${run}@example.com`
  await codeFor(capped, '000001', 5, '3 hours')
  await codeFor(capped, '000002', 5, '2 hours')
  await codeFor(capped, '000003', 5, '1 hour')
  await codeFor(capped, '777777')
  assert.equal(R.CODE_TRIES_PER_DAY, 15)
  assert.equal(await R.verifySignInCode(capped, '777777'), null, 'fifteen wrong tries in a day stop codes for the address')
  const fresh = `fresh-${run}@example.com`
  await codeFor(fresh, '777777')
  assert.ok(await R.verifySignInCode(fresh, '777777'), 'the right code works first time')

  // A sign-in link: the browser that asked carries a mark of the token; looking at whose link it is uses nothing up.
  {
    const who = `link-${run}@example.com`
    const token = await R.requestSignIn(who, {})
    assert.ok(token && /^[a-f0-9]{64}$/.test(R.signInMark(token)) && R.signInMark(token) !== token)
    assert.equal(await R.requestSignIn(who, {}), null, 'no second link within two minutes')
    const whose = await R.peekSignIn(token!)
    assert.ok(whose && whose.email.includes('•••') && whose.email.endsWith('@example.com') && !whose.email.includes(`link-${run}`), 'the address is masked')
    assert.ok(await R.peekSignIn(token!), 'asking twice is fine')
    const signed = await R.verifySignIn(token!)
    assert.ok(signed)
    assert.equal(await R.peekSignIn(token!), null, 'a used link names nobody')
    assert.equal(await R.peekSignIn('x'.repeat(43)), null)
    // Deleting the account also drops the log of emails sent to the address; a newsletter sign-up is separate and stays.
    await q("INSERT INTO emails (kind, recipient, subject, status) VALUES ('reader.signin', $1, 'Sign in', 'sent'), ('reader.signin', $2, 'Sign in', 'sent')", [who, fresh])
    await q("INSERT INTO subscribers (email, token, status) VALUES ($1, $2, 'confirmed')", [who, `tok-${run}-`.padEnd(32, 'x')])
    assert.equal(await R.deleteAccount(signed!.readerId), true)
    assert.equal((await q('SELECT 1 FROM emails WHERE recipient = $1', [who])).length, 0)
    assert.equal((await q('SELECT 1 FROM emails WHERE recipient = $1', [fresh])).length, 1, "another reader's log is untouched")
    assert.equal((await q("SELECT 1 FROM subscribers WHERE email = $1 AND status = 'confirmed'", [who])).length, 1)
  }

  // Retention: a correction request goes a year after it was handled; one still open never does.
  {
    const P = await import('../prune')
    const add = (status: string, handledDaysAgo: number | null, createdDaysAgo: number) =>
      q<{ id: string }>(`INSERT INTO corrections (message, email, status, created_at, handled_at) VALUES ($1, 'reader@example.com', $2, now() - make_interval(days => $3), ${handledDaysAgo === null ? 'NULL' : `now() - make_interval(days => ${handledDaysAgo})`}) RETURNING id`, [`check ${run}`, status, createdDaysAgo]).then((r) => r[0].id)
    const oldDone = await add('corrected', 400, 500)
    const oldNoChange = await add('no_change', 366, 370)
    const recentDone = await add('corrected', 30, 500)
    const oldOpen = await add('open', null, 900)
    const oldChecking = await add('checking', 800, 900)
    const gone = await P.pruneOld()
    assert.ok(gone.corrections >= 2)
    const left = (await q<{ id: string }>('SELECT id FROM corrections WHERE id = ANY($1)', [[oldDone, oldNoChange, recentDone, oldOpen, oldChecking]])).map((r) => r.id).sort()
    assert.deepEqual(left, [recentDone, oldOpen, oldChecking].sort())
  }

  // Staff sign-in: a burst of wrong passwords cannot outrun the lock, and a switched-off account
  // is only named to someone who knows its password.
  const A = await import('../auth')
  const R2 = await import('../readers/session')
  const pw = 'correct horse battery staple'
  const staffEmail = `lock-${run}@example.com`
  await q("INSERT INTO users (email, name, role, password_hash) VALUES ($1, 'Lock Check', 'editor', $2)", [staffEmail, await A.hashPassword(pw)])
  const guesses = await Promise.all(Array.from({ length: 12 }, (_, i) => A.login(staffEmail, `wrong guess ${i}`)))
  assert.ok(guesses.every((g) => 'error' in g))
  const locked = await A.login(staffEmail, pw)
  const nobody = await A.login(`nobody-${run}@example.com`, pw)
  assert.ok('error' in locked && locked.status === 401, 'sign-in is paused after a burst of wrong passwords')
  assert.deepEqual(locked, nobody, 'a paused account answers exactly as an address with no account does')
  // The pause is per (account, network): the same guesses from one address do not lock staff out elsewhere.
  const there = '203.0.113.50'
  const home = '198.51.100.20'
  await q('DELETE FROM login_failures WHERE user_id = (SELECT id FROM users WHERE email = $1)', [staffEmail])
  await q('UPDATE users SET locked_until = NULL, failed_logins = 0 WHERE email = $1', [staffEmail])
  await Promise.all(Array.from({ length: 12 }, (_, i) => A.login(staffEmail, `outsider ${i}`, there)))
  assert.deepEqual(await A.login(staffEmail, pw, there), nobody, 'the guessing network is paused, and told nothing')
  assert.ok('user' in (await A.login(staffEmail, pw, home)), 'the member of staff still signs in from their own network')
  assert.equal(A.loginOrigin('2001:db8:1:2:aaaa::1'), A.loginOrigin('2001:db8:1:2::9'), 'one IPv6 /64 is one network')
  assert.equal(A.loginOrigin('2001:db8::1'), A.loginOrigin('2001:db8:0:0:ffff::2'), 'however the address is written')
  assert.notEqual(A.loginOrigin('2001:db8:1:2::1'), A.loginOrigin('2001:db8:1:3::1'))
  assert.equal(A.loginOrigin('::ffff:203.0.113.50'), A.loginOrigin(there))
  // The backstop: wrong passwords from many networks together pause the account itself.
  for (let i = 0; i < A.accountMaxFails(); i++) await A.login(staffEmail, 'spread guess', `192.0.2.${i + 1}`)
  assert.deepEqual(await A.login(staffEmail, pw, home), nobody, 'past the ceiling the account is paused for everyone')
  await q('DELETE FROM login_failures WHERE user_id = (SELECT id FROM users WHERE email = $1)', [staffEmail])
  await q('UPDATE users SET locked_until = NULL, failed_logins = 0, disabled = true WHERE email = $1', [staffEmail])
  const offWrong = await A.login(staffEmail, 'not the password')
  assert.ok('error' in offWrong && offWrong.status === 401, 'a wrong password on a switched-off account looks like any wrong password')
  await q('UPDATE users SET failed_logins = 0 WHERE email = $1', [staffEmail])
  const offRight = await A.login(staffEmail, pw)
  assert.ok('error' in offRight && offRight.status === 403)
  await q('UPDATE users SET disabled = false WHERE email = $1', [staffEmail])
  assert.ok('user' in (await A.login(staffEmail, pw)))

  // The emailed code after the password: tied to the browser's token, five tries, once, and a daily cap.
  {
    const C = await import('../staffCode')
    const uid = (await q<{ id: string }>('SELECT id FROM users WHERE email = $1', [staffEmail]))[0].id
    const give = async (code: string, minutes = 10) => {
      const token = R2.newSecret()
      await q('INSERT INTO staff_codes (token_hash, user_id, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))', [R2.sha256(token), uid, C.codeHash(token, code), minutes])
      return token
    }
    const t1 = await give('123456')
    const other = R2.newSecret()
    assert.ok('error' in (await C.verifyStaffCode(other, '123456')), 'the right code from another browser is refused')
    assert.ok('error' in (await C.verifyStaffCode(null, '123456')))
    const wrong = await C.verifyStaffCode(t1, '654321')
    assert.ok('error' in wrong && wrong.status === 400)
    assert.deepEqual(await C.verifyStaffCode(t1, '123456'), { userId: Number(uid) })
    const again = await C.verifyStaffCode(t1, '123456')
    assert.ok('error' in again && again.status === 410, 'a code works once')
    assert.ok('error' in (await C.verifyStaffCode(await give('123456', -1), '123456')), 'an expired code is refused')
    // A burst of guesses cannot outrun the five tries.
    const t2 = await give('222222')
    const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => C.verifyStaffCode(t2, String(100000 + i))))
    assert.ok(burst.every((b) => 'error' in b))
    assert.equal((await q<{ attempts: number }>('SELECT attempts FROM staff_codes WHERE token_hash = $1', [R2.sha256(t2)]))[0].attempts, C.CODE_TRIES)
    const spent = await C.verifyStaffCode(t2, '222222')
    assert.ok('error' in spent && spent.status === 410, 'after five wrong tries the right code no longer works')
    // Wrong tries across codes are capped per account per day.
    for (let n = 0; n < 2; n++) {
      const t = await give('333333')
      for (let i = 0; i < C.CODE_TRIES; i++) await C.verifyStaffCode(t, '000000')
    }
    const capped = await C.verifyStaffCode(await give('444444'), '444444')
    assert.ok('error' in capped && capped.status === 429, 'fifteen wrong codes in a day stop the step for the account')
    const stored = await q<{ code_hash: string }>('SELECT code_hash FROM staff_codes WHERE user_id = $1', [uid])
    assert.ok(stored.every((s) => /^[a-f0-9]{64}$/.test(s.code_hash)), 'codes are stored hashed')
    // The switch: off wins; on without email is only honoured outside production.
    process.env.STAFF_SIGNIN_CODE = 'off'
    assert.equal(C.staffCodeOn(), false)
    process.env.STAFF_SIGNIN_CODE = ''
    assert.equal(C.staffCodeOn(), false, 'unset, with no email connected, the step is off')
    process.env.STAFF_SIGNIN_CODE = 'on'
    assert.equal(C.staffCodeOn(), true)
  }
  assert.ok('error' in (await A.login(`nobody-${run}@example.com`, pw)))

  await pool.end()
  dbChecked = 'database: one-target constraint, headline thread and copy, deep tree with a deleted middle, permalinks, likes, moderation queue with both kinds, active discussions, old headlines kept (no prune), report weighting, sign-in code limits, staff lockout'
}

console.log(`Comments check passed (${dbChecked}).`)
process.exit(0)
