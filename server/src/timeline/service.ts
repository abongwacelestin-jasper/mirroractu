/**
 * The "For you" timeline: headlines from other outlets, newest first, across the reader's edition
 * and every desk, each headline once, a page at a time. Read from headline_items only: never a
 * GNews request, never the article's text (the table has no column for it).
 *
 *   Which      In the edition's list (ed:<country>, or ed:INT when the country has none: listKeyFor)
 *              or any desk's list, last seen in a list in the past three days.
 *   Order      By the outlet's time (or when we first saw it, undated), then id, both descending.
 *   Paging     Keyset: the cursor is the last row read, (time to the microsecond, id), as an opaque
 *              base64url string. Rows dropped by the filters still move the cursor on.
 *   Filters    Every item goes through cleanItems (bot checks, blocked words, gambling, no web link,
 *              a near-identical title already on the page) and publicItem (exact fields, the picture
 *              only with HEADLINES_IMAGES), as the /headlines lists do.
 *   Counts     Published comments and like/dislike counts, one query each per page.
 */
import type { TimelineHeadline, TimelinePage } from '../../../src/live/timelineApi'
import { cached } from '../cache'
import { q } from '../db'
import { reactionCountsMany } from '../headlines/details'
import { type ItemRow, headlinesOn, imagesOn, rowItem, want } from '../headlines/engine'
import { CREDIT, DESKS, type HeadlineItem, cleanItems, listDesk, listKeyFor, nearSame } from '../headlines/lists'
import { blockedTerms } from '../webtrends/engine'

export const TIMELINE_MAX = 40
export const TIMELINE_DEFAULT = 20
/** Headlines last seen in a list longer ago than this are left out. */
export const TIMELINE_DAYS = 3

/* ---------- The cursor (pure, checked by polls/check.ts) ---------- */

export type Cursor = { at: string; id: string }
const CURSOR_TEXT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([a-f0-9]{16})$/

export const encodeCursor = (c: Cursor) => Buffer.from(`${c.at}|${c.id}`, 'utf8').toString('base64url')

/** The cursor, or null if it is not exactly one this server made (a real time and a headline id). */
export function decodeCursor(s: string): Cursor | null {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(s)) return null
  const text = Buffer.from(s, 'base64url').toString('utf8')
  const m = CURSOR_TEXT.exec(text)
  if (!m || encodeCursor({ at: m[1], id: m[2] }) !== s) return null
  if (Number.isNaN(Date.parse(m[1]))) return null
  return { at: m[1], id: m[2] }
}

/* ---------- Reading ---------- */

type Row = ItemRow & { k: string }

/** The desks a headline was listed under, in the order it was seen in them. */
export const desksOf = (lists: string[]) => [...new Set((lists ?? []).map(listDesk).filter((d): d is string => !!d && DESKS.includes(d)))]

/**
 * One page from rows already in order: filtered, then the cursor of the last row looked at. `more`:
 * the query may have rows beyond these. Exported for the check.
 */
export function pageOf<R extends { k: string; id: string }>(rows: R[], toItem: (r: R) => HeadlineItem, blocked: string[], limit: number, more: boolean): { picked: { row: R; item: HeadlineItem }[]; next: Cursor | null; done: boolean } {
  const picked: { row: R; item: HeadlineItem }[] = []
  let last: R | null = null
  for (const r of rows) {
    last = r
    const item = toItem(r)
    if (cleanItems([item], blocked, 1).length && !picked.some((p) => p.item.id === item.id || nearSame(p.item.title, item.title))) picked.push({ row: r, item })
    if (picked.length >= limit) break
  }
  const atEnd = !more && (!last || last === rows[rows.length - 1])
  return { picked, next: last && !atEnd ? { at: last.k, id: last.id } : null, done: picked.length >= limit || atEnd }
}

const SQL = `SELECT id, url, title, description, image, source_name, source_url, published_at, lang, country, lists, first_seen, last_seen,
    to_char(coalesce(published_at, first_seen) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS k
  FROM headline_items
  WHERE last_seen > now() - make_interval(days => ${TIMELINE_DAYS}) AND lists && $1::text[]
    AND ($2::timestamptz IS NULL OR (coalesce(published_at, first_seen), id) < ($2::timestamptz, $3::text))
  ORDER BY coalesce(published_at, first_seen) DESC, id DESC
  LIMIT $4`

const off = (): TimelinePage => ({ configured: headlinesOn(), images: imagesOn(), credit: CREDIT, items: [], nextCursor: null })

export async function timeline(country: string | null | undefined, before: Cursor | null, limit = TIMELINE_DEFAULT): Promise<TimelinePage> {
  if (!headlinesOn()) return off()
  const edition = listKeyFor(country, null) ?? 'ed:INT'
  want(edition)
  const n = Math.max(1, Math.min(TIMELINE_MAX, limit))
  const images = imagesOn()
  return cached('headlines', `timeline:${edition}:${before ? `${before.at}|${before.id}` : ''}:${n}:${images ? 1 : 0}`, 30, async () => {
    const lists = [edition, ...DESKS.map((d) => `desk:${d}`)]
    const blocked = await blockedTerms()
    const picked: { row: Row; item: HeadlineItem }[] = []
    let cursor = before
    let next: Cursor | null = null
    // Read a little more than wanted, as filters drop some; a few rounds at most.
    for (let round = 0; round < 4; round++) {
      const batch = (n - picked.length) * 2 + 5
      const rows = await q<Row>(SQL, [lists, cursor?.at ?? null, cursor?.id ?? null, batch])
      const page = pageOf(rows, (r) => rowItem(r, images), blocked, n - picked.length, rows.length === batch)
      for (const p of page.picked) if (!picked.some((x) => x.item.id === p.item.id || nearSame(x.item.title, p.item.title))) picked.push(p)
      next = page.next
      cursor = page.next
      if (page.done || !cursor) break
    }
    const ids = picked.map((p) => p.item.id)
    const [reactions, comments] = await Promise.all([
      reactionCountsMany(ids),
      ids.length
        ? q<{ id: string; n: number }>("SELECT headline_id AS id, count(*)::int AS n FROM comments WHERE headline_id = ANY($1) AND status = 'published' GROUP BY headline_id", [ids])
        : Promise.resolve([]),
    ])
    const commentsBy = new Map(comments.map((c) => [c.id, c.n]))
    const items: TimelineHeadline[] = picked.map(({ row, item }) => ({
      ...item,
      desks: desksOf(row.lists),
      comments: commentsBy.get(item.id) ?? 0,
      reactions: reactions[item.id] ?? { up: 0, down: 0 },
    }))
    return { configured: true, images, credit: CREDIT, items, nextCursor: next ? encodeCursor(next) : null }
  })
}
