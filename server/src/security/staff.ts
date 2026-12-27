/**
 * Staff sign-in, as the security monitor sees it. Called after the answer has gone out (hooks.ts),
 * so nothing here delays or can break a sign-in.
 *
 *   staffRefused    a sign-in that did not get in. Counted, and if that wrong password is the one
 *                   that paused sign-in (for the network it came from, or for the whole account:
 *                   auth.ts, login), administrators are alerted.
 *   staffSignedIn   a sign-in that did. Counted, and compared with what this member of staff has
 *                   signed in from before (table staff_signin_seen): a browser-and-system not
 *                   seen before ("Firefox on Windows"), or a country not seen before, is written
 *                   to the audit log and administrators are alerted. The very first sign-in after
 *                   this was installed is taken as the starting point, not as "new".
 *
 * Privacy: the device is a few words without version or address; the country is what the proxy
 * in front says (Cloudflare's CF-IPCountry; none without it); the network in an alert is cut to
 * its range. The address typed into the sign-in form is not stored here.
 */
import { createHash } from 'node:crypto'

import { accountMaxFails, audit, loginOrigin } from '../auth'
import { config } from '../config'
import { one, q } from '../db'
import { log } from '../log'
import { raiseAlert } from './alerts'
import { recordSecurityEvent } from './events'
import { deviceLabel } from './logic'
import { networkOf } from './net'

type From = { ip: string; country: string | null; route: string }
const place = (f: From) => `${networkOf(f.ip) || 'unknown network'}${f.country ? `, ${f.country}` : ''}`

/** Pauses already counted by this API instance: "<user>|<network or account>|<until>". */
const counted = new Set<string>()

export async function staffRefused(f: From, email: unknown) {
  recordSecurityEvent('staff.login.failed', f)
  try {
    if (typeof email !== 'string' || !email.trim() || email.length > 254) return
    // A pause set within the last few seconds is the one this attempt (or one beside it) caused.
    const row = await one<{ id: string; name: string; account: boolean; network: boolean; until: string | null }>(
      `SELECT u.id, u.name,
              coalesce(u.locked_until > now() + make_interval(mins => $3) - interval '5 seconds', false) AS account,
              coalesce(f.locked_until > now() + make_interval(mins => $3) - interval '5 seconds', false) AS network,
              greatest(u.locked_until, f.locked_until)::text AS until
         FROM users u LEFT JOIN login_failures f ON f.user_id = u.id AND f.origin = $2
        WHERE u.email = $1`,
      [email.trim().toLowerCase(), loginOrigin(f.ip), config.loginLockMinutes]
    )
    if (!row || (!row.account && !row.network)) return
    // Guesses arrive in quick succession: one pause is counted once, not once per guess that followed it.
    const pause = `${row.id}|${row.account ? 'account' : loginOrigin(f.ip)}|${row.until}`
    if (counted.has(pause)) return
    if (counted.size >= 2000) counted.clear()
    counted.add(pause)
    recordSecurityEvent('staff.login.locked', f)
    await raiseAlert({
      kind: 'staff.paused',
      title: row.account ? `Sign-in to ${row.name}’s account is paused` : `Sign-in paused after wrong passwords for ${row.name}’s account`,
      summary: row.account
        ? `${accountMaxFails()} wrong passwords, from several networks together, were tried on ${row.name}’s dashboard account. Nobody can sign in to it for ${config.loginLockMinutes} minutes.`
        : `${config.loginMaxFails} wrong passwords for ${row.name}’s dashboard account came from one network. Sign-in from that network is paused for ${config.loginLockMinutes} minutes; ${row.name} can still sign in from elsewhere.`,
      facts: [['Account', row.name], ['From', place(f)], ['Paused for', `${config.loginLockMinutes} minutes`]],
      advice: [`If ${row.name} mistyped their password, there is nothing to do.`, 'If not, someone is guessing: block the network on the Security page, and make sure the account has a long password nobody else uses.'],
    })
  } catch (e) {
    log.warn(`Security: could not check a refused sign-in: ${(e as Error)?.message ?? e}`)
  }
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/** `sessionToken`: the session cookie the answer just set; it says which member of staff signed in. */
export async function staffSignedIn(f: From, sessionToken: string, userAgent: string | undefined) {
  recordSecurityEvent('staff.login.ok', f)
  try {
    const user = await one<{ id: string; email: string; name: string; role: 'admin' | 'editor'; must_change_password: boolean }>(
      'SELECT u.id, u.email, u.name, u.role, u.must_change_password FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1',
      [sha256(sessionToken)]
    )
    if (!user) return
    const device = deviceLabel(userAgent)
    const before = await q<{ kind: string }>('SELECT DISTINCT kind FROM staff_signin_seen WHERE user_id = $1', [user.id])
    const seen = async (kind: 'device' | 'country', value: string) =>
      !!(await one<{ fresh: boolean }>(
        `INSERT INTO staff_signin_seen (user_id, kind, value) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, kind, value) DO UPDATE SET last_seen = now() RETURNING (xmax = 0) AS fresh`,
        [user.id, kind, value]
      ))?.fresh
    // "New" only when there is something to compare with: an earlier device, an earlier country.
    const newDevice = (await seen('device', device)) && before.some((b) => b.kind === 'device')
    const newCountry = f.country ? (await seen('country', f.country)) && before.some((b) => b.kind === 'country') : false
    if (!newDevice && !newCountry) return
    if (newDevice) recordSecurityEvent('staff.login.new_device', f)
    if (newCountry) recordSecurityEvent('staff.login.new_country', f)
    const what = newDevice && newCountry ? 'a new device in a new country' : newCountry ? 'a new country' : 'a new device'
    const me = { id: Number(user.id), email: user.email, name: user.name, role: user.role, mustChangePassword: user.must_change_password }
    await audit(me, newCountry ? 'login.new_country' : 'login.new_device', undefined, { device, country: f.country, network: networkOf(f.ip) }).catch(() => {})
    await raiseAlert({
      kind: 'staff.new_signin',
      key: `staff.new_signin:${user.id}`,
      title: `${user.name} signed in from ${what}`,
      summary: `${user.name} (${user.role === 'admin' ? 'administrator' : 'editor'}) signed in to the dashboard from ${what}. The password was right.`,
      facts: [['Who', user.name], ['Device', device], ['Country', f.country ?? 'Not known'], ['Network', networkOf(f.ip) || 'Not known']],
      advice: [`If ${user.name} has a new phone, computer or browser, or is travelling, there is nothing to do.`, `If not, switch the account off on the Staff page now (that signs it out everywhere), then give ${user.name} a new password.`],
    })
  } catch (e) {
    log.warn(`Security: could not check a staff sign-in: ${(e as Error)?.message ?? e}`)
  }
}

/** Wrong sign-in codes seen by this API instance in the last hour (times only). */
let wrongCodes: number[] = []
export const WRONG_CODES_ALERT = 3

/**
 * A wrong emailed code. Whoever typed it had already given the right password, so a few of them
 * in an hour (one mistyped code is ordinary) means somebody may hold a member of staff's password.
 */
export async function staffCodeWrong(f: From) {
  const now = Date.now()
  wrongCodes = [...wrongCodes.filter((t) => now - t < 3600_000), now].slice(-50)
  if (wrongCodes.length < WRONG_CODES_ALERT) return
  await raiseAlert({
    kind: 'staff.code_wrong',
    title: `${wrongCodes.length} wrong sign-in codes in an hour`,
    summary: `A sign-in code is only asked for after the right password. ${wrongCodes.length} wrong codes were typed in the last hour, so someone may know a member of staff’s password but not have their inbox.`,
    facts: [['Wrong codes, last hour', String(wrongCodes.length)], ['Latest from', place(f)]],
    advice: ['The audit log names the account ("Typed a wrong sign-in code"). If it was not that person mistyping, reset their password on the Staff page now.', 'Block the network on the Security page.'],
  })
}
