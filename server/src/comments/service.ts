/**
 * Comments: what readers see, posting, likes, and what moderators do.
 *
 *  - A comment belongs to one page: one of our stories (/story/<slug>) or a headline from another
 *    outlet (/news/<id>, a "headline thread"). `Target` is that page, whichever kind it is.
 *  - Real reply trees. parent_id is the comment answered, at any depth; root_id is the top
 *    comment of the thread, so one query loads a whole thread. A removed, deleted or held comment
 *    that still has published replies under it stays as a marker, without its text or name.
 *  - Pre-moderation: a new reader's comments, and every comment on a high-risk story, wait
 *    for a moderator. So does anything the filter holds (filter.ts).
 *  - Published comments are cached for 15 seconds and shared; a pending comment is never in a
 *    shared cache or on the bus, and only its author sees it.
 *  - When a comment appears or is taken down, pages showing that page are told its id
 *    (live.ts), never its text, and fetch the list again. The live key is the story's id, or
 *    "h:<id>" for a headline thread.
 */
import { createHash } from 'node:crypto'

import { publish } from '../bus'
import { bump } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { findItem } from '../headlines/engine'
import { cleanItems, isItemId } from '../headlines/lists'
import { sendLater, siteUrl } from '../mail/send'
import * as T from '../mail/templates'
import type { Reader } from '../readers/session'
import { blockedTerms } from '../webtrends/engine'

export const PAGE = 30
export const EDIT_MINUTES = 10
/** Replies loaded with one page of top comments, at most. */
const REPLIES_MAX = 3000

export type Mode = 'open' | 'closed' | 'off'
export type StoryRef = { id: string; slug: string; headline: string; tier: string; published: boolean; mode: Mode }

/** The page a conversation is on: one of our stories, or a headline from another outlet. */
export type Target = {
  kind: 'story' | 'headline'
  /** The story's id, or the headline's 16-character id */
  id: string
  /** What live.ts and the page's {t:'watch'} call it */
  live: string
  title: string
  /** The page on our site */
  path: string
  /** For a headline: the outlet's name and its article's address */
  outlet: string | null
  url: string | null
  tier: string
  mode: Mode
  /** A story that is not published has no conversation to show */
  available: boolean
}

export const liveKey = (kind: Target['kind'], id: string) => (kind === 'story' ? id : `h:${id}`)
/** The live key of a comment row (story_id or headline_id set, never both). */
export const liveKeyOf = (row: { story_id?: string | null; headline_id?: string | null }) => (row.story_id ? row.story_id : `h:${row.headline_id}`)
/** The column a target's comments are filed under. A constant, never anything a reader sent. */
const col = (t: Pick<Target, 'kind'>) => (t.kind === 'story' ? 'story_id' : 'headline_id')

/**
 * Which page a new comment belongs to, as the two columns: exactly one is set. Mirrors the
 * comments_one_target constraint (migration 019); exported for the check script.
 */
export function targetColumns(t: Pick<Target, 'kind' | 'id'>): { story_id: string | null; headline_id: string | null } {
  if (t.kind === 'headline') {
    if (!isItemId(t.id)) throw new Error('A headline thread needs a 16-character id')
    return { story_id: null, headline_id: t.id }
  }
  if (!t.id) throw new Error('A story comment needs a story')
  return { story_id: t.id, headline_id: null }
}

export async function storyByKey(key: string): Promise<StoryRef | null> {
  const r = await one("SELECT id, slug, data->>'h' AS h, tier, published, comments FROM stories WHERE slug = $1 OR id = $1", [key])
  return r ? { id: r.id, slug: r.slug, headline: r.h, tier: r.tier, published: r.published, mode: r.comments } : null
}

export async function storyTarget(key: string): Promise<Target | null> {
  const s = await storyByKey(key)
  return s ? { kind: 'story', id: s.id, live: s.id, title: s.headline, path: `/story/${s.slug}`, outlet: null, url: null, tier: s.tier, mode: s.mode, available: s.published } : null
}

/**
 * A headline's thread: the headline as it is kept now (findItem, which falls back to the thread's
 * own copy once the headline itself is gone), and whether its comments are open.
 */
export async function headlineTarget(id: string): Promise<Target | null> {
  if (!isItemId(id)) return null
  const [item, thread] = await Promise.all([findItem(id), one<{ comments: Mode }>('SELECT comments FROM headline_threads WHERE id = $1', [id])])
  if (!item) return null
  return { kind: 'headline', id, live: liveKey('headline', id), title: item.title, path: `/news/${id}`, outlet: item.source.name ?? null, url: item.url, tier: 'normal', mode: thread?.comments ?? 'open', available: true }
}

/** Keep a copy of the headline a discussion is about, so the discussion outlives the headline's 14 days. */
export async function ensureHeadlineThread(id: string) {
  const item = await findItem(id)
  if (!item) return false
  await q(
    `INSERT INTO headline_threads (id, title, url, source_name, source_url, published_at, lang, country) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title`,
    [id, item.title.slice(0, 400), item.url.slice(0, 1000), item.source.name?.slice(0, 200) ?? null, item.source.url?.slice(0, 1000) ?? null, item.publishedAt, item.lang?.slice(0, 12) ?? null, item.country?.slice(0, 3) ?? null]
  )
  return true
}

/** A keyed hash of the reader's address: the same address gives the same hash, but it cannot be turned back. */
export const ipHash = (ip: string) => createHash('sha256').update(`ip|${config.analyticsSalt}|${ip}`).digest('hex').slice(0, 32)

/** Tell pages showing this conversation that its comments changed, and drop the cached lists. */
export async function commentsChanged(live: string, id: number) {
  await bump('comments')
  publish('comments', { storyId: live, id })
}

/* ---------- What readers see ---------- */

export type PublicComment = {
  id: number
  parentId: number | null
  rootId: number | null
  body: string
  /** held: back with a moderator after reports, while replies under it stay */
  status: 'published' | 'removed' | 'deleted' | 'held'
  createdAt: string
  editedAt: string | null
  author: { id: number; name: string; subscriber: boolean } | null
  /** Who it answers (the parent's display name), for replies */
  replyTo: string | null
  likes: number
  /** Top comments: every published reply under it, at any depth, oldest first (build the tree with parentId) */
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
    // A removed, deleted or held comment that has replies stays as a marker, without its text or name.
    body: shown ? row.body : '',
    status: row.status === 'pending' ? 'held' : row.status,
    createdAt: new Date(row.created_at).toISOString(),
    editedAt: shown && row.edited_at ? new Date(row.edited_at).toISOString() : null,
    author: shown && row.author_id ? { id: Number(row.author_id), name: row.author_name ?? 'Reader', subscriber: !!row.author_subscriber } : null,
    replyTo: row.reply_to ?? null,
    likes: shown ? Number(row.like_count ?? 0) : 0,
  }
}

type TreeRow = { id: string | number; parent_id: string | number | null; status: string }

/**
 * The replies of one thread readers may see: every published one, and a marker for a comment
 * that is not published (any more) only where a published reply hangs under it. Exported for the
 * check script.
 */
export function visibleReplies<R extends TreeRow>(rootId: number | string, rows: R[]): R[] {
  const children = new Map<string, R[]>()
  for (const r of rows) {
    const p = String(r.parent_id ?? rootId)
    children.set(p, [...(children.get(p) ?? []), r])
  }
  const keep = new Set<string>()
  // Iterative, deepest first, so a very deep thread cannot overflow the stack.
  const order: R[] = []
  const stack = [String(rootId)]
  const seen = new Set<string>(stack)
  while (stack.length) {
    const id = stack.pop()!
    for (const c of children.get(id) ?? []) {
      if (seen.has(String(c.id))) continue
      seen.add(String(c.id))
      order.push(c)
      stack.push(String(c.id))
    }
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const c = order[i]
    if (c.status === 'published' || (children.get(String(c.id)) ?? []).some((k) => keep.has(String(k.id)))) keep.add(String(c.id))
  }
  return rows.filter((r) => keep.has(String(r.id)))
}

const REPLY_SELECT = `SELECT c.*, ${AUTHOR}, CASE WHEN p.status = 'published' THEN pr.display_name END AS reply_to
  FROM comments c LEFT JOIN readers r ON r.id = c.reader_id LEFT JOIN comments p ON p.id = c.parent_id LEFT JOIN readers pr ON pr.id = p.reader_id`

/** Every thread's visible replies, for these top comments. */
async function repliesFor(roots: any[]) {
  const ids = roots.map((t) => t.id)
  const rows = ids.length ? await q(`${REPLY_SELECT} WHERE c.root_id = ANY($1) AND c.status IN ('published', 'removed', 'deleted', 'pending') ORDER BY c.id ASC LIMIT ${REPLIES_MAX}`, [ids]) : []
  return roots.map((t) => {
    const mine = visibleReplies(t.id, rows.filter((r) => String(r.root_id) === String(t.id))).map(toPublic)
    return { ...toPublic(t), replies: mine, replyCount: mine.filter((m) => m.status === 'published').length }
  })
}

/** A top comment is shown if it is published, or is a marker with a published reply somewhere under it. */
const TOP_VISIBLE = `(c.status = 'published' OR (c.status IN ('removed', 'deleted', 'pending') AND EXISTS (SELECT 1 FROM comments x WHERE x.root_id = c.id AND x.status = 'published')))`

export type Sort = 'newest' | 'oldest' | 'top'

/**
 * One page of a conversation: up to 30 top comments, each with its whole reply tree. Newest and
 * oldest page by `cursor`, the id of the last top comment on the page before; top (likes, then
 * replies) pages by `cursor`, the number of top comments already shown.
 */
export async function thread(target: Pick<Target, 'kind' | 'id'>, sort: Sort, cursor?: number) {
  const c0 = col(target)
  const tops =
    sort === 'top'
      ? await q(
          `SELECT c.*, ${AUTHOR} FROM comments c LEFT JOIN readers r ON r.id = c.reader_id
           WHERE c.${c0} = $1 AND c.parent_id IS NULL AND ${TOP_VISIBLE}
           ORDER BY (c.status = 'published') DESC, c.like_count * 2 + (SELECT count(*) FROM comments x WHERE x.root_id = c.id AND x.status = 'published') DESC, c.id DESC
           LIMIT ${PAGE + 1} OFFSET $2`,
          [target.id, cursor ?? 0]
        )
      : await q(
          `SELECT c.*, ${AUTHOR} FROM comments c LEFT JOIN readers r ON r.id = c.reader_id
           WHERE c.${c0} = $1 AND c.parent_id IS NULL AND ${TOP_VISIBLE}
             AND ($2::bigint IS NULL OR ${sort === 'newest' ? 'c.id < $2' : 'c.id > $2'})
           ORDER BY c.id ${sort === 'newest' ? 'DESC' : 'ASC'} LIMIT ${PAGE + 1}`,
          [target.id, cursor ?? null]
        )
  const more = tops.length > PAGE
  const page = tops.slice(0, PAGE)
  const comments = await repliesFor(page)
  const total = await one<{ n: string }>(`SELECT count(*) AS n FROM comments WHERE ${c0} = $1 AND status = 'published'`, [target.id])
  const nextCursor = more ? (sort === 'top' ? (cursor ?? 0) + PAGE : Number(page[page.length - 1].id)) : null
  return { comments, total: Number(total?.n ?? 0), nextCursor }
}

/**
 * One comment in its context, for a permalink (?c=<id>): the whole thread it is in. Null if the
 * comment is not there for readers (never published, rejected, or a marker with nothing under it).
 */
export async function commentContext(id: number) {
  const c = await one<{ id: string; root_id: string | null; story_id: string | null; headline_id: string | null }>('SELECT id, root_id, story_id, headline_id FROM comments WHERE id = $1', [id])
  if (!c) return null
  const target = c.story_id ? await storyTarget(c.story_id) : await headlineTarget(c.headline_id!)
  if (!target || !target.available || target.mode === 'off') return null
  const rootId = Number(c.root_id ?? c.id)
  const root = await one(`SELECT c.*, ${AUTHOR} FROM comments c LEFT JOIN readers r ON r.id = c.reader_id WHERE c.id = $1 AND ${TOP_VISIBLE}`, [rootId])
  if (!root) return null
  const [t] = await repliesFor([root])
  if (t.id !== id && !t.replies!.some((r) => r.id === id)) return null
  return { target: { kind: target.kind, id: target.id, title: target.title, path: target.path, outlet: target.outlet }, focus: id, thread: t }
}

/** Published comments per story, for story lists. */
export async function counts(storyIds: string[]) {
  const rows = await q<{ story_id: string; n: string }>("SELECT story_id, count(*) AS n FROM comments WHERE story_id = ANY($1) AND status = 'published' GROUP BY story_id", [storyIds])
  return Object.fromEntries(storyIds.map((id) => [id, Number(rows.find((r) => r.story_id === id)?.n ?? 0)]))
}

/** The author's own comments here that others cannot see yet (or any more), and which comments here they liked. */
export async function mine(target: Pick<Target, 'kind' | 'id'>, readerId: number) {
  const c0 = col(target)
  const rows = await q(
    `SELECT c.id, c.parent_id, c.root_id, c.body, c.status, c.created_at, c.edited_at, c.moderation_note, c.appeal IS NOT NULL AS appealed
     FROM comments c WHERE c.${c0} = $1 AND c.reader_id = $2 AND c.status IN ('pending', 'rejected', 'removed', 'published') ORDER BY c.id DESC LIMIT 100`,
    [target.id, readerId]
  )
  const liked = await q<{ comment_id: string }>(`SELECT l.comment_id FROM comment_likes l JOIN comments c ON c.id = l.comment_id WHERE l.reader_id = $1 AND c.${c0} = $2 LIMIT 2000`, [readerId, target.id])
  return { comments: rows.map(ownOut), liked: liked.map((l) => Number(l.comment_id)) }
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

/* ---------- Active discussions ---------- */

export type Discussion = { kind: Target['kind']; id: string; title: string; path: string; outlet: string | null; comments: number; recent: number; lastAt: string }

/**
 * Conversations with published comments in the last `days` days, across stories and headline
 * threads. `active`: the most recent comment first. `most`: the most comments in that time first.
 */
export async function discussions(sort: 'active' | 'most', limit: number, days = 7): Promise<Discussion[]> {
  const rows = await q(
    `WITH recent AS (
       SELECT story_id, headline_id, count(*) AS recent, max(created_at) AS last_at FROM comments
       WHERE status = 'published' AND created_at > now() - $1::int * interval '1 day' GROUP BY story_id, headline_id
     )
     SELECT x.story_id, x.headline_id, x.recent, x.last_at, s.slug, s.data->>'h' AS story_title, h.title AS headline_title, h.url, h.source_name, h.source_url,
       (SELECT count(*) FROM comments k WHERE k.status = 'published' AND (k.story_id = x.story_id OR k.headline_id = x.headline_id)) AS total
     FROM recent x LEFT JOIN stories s ON s.id = x.story_id LEFT JOIN headline_threads h ON h.id = x.headline_id
     WHERE (s.id IS NOT NULL AND s.published AND s.comments <> 'off') OR (h.id IS NOT NULL AND h.comments <> 'off')
     ORDER BY ${sort === 'most' ? 'x.recent DESC, x.last_at DESC' : 'x.last_at DESC'} LIMIT $2`,
    [days, limit + 5]
  )
  const blocked = await blockedTerms()
  return rows
    .filter((r) => r.story_id || cleanItems([{ title: r.headline_title, url: r.url, source: { name: r.source_name, url: r.source_url } }], blocked).length)
    .slice(0, limit)
    .map((r) => ({
      kind: r.story_id ? 'story' : 'headline',
      id: r.story_id ?? r.headline_id,
      title: r.story_id ? r.story_title : r.headline_title,
      path: r.story_id ? `/story/${r.slug}` : `/news/${r.headline_id}`,
      outlet: r.story_id ? null : (r.source_name ?? null),
      comments: Number(r.total),
      recent: Number(r.recent),
      lastAt: new Date(r.last_at).toISOString(),
    }))
}

/* ---------- Posting ---------- */

/** Null if the reader may post now, otherwise the reason, fit to show them. */
export async function postingLimit(reader: Reader, body: string): Promise<string | null> {
  const r = await one<{ s30: string; h1: string; d1: string; same: string; pub: string; bad: string }>(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '30 seconds') AS s30,
            count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS h1,
            count(*) FILTER (WHERE created_at > now() - interval '1 day') AS d1,
            count(*) FILTER (WHERE created_at > now() - interval '1 day' AND lower(body) = lower($2)) AS same,
            count(*) FILTER (WHERE status = 'published') AS pub,
            count(*) FILTER (WHERE status IN ('rejected', 'removed') AND created_at > now() - interval '30 days') AS bad
     FROM comments WHERE reader_id = $1`,
    [reader.id, body]
  )
  if (Number(r?.same) > 0) return 'You have already posted this comment.'
  if (Number(r?.s30) >= 1) return 'Wait half a minute between comments.'
  if (Number(r?.h1) >= 10) return 'You have posted 10 comments in the last hour. Try again later.'
  const daily = dailyLimit(reader.trust, Number(r?.pub), Number(r?.bad))
  if (Number(r?.d1) >= daily) return `You have reached today’s limit of ${daily} comments. Try again tomorrow.`
  return null
}

/**
 * How many comments a reader may post in a day: 40 once they are established, 5 until then. With
 * pre-moderation, "established" is the moderators' call (trust). Without it nobody approves
 * comments, so a reader is established once enough of their comments stand published (the same
 * number a moderator would have had to approve) and none was rejected or removed in the last month.
 */
export function dailyLimit(trust: string, published: number, recentlyRefused: number, premoderate = config.commentsPremoderation) {
  if (trust !== 'new') return 40
  if (premoderate) return 5
  return recentlyRefused === 0 && published >= config.commentsTrustAfter ? 40 : 5
}

/**
 * Why a comment waits for a moderator, beyond the filter's own reasons. By default: nothing. A
 * comment the filter lets through is published at once, whoever wrote it and whatever the story;
 * only what the filter flags waits for a person (and what it rejects is refused). With
 * pre-moderation switched on (COMMENTS_PREMODERATION), new readers' comments and comments on
 * high-risk stories wait as well.
 */
export function holdReasons(reader: Pick<Reader, 'trust'>, target: Pick<Target, 'tier'>, premoderate = config.commentsPremoderation) {
  const reasons: string[] = []
  if (!premoderate) return reasons
  if (reader.trust !== 'trusted') reasons.push('new_reader')
  if (target.tier === 'high') reasons.push('high_tier')
  return reasons
}

/** Tidy what was typed: one line ending, no more than one empty line in a row, no edge space. */
export const tidy = (body: string) => body.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '').replace(/\n{3,}/g, '\n\n').trim()

/* ---------- Likes ---------- */

/**
 * Like (or stop liking) a published comment. One like per signed-in reader per comment; never
 * your own. Returns the new count, or why not.
 */
export async function setLike(commentId: number, readerId: number, on: boolean): Promise<{ likes: number } | { error: 'gone' | 'own' }> {
  const c = await one<{ reader_id: string | null; status: string }>('SELECT reader_id, status FROM comments WHERE id = $1', [commentId])
  if (!c || c.status !== 'published') return { error: 'gone' }
  if (String(c.reader_id) === String(readerId)) return { error: 'own' }
  const r = on
    ? await one<{ like_count: number }>(
        `WITH ins AS (INSERT INTO comment_likes (comment_id, reader_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1)
         UPDATE comments SET like_count = like_count + (SELECT count(*) FROM ins)::int WHERE id = $1 RETURNING like_count`,
        [commentId, readerId]
      )
    : await one<{ like_count: number }>(
        `WITH del AS (DELETE FROM comment_likes WHERE comment_id = $1 AND reader_id = $2 RETURNING 1)
         UPDATE comments SET like_count = greatest(0, like_count - (SELECT count(*) FROM del)::int) WHERE id = $1 RETURNING like_count`,
        [commentId, readerId]
      )
  await bump('comments')
  return { likes: Number(r?.like_count ?? 0) }
}

/* ---------- Reports ---------- */

/** A report from a reader or visitor. Enough different reporters send a published comment back to the queue. */
export async function report(commentId: number, reporter: string, reason: string, note?: string) {
  const added = await one('INSERT INTO comment_reports (comment_id, reporter, reason, note) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING comment_id', [commentId, reporter, reason, note || null])
  if (!added) return
  const c = await one<{ story_id: string | null; headline_id: string | null; status: string; report_count: number }>('UPDATE comments SET report_count = report_count + 1 WHERE id = $1 RETURNING story_id, headline_id, status, report_count', [commentId])
  // Who counts towards taking a comment down: each signed-in reader once, and visitors who are
  // not signed in together only once. A visitor is known only by a hash of their address and
  // browser, which anyone can vary, so without this one person could hide any comment alone.
  const weight = await one<{ n: number }>("SELECT (count(*) FILTER (WHERE reporter LIKE 'r:%') + CASE WHEN bool_or(reporter NOT LIKE 'r:%') THEN 1 ELSE 0 END)::int AS n FROM comment_reports WHERE comment_id = $1", [commentId])
  if (c && c.status === 'published' && Number(weight?.n ?? 0) >= config.commentsReportsToHide) {
    await q("UPDATE comments SET status = 'pending', hold_reasons = array_append(array_remove(hold_reasons, 'reported'), 'reported') WHERE id = $1", [commentId])
    await commentsChanged(liveKeyOf(c), commentId)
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

/** The title and page of each story or headline thread these comments are on. */
export async function pagesOf(rows: { story_id?: string | null; headline_id?: string | null }[]) {
  const storyIds = [...new Set(rows.map((r) => r.story_id).filter(Boolean))]
  const headlineIds = [...new Set(rows.map((r) => r.headline_id).filter(Boolean))]
  const [stories, threads] = await Promise.all([
    storyIds.length ? q<{ id: string; slug: string; h: string }>("SELECT id, slug, data->>'h' AS h FROM stories WHERE id = ANY($1)", [storyIds]) : [],
    headlineIds.length ? q<{ id: string; title: string; source_name: string | null }>('SELECT id, title, source_name FROM headline_threads WHERE id = ANY($1)', [headlineIds]) : [],
  ])
  const map = new Map<string, { title: string; path: string }>()
  for (const s of stories) map.set(s.id, { title: s.h, path: `/story/${s.slug}` })
  for (const t of threads) map.set(`h:${t.id}`, { title: t.source_name ? `${t.title} (${t.source_name})` : t.title, path: `/news/${t.id}` })
  return map
}

/**
 * The moderation queue: comments in one tab, each with the page it is on (one of our stories or a
 * headline from another outlet: title, our page, the outlet's article), and how many wait in each tab.
 */
export const QUEUES = ['pending', 'reported', 'published', 'rejected', 'removed', 'appealed'] as const
export async function moderationQueue(p: { status: (typeof QUEUES)[number]; story?: string; reader?: number; kind?: 'story' | 'headline'; limit: number }) {
    const where =
      p.status === 'reported' ? "$1::text = 'reported' AND c.report_count > 0 AND c.status IN ('pending', 'published')"
      : p.status === 'appealed' ? "$1::text = 'appealed' AND c.appeal IS NOT NULL AND c.status IN ('rejected', 'removed')"
      : 'c.status = $1'
    const rows = await q(
      `SELECT c.id::int AS id, c.story_id, c.headline_id, c.parent_id::int AS parent_id, c.root_id::int AS root_id, c.body, c.status, c.hold_reasons, c.report_count, c.like_count, c.created_at, c.edited_at, c.moderated_at, c.moderation_note, c.appeal, c.appealed_at,
         s.slug AS story_slug, s.data->>'h' AS story_headline, s.tier AS story_tier,
         -- Which page it is on: one of our stories, or a headline from another outlet.
         CASE WHEN c.story_id IS NOT NULL THEN 'story' ELSE 'headline' END AS page_kind,
         coalesce(s.data->>'h', h.title) AS page_title,
         CASE WHEN c.story_id IS NOT NULL THEN '/story/' || s.slug ELSE '/news/' || c.headline_id END AS page_path,
         h.source_name AS page_outlet, h.url AS page_original,
         (SELECT count(*)::int FROM comments k WHERE k.parent_id = c.id) AS reply_count,
         r.id::int AS reader_id, r.display_name AS reader_name, r.email AS reader_email, r.status AS reader_status, r.trust AS reader_trust, r.approved_count, r.rejected_count,
         EXISTS (SELECT 1 FROM subscribers x WHERE x.email = r.email AND x.status = 'confirmed') AS reader_subscriber,
         u.name AS moderated_by_name,
         (SELECT p.body FROM comments p WHERE p.id = c.parent_id) AS parent_body,
         (SELECT coalesce(json_agg(json_build_object('reason', cr.reason, 'note', cr.note, 'at', cr.created_at) ORDER BY cr.created_at), '[]') FROM comment_reports cr WHERE cr.comment_id = c.id) AS reports
       FROM comments c LEFT JOIN stories s ON s.id = c.story_id LEFT JOIN headline_threads h ON h.id = c.headline_id LEFT JOIN readers r ON r.id = c.reader_id LEFT JOIN users u ON u.id = c.moderated_by
       WHERE ${where} AND ($2::text IS NULL OR s.id = $2 OR s.slug = $2 OR c.headline_id = $2) AND ($3::bigint IS NULL OR c.reader_id = $3) AND ($5::text IS NULL OR ($5 = 'story') = (c.story_id IS NOT NULL))
       ORDER BY ${p.status === 'pending' || p.status === 'appealed' ? 'c.created_at ASC' : 'c.id DESC'} LIMIT $4`,
      [p.status, p.story ?? null, p.reader ?? null, p.limit, p.kind ?? null]
    )
    const counts = await one(`SELECT count(*) FILTER (WHERE status = 'pending') AS pending,
        count(*) FILTER (WHERE report_count > 0 AND status IN ('pending', 'published')) AS reported,
        count(*) FILTER (WHERE appeal IS NOT NULL AND status IN ('rejected', 'removed')) AS appealed
      FROM comments`)
    return { comments: rows, counts: { pending: Number(counts?.pending ?? 0), reported: Number(counts?.reported ?? 0), appealed: Number(counts?.appealed ?? 0) } }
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
     RETURNING c.id, c.story_id, c.headline_id, c.reader_id, c.body, c.appeal IS NOT NULL AS appealed`,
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
  const pages = await pagesOf(rows)
  for (const r of rows) {
    const to = authors.find((a) => String(a.id) === String(r.reader_id))?.email
    const page = pages.get(liveKeyOf(r))
    if (!to || !page) continue
    const excerpt = r.body.length > 160 ? `${r.body.slice(0, 157)}…` : r.body
    const pageUrl = `${siteUrl()}${page.path}`
    if (action === 'reject' || action === 'remove') {
      sendLater({ to, kind: `comment.${action === 'reject' ? 'rejected' : 'removed'}`, mail: T.commentModerated({ site: siteUrl() }, { outcome: action === 'reject' ? 'rejected' : 'removed', reason: note ?? '', excerpt, storyTitle: page.title, storyUrl: pageUrl, appealUrl: `${siteUrl()}/account?appeal=${r.id}`, canAppeal: !r.appealed }) })
    } else if (action === 'restore') {
      sendLater({ to, kind: 'comment.restored', mail: T.commentRestored({ site: siteUrl() }, { excerpt, storyTitle: page.title, storyUrl: `${pageUrl}?c=${r.id}#c${r.id}` }) })
    }
  }

  // Readers see the change only if a published comment appeared or went.
  const visible = action === 'approve' || action === 'restore' || action === 'remove'
  const changed = [...new Set(rows.map((r) => liveKeyOf(r)))]
  if (visible) {
    await bump('comments')
    for (const r of rows) publish('comments', { storyId: liveKeyOf(r), id: Number(r.id) })
  }
  publish('moderation')
  return { changed: rows.length, stories: changed }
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
