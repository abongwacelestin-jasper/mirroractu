/**
 * Comments on stories: what readers see, posting, and what moderators do.
 *
 *  - Two levels only. A reply to a reply is attached to the top comment and names the person
 *    it answers.
 *  - Pre-moderation: a new reader's comments, and every comment on a high-risk story, wait
 *    for a moderator. So does anything the filter holds (filter.ts).
 *  - Published comments are cached for 15 seconds and shared; a pending comment is never in a
 *    shared cache or on the bus, and only its author sees it.
 *  - When a comment appears or is taken down, pages showing that story are told its id
 *    (live.ts), never its text, and fetch the list again.
 */
import { createHash } from 'node:crypto'

import { publish } from '../bus'
import { bump } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { sendLater, siteUrl } from '../mail/send'
import * as T from '../mail/templates'
import type { Reader } from '../readers/session'

export const PAGE = 30
export const EDIT_MINUTES = 10

export type StoryRef = { id: string; slug: string; headline: string; tier: string; published: boolean; mode: 'open' | 'closed' | 'off' }

export async function storyByKey(key: string): Promise<StoryRef | null> {
  const r = await one("SELECT id, slug, data->>'h' AS h, tier, published, comments FROM stories WHERE slug = $1 OR id = $1", [key])
  return r ? { id: r.id, slug: r.slug, headline: r.h, tier: r.tier, published: r.published, mode: r.comments } : null
}

/** A keyed hash of the reader's address: the same address gives the same hash, but it cannot be turned back. */
export const ipHash = (ip: string) => createHash('sha256').update(`ip|${config.analyticsSalt}|${ip}`).digest('hex').slice(0, 32)

/** Tell pages showing this story that its comments changed, and drop the cached lists. */
export async function commentsChanged(storyId: string, id: number) {
  await bump('comments')
  publish('comments', { storyId, id })
}

/* ---------- What readers see ---------- */

export type PublicComment = {
  id: number
  parentId: number | null
  rootId: number | null
  body: string
  status: 'published' | 'removed' | 'deleted'
  createdAt: string
  editedAt: string | null
  author: { id: number; name: string; subscriber: boolean } | null
  /** For a reply to a reply: who it answers */
  replyTo: string | null
  replies?: PublicComment[]
  replyCount?: number
}

const AUTHOR = `r.id AS author_id, r.display_name AS author_name,
  EXISTS (SELECT 1 FROM subscribers s WHERE s.email = r.email AND s.status = 'confirmed') AS author_subscriber`

function toPublic(row: any): PublicComment {
  const shown = row.status === 'published'
  return {
    id: Number(row.id),
    parentId: row.parent_id ? Number(row.parent_id) : null,
    rootId: row.root_id ? Number(row.root_id) : null,
    // A removed or deleted comment that has replies stays as a marker, without its text or name.
    body: shown ? row.body : '',
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
    author: shown && row.author_id ? { id: Number(row.author_id), name: row.author_name ?? 'Reader', subscriber: !!row.author_subscriber } : null,
    replyTo: row.reply_to ?? null,
  }
}

/**
 * One page of a story's conversation: up to 30 top comments (newest or oldest first), each
 * with all its published replies, oldest first. `cursor` is the id of the last top comment
 * on the page before.
 */
export async function thread(storyId: string, sort: 'newest' | 'oldest', cursor?: number) {
  const newest = sort === 'newest'
  const tops = await q(
    `SELECT c.*, ${AUTHOR} FROM comments c LEFT JOIN readers r ON r.id = c.reader_id
     WHERE c.story_id = $1 AND c.parent_id IS NULL
       AND (c.status = 'published' OR (c.status IN ('removed', 'deleted') AND EXISTS (SELECT 1 FROM comments x WHERE x.root_id = c.id AND x.status = 'published')))
       AND ($2::bigint IS NULL OR ${newest ? 'c.id < $2' : 'c.id > $2'})
     ORDER BY c.id ${newest ? 'DESC' : 'ASC'} LIMIT ${PAGE + 1}`,
    [storyId, cursor ?? null]
  )
  const more = tops.length > PAGE
  const page = tops.slice(0, PAGE)
  const ids = page.map((t) => t.id)
  const replies = ids.length
    ? await q(
        `SELECT c.*, ${AUTHOR}, CASE WHEN c.parent_id <> c.root_id THEN (SELECT pr.display_name FROM comments p LEFT JOIN readers pr ON pr.id = p.reader_id WHERE p.id = c.parent_id) END AS reply_to
         FROM comments c LEFT JOIN readers r ON r.id = c.reader_id
         WHERE c.root_id = ANY($1) AND c.status = 'published' ORDER BY c.id ASC LIMIT 2000`,
        [ids]
      )
    : []
  const comments = page.map((t) => {
    const mine = replies.filter((r) => String(r.root_id) === String(t.id)).map(toPublic)
    return { ...toPublic(t), replies: mine, replyCount: mine.length }
  })
  const total = await one<{ n: string }>("SELECT count(*) AS n FROM comments WHERE story_id = $1 AND status = 'published'", [storyId])
  return { comments, total: Number(total?.n ?? 0), nextCursor: more ? Number(page[page.length - 1].id) : null }
}

/** Published comments per story, for story lists. */
export async function counts(storyIds: string[]) {
  const rows = await q<{ story_id: string; n: string }>("SELECT story_id, count(*) AS n FROM comments WHERE story_id = ANY($1) AND status = 'published' GROUP BY story_id", [storyIds])
  return Object.fromEntries(storyIds.map((id) => [id, Number(rows.find((r) => r.story_id === id)?.n ?? 0)]))
}

/** The author's own comments on a story that others cannot see yet (or any more). */
export async function mine(storyId: string, readerId: number) {
  const rows = await q(
    `SELECT c.id, c.parent_id, c.root_id, c.body, c.status, c.created_at, c.edited_at, c.moderation_note, c.appeal IS NOT NULL AS appealed
     FROM comments c WHERE c.story_id = $1 AND c.reader_id = $2 AND c.status IN ('pending', 'rejected', 'removed', 'published') ORDER BY c.id DESC LIMIT 100`,
    [storyId, readerId]
  )
  return rows.map(ownOut)
}

export const ownOut = (c: any) => ({
  id: Number(c.id),
  parentId: c.parent_id ? Number(c.parent_id) : null,
  rootId: c.root_id ? Number(c.root_id) : null,
  body: c.body,
  status: c.status,
  createdAt: new Date(c.created_at).toISOString(),
  editedAt: c.edited_at ? new Date(c.edited_at).toISOString() : null,
  /** Only for the author: why it was rejected or removed */
  reason: c.status === 'rejected' || c.status === 'removed' ? (c.moderation_note ?? null) : null,
  appealed: !!c.appealed,
  canEdit: (c.status === 'pending' || c.status === 'published') && Date.now() - new Date(c.created_at).getTime() < EDIT_MINUTES * 60000,
})

/* ---------- Posting ---------- */

/** Null if the reader may post now, otherwise the reason, fit to show them. */
export async function postingLimit(reader: Reader, body: string): Promise<string | null> {
  const r = await one<{ s30: string; h1: string; d1: string; same: string }>(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '30 seconds') AS s30,
            count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS h1,
            count(*) FILTER (WHERE created_at > now() - interval '1 day') AS d1,
            count(*) FILTER (WHERE created_at > now() - interval '1 day' AND lower(body) = lower($2)) AS same
     FROM comments WHERE reader_id = $1`,
    [reader.id, body]
  )
  if (Number(r?.same) > 0) return 'You have already posted this comment.'
  if (Number(r?.s30) >= 1) return 'Wait half a minute between comments.'
  if (Number(r?.h1) >= 10) return 'You have posted 10 comments in the last hour. Try again later.'
  const daily = reader.trust === 'new' ? 5 : 40
  if (Number(r?.d1) >= daily) return `You have reached today’s limit of ${daily} comments. Try again tomorrow.`
  return null
}

/** Why a comment waits for a moderator, beyond the filter's own reasons. */
export function holdReasons(reader: Reader, story: StoryRef) {
  const reasons: string[] = []
  if (reader.trust !== 'trusted') reasons.push('new_reader')
  if (story.tier === 'high') reasons.push('high_tier')
  return reasons
}

/** Tidy what was typed: one line ending, no more than one empty line in a row, no edge space. */
export const tidy = (body: string) => body.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '').replace(/\n{3,}/g, '\n\n').trim()

/* ---------- Reports ---------- */

/** A report from a reader or visitor. Enough different reporters send a published comment back to the queue. */
export async function report(commentId: number, reporter: string, reason: string, note?: string) {
  const added = await one('INSERT INTO comment_reports (comment_id, reporter, reason, note) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING comment_id', [commentId, reporter, reason, note || null])
  if (!added) return
  const c = await one<{ story_id: string; status: string; report_count: number }>('UPDATE comments SET report_count = report_count + 1 WHERE id = $1 RETURNING story_id, status, report_count', [commentId])
  if (c && c.status === 'published' && c.report_count >= config.commentsReportsToHide) {
    await q("UPDATE comments SET status = 'pending', hold_reasons = array_append(array_remove(hold_reasons, 'reported'), 'reported') WHERE id = $1", [commentId])
    await commentsChanged(c.story_id, commentId)
  }
  publish('moderation')
}

/* ---------- Moderation ---------- */

export type ModAction = 'approve' | 'reject' | 'remove' | 'restore'

/** Which statuses each action applies to, and what it makes them. */
const MOVES: Record<ModAction, { from: string[]; to: string }> = {
  approve: { from: ['pending'], to: 'published' },
  reject: { from: ['pending'], to: 'rejected' },
  remove: { from: ['published'], to: 'removed' },
  restore: { from: ['rejected', 'removed'], to: 'published' },
}

/**
 * Apply a moderator's decision to several comments. Returns how many changed. Authors of
 * rejected or removed comments are told why by email, with a link to appeal; authors whose
 * comment is restored are told too. Trust follows: approvals earn it, two rejections lose it.
 */
export async function moderate(ids: number[], action: ModAction, note: string | null, staffId: number) {
  const move = MOVES[action]
  const rows = await q(
    `UPDATE comments c SET status = $2, moderated_at = now(), moderated_by = $3, moderation_note = CASE WHEN $2 IN ('rejected', 'removed') THEN $4 ELSE c.moderation_note END,
       report_count = CASE WHEN $2 = 'published' THEN 0 ELSE c.report_count END
     WHERE c.id = ANY($1) AND c.status = ANY($5)
     RETURNING c.id, c.story_id, c.reader_id, c.body, c.appeal IS NOT NULL AS appealed`,
    [ids, move.to, staffId, note, move.from]
  )
  if (!rows.length) return { changed: 0, stories: [] as string[] }
  // A restored or approved comment starts clean: old reports no longer count against it.
  if (move.to === 'published') await q('DELETE FROM comment_reports WHERE comment_id = ANY($1)', [rows.map((r) => r.id)])

  const byReader = new Map<number, number>()
  for (const r of rows) if (r.reader_id) byReader.set(Number(r.reader_id), (byReader.get(Number(r.reader_id)) ?? 0) + 1)
  for (const [readerId, n] of byReader) {
    if (action === 'approve' || action === 'restore') {
      await q(
        `UPDATE readers r SET approved_count = approved_count + $2::int,
           trust = CASE WHEN approved_count + $2::int >= CASE WHEN EXISTS (SELECT 1 FROM subscribers s WHERE s.email = r.email AND s.status = 'confirmed') THEN $3::int ELSE $4::int END THEN 'trusted' ELSE trust END
         WHERE id = $1`,
        [readerId, n, config.commentsTrustAfterSubscriber, config.commentsTrustAfter]
      )
    } else {
      // Two rejections and the reader's comments wait for a moderator again, from scratch.
      await q(
        `UPDATE readers SET rejected_count = CASE WHEN rejected_count + $2::int >= 2 THEN 0 ELSE rejected_count + $2::int END,
           approved_count = CASE WHEN rejected_count + $2::int >= 2 THEN 0 ELSE approved_count END,
           trust = CASE WHEN rejected_count + $2::int >= 2 THEN 'new' ELSE trust END
         WHERE id = $1`,
        [readerId, n]
      )
    }
  }

  // Tell the authors. The email repeats a short piece of their own comment, so they know which one.
  const authors = await q<{ id: string; email: string }>('SELECT id, email FROM readers WHERE id = ANY($1)', [[...byReader.keys()]])
  const stories = await q<{ id: string; slug: string; h: string }>("SELECT id, slug, data->>'h' AS h FROM stories WHERE id = ANY($1)", [[...new Set(rows.map((r) => r.story_id))]])
  for (const r of rows) {
    const to = authors.find((a) => String(a.id) === String(r.reader_id))?.email
    const story = stories.find((s) => s.id === r.story_id)
    if (!to || !story) continue
    const excerpt = r.body.length > 160 ? `${r.body.slice(0, 157)}…` : r.body
    const storyUrl = `${siteUrl()}/story/${story.slug}`
    if (action === 'reject' || action === 'remove') {
      sendLater({ to, kind: `comment.${action === 'reject' ? 'rejected' : 'removed'}`, mail: T.commentModerated({ site: siteUrl() }, { outcome: action === 'reject' ? 'rejected' : 'removed', reason: note ?? '', excerpt, storyTitle: story.h, storyUrl, appealUrl: `${siteUrl()}/account?appeal=${r.id}`, canAppeal: !r.appealed }) })
    } else if (action === 'restore') {
      sendLater({ to, kind: 'comment.restored', mail: T.commentRestored({ site: siteUrl() }, { excerpt, storyTitle: story.h, storyUrl }) })
    }
  }

  // Readers see the change only if a published comment appeared or went.
  const visible = action === 'approve' || action === 'restore' || action === 'remove'
  const changedStories = [...new Set(rows.map((r) => r.story_id as string))]
  if (visible) {
    await bump('comments')
    for (const r of rows) publish('comments', { storyId: r.story_id, id: Number(r.id) })
  }
  publish('moderation')
  return { changed: rows.length, stories: changedStories }
}

/* ---------- Housekeeping, run every hour by index.ts ---------- */

export async function commentsHousekeeping() {
  // Addresses kept for abuse checks are forgotten after 90 days.
  await q("UPDATE comments SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < now() - interval '90 days'")
  await q("DELETE FROM reader_tokens WHERE expires_at < now() - interval '1 day'")
  await q('DELETE FROM reader_sessions WHERE expires_at < now()')
  // A comment its author deleted keeps its text 30 days for abuse reports, then loses it.
  await q("UPDATE comments SET body = '[deleted]', appeal = NULL WHERE status = 'deleted' AND body <> '[deleted]' AND coalesce(edited_at, created_at) < now() - interval '30 days'")
}

export function startCommentsHousekeeping() {
  const run = () => commentsHousekeeping().catch((e) => console.warn('Comments housekeeping failed', e?.message ?? e))
  setTimeout(run, 60000).unref()
  setInterval(run, 3600_000).unref()
}
