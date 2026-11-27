/**
 * Reader sign-in, by a link sent by email. There is no password.
 *
 *  - A sign-in link carries a random 256-bit token. Only its SHA-256 hash is stored; it works
 *    once, for 15 minutes. The link opens a page on the site, and that page sends the token
 *    back (POST), so a mail program that opens links to scan them does not sign anyone in.
 *  - A session is another random 256-bit token in the httpOnly cookie `ma_reader`, kept for
 *    READER_SESSION_DAYS. Again only its hash is stored. Each visit (at most once a day) moves
 *    the expiry forward again, so a regular reader stays signed in; one who stays away longer
 *    than READER_SESSION_DAYS signs in again.
 *  - Reader accounts are not staff accounts: different table, different cookie (staff use
 *    `ma_session`), and nothing here opens the dashboard.
 */
import { createHash, randomBytes } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'

import { config } from '../config'
import { one, q } from '../db'

export const READER_COOKIE = 'ma_reader'
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const newSecret = () => randomBytes(32).toString('base64url')

export type Reader = {
  id: number
  email: string
  displayName: string | null
  status: 'active' | 'muted' | 'banned'
  mutedUntil: string | null
  trust: 'new' | 'trusted'
  approvedCount: number
  rejectedCount: number
  termsVersion: string | null
  createdAt: string
  /** The address has confirmed the morning email */
  isSubscriber: boolean
}

/** Columns for a Reader, from `readers r`. */
export const READER_COLUMNS = `r.id, r.email, r.display_name, r.status, r.muted_until, r.trust, r.approved_count, r.rejected_count, r.terms_version, r.created_at,
  EXISTS (SELECT 1 FROM subscribers s WHERE s.email = r.email AND s.status = 'confirmed') AS is_subscriber`

export const toReader = (r: any): Reader => ({
  id: Number(r.id),
  email: r.email,
  displayName: r.display_name,
  status: r.status,
  mutedUntil: r.muted_until ? new Date(r.muted_until).toISOString() : null,
  trust: r.trust,
  approvedCount: r.approved_count,
  rejectedCount: r.rejected_count,
  termsVersion: r.terms_version,
  createdAt: new Date(r.created_at).toISOString(),
  isSubscriber: !!r.is_subscriber,
})

export async function startReaderSession(reply: FastifyReply, readerId: number, userAgent?: string) {
  const token = newSecret()
  const expires = new Date(Date.now() + config.readerSessionDays * 86400000)
  await q('INSERT INTO reader_sessions (token_hash, reader_id, expires_at, user_agent) VALUES ($1, $2, $3, $4)', [sha256(token), readerId, expires, userAgent?.slice(0, 300) ?? null])
  // Lax, not Strict: a reader arriving from a link elsewhere is still signed in when they land.
  // Changes are guarded by the Origin check as well (sameOrigin in auth.ts).
  reply.setCookie(READER_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.production, expires })
}

export async function endReaderSession(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[READER_COOKIE]
  if (token) await q('DELETE FROM reader_sessions WHERE token_hash = $1', [sha256(token)])
  reply.clearCookie(READER_COOKIE, { path: '/' })
}

/**
 * Keep a regular reader signed in: move the session's expiry to READER_SESSION_DAYS from now,
 * in the database and in the cookie. Done at most once a day per session, and only for a
 * session that is still valid (an expired or revoked one is never brought back).
 */
export async function renewReaderSession(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[READER_COOKIE]
  if (!token || token.length > 100) return
  const days = config.readerSessionDays
  const row = await one<{ expires_at: Date }>(
    `UPDATE reader_sessions SET expires_at = now() + make_interval(days => $2::int)
     WHERE token_hash = $1 AND expires_at > now() AND expires_at < now() + make_interval(days => $2::int) - interval '1 day'
     RETURNING expires_at`,
    [sha256(token), days]
  )
  if (row) reply.setCookie(READER_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.production, expires: new Date(row.expires_at) })
}

/** The signed-in reader, or null. Remembered on the request, so it is looked up once. */
export async function currentReader(req: FastifyRequest): Promise<Reader | null> {
  const memo = req as any
  if (memo.reader !== undefined) return memo.reader
  const token = req.cookies[READER_COOKIE]
  let reader: Reader | null = null
  if (token && token.length <= 100) {
    const row = await one(`SELECT ${READER_COLUMNS} FROM reader_sessions x JOIN readers r ON r.id = x.reader_id WHERE x.token_hash = $1 AND x.expires_at > now()`, [sha256(token)])
    reader = row ? toReader(row) : null
    // At most one write an hour per reader, however many pages they open.
    if (reader) q("UPDATE readers SET last_seen_at = now() WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '1 hour')", [reader.id]).catch(() => {})
  }
  memo.reader = reader
  return reader
}

/** A muted reader whose time is up is active again. */
export const isMuted = (r: Reader) => r.status === 'muted' && (!r.mutedUntil || new Date(r.mutedUntil) > new Date())
