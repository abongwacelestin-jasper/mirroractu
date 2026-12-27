/**
 * MirrorActu API.
 *
 *   /api/v1/…            public: bootstrap, stories, trends, wire (and its live stream), forms
 *   /api/v1/auth/…       staff sign-in
 *   /api/v1/admin/…      the dashboard, signed-in staff only
 *   /api/v1/sport        live sport, from stored data only (server/src/sport)
 *   /api/v1/weather      weather for an edition's city, from stored data only (server/src/weather)
 *   /api/v1/flights/…    the live Flights page, from stored data only (server/src/flights)
 *   /api/v1/tv           TV listings, from stored data only (server/src/tv; off unless TV_LISTINGS=on)
 *   /api/v1/account/…    reader accounts (sign-in by emailed link); comments live under
 *                        /api/v1/stories/:key/comments and /api/v1/comments
 *
 * On start it waits for the database, applies migrations, loads first-run content, and creates
 * any staff accounts listed in ADMIN_EMAILS / EDITOR_EMAILS that do not exist yet.
 */
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import { ZodError } from 'zod'

import { syncStaff } from './auth'
import { bump, redisClient, startCache } from './cache'
import { notifyStories } from './indexnow'
import { checkConfig, config } from './config'
import { migrate, pool, q, unhurried, waitForDb } from './db'
import { ensureRollups, pruneTotals } from './analytics/queries'
import { adminRoutes } from './routes/admin'
import { closeWireStreams, publicRoutes } from './routes/public'
import { REMOVED_SAMPLE_SLUGS, backfillCountries, seed } from './seed'
import { listenForWire, wireListening } from './wire'
import { startWebTrends } from './webtrends/engine'
import { busListening, listenToBus } from './bus'
import { LOCKS, leaderStatus, releaseLeader, tryLead } from './leader'
import { setLogger } from './log'
import { liveRoutes, startLive } from './live'
import { sportRoutes } from './sport/routes'
import { startSport } from './sport/engine'
import { readerRoutes } from './routes/readers'
import { startCommentsHousekeeping } from './comments/service'
// Weather (MET Norway)
import { weatherRoutes } from './weather/routes'
import { startWeather } from './weather/engine'
// TV listings (server/src/tv), off unless TV_LISTINGS=on
import { tvRoutes } from './tv/routes'
import { startTv } from './tv/engine'
// Live flights (OpenSky Network) and fares (server/src/flights)
import { flightsRoutes } from './flights/routes'
import { startFlights } from './flights/engine'
// Hotel search (Nuitée's LiteAPI), off without LITEAPI_KEY (server/src/hotels)
import { hotelsRoutes } from './hotels/routes'
// The Lifestyle, Fashion and Beauty desks' open-data sections (server/src/style)
import { styleRoutes } from './style/routes'
import { startStyle } from './style/engine'
// The Video desk: broadcasters' latest uploads on YouTube, off without YOUTUBE_API_KEY (server/src/video)
import { videoRoutes } from './video/routes'
import { startVideo } from './video/engine'
// News leads for editors
import { leadsRoutes } from './leads/routes'
import { startLeads } from './leads/engine'
// Headlines from around the web (public, from GNews)
import { headlinesRoutes } from './headlines/routes'
import { startHeadlines } from './headlines/engine'
import { timelineRoutes } from './timeline/routes'
// Readers' reviews and ratings of MirrorActu itself (server/src/reviews)
import { reviewsRoutes } from './reviews/routes'
import { startPolls } from './polls/service'
import { startMorningEdition } from './mail/schedule'
import { pruneOld } from './prune'
// Security monitoring: blocked networks, what was refused, alerts (server/src/security)
import { registerSecurity, startSecurity } from './security/hooks'

checkConfig()
startCache()

/**
 * A request's address as it may be written to the log: the path, and the names of its query
 * parameters but never their values. Search words (?q=), the one-time links in emails
 * (?t=, ?token=, ?code=) and anything else a reader typed stay out of the logs.
 */
export function logUrl(url: string) {
  const at = url.indexOf('?')
  if (at < 0) return url
  const names = url
    .slice(at + 1)
    .split('&')
    .map((pair) => pair.split('=')[0])
    .filter((name) => /^[A-Za-z0-9_.[\]-]{1,40}$/.test(name))
  return `${url.slice(0, at)}${names.length ? '?' + names.map((n) => `${n}=…`).join('&') : ''}`
}

/**
 * Who a request counts against in the rate limits: its address, with an IPv6 address cut to its
 * /64 network (one home or phone usually owns a whole /64 and could otherwise use a new address
 * for every request). IPv4 addresses written as IPv6 (::ffff:1.2.3.4) count as IPv4.
 */
export function rateKey(ip: string) {
  const v4 = ip.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i)
  if (v4) return v4[1]
  if (!ip.includes(':')) return ip
  const [head, tail = ''] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = ip.includes('::') && tail ? tail.split(':') : []
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left
  return groups.slice(0, 4).map((g) => g || '0').join(':') + '::/64'
}

const app = Fastify({
  logger: {
    level: config.logLevel,
    redact: { paths: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-admin-gateway-key"]', 'res.headers["set-cookie"]'], censor: '[redacted]' },
    serializers: {
      // Query strings never reach the logs (see logUrl), nor do headers: no cookies, keys or tokens.
      req: (req) => ({
        method: req.method,
        url: logUrl(req.url),
        host: req.host,
        remoteAddress: req.ip,
      }),
    },
  },
  // The API is reached through the site's or the dashboard's web server (deploy/nginx.*.conf.template)
  // over the private network, and that server replaces X-Forwarded-For with the one address it worked
  // out for the caller. So X-Forwarded-For is believed only from a private address (TRUST_PROXY in
  // config.ts), and only its last entry: whatever a caller writes in front of it never counts, and a
  // caller that reaches the API some other way is taken at its own address.
  trustProxy: config.trustProxy,
  bodyLimit: 64 * 1024,
  // Slow or stalled callers are cut off rather than holding a connection open.
  requestTimeout: 30_000,
  // On shutdown, open connections (live streams, keep-alive) are closed rather than waited for.
  forceCloseConnections: true,
})
// The engines and listeners write to the same log as the requests.
setLogger({ info: (m) => app.log.info(m), warn: (m) => app.log.warn(m), error: (m) => app.log.error(m) })

/* ---------- Shutdown ---------- */
// Registered first, so a deploy that stops the API while it is still starting stops it cleanly too.
const timers: NodeJS.Timeout[] = []
let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  app.log.info(`${signal}: shutting down`)
  // Whatever happens below, the process is gone within ten seconds.
  setTimeout(() => process.exit(1), 10_000).unref()
  timers.forEach(clearTimeout)
  closeWireStreams()
  // Frees the engines' locks at once, so another instance can take over the fetching.
  await releaseLeader()
  await app.close().catch((e) => app.log.warn(`Shutdown: ${e?.message ?? e}`))
  await pool.end().catch(() => {})
  process.exit(0)
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void shutdown(signal))

await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } })
await app.register(cookie)
// With Redis the limits are shared by every API instance. If Redis is down, requests are let through.
// Counted per address (rateKey: an IPv6 address by its /64); route limits use the same key.
await app.register(rateLimit, { max: config.rateLimitPerMinute, timeWindow: '1 minute', redis: redisClient() ?? undefined, skipOnError: true, nameSpace: 'ma:rate:', keyGenerator: (req) => rateKey(req.ip) })
// Blocked networks are refused here, and refusals of every kind are counted (server/src/security/hooks.ts).
await registerSecurity(app)

// Answers are private unless a route says otherwise: anything without its own Cache-Control is
// never stored by a browser, Cloudflare or any other cache, and nothing that sets a cookie is.
app.addHook('onSend', async (_req, reply, payload) => {
  if (reply.getHeader('set-cookie')) reply.header('Cache-Control', 'private, no-store')
  else if (!reply.getHeader('cache-control')) reply.header('Cache-Control', 'no-store')
  return payload
})

// One answer for every address that does not exist, the same as the dashboard's routes give when
// a request did not come through the dashboard, so neither can be told apart from the other.
app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'Not found.' }))

// Never leak stack traces or SQL to a caller.
app.setErrorHandler((err: any, req, reply) => {
  if (err instanceof ZodError) return reply.code(400).send({ error: 'Bad request.' })
  // Fastify's own 4xx errors (bad JSON, body too large, wrong content type) have plain messages; any
  // other error is described in general terms so nothing internal (SQL, paths) reaches the caller.
  const status = Number(err.statusCode)
  if (status >= 400 && status < 500) {
    const message = status === 429 ? 'Too many requests. Wait a minute and try again.' : status === 413 ? 'That is too large.' : typeof err.code === 'string' && err.code.startsWith('FST_') ? err.message : 'Bad request.'
    return reply.code(status).send({ error: message })
  }
  req.log.error(err)
  return reply.code(500).send({ error: 'Something went wrong on our side.' })
})

// The same health path as the two websites, so one health check setting fits every service.
// Liveness only: the process answers. /readyz says whether it can serve.
app.get('/healthz', async () => 'ok\n')

/** Whether the database answers within two seconds. */
async function databaseAnswers() {
  let timer: NodeJS.Timeout | undefined
  try {
    await Promise.race([pool.query('SELECT 1'), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), 2000)))])
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
// Readiness, for the private network only (the websites pass on /api/ alone): the database, the
// query pool, the listeners, which engine locks this instance holds, and each engine's last good fetch.
app.get('/readyz', { config: { rateLimit: false } }, async (_req, reply) => {
  const db = !stopping && (await databaseAnswers())
  const engines = db
    ? await q(
        `SELECT (SELECT max(last_ok_at) FROM leads_state WHERE provider <> 'gnews:headlines') AS leads,
                (SELECT last_ok_at FROM leads_state WHERE provider = 'gnews:headlines') AS headlines,
                (SELECT max(fetched_at) FROM web_trend_feeds) AS web_trends,
                (SELECT max(fetched_at) FROM sport_feeds) AS sport,
                (SELECT max(fetched_at) FROM weather_locations) AS weather,
                (SELECT max(fetched_at) FROM tv_listings) AS tv`
      ).then((r) => r[0], () => null)
    : null
  return reply.code(db ? 200 : 503).send({
    ok: db,
    pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
    listeners: { bus: busListening(), wire: wireListening() },
    leader: leaderStatus(),
    engines,
  })
})

await app.register(async (api) => {
  await api.register(liveRoutes)
  await api.register(publicRoutes)
  await api.register(adminRoutes)
  await api.register(sportRoutes)
  // Reader accounts and comments: public paths (/account, /stories/:key/comments, /comments).
  await api.register(readerRoutes)
  // Weather: GET /weather?country=RW
  await api.register(weatherRoutes)
  // TV listings: GET /tv?country=XX, from stored data only.
  await api.register(tvRoutes)
  // Flights: /flights/airports, /flights/airport/:icao, /flights/fares (contract: src/live/flightsApi.ts)
  await api.register(flightsRoutes)
  // Hotels: /hotels/status, /hotels/search, /hotels/hotel/:id (contract: src/live/hotelsApi.ts)
  await api.register(hotelsRoutes)
  // Style desks: /style/archive, /style/ingredients, /style/products (contract: src/live/styleApi.ts)
  await api.register(styleRoutes)
  // Video desk: /video, /video/status (contract: src/live/videoApi.ts)
  await api.register(videoRoutes)
  // News leads for editors (server/src/leads): staff only, behind the admin gateway.
  await api.register(leadsRoutes)
  // Headlines from around the web (server/src/headlines): GET /headlines, and its status for staff.
  await api.register(headlinesRoutes)
  // The For you timeline and reader polls (server/src/timeline, server/src/polls)
  await api.register(timelineRoutes)
  // Reviews: /reviews, /reviews/summary, /reviews/mine, /reviews/:id/helpful|report (contract: src/live/reviewsApi.ts)
  await api.register(reviewsRoutes)
  // Readiness through the websites (for an outside monitor): the answer only, nothing internal.
  api.get('/ready', async (_req, reply) => {
    const ok = !stopping && (await databaseAnswers())
    return reply.code(ok ? 200 : 503).send({ ok })
  })
}, { prefix: '/api/v1' })

await waitForDb()
// A migration may change what readers see (020 removed the sample stories): drop cached editions,
// sitemaps and trends at once rather than when they expire.
const applied = await migrate()
if (applied.length) for (const group of ['content', 'trends', 'comments']) await bump(group)
// Tell IndexNow engines the removed sample stories are gone, so they drop them sooner (off without INDEXNOW_KEY).
if (applied.includes('020_remove_sample_stories.sql')) notifyStories(REMOVED_SAMPLE_SLUGS)
if (config.demoContent) await seed()
await backfillCountries()
await syncStaff()
await listenForWire()
await listenToBus()
startLive()
startCommentsHousekeeping()
await startWebTrends()
await startSport()
await startWeather()
await startTv()
await startFlights()
await startStyle()
await startVideo()
// News leads (server/src/leads)
await startLeads()
// Headlines from around the web (server/src/headlines)
await startHeadlines()
// The daily pulse poll (server/src/polls/service.ts)
startPolls()
startSecurity()

// The morning email, sent on its own each day when MORNING_EDITION=true (server/src/mail/schedule.ts)
startMorningEdition(app.log)

// Housekeeping: drop expired sessions, and readership events after 90 days. A minute after
// start, then hourly, on one instance only.
async function housekeeping() {
  if (!(await tryLead(LOCKS.housekeeping, 'Housekeeping'))) return
  const jobs: [string, string, unknown[]][] = [
    ['expired sessions', 'DELETE FROM sessions WHERE expires_at < now()', []],
    ['old events', 'DELETE FROM events WHERE at < now() - make_interval(days => $1)', [config.eventsRetentionDays]],
    ['old web trend usage', 'DELETE FROM web_trend_usage WHERE day < current_date - 30', []],
    ['old sport usage', 'DELETE FROM sport_usage WHERE day < current_date - 30', []],
    ['old staff sign-in codes', "DELETE FROM staff_codes WHERE created_at < now() - interval '2 days'", []],
    ['old sign-in failures', "DELETE FROM login_failures WHERE last_at < now() - interval '2 days' AND (locked_until IS NULL OR locked_until < now())", []],
    ['old emails', 'DELETE FROM emails WHERE at < now() - make_interval(days => $1)', [config.eventsRetentionDays]],
    // A confirmation email nobody answered within 30 days: forget the address.
    ['unconfirmed subscribers', "DELETE FROM subscribers WHERE status = 'pending' AND confirm_sent_at < now() - interval '30 days'", []],
  ]
  for (const [what, sql, params] of jobs) await q(sql, params).catch((e) => app.log.warn(`Housekeeping: could not remove ${what}: ${e?.message ?? e}`))
  await pruneOld()
  // Analytics: the daily totals that outlive the events (analytics/queries.ts).
  await ensureRollups(true).then(() => pruneTotals()).catch((e) => app.log.warn(`Housekeeping: analytics totals failed: ${e?.message ?? e}`))
}
const runHousekeeping = () => void unhurried(housekeeping).catch((e) => app.log.warn(`Housekeeping failed: ${e?.message ?? e}`))
timers.push(setTimeout(runHousekeeping, 60_000).unref(), setInterval(runHousekeeping, 3600_000).unref())

// '::' accepts both IPv4 and IPv6. Private networks on some hosts (Railway) are IPv6 only.
await app.listen({ port: config.port, host: '::' })
console.log(`MirrorActu API listening on :${config.port}`)
console.log(config.resendApiKey ? `Email: Resend connected, sending as ${config.mailFrom}` : 'Email: not connected (RESEND_API_KEY is not set). Nothing will be sent.')
