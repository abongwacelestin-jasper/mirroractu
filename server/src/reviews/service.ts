/**
 * Readers' reviews and ratings of MirrorActu itself (contract: src/live/reviewsApi.ts).
 *
 *  - Real reviews only. Nothing here creates, seeds or invents a review or a rating: every row was
 *    written by a signed-in reader. With no reviews the summary says so (count 0, average null).
 *  - One review per reader account: writing again changes it (edited_at is set).
 *  - A rating without words is published at once. Words go through the same first look as comments
 *    (comments/filter.ts): refused outright for words the guidelines never allow; held for a
 *    moderator for links, addresses, phone numbers, shouting, insults and the newsroom's own terms,
 *    and, only when pre-moderation is switched on (COMMENTS_PREMODERATION, as with comments),
 *    whenever the reader is not yet trusted. Otherwise words the filter lets through are published at
 *    once. A held review is 'pending': only
 *    its author sees it, and its rating is not counted until a moderator publishes it.
 *  - Only published reviews are counted, listed or cached. Readers' emails and account ids never
 *    leave the server: a review carries its own id and the display name its author chose, or null.
 *  - Enough different reporters send a published review with words back to the moderators, exactly
 *    as for comments (COMMENTS_REPORTS_TO_HIDE; visitors who are not signed in count once together).
 */
import { z } from 'zod'

import type { Review, ReviewAspect, ReviewInput, ReviewPage, ReviewSummary } from '../../../src/live/reviewsApi'

import { publish } from '../bus'
import { bump, cached } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { checkComment } from '../comments/filter'
import { tidy } from '../comments/service'
import type { Reader } from '../readers/session'

export const ASPECTS: readonly ReviewAspect[] = ['trust', 'freshness', 'design', 'speed']
export const TEXT_MAX = 1000
export const REPLY_MAX = 1000
export const PAGE_DEFAULT = 10
export const PAGE_MAX = 30
/** The fewest real, published ratings before the reviews page tells search engines an average (seo.ts). */
export const MIN_FOR_STRUCTURED_DATA = 5

export type Status = 'published' | 'pending' | 'hidden'
export type Sort = 'helpful' | 'newest' | 'highest' | 'lowest'
export const SORTS: readonly Sort[] = ['helpful', 'newest', 'highest', 'lowest']

/* ---------- What a reader may send ---------- */

const stars = z.number().int().min(1).max(5)
const inputSchema = z.object({
  rating: stars,
  // Only the contract's aspects; anything else is a mistake worth saying, not something to keep.
  aspects: z.object({ trust: stars.nullish(), freshness: stars.nullish(), design: stars.nullish(), speed: stars.nullish() }).strict().nullish(),
  // Tidied first (control and invisible direction characters out, edges trimmed), then measured.
  text: z.string().max(4000).transform(tidy).pipe(z.string().max(TEXT_MAX, `Keep it under ${TEXT_MAX.toLocaleString('en-GB')} characters.`)).nullish(),
})

export type CleanInput = { rating: number; aspects: Partial<Record<ReviewAspect, number>>; text: string }

/** A reader's review as it will be stored, or what is wrong with it in words fit to show them. */
export function cleanInput(body: unknown): { ok: true; value: CleanInput } | { ok: false; error: string } {
  const p = inputSchema.safeParse(body ?? {})
  if (!p.success) {
    const issue = p.error.issues[0]
    const field = issue?.path[0]
    if (field === 'rating') return { ok: false, error: 'Choose a rating from 1 to 5 stars.' }
    if (field === 'aspects') return { ok: false, error: 'Each rating is a whole number from 1 to 5, for trust, freshness, design or speed.' }
    if (field === 'text') return { ok: false, error: issue?.code === 'too_big' ? `Keep it under ${TEXT_MAX.toLocaleString('en-GB')} characters.` : 'Write your review as plain text.' }
    return { ok: false, error: 'Bad request.' }
  }
  const aspects: Partial<Record<ReviewAspect, number>> = {}
  for (const a of ASPECTS) {
    const v = p.data.aspects?.[a]
    if (typeof v === 'number') aspects[a] = v
  }
  return { ok: true, value: { rating: p.data.rating, aspects, text: p.data.text ?? '' } }
}

/**
 * Whether a review written now is published or waits for a moderator, and why.
 *   - Taken down by staff before: a moderator looks again, whatever it now says.
 *   - No words: published. There is nothing to moderate in a rating.
 *   - Words already public and unchanged (only the stars moved): stays published.
 *   - Already waiting: keeps waiting, as an edited comment does.
 *   - Otherwise the filter's reasons, and 'new_reader' when `trusted` is false (the caller passes true
 *     for every reader unless pre-moderation is switched on).
 */
export function decideStatus(p: { previous: Status | null; previousText: string; previousReasons?: string[]; text: string; filterReasons: string[]; trusted: boolean }): { status: Status; reasons: string[] } {
  if (p.previous === 'hidden') return { status: 'pending', reasons: ['was_hidden'] }
  if (!p.text) return { status: 'published', reasons: [] }
  if (p.previous === 'published' && p.text === p.previousText) return { status: 'published', reasons: [] }
  const reasons = [...p.filterReasons, ...(p.trusted ? [] : ['new_reader'])]
  if (p.previous === 'pending') return { status: 'pending', reasons: [...new Set([...(p.previousReasons ?? []), ...reasons])] }
  return reasons.length ? { status: 'pending', reasons } : { status: 'published', reasons: [] }
}

/* ---------- Paging ---------- */

/** Where a page ended: whether that review had words, the order's own key, and its id. */
export type Cursor = { t: 0 | 1; k: number; id: number }

export const encodeCursor = (c: Cursor) => Buffer.from(`${c.t}.${c.k}.${c.id}`).toString('base64url')
export function decodeCursor(s: string): Cursor | null {
  if (!s || s.length > 80) return null
  const m = /^([01])\.(-?\d{1,10})\.(\d{1,15})$/.exec(Buffer.from(s, 'base64url').toString('utf8'))
  return m ? { t: Number(m[1]) as 0 | 1, k: Number(m[2]), id: Number(m[3]) } : null
}

/** Each order's key, as SQL and from a row. Constants, never anything a reader sent. Larger comes first. */
const KEY_SQL: Record<Sort, string> = { helpful: 'v.helpful_count', newest: '0::int', highest: 'v.rating', lowest: '-v.rating' }
export const keyOf = (sort: Sort, r: { helpful: number; rating: number }) => (sort === 'helpful' ? r.helpful : sort === 'highest' ? r.rating : sort === 'lowest' ? -r.rating : 0)

/* ---------- A review as it leaves the server ---------- */

type Row = {
  id: string | number
  rating: number
  aspects: unknown
  text: string
  country: string | null
  status: Status
  helpful_count: number
  created_at: Date | string
  edited_at: Date | string | null
  staff_reply: string | null
  staff_reply_at: Date | string | null
  author: string | null
}

const iso = (d: Date | string) => new Date(d).toISOString()
const cleanAspects = (raw: unknown) => {
  const out: Partial<Record<ReviewAspect, number>> = {}
  if (raw && typeof raw === 'object') for (const a of ASPECTS) {
    const v = (raw as Record<string, unknown>)[a]
    if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5) out[a] = v
  }
  return out
}

/** Exactly the contract's fields. `own` adds the status, for the author only. */
export function toReview(r: Row, o: { own?: boolean } = {}): Review {
  const aspects = cleanAspects(r.aspects)
  return {
    id: String(r.id),
    rating: Number(r.rating),
    ...(Object.keys(aspects).length ? { aspects } : {}),
    text: r.text ?? '',
    author: r.author || null,
    country: r.country ?? null,
    createdAt: iso(r.created_at),
    editedAt: r.edited_at ? iso(r.edited_at) : null,
    helpful: Number(r.helpful_count ?? 0),
    reply: r.staff_reply && r.staff_reply_at ? { text: r.staff_reply, at: iso(r.staff_reply_at) } : null,
    ...(o.own ? { status: r.status } : {}),
  }
}

const COLUMNS = `v.id, v.rating, v.aspects, v.text, v.country, v.status, v.helpful_count, v.created_at, v.edited_at, v.staff_reply, v.staff_reply_at, r.display_name AS author`
const FROM = 'FROM platform_reviews v JOIN readers r ON r.id = v.reader_id'

/** Published reviews changed: the cached summary and lists are out of date. */
export const reviewsChanged = () => bump('reviews')

/* ---------- Summary ---------- */

/** Counted afresh from published reviews. Exported for the check; routes use summary(). */
export async function computeSummary(): Promise<ReviewSummary> {
  const r = await one<Record<string, string | null>>(
    `SELECT count(*) AS n, round(avg(rating), 1) AS average, count(*) FILTER (WHERE text <> '') AS with_text,
       ${[1, 2, 3, 4, 5].map((s) => `count(*) FILTER (WHERE rating = ${s}) AS s${s}`).join(', ')},
       ${ASPECTS.map((a) => `round(avg((aspects->>'${a}')::numeric), 1) AS ${a}_avg, count(aspects->>'${a}') AS ${a}_n`).join(', ')}
     FROM platform_reviews WHERE status = 'published'`
  )
  const count = Number(r?.n ?? 0)
  const aspects: ReviewSummary['aspects'] = {}
  for (const a of ASPECTS) if (Number(r?.[`${a}_n`] ?? 0) > 0) aspects[a] = { average: Number(r![`${a}_avg`]), count: Number(r![`${a}_n`]) }
  return {
    count,
    // No reviews, no number: never a placeholder average.
    average: count ? Number(r!.average) : null,
    distribution: [1, 2, 3, 4, 5].map((s) => Number(r?.[`s${s}`] ?? 0)) as ReviewSummary['distribution'],
    aspects,
    withText: Number(r?.with_text ?? 0),
    updatedAt: new Date().toISOString(),
  }
}

/** Shared and kept for half a minute; any change to a published review drops it at once. */
export const summary = () => cached('reviews', 'summary', 30, computeSummary)

/* ---------- The public list ---------- */

/** One page of published reviews: those with words first, then in the order asked for. */
export async function listPage(sort: Sort, before: Cursor | null, limit: number): Promise<ReviewPage> {
  const n = Math.min(Math.max(1, Math.floor(limit) || PAGE_DEFAULT), PAGE_MAX)
  const key = KEY_SQL[sort]
  const rows = await q<Row>(
    `SELECT ${COLUMNS} ${FROM}
     WHERE v.status = 'published' AND ($1::int IS NULL OR ((v.text <> '')::int, ${key}, v.id) < ($1::int, $2::int, $3::bigint))
     ORDER BY (v.text <> '') DESC, ${key} DESC, v.id DESC LIMIT ${n + 1}`,
    [before?.t ?? null, before?.k ?? null, before?.id ?? null]
  )
  const page = rows.slice(0, n).map((r) => toReview(r))
  const last = page[page.length - 1]
  return { reviews: page, next: rows.length > n && last ? encodeCursor({ t: last.text ? 1 : 0, k: keyOf(sort, last), id: Number(last.id) }) : null }
}

export const cachedPage = (sort: Sort, before: string, limit: number) => cached('reviews', `list:${sort}:${before}:${limit}`, 15, () => listPage(sort, before ? decodeCursor(before) : null, limit))

/** Which of these reviews the reader marked helpful. */
export async function helpfulMarks(readerId: number, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const rows = await q<{ review_id: string }>('SELECT review_id FROM platform_review_helpful WHERE reader_id = $1 AND review_id = ANY($2::bigint[])', [readerId, ids])
  return new Set(rows.map((r) => String(r.review_id)))
}

/* ---------- The reader's own review ---------- */

export async function myReview(readerId: number): Promise<Review | null> {
  const r = await one<Row>(`SELECT ${COLUMNS} ${FROM} WHERE v.reader_id = $1`, [readerId])
  return r ? toReview(r, { own: true }) : null
}

export type SaveResult = { review: Review } | { error: string; status: number; code?: string }

/** Write the reader's review, or change the one they have. */
export async function saveReview(reader: Pick<Reader, 'id' | 'trust'>, input: CleanInput, country: string | null): Promise<SaveResult> {
  const check = input.text ? await checkComment(input.text) : { verdict: 'publish' as const, reasons: [] as string[] }
  if (check.verdict === 'reject') return { error: 'This review cannot be posted: it contains words our community guidelines do not allow.', status: 400, code: 'rejected' }
  const prev = await one<{ status: Status; text: string; hold_reasons: string[] }>('SELECT status, text, hold_reasons FROM platform_reviews WHERE reader_id = $1', [reader.id])
  const { status, reasons } = decideStatus({ previous: prev?.status ?? null, previousText: prev?.text ?? '', previousReasons: prev?.hold_reasons, text: input.text, filterReasons: check.reasons, trusted: reader.trust === 'trusted' || !config.commentsPremoderation })
  await q(
    `INSERT INTO platform_reviews (reader_id, rating, aspects, text, country, status, hold_reasons) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)
     ON CONFLICT (reader_id) DO UPDATE SET rating = EXCLUDED.rating, aspects = EXCLUDED.aspects, text = EXCLUDED.text, country = coalesce(EXCLUDED.country, platform_reviews.country),
       status = EXCLUDED.status, hold_reasons = EXCLUDED.hold_reasons, edited_at = now(),
       -- A review published again without its words starts clean: the reports were about the words.
       report_count = CASE WHEN EXCLUDED.status = 'published' AND EXCLUDED.text = '' THEN 0 ELSE platform_reviews.report_count END`,
    [reader.id, input.rating, JSON.stringify(input.aspects), input.text, country, status, reasons]
  )
  if (status === 'published' && !input.text) await q('DELETE FROM platform_review_reports WHERE review_id = (SELECT id FROM platform_reviews WHERE reader_id = $1)', [reader.id])
  // Readers see a change only if a published review appeared, changed or went.
  if (status === 'published' || prev?.status === 'published') await reviewsChanged()
  // Staff hear that the queue grew. The words are not sent.
  if (status === 'pending') publish('moderation')
  return { review: (await myReview(reader.id))! }
}

/** The reader takes their review back: it is deleted, with its helpful marks and reports. */
export async function deleteReview(readerId: number) {
  const gone = await one<{ status: Status }>('DELETE FROM platform_reviews WHERE reader_id = $1 RETURNING status', [readerId])
  if (!gone) return false
  if (gone.status === 'published') await reviewsChanged()
  else publish('moderation')
  return true
}

/* ---------- Helpful ---------- */

/** Mark a published review helpful, or take the mark back if it is there. Never your own. */
export async function toggleHelpful(reviewId: number, readerId: number): Promise<{ helpful: number; mine: boolean } | { error: 'gone' | 'own' }> {
  const v = await one<{ reader_id: string; status: Status }>('SELECT reader_id, status FROM platform_reviews WHERE id = $1', [reviewId])
  if (!v || v.status !== 'published') return { error: 'gone' }
  if (String(v.reader_id) === String(readerId)) return { error: 'own' }
  // One statement each way, so two taps at once cannot count twice.
  const off = await one<{ helpful_count: number }>(
    `WITH del AS (DELETE FROM platform_review_helpful WHERE review_id = $1 AND reader_id = $2 RETURNING 1)
     UPDATE platform_reviews SET helpful_count = greatest(0, helpful_count - 1) WHERE id = $1 AND EXISTS (SELECT 1 FROM del) RETURNING helpful_count`,
    [reviewId, readerId]
  )
  if (off) {
    await reviewsChanged()
    return { helpful: Number(off.helpful_count), mine: false }
  }
  const on = await one<{ helpful_count: number }>(
    `WITH ins AS (INSERT INTO platform_review_helpful (review_id, reader_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1)
     UPDATE platform_reviews SET helpful_count = helpful_count + (SELECT count(*) FROM ins)::int WHERE id = $1 RETURNING helpful_count`,
    [reviewId, readerId]
  )
  await reviewsChanged()
  return { helpful: Number(on?.helpful_count ?? 0), mine: true }
}

/* ---------- Reports ---------- */

/**
 * A report from a reader ("r:<id>") or a visitor ("v:<daily hash>"); one per reporter per review.
 * Enough different reporters send a published review with words back to the moderators. Who counts
 * is the same as for comments: each signed-in reader once, all visitors together once.
 */
export async function reportReview(reviewId: number, reporter: string, reason: string, toHide = config.commentsReportsToHide): Promise<'ok' | 'gone'> {
  const v = await one<{ status: Status }>('SELECT status FROM platform_reviews WHERE id = $1', [reviewId])
  if (!v || v.status !== 'published') return 'gone'
  const added = await one('INSERT INTO platform_review_reports (review_id, reporter, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING review_id', [reviewId, reporter, reason])
  if (!added) return 'ok'
  await q('UPDATE platform_reviews SET report_count = report_count + 1 WHERE id = $1', [reviewId])
  const weight = await one<{ n: number }>("SELECT (count(*) FILTER (WHERE reporter LIKE 'r:%') + CASE WHEN bool_or(reporter NOT LIKE 'r:%') THEN 1 ELSE 0 END)::int AS n FROM platform_review_reports WHERE review_id = $1", [reviewId])
  if (Number(weight?.n ?? 0) >= toHide) {
    // A rating without words has nothing for a moderator to read: it is only flagged, never held.
    const held = await one("UPDATE platform_reviews SET status = 'pending', hold_reasons = array_append(array_remove(hold_reasons, 'reported'), 'reported') WHERE id = $1 AND status = 'published' AND text <> '' RETURNING id", [reviewId])
    if (held) await reviewsChanged()
  }
  publish('moderation')
  return 'ok'
}

/* ---------- Staff ---------- */

export const QUEUES = ['pending', 'reported', 'published', 'hidden'] as const

/** The reviews in one tab of the dashboard, with who wrote each, and how many wait in each tab. */
export async function reviewQueue(p: { status: (typeof QUEUES)[number]; limit: number }) {
  const where = p.status === 'reported' ? "$1::text = 'reported' AND v.report_count > 0 AND v.status IN ('pending', 'published')" : 'v.status = $1'
  const reviews = await q(
    `SELECT v.id::int AS id, v.rating, v.aspects, v.text, v.country, v.status, v.hold_reasons, v.helpful_count, v.report_count, v.created_at, v.edited_at, v.staff_reply, v.staff_reply_at, v.moderated_at,
       u.name AS moderated_by_name, r.id::int AS reader_id, r.display_name AS reader_name, r.email AS reader_email, r.status AS reader_status, r.trust AS reader_trust,
       (SELECT coalesce(json_agg(json_build_object('reason', x.reason, 'at', x.created_at) ORDER BY x.created_at), '[]') FROM platform_review_reports x WHERE x.review_id = v.id) AS reports
     FROM platform_reviews v JOIN readers r ON r.id = v.reader_id LEFT JOIN users u ON u.id = v.moderated_by
     WHERE ${where} ORDER BY ${p.status === 'pending' ? 'coalesce(v.edited_at, v.created_at) ASC' : 'v.id DESC'} LIMIT $2`,
    [p.status, p.limit]
  )
  const c = await one(`SELECT count(*) FILTER (WHERE status = 'pending') AS pending, count(*) FILTER (WHERE status = 'published') AS published, count(*) FILTER (WHERE status = 'hidden') AS hidden,
      count(*) FILTER (WHERE report_count > 0 AND status IN ('pending', 'published')) AS reported FROM platform_reviews`)
  return { reviews, counts: { pending: Number(c?.pending ?? 0), reported: Number(c?.reported ?? 0), published: Number(c?.published ?? 0), hidden: Number(c?.hidden ?? 0) } }
}

/** A moderator publishes a review or takes it down. A published review starts clean of reports. */
export async function setStatus(id: number, status: 'published' | 'hidden', staffId: number) {
  const row = await one<{ id: string }>(
    `UPDATE platform_reviews SET status = $2, moderated_at = now(), moderated_by = $3, hold_reasons = '{}', report_count = CASE WHEN $2 = 'published' THEN 0 ELSE report_count END
     WHERE id = $1 AND status <> $2 RETURNING id`,
    [id, status, staffId]
  )
  if (!row) return false
  if (status === 'published') await q('DELETE FROM platform_review_reports WHERE review_id = $1', [id])
  await reviewsChanged()
  publish('moderation')
  return true
}

/** MirrorActu's reply under a review, shown with it. Empty text takes the reply away. */
export async function setReply(id: number, text: string) {
  const row = await one<{ status: Status }>('UPDATE platform_reviews SET staff_reply = $2, staff_reply_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END WHERE id = $1 RETURNING status', [id, text || null])
  if (!row) return false
  if (row.status === 'published') await reviewsChanged()
  return true
}

/* ---------- With the account ---------- */

/** Everything about reviews in a reader's account export. */
export async function exportReviews(readerId: number) {
  const review = await one(
    'SELECT id, rating, aspects, text, country, status, helpful_count, created_at, edited_at, staff_reply, staff_reply_at FROM platform_reviews WHERE reader_id = $1',
    [readerId]
  )
  const helpful = await q('SELECT review_id, at FROM platform_review_helpful WHERE reader_id = $1 ORDER BY at', [readerId])
  const reports = await q('SELECT review_id, reason, created_at FROM platform_review_reports WHERE reporter = $1 ORDER BY created_at', [`r:${readerId}`])
  return { review: review ?? null, markedHelpful: helpful, reports }
}

/** Before a reader's account row goes: their review, their helpful marks (off the counts first) and their reports. */
export async function forgetReader(readerId: number) {
  await q('UPDATE platform_reviews v SET helpful_count = greatest(0, v.helpful_count - 1) FROM platform_review_helpful h WHERE h.review_id = v.id AND h.reader_id = $1', [readerId])
  await q('DELETE FROM platform_review_helpful WHERE reader_id = $1', [readerId])
  await q('DELETE FROM platform_review_reports WHERE reporter = $1', [`r:${readerId}`])
  await q('DELETE FROM platform_reviews WHERE reader_id = $1', [readerId])
  await reviewsChanged()
}

export type { Review, ReviewInput, ReviewPage, ReviewSummary }
