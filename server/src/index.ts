/**
 * MirrorActu API.
 *
 *   /api/v1/…            public: bootstrap, stories, trends, wire (and its live stream), forms
 *   /api/v1/auth/…       staff sign-in
 *   /api/v1/admin/…      the dashboard, signed-in staff only
 *   /api/v1/sport        live sport, from stored data only (server/src/sport)
 *   /api/v1/weather      weather for an edition's city, from stored data only (server/src/weather)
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
import { migrate, pool, q, waitForDb } from './db'
import { adminRoutes } from './routes/admin'
import { publicRoutes } from './routes/public'
import { REMOVED_SAMPLE_SLUGS, backfillCountries, seed } from './seed'
import { listenForWire } from './wire'
import { startWebTrends } from './webtrends/engine'
import { listenToBus } from './bus'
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
// News leads for editors
import { leadsRoutes } from './leads/routes'
import { startLeads } from './leads/engine'
// Headlines from around the web (public, from GNews)
import { headlinesRoutes } from './headlines/routes'
import { startHeadlines } from './headlines/engine'

checkConfig()
startCache()

const app = Fastify({
  logger: {
    level: config.logLevel,
    redact: ['req.headers.cookie', 'req.headers.authorization'],
    serializers: {
      // What readers search for never reaches the logs: the query string of search requests is dropped.
      req: (req) => ({
        method: req.method,
        url: /\/search\b/.test(req.url) ? req.url.split('?')[0] : req.url,
        host: req.host,
        remoteAddress: req.ip,
      }),
    },
  },
  // Behind nginx / a platform proxy: take the reader's address from X-Forwarded-For.
  trustProxy: true,
  bodyLimit: 64 * 1024,
})

await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } })
await app.register(cookie)
// With Redis the limits are shared by every API instance. If Redis is down, requests are let through.
await app.register(rateLimit, { max: config.rateLimitPerMinute, timeWindow: '1 minute', redis: redisClient() ?? undefined, skipOnError: true, nameSpace: 'ma:rate:' })

// Never leak stack traces or SQL to a caller.
app.setErrorHandler((err: any, req, reply) => {
  if (err instanceof ZodError) return reply.code(400).send({ error: 'Bad request.' })
  if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.statusCode === 429 ? 'Too many requests. Wait a minute and try again.' : err.message })
  req.log.error(err)
  return reply.code(500).send({ error: 'Something went wrong on our side.' })
})

// The same health path as the two websites, so one health check setting fits every service.
app.get('/healthz', async () => 'ok\n')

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
  // News leads for editors (server/src/leads): staff only, behind the admin gateway.
  await api.register(leadsRoutes)
  // Headlines from around the web (server/src/headlines): GET /headlines, and its status for staff.
  await api.register(headlinesRoutes)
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
// News leads (server/src/leads)
await startLeads()
// Headlines from around the web (server/src/headlines)
await startHeadlines()

// Housekeeping: drop expired sessions hourly, and readership events after 90 days.
setInterval(() => {
  q('DELETE FROM sessions WHERE expires_at < now()').catch(() => {})
  q('DELETE FROM events WHERE at < now() - make_interval(days => $1)', [config.eventsRetentionDays]).catch(() => {})
  q("DELETE FROM web_trend_usage WHERE day < current_date - 30").catch(() => {})
  q("DELETE FROM sport_usage WHERE day < current_date - 30").catch(() => {})
  q('DELETE FROM emails WHERE at < now() - make_interval(days => $1)', [config.eventsRetentionDays]).catch(() => {})
  // A confirmation email nobody answered within 30 days: forget the address.
  q("DELETE FROM subscribers WHERE status = 'pending' AND confirm_sent_at < now() - interval '30 days'").catch(() => {})
}, 3600_000).unref()

// '::' accepts both IPv4 and IPv6. Private networks on some hosts (Railway) are IPv6 only.
await app.listen({ port: config.port, host: '::' })
console.log(`MirrorActu API listening on :${config.port}`)
console.log(config.resendApiKey ? `Email: Resend connected, sending as ${config.mailFrom}` : 'Email: not connected (RESEND_API_KEY is not set). Nothing will be sent.')

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, async () => {
    await app.close()
    await pool.end()
    process.exit(0)
  })
}
