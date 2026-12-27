/**
 * The security monitor's place in the API: two hooks on every request, and its routes.
 *
 *   onRequest    refuses requests from a network an administrator blocked (blocks.ts): two Map
 *                lookups, no database. Runs before the rate limits and before any route.
 *   onResponse   after the answer has gone out, counts what it was (logic.ts, classify): a rate
 *                limit reached, a scanner's path, a refused origin, a staff or reader sign-in
 *                step. Nothing is read from the database here and nothing can fail the request;
 *                the follow-up for staff sign-in (staff.ts) runs on its own afterwards.
 *
 * Staff and reader sign-in are recognised by their route and answer, so the sign-in code itself
 * carries no monitoring calls: a wrong password is a 401 from POST /auth/login; a sign-in is any
 * /auth/ answer that sets the session cookie, so it is the same with the emailed code on
 * (staffCode.ts: a right password then answers without a session, and POST /auth/login/code starts it).
 *
 * What this cannot see: anything the web servers in front answer themselves (see
 * deploy/nginx.*.conf.template): their own rate limits, hidden files and file types they refuse,
 * the public site's 404 for /api/v1/admin and /api/v1/auth, and every page address that is not
 * under /api/ (those get the app's index.html). Cloudflare, where the domain is proxied, sees those.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify'

import { COOKIE, sameOrigin, throughAdminGateway } from '../auth'
import { countryFromHeaders } from '../trends'
import { startAlerts } from './alerts'
import { refusedBy, startBlocks } from './blocks'
import { flushSecurityEvents, recordSecurityEvent } from './events'
import { classify } from './logic'
import { securityRoutes } from './routes'
import { staffCodeWrong, staffRefused, staffSignedIn } from './staff'

const STAFF_AREA = /^\/api\/v1\/(admin|auth)(\/|$)/
/** Answers from these set the session cookie without being a sign-in. */
const NOT_A_SIGN_IN = new Set(['/api/v1/auth/logout', '/api/v1/auth/password'])
const refused = new WeakSet<FastifyRequest>()

const pathOf = (url: string) => {
  const at = url.indexOf('?')
  return at < 0 ? url : url.slice(0, at)
}

/** The session token an answer just set, if it set one. */
function sessionSet(header: unknown): string | null {
  const list = Array.isArray(header) ? header : typeof header === 'string' ? [header] : []
  for (const c of list) {
    const m = String(c).match(new RegExp(`^${COOKIE}=([A-Za-z0-9_-]{20,})`))
    if (m) return m[1]
  }
  return null
}

export async function registerSecurity(app: FastifyInstance) {
  app.addHook('onRequest', async (req, reply) => {
    const block = refusedBy(req.ip, req.method)
    if (!block) return
    const path = pathOf(req.url)
    if (path === '/healthz' || path === '/readyz') return
    // A signed-in dashboard keeps working, so a block made by mistake can be undone (blocks.ts).
    if (path.startsWith('/api/v1/admin/') && req.cookies?.[COOKIE] && throughAdminGateway(req)) return
    refused.add(req)
    recordSecurityEvent('blocked', { route: block.scope === 'all' ? 'Blocked network: everything' : 'Blocked network: changes', ip: req.ip, country: countryFromHeaders(req.headers) })
    return reply.code(403).send({ error: 'Forbidden.' })
  })

  app.addHook('onResponse', async (req, reply) => {
    try {
      if (refused.has(req)) return
      const status = reply.statusCode
      const route = req.routeOptions?.url ?? ''
      const auth = route.startsWith('/api/v1/auth/')
      // The usual case, a good answer from an ordinary route: nothing to count.
      if (status < 400 && !auth && route !== '/api/v1/account/signin') return
      const from = { ip: req.ip, country: countryFromHeaders(req.headers), route }

      let sessionStarted = false
      if (auth && status < 300 && req.method === 'POST' && !NOT_A_SIGN_IN.has(route)) {
        const token = sessionSet(reply.getHeader('set-cookie'))
        sessionStarted = !!token
        if (token) void staffSignedIn(from, token, req.headers['user-agent'])
      }
      const path = pathOf(req.url)
      const staffArea = STAFF_AREA.test(path)
      const seen = classify({
        method: req.method,
        path,
        route,
        status,
        originOk: status === 403 ? sameOrigin(req, staffArea ? 'admin' : 'site') : true,
        gatewayOk: status === 404 && staffArea ? throughAdminGateway(req) : true,
        sessionStarted,
      })
      if (!seen) return
      const [kind, name] = seen
      if (kind === 'staff.login.failed') void staffRefused({ ...from, route: name }, (req.body as { email?: unknown } | undefined)?.email)
      else {
        recordSecurityEvent(kind, { ...from, route: name })
        if (kind === 'staff.code.failed') void staffCodeWrong({ ...from, route: name })
      }
    } catch {
      /* counting must never break anything */
    }
  })

  app.addHook('onClose', async () => {
    await flushSecurityEvents().catch(() => {})
  })

  await app.register(securityRoutes, { prefix: '/api/v1' })
}

/** The timers: the blocked networks kept fresh, and the alert checks. Call once the database is ready. */
export function startSecurity() {
  startBlocks()
  startAlerts()
}
