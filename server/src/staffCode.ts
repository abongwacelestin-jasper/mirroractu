/**
 * The second step of staff sign-in: a code by email.
 *
 * After the right password the dashboard asks for a six-digit code sent to that member of staff;
 * the session starts only when the code is right. A stolen or guessed password alone opens nothing.
 *
 *  - The code is stored hashed, works once, for CODE_MINUTES, and stops after CODE_TRIES wrong
 *    tries (counted in one statement, so guesses sent together cannot outrun the limit). Wrong
 *    tries are also capped per account per day, across every code sent.
 *  - The step belongs to the browser that gave the password: a random token in an httpOnly,
 *    SameSite=Strict cookie, of which only the hash is stored, and the code is hashed with it.
 *    A code read from someone's inbox cannot be used from another browser.
 *  - A new code is sent at most once every RESEND_SECONDS and CODES_PER_HOUR times an hour per
 *    account; the routes are also limited per address.
 *  - Nothing here runs, and no email is sent, until the password was right: a wrong password and
 *    an address with no account get the one refusal they always did (auth.ts), which says nothing
 *    about this step.
 *
 * STAFF_SIGNIN_CODE=on|off. Unset, it is on when email can really be sent (RESEND_API_KEY, and
 * in production MAIL_FROM) and off, with a warning at start-up, when it cannot: a code nobody
 * receives would lock every member of staff out. If an inbox cannot be reached, whoever runs the
 * server sets STAFF_SIGNIN_CODE=off and restarts the API; sign-in is then by password alone.
 */
import { randomInt, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

import { type User, audit, sameOrigin, startSession } from './auth'
import { config } from './config'
import { one, q } from './db'
import { deskUrl, mailConfigured, sendMail, siteUrl } from './mail/send'
import { mask } from './mail/service'
import * as T from './mail/templates'
import { newSecret, sha256 } from './readers/session'

export const CODE_MINUTES = 10
export const CODE_TRIES = 5
/** Wrong codes allowed for one account in a day, across every code sent to it. */
export const CODE_TRIES_PER_DAY = 15
export const RESEND_SECONDS = 60
export const CODES_PER_HOUR = 5
const STEP_COOKIE = 'ma_staff_step'

const setting = () => (process.env.STAFF_SIGNIN_CODE ?? '').trim().toLowerCase()
/** Can a code really reach a member of staff? In production the test sender (no MAIL_FROM) reaches only the Resend account's own address. */
const mailWorks = () => mailConfigured() && (!config.production || config.mailFromSet)

/** Is the code step asked for? Never in production while email cannot be sent, whatever the setting. */
export function staffCodeOn() {
  const s = setting()
  if (/^(off|false|0|no)$/.test(s)) return false
  if (/^(on|true|1|yes)$/.test(s)) return mailWorks() || !config.production
  return mailWorks()
}

/** Said once at start-up, so the state of the second step is never a surprise. */
export function announceStaffCode() {
  const s = setting()
  if (staffCodeOn()) console.log(`Staff sign-in: password, then a code by email${mailConfigured() ? '' : ' (email is not connected: the code is printed here, outside production only)'}.`)
  else if (/^(off|false|0|no)$/.test(s)) console.warn('SECURITY WARNING: STAFF_SIGNIN_CODE=off. Staff sign in with a password alone; no code is emailed.')
  else if (config.production) console.warn(`SECURITY WARNING: staff sign in with a password alone. The emailed code is OFF because email cannot be sent (${mailConfigured() ? 'MAIL_FROM is not set' : 'RESEND_API_KEY is not set'}). Connect email and it turns on by itself.`)
  else console.log('Staff sign-in: password alone (email is not connected; STAFF_SIGNIN_CODE=on asks for the code and prints it here).')
}

/** Exported for the check. */
export const codeHash = (token: string, code: string) => sha256(`staff-code:${token}:${code}`)
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const stepCookie = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: config.production, maxAge: CODE_MINUTES * 60 }
const tokenOf = (req: FastifyRequest) => {
  const t = req.cookies[STEP_COOKIE]
  return t && t.length <= 100 ? t : null
}

type Refusal = { error: string; status: number }
type Step = { step: 'code'; email: string; wait: number; minutes: number }

/**
 * The password was right: send a code and mark this browser. Returns what the dashboard shows
 * next, or why no code went out. `another`: a new code was asked for, so the one already held
 * is not enough of an answer.
 */
export async function beginCodeStep(req: FastifyRequest, reply: FastifyReply, user: User, another = false): Promise<Step | Refusal> {
  const recent = await one<{ age: number | null; hour: number }>(
    "SELECT extract(epoch FROM now() - max(created_at))::int AS age, count(*)::int AS hour FROM staff_codes WHERE user_id = $1 AND created_at > now() - interval '1 hour'",
    [user.id]
  )
  const wait = recent?.age != null && recent.age < RESEND_SECONDS ? RESEND_SECONDS - recent.age : 0
  if (wait || (recent?.hour ?? 0) >= CODES_PER_HOUR) {
    // The same browser, still holding a code that works (the page was reloaded): carry on with it.
    const held = tokenOf(req)
    const live = held && !another ? await one('SELECT 1 FROM staff_codes WHERE token_hash = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now() AND attempts < $3', [sha256(held), user.id, CODE_TRIES]) : null
    if (live) return { step: 'code', email: mask(user.email), wait, minutes: CODE_MINUTES }
    return wait
      ? { error: `A code was emailed to you a moment ago. Wait ${wait} seconds, then try again.`, status: 429 }
      : { error: 'Too many codes were sent to this account in the last hour. Wait a while, then try again.', status: 429 }
  }
  const token = newSecret()
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  // One code at a time per account: an older one stops working when a new one is sent.
  await q('UPDATE staff_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [user.id])
  await q('INSERT INTO staff_codes (token_hash, user_id, code_hash, expires_at) VALUES ($1, $2, $3, $4)', [sha256(token), user.id, codeHash(token, code), new Date(Date.now() + CODE_MINUTES * 60000)])
  const sent = await sendMail({ to: user.email, kind: 'staff.signin_code', mail: T.staffSignInCode({ site: siteUrl() }, deskUrl(), { name: user.name, code, minutes: CODE_MINUTES }) })
  // Outside production with no email connected, the code is printed on the server instead (mail/send.ts).
  if (!sent && (mailConfigured() || config.production)) {
    await q('DELETE FROM staff_codes WHERE token_hash = $1', [sha256(token)])
    await audit(user, 'login.code.send_failed')
    return { error: 'We could not email your sign-in code. Try again in a minute. If it keeps failing, whoever runs the server can turn this step off (STAFF_SIGNIN_CODE=off).', status: 503 }
  }
  await audit(user, 'login.code.sent')
  reply.setCookie(STEP_COOKIE, token, stepCookie)
  return { step: 'code', email: mask(user.email), wait: RESEND_SECONDS, minutes: CODE_MINUTES }
}

const restart: Refusal = { error: 'That code has expired or was tried too many times. Sign in again to get a new one.', status: 410 }

/** Check the code typed in the browser that gave the password. Returns the account to sign in. Exported for the check. */
export async function verifyStaffCode(token: string | null, code: string): Promise<{ userId: number } | Refusal> {
  if (!token) return restart
  const hash = sha256(token)
  const day = await one<{ n: string }>("SELECT coalesce(sum(attempts), 0) AS n FROM staff_codes WHERE user_id = (SELECT user_id FROM staff_codes WHERE token_hash = $1) AND created_at > now() - interval '1 day'", [hash])
  if (Number(day?.n) >= CODE_TRIES_PER_DAY) return { error: 'Too many wrong codes for this account today. Ask an administrator, or try again tomorrow.', status: 429 }
  // Each try is counted before the code is compared, in one statement.
  const row = await one<{ user_id: string; code_hash: string }>('UPDATE staff_codes SET attempts = attempts + 1 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() AND attempts < $2 RETURNING user_id, code_hash', [hash, CODE_TRIES])
  if (!row) return restart
  if (!sameHash(row.code_hash, codeHash(token, code))) {
    await audit({ id: Number(row.user_id) } as User, 'login.code.failed')
    return { error: 'That code is not right. Check the newest email from MirrorActu.', status: 400 }
  }
  // The right code: used up, and the try it took is not held against the account.
  const used = await one<{ user_id: string }>('UPDATE staff_codes SET used_at = now(), attempts = greatest(0, attempts - 1) WHERE token_hash = $1 AND used_at IS NULL RETURNING user_id', [hash])
  return used ? { userId: Number(used.user_id) } : restart
}

/** The two routes of the code step. Registered inside the dashboard's routes, so behind the admin gateway. */
export async function staffCodeRoutes(app: FastifyInstance) {
  const notDesk = { error: 'Request did not come from the MirrorActu dashboard.' }

  app.post('/auth/login/code', { config: { rateLimit: { max: 15, timeWindow: '10 minutes' } } }, async (req, reply) => {
    if (!sameOrigin(req, 'admin')) return reply.code(403).send(notDesk)
    const body = z6.safeParse((req.body as { code?: unknown } | null)?.code)
    if (!body.ok) return reply.code(400).send({ error: 'Enter the six digits from the email.' })
    const done = await verifyStaffCode(tokenOf(req), body.code)
    if ('error' in done) {
      if (done.status === 410) reply.clearCookie(STEP_COOKIE, { path: '/' })
      return reply.code(done.status).send({ error: done.error })
    }
    const row = await one('SELECT id, email, name, role, must_change_password FROM users WHERE id = $1 AND NOT disabled', [done.userId])
    reply.clearCookie(STEP_COOKIE, { path: '/' })
    if (!row) return reply.code(410).send({ error: restart.error })
    const user: User = { id: Number(row.id), email: row.email, name: row.name, role: row.role, mustChangePassword: !!row.must_change_password }
    await startSession(reply, user.id, req.headers['user-agent'])
    await audit(user, 'login')
    return { user }
  })

  /** Another code, for the browser already at the code step. The limits are beginCodeStep's. */
  app.post('/auth/login/resend', { config: { rateLimit: { max: 6, timeWindow: '10 minutes' } } }, async (req, reply) => {
    if (!sameOrigin(req, 'admin')) return reply.code(403).send(notDesk)
    const held = tokenOf(req)
    // Only for a step that is still open in this browser: the password was given here, minutes ago.
    const row = held ? await one('SELECT u.id, u.email, u.name, u.role, u.must_change_password FROM staff_codes c JOIN users u ON u.id = c.user_id WHERE c.token_hash = $1 AND c.expires_at > now() AND NOT u.disabled', [sha256(held)]) : null
    if (!row) {
      reply.clearCookie(STEP_COOKIE, { path: '/' })
      return reply.code(410).send({ error: restart.error })
    }
    const wait = await one<{ age: number | null }>('SELECT extract(epoch FROM now() - max(created_at))::int AS age FROM staff_codes WHERE user_id = $1', [row.id])
    if (wait?.age != null && wait.age < RESEND_SECONDS) return reply.code(429).send({ error: `Wait ${RESEND_SECONDS - wait.age} seconds before asking for another code.`, wait: RESEND_SECONDS - wait.age })
    const step = await beginCodeStep(req, reply, { id: Number(row.id), email: row.email, name: row.name, role: row.role, mustChangePassword: !!row.must_change_password }, true)
    if ('error' in step) return reply.code(step.status).send({ error: step.error })
    return step
  })
}

/** Six digits, however they were pasted (spaces and dashes dropped). */
const z6 = {
  safeParse: (v: unknown): { ok: true; code: string } | { ok: false } => {
    const code = typeof v === 'string' ? v.replace(/[\s-]/g, '') : ''
    return /^\d{6}$/.test(code) ? { ok: true, code } : { ok: false }
  },
}
