/**
 * The Security screen's API. Administrators only, behind the same guard as the rest of the
 * dashboard: the admin gateway key, then a signed-in administrator (requireUser('admin'), which
 * also checks that changes come from the dashboard's own address).
 *
 *   GET    /api/v1/admin/security                 everything the screen shows (queries.ts)
 *   POST   /api/v1/admin/security/blocks          { target, hours: 1 | 24 | 168 | null, scope, note, confirm? }
 *   DELETE /api/v1/admin/security/blocks/:id      unblock
 *   POST   /api/v1/admin/security/alerts/test     send a test alert (at most one an hour)
 *
 * Every block and unblock is written to the audit log.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { audit, requireUser, throughAdminGateway, userOf } from '../auth'
import { one, q } from '../db'
import { mailConfigured } from '../mail/send'
import { countryFromHeaders } from '../trends'
import { alertRecipients, raiseAlert } from './alerts'
import { blocksChanged, loadBlocks } from './blocks'
import { covers, isPrivate, networkOf, parseBlockTarget } from './net'
import { securityOverview } from './queries'
import { securitySettings } from './settings'

export const BLOCKS_MAX = 500
const blockBody = z.object({
  target: z.string().trim().min(2).max(60),
  /** How long: 1 hour, 24 hours, 7 days, or null for "until removed". */
  hours: z.union([z.literal(1), z.literal(24), z.literal(168), z.null()]),
  scope: z.enum(['writes', 'all']).default('writes'),
  note: z.string().trim().max(200).default(''),
  /** Needed to block the network this request itself comes from. */
  confirm: z.boolean().optional(),
})

export async function securityRoutes(app: FastifyInstance) {
  await app.register(async (admin) => {
    admin.addHook('onRequest', async (req, reply) => {
      if (!throughAdminGateway(req)) return reply.code(404).send({ error: 'Not found.' })
    })
    admin.addHook('preHandler', requireUser('admin'))
    admin.addHook('onSend', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store')
    })

    admin.get('/admin/security', async (req) => {
      const to = securitySettings.alertTo()
      return {
        ...(await securityOverview()),
        // The network this administrator is on, so the screen can warn before they block themselves.
        you: { network: isPrivate(req.ip) ? null : networkOf(req.ip), country: countryFromHeaders(req.headers) },
        alerting: {
          on: securitySettings.alerts(),
          why: securitySettings.alerts() ? '' : !mailConfigured() ? 'Email is not connected (RESEND_API_KEY), so alerts are shown here only.' : 'Switched off with SECURITY_ALERTS=off, so alerts are shown here only.',
          to: to.length ? `${to.length} ${to.length === 1 ? 'address' : 'addresses'} set in SECURITY_ALERT_TO` : 'every administrator',
          digest: securitySettings.digest() ? `Daily summary at ${String(securitySettings.digestHour()).padStart(2, '0')}:00 UTC` : '',
        },
      }
    })

    admin.post('/admin/security/blocks', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, reply) => {
      const body = blockBody.safeParse(req.body)
      if (!body.success) return reply.code(400).send({ error: 'Enter an address or network, and choose how long.' })
      const parsed = parseBlockTarget(body.data.target)
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error })
      const { network } = parsed.target
      if (covers(network, req.ip) && !body.data.confirm) return reply.code(409).send({ error: 'That is the network you are on right now. Blocking it would also refuse you (and anyone sharing it) on the public site.', code: 'own_network' })
      const { n } = (await one<{ n: number }>('SELECT count(*)::int AS n FROM security_blocks WHERE removed_at IS NULL AND (expires_at IS NULL OR expires_at > now())'))!
      if (n >= BLOCKS_MAX) return reply.code(400).send({ error: `${BLOCKS_MAX} networks are blocked, the most allowed. Remove some first; wide or lasting blocks belong in Cloudflare.` })
      const user = userOf(req)
      // A block that ran out still holds the network's place: close it before adding the new one.
      await q('UPDATE security_blocks SET removed_at = expires_at WHERE network = $1 AND removed_at IS NULL AND expires_at <= now()', [network])
      const row = await one<{ id: number }>(
        `INSERT INTO security_blocks (network, scope, note, country, created_by, expires_at)
         VALUES ($1, $2, $3, (SELECT country FROM security_events WHERE network = $6 AND country IS NOT NULL ORDER BY last_at DESC LIMIT 1), $4, CASE WHEN $5::int IS NULL THEN NULL ELSE now() + make_interval(hours => $5::int) END)
         ON CONFLICT (network) WHERE removed_at IS NULL DO UPDATE SET scope = EXCLUDED.scope, note = EXCLUDED.note, created_by = EXCLUDED.created_by, created_at = now(), expires_at = EXCLUDED.expires_at
         RETURNING id::int AS id`,
        [network, body.data.scope, body.data.note, user.id, body.data.hours, networkOf(network.split('/')[0]) || network]
      )
      await audit(user, 'security.block', network, { network, scope: body.data.scope, hours: body.data.hours, note: body.data.note || undefined })
      await loadBlocks().catch(() => {})
      blocksChanged()
      return { ok: true, id: row!.id, network }
    })

    admin.delete('/admin/security/blocks/:id', async (req, reply) => {
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params)
      const user = userOf(req)
      const row = await one<{ network: string }>('UPDATE security_blocks SET removed_at = now(), removed_by = $2 WHERE id = $1 AND removed_at IS NULL RETURNING network', [id, user.id])
      if (!row) return reply.code(404).send({ error: 'That block is no longer there.' })
      await audit(user, 'security.unblock', row.network, { network: row.network })
      await loadBlocks().catch(() => {})
      blocksChanged()
      return { ok: true }
    })

    admin.post('/admin/security/alerts/test', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
      const user = userOf(req)
      const stored = await raiseAlert({
        kind: 'test',
        kicker: 'Test alert',
        title: 'This is a test alert',
        summary: `${user.name} asked for a test alert from the Security page. Nothing is wrong. Real alerts look like this one.`,
        facts: [['Asked for by', user.name]],
        advice: [],
      })
      if (!stored) return reply.code(429).send({ error: 'A test alert was already sent in the last hour. Alerts of one kind go out at most once an hour.' })
      const to = await alertRecipients()
      return { ok: true, mailed: securitySettings.alerts(), recipients: securitySettings.alerts() ? to.length : 0 }
    })
  })
}
