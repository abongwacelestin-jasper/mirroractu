/**
 * Reader accounts: asking for a sign-in link, using it, the display name, export and deletion.
 */
import { randomInt, timingSafeEqual } from 'node:crypto'

import { bump } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { sendLater, siteUrl } from '../mail/send'
import { mask, requestSubscription } from '../mail/service'
import * as T from '../mail/templates'
import { checkText } from '../comments/filter'
import { exportReviews, forgetReader } from '../reviews/service'
import { READER_COLUMNS, newSecret, sha256, toReader } from './session'

const TOKEN_MINUTES = 15
/** Wrong codes allowed for one email before it stops working. */
const CODE_TRIES = 5
/** Wrong codes allowed for one email in a day, across every code sent to it. The link still works after. */
export const CODE_TRIES_PER_DAY = 15
const codeHash = (email: string, code: string) => sha256(`${email}:${code}`)

/** Only a path on this site, so the link cannot send a reader anywhere else. */
export const safeNext = (next?: string) => (next && /^\/(?![/\\])[\w\-./?=&#%]*$/.test(next) && next.length <= 200 && !next.startsWith('/account/verify') ? next : '/')

/**
 * Someone asked for a sign-in link. Whether or not the address has an account, the caller
 * answers the same way, and at most one link is sent to an address every two minutes.
 */
export async function requestSignIn(email: string, o: { next?: string; subscribe?: boolean; lang?: string }): Promise<string | null> {
  const recent = await one("SELECT 1 FROM reader_tokens WHERE email = $1 AND created_at > now() - interval '2 minutes'", [email])
  if (recent) return null
  const token = newSecret()
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await q('INSERT INTO reader_tokens (token_hash, email, next_path, terms_version, expires_at, code_hash) VALUES ($1, $2, $3, $4, $5, $6)', [sha256(token), email, safeNext(o.next), config.termsVersion, new Date(Date.now() + TOKEN_MINUTES * 60000), codeHash(email, code)])
  sendLater({ to: email, kind: 'reader.signin', mail: T.readerSignIn({ site: siteUrl() }, { url: `${siteUrl()}/account/verify?t=${token}`, code, minutes: TOKEN_MINUTES }) })
  // The morning email has its own double opt-in: this only sends its confirmation email.
  if (o.subscribe) await requestSubscription(email, { source: 'account', lang: o.lang })
  return token
}

/** How long a sign-in link (and the mark of the browser that asked for it) lasts, in seconds. */
export const SIGNIN_SECONDS = TOKEN_MINUTES * 60

/**
 * The mark left (in an httpOnly cookie) on the browser that asked for a sign-in link: a hash of
 * the link's token. The page behind the link signs in at once only where the mark matches;
 * anywhere else (another browser, or a link somebody else sent) the reader is first asked whether
 * to sign in as that address. Without it, a stranger's link would sign a reader in to the
 * stranger's account on sight, and the reader's saved items would then be kept there.
 */
export const signInMark = (token: string) => sha256(`signin-browser:${token}`)

/** Whose link this is, with the address masked, if it still works. Uses nothing up. */
export async function peekSignIn(token: string) {
  const t = await one<{ email: string }>('SELECT email FROM reader_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [sha256(token)])
  return t ? { email: mask(t.email) } : null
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
  return finishSignIn(t)
}

/**
 * The reader typed the code from the email where they asked for it (their email app may open
 * links in a browser of its own). Only the newest unused code for the address counts, and it
 * stops working after a few wrong tries.
 */
export async function verifySignInCode(email: string, code: string) {
  // Codes are short, so guesses are capped per address, not only per code: asking for a new
  // code every two minutes must not buy five more guesses each time, without end.
  const day = await one<{ n: string }>("SELECT coalesce(sum(code_attempts), 0) AS n FROM reader_tokens WHERE email = $1 AND created_at > now() - interval '1 day'", [email])
  if (Number(day?.n) >= CODE_TRIES_PER_DAY) return null
  // Each try is counted before the code is compared, in one statement, so guesses sent at the
  // same moment cannot all read the same count and slip past the limit together.
  const t = await one<{ token_hash: string; code_hash: string | null }>(
    `UPDATE reader_tokens SET code_attempts = code_attempts + 1
     WHERE token_hash = (SELECT token_hash FROM reader_tokens WHERE email = $1 AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1)
       AND code_hash IS NOT NULL AND code_attempts < $2
     RETURNING token_hash, code_hash`,
    [email, CODE_TRIES]
  )
  if (!t?.code_hash || !sameHash(t.code_hash, codeHash(email, code))) return null
  // The right code: the try it took is not held against the address.
  const used = await one<{ email: string; next_path: string | null; terms_version: string | null; created_at: Date }>(
    'UPDATE reader_tokens SET used_at = now(), code_attempts = greatest(0, code_attempts - 1) WHERE token_hash = $1 AND used_at IS NULL RETURNING email, next_path, terms_version, created_at',
    [t.token_hash]
  )
  return used ? finishSignIn(used) : null
}

const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Create the account the first time, and record the terms version and the 18+ declaration. */
async function finishSignIn(t: { email: string; next_path: string | null; terms_version: string | null; created_at: Date }) {
  // Signed in: any other link or code still waiting for this address stops working, so an
  // older email that lingers in an inbox (or was forwarded) cannot be used later.
  await q('UPDATE reader_tokens SET used_at = now() WHERE email = $1 AND used_at IS NULL', [t.email])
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
    `SELECT c.id, c.story_id, s.data->>'h' AS story, c.headline_id, h.title AS headline, h.url AS headline_url, c.parent_id, c.body, c.status, c.created_at, c.edited_at, c.moderated_at, c.moderation_note, c.appeal, c.appealed_at
     FROM comments c LEFT JOIN stories s ON s.id = c.story_id LEFT JOIN headline_threads h ON h.id = c.headline_id WHERE c.reader_id = $1 ORDER BY c.created_at`,
    [readerId]
  )
  const blocks = await q('SELECT blocked_id FROM reader_blocks WHERE reader_id = $1', [readerId])
  const reports = await q("SELECT comment_id, reason, note, created_at FROM comment_reports WHERE reporter = $1 ORDER BY created_at", [`r:${readerId}`])
  const likes = await q('SELECT comment_id, at FROM comment_likes WHERE reader_id = $1 ORDER BY at', [readerId])
  // Saved stories and headlines, followed desks, For you's tuning and the streak (reader_state).
  const state = await q('SELECT kind, data, updated_at FROM reader_state WHERE reader_id = $1 ORDER BY kind', [readerId])
  // Their review of MirrorActu, the reviews they marked helpful and the ones they reported.
  const platformReviews = await exportReviews(readerId)
  return { exportedAt: new Date().toISOString(), profile: reader, comments, blockedReaders: blocks.map((b) => Number(b.blocked_id)), reports, likes, syncedState: state, platformReviews }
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
  // Their likes go with the account (ON DELETE); take them off the counts first.
  await q('UPDATE comments c SET like_count = greatest(0, c.like_count - 1) FROM comment_likes l WHERE l.comment_id = c.id AND l.reader_id = $1', [readerId])
  await q('DELETE FROM reader_tokens WHERE email = $1', [reader.email])
  // The log of emails sent to this address (kind, subject, when; never a body). The morning email
  // subscription is a separate record with its own unsubscribe link, and is left as it is.
  await q('DELETE FROM emails WHERE lower(recipient) = $1', [reader.email.toLowerCase()])
  // What they saved, follow and read (also removed with the row; said here so it is plain).
  await q('DELETE FROM reader_state WHERE reader_id = $1', [readerId])
  // Their review of MirrorActu, their helpful marks (taken off the counts) and their reports of reviews.
  await forgetReader(readerId)
  // Sessions, blocks and the link to the remaining comments go with the row (ON DELETE).
  await q('DELETE FROM readers WHERE id = $1', [readerId])
  await bump('comments')
  return true
}
