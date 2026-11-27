/**
 * Reader accounts: asking for a sign-in link, using it, the display name, export and deletion.
 */
import { bump } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { sendLater, siteUrl } from '../mail/send'
import { requestSubscription } from '../mail/service'
import * as T from '../mail/templates'
import { checkText } from '../comments/filter'
import { READER_COLUMNS, newSecret, sha256, toReader } from './session'

const TOKEN_MINUTES = 15

/** Only a path on this site, so the link cannot send a reader anywhere else. */
export const safeNext = (next?: string) => (next && /^\/(?![/\\])[\w\-./?=&#%]*$/.test(next) && next.length <= 200 && !next.startsWith('/account/verify') ? next : '/')

/**
 * Someone asked for a sign-in link. Whether or not the address has an account, the caller
 * answers the same way, and at most one link is sent to an address every two minutes.
 */
export async function requestSignIn(email: string, o: { next?: string; subscribe?: boolean; lang?: string }) {
  const recent = await one("SELECT 1 FROM reader_tokens WHERE email = $1 AND created_at > now() - interval '2 minutes'", [email])
  if (recent) return
  const token = newSecret()
  await q('INSERT INTO reader_tokens (token_hash, email, next_path, terms_version, expires_at) VALUES ($1, $2, $3, $4, $5)', [sha256(token), email, safeNext(o.next), config.termsVersion, new Date(Date.now() + TOKEN_MINUTES * 60000)])
  sendLater({ to: email, kind: 'reader.signin', mail: T.readerSignIn({ site: siteUrl() }, { url: `${siteUrl()}/account/verify?t=${token}`, minutes: TOKEN_MINUTES }) })
  // The morning email has its own double opt-in: this only sends its confirmation email.
  if (o.subscribe) await requestSubscription(email, { source: 'account', lang: o.lang })
}

/**
 * The page behind the link sent the token back. Uses it up, creates the account the first
 * time, and records the terms version and the 18+ declaration the reader agreed to.
 */
export async function verifySignIn(token: string) {
  const t = await one<{ email: string; next_path: string | null; terms_version: string | null; created_at: Date }>(
    'UPDATE reader_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING email, next_path, terms_version, created_at',
    [sha256(token)]
  )
  if (!t) return null
  const row = await one(
    `INSERT INTO readers AS r (email, terms_version, terms_accepted_at, age_confirmed_at, last_seen_at) VALUES ($1, $2, $3, $3, now())
     ON CONFLICT (email) DO UPDATE SET last_seen_at = now(),
       terms_version = EXCLUDED.terms_version,
       terms_accepted_at = CASE WHEN r.terms_version IS DISTINCT FROM EXCLUDED.terms_version THEN EXCLUDED.terms_accepted_at ELSE r.terms_accepted_at END,
       age_confirmed_at = coalesce(r.age_confirmed_at, EXCLUDED.age_confirmed_at)
     RETURNING id`,
    [t.email, t.terms_version ?? config.termsVersion, t.created_at]
  )
  return { readerId: Number(row!.id), next: safeNext(t.next_path ?? undefined) }
}

export async function readerById(id: number) {
  const row = await one(`SELECT ${READER_COLUMNS} FROM readers r WHERE r.id = $1`, [id])
  return row ? toReader(row) : null
}

/* ---------- Display names ---------- */

const RESERVED = ['mirroractu', 'mirror actu', 'admin', 'administrator', 'editor', 'staff', 'moderator', 'newsroom', 'official', 'support', 'journalist', 'reporter']
const RESERVED_EXACT = ['mod', 'mods', 'deleted', 'removed', 'anonymous', 'system', 'root']

/** Null if the name is fine, otherwise what is wrong with it, in words fit for the reader. */
export function nameProblem(raw: string) {
  const name = raw.normalize('NFKC').trim().replace(/\s+/g, ' ')
  if (name.length < 3 || name.length > 30) return 'Use 3 to 30 characters.'
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(name)) return 'Use letters, numbers, spaces, dots, dashes, apostrophes and underscores only, starting with a letter or number.'
  const flat = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  if (RESERVED.some((w) => flat.includes(w.replace(/\s/g, ''))) || RESERVED_EXACT.includes(flat)) return 'That name is kept for MirrorActu staff. Choose another.'
  if (checkText(name, { name: true }).verdict !== 'publish') return 'Choose a different name.'
  return null
}
export const cleanName = (raw: string) => raw.normalize('NFKC').trim().replace(/\s+/g, ' ')

/* ---------- Export and deletion ---------- */

export async function exportAccount(readerId: number) {
  const reader = await readerById(readerId)
  const comments = await q(
    `SELECT c.id, c.story_id, s.data->>'h' AS story, c.parent_id, c.body, c.status, c.created_at, c.edited_at, c.moderated_at, c.moderation_note, c.appeal, c.appealed_at
     FROM comments c LEFT JOIN stories s ON s.id = c.story_id WHERE c.reader_id = $1 ORDER BY c.created_at`,
    [readerId]
  )
  const blocks = await q('SELECT blocked_id FROM reader_blocks WHERE reader_id = $1', [readerId])
  const reports = await q("SELECT comment_id, reason, note, created_at FROM comment_reports WHERE reporter = $1 ORDER BY created_at", [`r:${readerId}`])
  return { exportedAt: new Date().toISOString(), profile: reader, comments, blockedReaders: blocks.map((b) => Number(b.blocked_id)), reports }
}

/**
 * Delete an account for good. Comments nobody answered are deleted; comments with replies
 * stay as "[deleted]" without a name, so the conversation under them still makes sense.
 */
export async function deleteAccount(readerId: number) {
  const reader = await one<{ email: string }>('SELECT email FROM readers WHERE id = $1', [readerId])
  if (!reader) return false
  await q('DELETE FROM comments c WHERE c.reader_id = $1 AND NOT EXISTS (SELECT 1 FROM comments x WHERE x.parent_id = c.id OR x.root_id = c.id)', [readerId])
  await q("UPDATE comments SET body = '[deleted]', status = 'deleted', appeal = NULL, ip_hash = NULL WHERE reader_id = $1", [readerId])
  await q('DELETE FROM comment_reports WHERE reporter = $1', [`r:${readerId}`])
  await q('DELETE FROM reader_tokens WHERE email = $1', [reader.email])
  // Sessions, blocks and the link to the remaining comments go with the row (ON DELETE).
  await q('DELETE FROM readers WHERE id = $1', [readerId])
  await bump('comments')
  return true
}
