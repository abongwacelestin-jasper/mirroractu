/**
 * Checks for the security monitor.
 *
 *   npx tsx src/security/check.ts
 *       No database: cutting addresses to networks, private ranges, what may be blocked, block
 *       matching and what a block refuses, scanner paths, what a finished request counts as,
 *       counting with its hourly cap, the status line's thresholds, budget steps, alert
 *       throttling, device names, and the alert email (escaped, no full address).
 *
 *   CHECK_DATABASE_URL=postgres://… npx tsx src/security/check.ts
 *       Also against a THROWAWAY database (every migration is applied, rows are written): events
 *       recorded and added up, the screen's queries, blocks loaded and expiring, alerts stored
 *       once per window, a staff sign-in from a new device, a paused sign-in, and pruning. Never
 *       point it at a real database. No email is sent: the check runs without RESEND_API_KEY.
 */
import assert from 'node:assert/strict'

const dbUrl = process.env.CHECK_DATABASE_URL
if (dbUrl) process.env.DATABASE_URL = dbUrl
process.env.REDIS_URL = ''
process.env.RESEND_API_KEY = ''
process.env.ANALYTICS_SALT = process.env.ANALYTICS_SALT || 'check-salt-check-salt-check-salt'

const N = await import('./net')
const L = await import('./logic')
const B = await import('./blocks')
const T = await import('../mail/templates')

/* ---------- Addresses and networks ---------- */

assert.equal(N.networkOf('203.0.113.77'), '203.0.113.0/24')
assert.equal(N.networkOf('::ffff:203.0.113.77'), '203.0.113.0/24', 'IPv4 written as IPv6 is IPv4')
assert.equal(N.networkOf('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64')
assert.equal(N.networkOf('2001:0db8:0001:0002::1'), '2001:db8:1:2::/64', 'leading zeros do not make a second network')
assert.equal(N.networkOf('2001:db8::1'), '2001:db8:0:0::/64')
assert.equal(N.networkOf('fe80::1%eth0'), 'fe80:0:0:0::/64')
for (const junk of ['', 'not-an-ip', '999.1.1.1', '1.2.3', '1:2:3', ':::', '2001:db8:::1', 'gggg::1']) assert.equal(N.networkOf(junk), '', junk)
assert.equal(N.canonicalIp('2001:0DB8::0001'), '2001:db8:0:0:0:0:0:1')

for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '100.127.9.9', '169.254.1.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd12:3456::1', 'fe80::1', 'ff02::1', '::ffff:10.0.0.1', 'junk']) assert.equal(N.isPrivate(ip), true, ip)
for (const ip of ['203.0.113.7', '8.8.8.8', '172.32.0.1', '100.63.0.1', '100.128.0.1', '2001:db8::1', '2a01:4f8::1']) assert.equal(N.isPrivate(ip), false, ip)

const target = (s: string) => {
  const r = N.parseBlockTarget(s)
  assert.ok(r.ok, s)
  return r.target
}
const refusedTarget = (s: string) => assert.equal(N.parseBlockTarget(s).ok, false, s)
assert.deepEqual(target(' 203.0.113.7 '), { network: '203.0.113.7', kind: 'address' })
assert.deepEqual(target('203.0.113.7/32'), { network: '203.0.113.7', kind: 'address' })
assert.deepEqual(target('203.0.113.99/24'), { network: '203.0.113.0/24', kind: 'range' }, 'a /24 is written from its first address')
assert.deepEqual(target('2001:DB8:1:2::9'), { network: '2001:db8:1:2::/64', kind: 'range' }, 'an IPv6 address means its /64')
assert.deepEqual(target('2001:db8:1:2::/64'), { network: '2001:db8:1:2::/64', kind: 'range' })
// Never anything wider than a /24 or a /64, and never one of our own servers.
for (const s of ['203.0.0.0/16', '0.0.0.0/0', '203.0.113.0/23', '2001:db8::/32', '2001:db8::/48', '::/0', '10.0.0.5', '127.0.0.1', '192.168.1.0/24', '::1', 'fd00::1', '100.64.1.1', '', 'everyone', '203.0.113.7/abc', '203.0.113.7/24/24', '1.2.3.4; DROP TABLE']) refusedTarget(s)

assert.ok(N.covers('203.0.113.7', '203.0.113.7'))
assert.ok(!N.covers('203.0.113.7', '203.0.113.8'), 'one address blocked is not its neighbours')
assert.ok(N.covers('203.0.113.0/24', '203.0.113.200'))
assert.ok(N.covers('203.0.113.0/24', '::ffff:203.0.113.200'))
assert.ok(!N.covers('203.0.113.0/24', '203.0.114.1'))
assert.ok(N.covers('2001:db8:1:2::/64', '2001:db8:1:2:ffff::1'))
assert.ok(!N.covers('2001:db8:1:2::/64', '2001:db8:1:3::1'))

/* ---------- Blocks: matching, expiry, what is refused ---------- */

const now = Date.UTC(2026, 11, 27, 10, 30)
const blocks = new Map<string, import('./blocks').Block>([
  ['203.0.113.7', { id: 1, network: '203.0.113.7', scope: 'writes', expires: now + 3600_000 }],
  ['198.51.100.0/24', { id: 2, network: '198.51.100.0/24', scope: 'all', expires: null }],
  ['2001:db8:1:2::/64', { id: 3, network: '2001:db8:1:2::/64', scope: 'writes', expires: now - 1 }],
])
assert.equal(B.blockFor('203.0.113.7', now, blocks)?.id, 1)
assert.equal(B.blockFor('203.0.113.8', now, blocks), null)
assert.equal(B.blockFor('198.51.100.250', now, blocks)?.id, 2)
assert.equal(B.blockFor('203.0.113.7', now + 3600_001, blocks), null, 'a block ends on time by itself')
assert.equal(B.blockFor('2001:db8:1:2::5', now, blocks), null, 'an expired block refuses nothing')
assert.equal(B.blockFor('not an address', now, blocks), null)
{
  // One address's block has run out, its network's has not: the network's still holds.
  const both = new Map<string, import('./blocks').Block>([['203.0.113.7', { id: 4, network: '203.0.113.7', scope: 'all', expires: now - 1 }], ['203.0.113.0/24', { id: 5, network: '203.0.113.0/24', scope: 'writes', expires: null }]])
  assert.equal(B.blockFor('203.0.113.7', now, both)?.id, 5)
}
assert.equal(B.blockFor('203.0.113.7', now, new Map()), null)
const writes = blocks.get('203.0.113.7')!
const all = blocks.get('198.51.100.0/24')!
assert.equal(B.decide(writes, 'POST', 0), true)
assert.equal(B.decide(writes, 'DELETE', 0), true)
assert.equal(B.decide(writes, 'GET', 1), false, 'reading still works under a "changes" block')
assert.equal(B.decide(writes, 'GET', B.READS_PER_MINUTE), false)
assert.equal(B.decide(writes, 'GET', B.READS_PER_MINUTE + 1), true, 'but not hammering')
assert.equal(B.decide(all, 'GET', 1), true)
assert.equal(B.decide(all, 'HEAD', 1), true)

/* ---------- Scanner paths ---------- */

for (const [path, family] of [
  ['/api/.env', 'Secrets and hidden files'],
  ['/api/v1/.git/config', 'Secrets and hidden files'],
  ['/api/config.json', 'Secrets and hidden files'],
  ['/wp-login.php', 'WordPress'],
  ['/api/wp-admin/setup-config.php', 'WordPress'],
  ['/api/xmlrpc.php', 'WordPress'],
  ['/api/index.php', 'PHP and database tools'],
  ['/api/phpmyadmin/', 'PHP and database tools'],
  ['/api/v1/../../etc/passwd', 'Secrets and hidden files'],
  ['/api/%2e%2e/%2e%2e/windows/win.ini', 'Path tricks and shells'],
  ['/api/cgi-bin/luci', 'Path tricks and shells'],
  ['/api/backup.sql', 'Backups and dumps'],
  ['/api/site.zip', 'Backups and dumps'],
  ['/api/actuator/health', 'Server consoles'],
  ['/api/swagger-ui/index.html', 'API discovery'],
  ['/api/graphql', 'API discovery'],
] as const)
  assert.equal(L.probeCategory(path), family, path)
// Our own addresses, and ordinary mistakes, are not scanners.
for (const path of ['/api/v1/stories', '/api/v1/stories/some-story-about-php-developers', '/api/v1/trends', '/api/v1/account/me', '/api/v2/stories', '/api/v1/storys', '/api/v1/search?q=wp-admin', '/api/v1/headlines/backup-plan-for-kenya', '/', '/api/v1/sport']) assert.equal(L.probeCategory(path), null, path)

/* ---------- What a finished request counts as ---------- */

const seen = (o: Partial<import('./logic').Seen>) => L.classify({ method: 'GET', path: '/api/v1/stories', route: '/api/v1/stories', status: 200, originOk: true, gatewayOk: true, sessionStarted: false, ...o })
assert.equal(seen({}), null, 'a good answer counts as nothing')
assert.deepEqual(seen({ status: 429, path: '/api/v1/search', route: '/api/v1/search' }), ['ratelimit', '/api/v1/search'])
assert.deepEqual(seen({ status: 429, path: '/api/v1/stories/abc/comments', route: '/api/v1/stories/:key/comments', method: 'POST' }), ['ratelimit', '/api/v1/stories/:key/comments'], 'the pattern, never the address a caller chose')
assert.deepEqual(seen({ status: 429, path: '/api/whatever', route: '' }), ['ratelimit', 'No such address'])
assert.deepEqual(seen({ status: 413, method: 'PUT', path: '/api/v1/account/state/saved', route: '/api/v1/account/state/:kind' }), ['body.too_large', '/api/v1/account/state/:kind'])
assert.deepEqual(seen({ status: 403, method: 'POST', path: '/api/v1/contact', route: '/api/v1/contact', originOk: false }), ['origin.refused', '/api/v1/contact'])
assert.equal(seen({ status: 403, method: 'POST', path: '/api/v1/contact', route: '/api/v1/contact', originOk: true }), null, 'a 403 for another reason (comments closed, a banned reader) is not an attack')
assert.equal(seen({ status: 403, method: 'GET', originOk: false }), null)
assert.deepEqual(seen({ status: 404, path: '/api/v1/admin/users', route: '/api/v1/admin/users', gatewayOk: false }), ['gateway.refused', '/api/v1/admin/…'])
assert.deepEqual(seen({ status: 404, path: '/api/v1/auth/login', route: '/api/v1/auth/login', method: 'POST', gatewayOk: false }), ['gateway.refused', '/api/v1/auth/…'])
assert.equal(seen({ status: 404, path: '/api/v1/admin/stories/nope', route: '/api/v1/admin/stories/:id', gatewayOk: true }), null, 'staff asking for a story that is gone')
assert.deepEqual(seen({ status: 404, path: '/api/.env', route: '' }), ['probe', 'Secrets and hidden files'])
assert.equal(seen({ status: 404, path: '/api/v1/storys', route: '' }), null, 'a mistyped address is not a scanner')
assert.equal(seen({ status: 404, path: '/api/v1/stories/x.php', route: '/api/v1/stories/:id' }), null, 'a real route that found nothing is not a probe')
// Staff sign-in.
const login = { method: 'POST', path: '/api/v1/auth/login', route: '/api/v1/auth/login' }
assert.deepEqual(seen({ ...login, status: 401 }), ['staff.login.failed', '/api/v1/auth/login'])
assert.deepEqual(seen({ ...login, status: 403 }), ['staff.login.failed', '/api/v1/auth/login'], 'a switched-off account')
assert.deepEqual(seen({ ...login, status: 403, originOk: false }), ['origin.refused', '/api/v1/auth/login'])
assert.deepEqual(seen({ ...login, status: 429 }), ['ratelimit', '/api/v1/auth/login'])
assert.equal(seen({ ...login, status: 200, sessionStarted: true }), null, 'a sign-in is recognised by its session cookie (hooks.ts), not here')
assert.deepEqual(seen({ ...login, status: 200, sessionStarted: false }), ['staff.code.sent', '/api/v1/auth/login'], 'the right password with the code step on: a code went out, nobody is signed in yet')
assert.equal(seen({ ...login, status: 400 }), null)
assert.equal(seen({ ...login, status: 503 }), null)
const code = { method: 'POST', path: '/api/v1/auth/login/code', route: '/api/v1/auth/login/code' }
assert.deepEqual(seen({ ...code, status: 400 }), ['staff.code.failed', '/api/v1/auth/login/code'])
assert.deepEqual(seen({ ...code, status: 200, sessionStarted: true }), ['staff.code.ok', '/api/v1/auth/login/code'])
assert.equal(seen({ ...code, status: 410 }), null, 'a step that ran out is not a wrong code')
assert.deepEqual(seen({ ...code, status: 429 }), ['ratelimit', '/api/v1/auth/login/code'])
assert.deepEqual(seen({ ...code, status: 403, originOk: false }), ['origin.refused', '/api/v1/auth/login/code'])
assert.deepEqual(seen({ method: 'POST', path: '/api/v1/auth/login/resend', route: '/api/v1/auth/login/resend', status: 200 }), ['staff.code.sent', '/api/v1/auth/login/resend'])
// Reader sign-in.
assert.deepEqual(seen({ method: 'POST', path: '/api/v1/account/signin', route: '/api/v1/account/signin', status: 200 }), ['reader.signin.request', '/api/v1/account/signin'])
assert.deepEqual(seen({ method: 'POST', path: '/api/v1/account/verify-code', route: '/api/v1/account/verify-code', status: 400 }), ['reader.code.wrong', '/api/v1/account/verify-code'])
assert.deepEqual(seen({ method: 'POST', path: '/api/v1/account/verify', route: '/api/v1/account/verify', status: 404 }), ['reader.link.wrong', '/api/v1/account/verify'])
assert.equal(seen({ method: 'POST', path: '/api/v1/account/verify', route: '/api/v1/account/verify', status: 200 }), null)
// Every route name a refusal can be filed under is a pattern or a fixed name.
for (const k of L.REFUSED) assert.ok((L.KINDS as readonly string[]).includes(k))

/* ---------- Counting ---------- */

assert.equal(L.hourOf(Date.UTC(2026, 11, 27, 10, 59, 59)), '2026-12-27T10:00:00.000Z')
{
  const t = new L.Tally(5)
  const at = Date.UTC(2026, 11, 27, 10, 15)
  for (let i = 0; i < 1000; i++) t.add('ratelimit', '/api/v1/search', '203.0.113.0/24', 'RW', at + i)
  assert.equal(t.size, 1, 'a thousand refusals from one network are one row')
  t.add('ratelimit', '/api/v1/search', '198.51.100.0/24', null, at)
  t.add('probe', 'WordPress', '203.0.113.0/24', 'RW', at)
  const rows = t.take()
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.find((r) => r.network === '203.0.113.0/24' && r.kind === 'ratelimit'), { hour: '2026-12-27T10:00:00.000Z', kind: 'ratelimit', route: '/api/v1/search', network: '203.0.113.0/24', country: 'RW', count: 1000, first: at, last: at + 999 })
  assert.equal(t.size, 0)
  // The cap: 5 distinct rows an hour; an attack from 500 networks then lands in one 'other' row per kind and route.
  for (let i = 0; i < 500; i++) t.add('ratelimit', '/api/v1/search', `45.${i % 250}.${i}.0/24`, 'XX', at + i)
  const flood = t.take()
  assert.equal(flood.length, 3, '2 new networks fit beside the 3 already seen this hour, the rest are "other"')
  const other = flood.find((r) => r.network === 'other')!
  assert.equal(other.count, 498)
  assert.equal(other.country, null, '"other" is many networks: it has no country')
  assert.equal(flood.reduce((n, r) => n + r.count, 0), 500, 'nothing is lost, only merged')
  assert.equal(t.folded, 498)
  // A known network keeps its own row after the cap.
  t.add('ratelimit', '/api/v1/search', '203.0.113.0/24', 'RW', at)
  assert.equal(t.take()[0].network, '203.0.113.0/24')
  // The next hour starts afresh.
  t.add('ratelimit', '/api/v1/search', '9.9.9.0/24', null, at + 3600_000)
  assert.equal(t.take()[0].network, '9.9.9.0/24')
  // A route is cut to a fixed length.
  t.add('ratelimit', 'x'.repeat(500), '', null, at)
  assert.equal(t.take()[0].route.length, 120)
}

/* ---------- The status line ---------- */

assert.equal(L.median([]), 0)
assert.equal(L.median([5, 1, 3]), 3)
assert.equal(L.median([4, 1, 3, 2]), 2.5)
assert.equal(L.slidingHour(40, 60, 0), 100, 'on the hour, the hour before counts in full')
assert.equal(L.slidingHour(40, 60, 30), 70)
assert.equal(L.slidingHour(40, 60, 59), 41)

assert.equal(L.isSpike(99, 0), false, 'under the floor is never a spike, however quiet the site')
assert.equal(L.isSpike(100, 0), true)
assert.equal(L.isSpike(100, 20), true, '100 is over the floor and five times an ordinary 20')
assert.equal(L.isSpike(250, 100), false, 'a busy site: 250 is not three times its ordinary 100')
assert.equal(L.isSpike(300, 100), true)

const quiet: import('./logic').Metrics = { refusedLastHour: 0, refusedOrdinaryHour: 0, probesLastHour: 0, probesOrdinaryHour: 0, staffFailsLastHour: 0, staffPausesLastHour: 0, staffPauses24h: 0, newSignIns24h: 0, budgetsSpent: [] }
assert.deepEqual(L.assess(quiet), { level: 'quiet', reasons: [] })
assert.equal(L.assess({ ...quiet, refusedLastHour: 60, refusedOrdinaryHour: 4, staffFailsLastHour: 2 }).level, 'quiet', 'a few refusals and a mistyped password are an ordinary day')
assert.equal(L.assess({ ...quiet, refusedLastHour: 150, refusedOrdinaryHour: 10 }).level, 'elevated')
assert.equal(L.assess({ ...quiet, refusedLastHour: 999, refusedOrdinaryHour: 10 }).level, 'elevated')
assert.equal(L.assess({ ...quiet, refusedLastHour: 1000, refusedOrdinaryHour: 10 }).level, 'attack')
assert.equal(L.assess({ ...quiet, refusedLastHour: 1500, refusedOrdinaryHour: 400 }).level, 'elevated', 'a site that always refuses many: 1,500 is a spike, not ten times its 400')
assert.equal(L.assess({ ...quiet, staffPauses24h: 1 }).level, 'elevated')
assert.equal(L.assess({ ...quiet, staffPausesLastHour: 3, staffPauses24h: 3, staffFailsLastHour: 15 }).level, 'attack')
assert.equal(L.assess({ ...quiet, staffFailsLastHour: 30 }).level, 'attack')
assert.equal(L.assess({ ...quiet, probesLastHour: 49 }).level, 'quiet')
assert.equal(L.assess({ ...quiet, probesLastHour: 50 }).level, 'elevated')
assert.equal(L.assess({ ...quiet, probesLastHour: 500, probesOrdinaryHour: 200 }).level, 'attack')
assert.equal(L.assess({ ...quiet, newSignIns24h: 1 }).level, 'elevated')
assert.equal(L.assess({ ...quiet, budgetsSpent: ['GNews'] }).level, 'elevated')
{
  const a = L.assess({ ...quiet, refusedLastHour: 2400, refusedOrdinaryHour: 12, newSignIns24h: 1 })
  assert.equal(a.level, 'attack')
  assert.equal(a.reasons[0], '2,400 requests refused in the last hour (an ordinary hour has 12)')
  assert.equal(a.reasons.length, 2, 'the lesser reasons are still listed')
}

/* ---------- Budgets ---------- */

assert.deepEqual(L.budgetSteps(0, 1000), [])
assert.deepEqual(L.budgetSteps(799, 1000), [])
assert.deepEqual(L.budgetSteps(800, 1000), [80])
assert.deepEqual(L.budgetSteps(999, 1000), [80])
assert.deepEqual(L.budgetSteps(1000, 1000), [80, 100])
assert.deepEqual(L.budgetSteps(1300, 1000), [80, 100])
assert.deepEqual(L.budgetSteps(5, 0), [], 'no budget, no alert')

/* ---------- Throttling ---------- */

const t0 = Date.UTC(2026, 11, 27, 10, 0)
assert.deepEqual(L.maySend(t0, null, 0), { ok: true })
assert.deepEqual(L.maySend(t0, t0 - 59 * 60000, 0), { ok: false, why: 'recent' }, 'one alert of a kind an hour')
assert.deepEqual(L.maySend(t0, t0 - 60 * 60000, 0), { ok: true })
assert.deepEqual(L.maySend(t0, null, 24), { ok: false, why: 'daily' }, 'never more than 24 alert emails in 24 hours')
assert.deepEqual(L.maySend(t0, t0 - 23 * 3600000, 0, 24 * 60), { ok: false, why: 'recent' }, 'a budget step alerts once a day')
assert.equal(L.slotOf(t0, 60), L.slotOf(t0 + 59 * 60000, 60))
assert.notEqual(L.slotOf(t0, 60), L.slotOf(t0 + 60 * 60000, 60))

/* ---------- Devices ---------- */

assert.equal(L.deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), 'Chrome on macOS')
assert.equal(L.deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36'), 'Chrome on macOS', 'a browser update is not a new device')
assert.equal(L.deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0'), 'Firefox on Windows')
assert.equal(L.deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari on iOS')
assert.equal(L.deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'), 'Chrome on Android')
assert.equal(L.deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'Edge on Windows')
assert.equal(L.deviceLabel('curl/8.7.1'), 'A script on another system')
assert.equal(L.deviceLabel(undefined), 'Unknown device')

/* ---------- The alert email ---------- */
{
  const mail = T.securityAlert({ site: 'https://mirroractu.net' }, 'https://desk.example', { kicker: 'Security alert', title: '<b>1,200</b> requests refused', summary: 'Sum & <script>', facts: [['Mostly from', '203.0.113.0/24 RW (900)']], advice: ['Block it.'], at: new Date(t0) })
  assert.equal(mail.subject, 'MirrorActu security: <b>1,200</b> requests refused')
  assert.ok(mail.html.includes('&lt;b&gt;1,200&lt;/b&gt; requests refused') && !mail.html.includes('<script>'), 'everything is escaped')
  assert.ok(mail.html.includes('https://desk.example/security') && mail.text.includes('Security page: https://desk.example/security'))
  assert.ok(mail.text.includes('Mostly from: 203.0.113.0/24 RW (900)') && mail.text.includes('When: 27 December 2026'))
}

console.log('security: checks without a database passed')

/* ---------- With a throwaway database ---------- */

if (dbUrl) {
  const { migrate, pool, q, one } = await import('../db')
  const E = await import('./events')
  const Q = await import('./queries')
  const A = await import('./alerts')
  const S = await import('./staff')
  const Bud = await import('./budgets')
  const { hashPassword, login, loginOrigin } = await import('../auth')
  const { config } = await import('../config')
  await migrate()
  const run = Date.now().toString(36)
  await q('TRUNCATE security_events, security_alerts, security_blocks, staff_signin_seen')

  // Recording: counted in memory, written in one statement, added to the same row next time.
  for (let i = 0; i < 250; i++) E.recordSecurityEvent('ratelimit', { route: '/api/v1/search', ip: `203.0.113.${i % 256}`, country: 'RW' })
  for (let i = 0; i < 40; i++) E.recordSecurityEvent('probe', { route: 'WordPress', ip: '198.51.100.9', country: 'NL' })
  E.recordSecurityEvent('reader.signin.request', { route: '/api/v1/account/signin', ip: '2001:db8:1:2::5', count: 12 })
  E.recordSecurityEvent('reader.code.wrong', { route: '/api/v1/account/verify-code', ip: '2001:db8:1:2::5' })
  E.recordSecurityEvent('ratelimit', { route: '/x', ip: 'junk', country: 'not a country' })
  await E.flushSecurityEvents()
  let rows = await q('SELECT kind, route, network, country, count FROM security_events ORDER BY count DESC')
  assert.equal(rows.length, 5, 'five rows for 304 events')
  assert.deepEqual(rows[0], { kind: 'ratelimit', route: '/api/v1/search', network: '203.0.113.0/24', country: 'RW', count: 250 })
  assert.ok(rows.every((r) => !/^\d+\.\d+\.\d+\.[1-9]\d*$/.test(r.network)), 'no full address is stored')
  assert.deepEqual(rows.find((r) => r.route === '/x'), { kind: 'ratelimit', route: '/x', network: '', country: null, count: 1 })
  E.recordSecurityEvent('ratelimit', { route: '/api/v1/search', ip: '203.0.113.1', country: 'RW', count: 50 })
  await E.flushSecurityEvents()
  rows = await q("SELECT count FROM security_events WHERE network = '203.0.113.0/24'")
  assert.deepEqual(rows, [{ count: 300 }], 'the second write adds to the first row')
  await E.flushSecurityEvents() // nothing pending: no error

  // An ordinary week, so that the last hour can be compared with it: 6 refusals in most hours.
  await q(`INSERT INTO security_events (hour, kind, route, network, count) SELECT h, 'ratelimit', '/api/v1/search', '192.0.2.0/24', 6 FROM generate_series(date_trunc('hour', now()) - interval '160 hours', date_trunc('hour', now()) - interval '3 hours', interval '1 hour') h`)

  // The screen's figures.
  const o = await Q.securityOverview()
  assert.equal(o.hours.length, 24)
  assert.equal(o.days.length >= 7 && o.days.length <= 8, true)
  assert.equal(o.hours.at(-1)!.value, 341, 'this hour: 301 rate limits and 40 probes')
  assert.equal(o.lastHour.ordinary, 6)
  assert.equal(o.status.level, 'elevated', '341 in an hour against an ordinary 6')
  assert.ok(o.status.reasons[0].startsWith('341 requests refused in the last hour'))
  assert.equal(o.byKind['24h'].ratelimit, 301 + 6 * 21)
  assert.equal(o.byKind['24h'].probe, 40)
  assert.deepEqual(o.routes['24h'][0], { route: '/api/v1/search', kind: 'ratelimit', count: 300 + 6 * 21 })
  assert.equal(o.networks['24h'][0].network, '203.0.113.0/24')
  assert.equal(o.networks['24h'][0].country, 'RW')
  assert.deepEqual(o.networks['24h'][0].kinds, { ratelimit: 300 })
  assert.equal(o.networks['24h'][0].blocked, false)
  assert.ok(!o.networks['24h'].some((n: any) => n.network === ''), 'events with no address are counted but not listed as a network')
  assert.deepEqual(o.probes['24h'], [{ family: 'WordPress', count: 40 }])
  assert.deepEqual(o.readers['24h'], { requests: 12, wrongCodes: 1, wrongLinks: 0 })
  assert.equal(o.readers.bursts.length, 1, 'twelve sign-in emails asked for by one network in an hour is a burst')
  assert.equal(o.readers.bursts[0].network, '2001:db8:1:2::/64')
  assert.deepEqual(o.staff['24h'], { failed: 0, paused: 0, signedIn: 0, newDevice: 0, newCountry: 0, codeSent: 0, codeOk: 0, codeFailed: 0 })
  assert.deepEqual(o.blocks, { live: [], ended: [] })
  assert.deepEqual(o.alerts, [])

  // Blocks: loaded into memory, matched without the database, gone when they expire or are removed.
  await q("INSERT INTO security_blocks (network, scope, note, expires_at) VALUES ('203.0.113.0/24', 'writes', 'check', now() + interval '1 hour'), ('198.51.100.9', 'all', '', NULL), ('192.0.2.0/24', 'all', 'ran out', now() - interval '1 minute')")
  await B.loadBlocks()
  assert.equal(B.blockFor('203.0.113.200')?.scope, 'writes')
  assert.equal(B.blockFor('198.51.100.9')?.scope, 'all')
  assert.equal(B.blockFor('198.51.100.10'), null)
  assert.equal(B.blockFor('192.0.2.1'), null, 'a block that ran out is not loaded')
  assert.equal(B.refusedBy('203.0.113.200', 'POST')?.network, '203.0.113.0/24')
  for (let i = 0; i < B.READS_PER_MINUTE; i++) assert.equal(B.refusedBy('203.0.113.200', 'GET'), null, `read ${i + 1}`)
  assert.equal(B.refusedBy('203.0.113.201', 'GET')?.network, '203.0.113.0/24', 'the whole network shares one reading allowance')
  assert.equal(B.refusedBy('198.51.100.9', 'GET')?.scope, 'all')
  assert.equal(B.refusedBy('8.8.8.8', 'POST'), null)
  const after = await Q.securityOverview()
  assert.equal(after.blocks.live.length, 2)
  assert.equal(after.blocks.ended.length, 1)
  assert.equal(after.blocks.ended[0].removed, false, 'it ran out; nobody removed it')
  assert.equal(after.networks['24h'].find((n: any) => n.network === '203.0.113.0/24')!.blocked, true)
  assert.equal(after.probes.networks[0].blocked, true, 'a blocked single address marks its network as blocked')
  await q("UPDATE security_blocks SET removed_at = now() WHERE network = '203.0.113.0/24'")
  await B.loadBlocks()
  assert.equal(B.blockFor('203.0.113.200'), null)

  // Alerts: stored once per window; with no email connected nothing is sent and nothing is marked sent.
  const alert = { kind: 'spike', title: 'Check alert', summary: 'From the check.', facts: [['Refused', '341']] as [string, string][], advice: [] }
  assert.equal(await A.raiseAlert(alert), true)
  assert.equal(await A.raiseAlert(alert), false, 'the same alert within the hour is dropped')
  assert.equal(await A.raiseAlert({ ...alert, kind: 'probes' }), true, 'another kind has its own hour')
  assert.equal((await Promise.all([1, 2, 3, 4].map(() => A.raiseAlert({ ...alert, kind: 'race' })))).filter(Boolean).length, 1, 'four at the same moment make one alert')
  assert.deepEqual(await q('SELECT kind, mailed, recipients FROM security_alerts ORDER BY id'), [{ kind: 'spike', mailed: false, recipients: 0 }, { kind: 'probes', mailed: false, recipients: 0 }, { kind: 'race', mailed: false, recipients: 0 }])
  await q("UPDATE security_alerts SET at = now() - interval '61 minutes', slot = slot - 2 WHERE kind = 'spike'")
  assert.equal(await A.raiseAlert(alert), true, 'an hour later it may go out again')

  // The periodic checks: a spike against the ordinary week raises its alert; a second run adds nothing.
  await q("DELETE FROM security_alerts")
  Bud.registerBudget({ id: `check-${run}`, label: 'Check service', unit: 'requests', on: () => true, limit: () => 100, used: async () => 85 })
  await A.evaluateAlerts()
  let kinds = (await q<{ kind: string }>('SELECT kind FROM security_alerts ORDER BY kind')).map((r) => r.kind)
  assert.deepEqual(kinds, ['budget.80', 'spike'], 'a spike and a budget at 85%; 40 probes are under the floor of 50')
  await A.evaluateAlerts()
  assert.equal((await q('SELECT 1 FROM security_alerts')).length, 2, 'the next run does not repeat them')
  Bud.registerBudget({ id: `check-${run}`, label: 'Check service', unit: 'requests', on: () => true, limit: () => 100, used: async () => 100 })
  await A.evaluateAlerts()
  kinds = (await q<{ kind: string }>('SELECT kind FROM security_alerts ORDER BY kind')).map((r) => r.kind)
  assert.deepEqual(kinds, ['budget.100', 'budget.80', 'spike'], 'reaching 100% is its own alert, once')
  assert.ok((await Q.securityOverview()).status.reasons.some((r) => r.includes('Check service')))
  const detail = (await one<{ detail: any }>("SELECT detail FROM security_alerts WHERE kind = 'spike'"))!.detail
  assert.ok(JSON.stringify(detail).includes('203.0.113.0/24') && !/203\.0\.113\.[1-9]/.test(JSON.stringify(detail)), 'an alert names networks, never an address')

  // Staff sign-in: the first is the starting point; the same device again is nothing; a new one is noticed.
  const email = `check-${run}@example.com`
  const user = (await one<{ id: string }>("INSERT INTO users (email, name, role, password_hash) VALUES ($1, 'Check Admin', 'admin', $2) RETURNING id", [email, await hashPassword('correct horse battery staple')]))!
  const { createHash, randomBytes } = await import('node:crypto')
  const session = async () => {
    const token = randomBytes(32).toString('base64url')
    await q("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')", [createHash('sha256').update(token).digest('hex'), user.id])
    return token
  }
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0'
  const from = (ip: string, country: string | null) => ({ ip, country, route: '/api/v1/auth/login' })
  await q("DELETE FROM security_alerts")
  await S.staffSignedIn(from('203.0.113.50', 'RW'), await session(), mac)
  await S.staffSignedIn(from('203.0.113.51', 'RW'), await session(), mac.replace('131.0', '132.0'))
  assert.equal((await q("SELECT 1 FROM security_alerts WHERE kind = 'staff.new_signin'")).length, 0, 'a first sign-in, and the same browser updated, raise nothing')
  await S.staffSignedIn(from('198.51.100.77', 'NL'), await session(), win)
  const fresh = (await one<{ title: string; detail: any }>("SELECT title, detail FROM security_alerts WHERE kind = 'staff.new_signin'"))!
  assert.equal(fresh.title, 'Check Admin signed in from a new device in a new country')
  assert.ok(JSON.stringify(fresh.detail).includes('198.51.100.0/24') && !JSON.stringify(fresh.detail).includes('198.51.100.77') && !JSON.stringify(fresh.detail).includes(email), 'no full address and no email in the alert')
  const logged = (await one<{ action: string; detail: any }>("SELECT action, detail FROM audit_log WHERE user_id = $1 AND action LIKE 'login.new%'", [user.id]))!
  assert.deepEqual(logged, { action: 'login.new_country', detail: { device: 'Firefox on Windows', country: 'NL', network: '198.51.100.0/24' } })
  await S.staffSignedIn(from('198.51.100.78', 'NL'), await session(), win)
  assert.equal((await q("SELECT 1 FROM audit_log WHERE user_id = $1 AND action LIKE 'login.new%'", [user.id])).length, 1, 'the second time it is no longer new')
  await S.staffSignedIn(from('198.51.100.78', null), 'no-such-session-token-xxxxxxxxxxxxxxxx', win)

  // Wrong passwords: counted; the one that pauses sign-in raises the alert.
  const guesser = '203.0.113.99'
  for (let i = 1; i <= config.loginMaxFails; i++) {
    assert.ok('error' in (await login(email, `wrong-${i}`, guesser)))
    await S.staffRefused(from(guesser, 'RW'), email)
    const paused = (await q("SELECT 1 FROM security_alerts WHERE kind = 'staff.paused'")).length
    assert.equal(paused, i === config.loginMaxFails ? 1 : 0, `after wrong password ${i}`)
  }
  assert.ok(await one('SELECT 1 FROM login_failures WHERE user_id = $1 AND origin = $2 AND locked_until > now()', [user.id, loginOrigin(guesser)]))
  // A guess that follows at once, while sign-in is paused, is a wrong password but not a second pause.
  assert.ok('error' in (await login(email, 'wrong-again', guesser)))
  await S.staffRefused(from(guesser, 'RW'), email)
  await S.staffRefused(from(guesser, 'RW'), 'nobody@example.com')
  await S.staffRefused(from(guesser, 'RW'), { not: 'text' })
  await E.flushSecurityEvents()
  const s = (await Q.securityOverview()).staff
  assert.deepEqual(s['24h'], { failed: config.loginMaxFails + 3, paused: 1, signedIn: 5, newDevice: 1, newCountry: 1, codeSent: 0, codeOk: 0, codeFailed: 0 })
  assert.equal(s.networks[0].network, '203.0.113.0/24')
  assert.ok(s.recent.some((r: any) => r.action === 'login.new_country'))
  assert.ok(!(await q('SELECT network, route FROM security_events')).some((r) => JSON.stringify(r).includes(email)), 'no email is stored with the events')

  // Pruning: 30 days for events; nothing recent goes.
  await q("INSERT INTO security_events (hour, kind, route, network, count) VALUES (now() - interval '31 days', 'ratelimit', '/old', '192.0.2.0/24', 9)")
  const before = (await one<{ n: number }>('SELECT count(*)::int AS n FROM security_events'))!.n
  const pruned = await E.pruneSecurity()
  assert.equal(pruned.securityEvents, 1)
  assert.equal((await one<{ n: number }>('SELECT count(*)::int AS n FROM security_events'))!.n, before - 1)

  await q('DELETE FROM users WHERE id = $1', [user.id])
  await pool.end()
  console.log('security: checks against the database passed')
}
