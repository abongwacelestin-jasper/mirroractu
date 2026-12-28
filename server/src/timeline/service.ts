/**
 * The "For you" timeline: headlines from other outlets, newest first, across the reader's edition
 * and every desk, each headline once, a page at a time. Read from headline_items only: never a
 * GNews request, never the article's text (the table has no column for it).
 *
 *   Which      In the edition's list (ed:<country>, or ed:INT when the country has none: listKeyFor)
 *              or any desk's list, as far back as headlines are kept (they are never
 *              deleted): a reader who keeps scrolling reaches the oldest. With `desk`, that desk's own list only (Africa: with
 *              the African editions' lists, as on its page).
 *   Order      By the outlet's time (or when we first saw it, undated), then id, both descending.
 *   Paging     Keyset: the cursor is the last row read, (time to the microsecond, id), as an opaque
 *              base64url string. Rows dropped by the filters still move the cursor on.
 *   Filters    Every item goes through cleanItems (bot checks, blocked words, gambling, no web link)
 *              and publicItem (exact fields, the picture only with HEADLINES_IMAGES), as the
 *              /headlines lists do.
 *   Events     One card per event: reports of the same event read for the same page are folded
 *              under the newest (headlines/cluster.ts) as `also`, with `outlets`, the number of
 *              separate outlets. A page is `limit` cards; the rows that follow its last card are
 *              read on while they fold into a card already on it, and the cursor moves past
 *              exactly the rows used. Reports of one event that fall on two pages make two cards:
 *              no report is ever lost or shown as a card twice. The same outlet's same headline
 *              again is dropped, as before.
 *   Counts     Published comments and like/dislike counts of the cards, one query each per page.
 *
 * "Most reported now" (mostReported): the events of the last MOST_HOURS hours that the most
 * separate outlets carry, from the same lists. A count of outlets, stated as one.
 */
import type { MostReported, TimelineHeadline, TimelinePage } from '../../../src/live/timelineApi'
import { cached } from '../cache'
import { q } from '../db'
import { type EventGroup, fold, foldFields, leadOf, mostReportedOf } from '../headlines/cluster'
import { reactionCountsMany } from '../headlines/details'
import { type ItemRow, headlinesOn, imagesOn, rowItem, want } from '../headlines/engine'
import { AFRICAN_EDITIONS, CREDIT, DESKS, type HeadlineItem, cleanItems, listDesk, listKeyFor } from '../headlines/lists'
import { blockedTerms } from '../webtrends/engine'

export const TIMELINE_MAX = 40
export const TIMELINE_DEFAULT = 20
/** Reads of the table one page may make. */
const TIMELINE_ROUNDS = 5
/** Rows read at a time past a full page, looking for more reports of the events on it. */
const TRAIL_BATCH = 12

/** "Most reported now": the hours looked back, the fewest outlets that make an event count, the most events given, the most rows read. */
export const MOST_HOURS = 12
export const MOST_MIN_OUTLETS = 3
export const MOST_EVENTS = 6
export const MOST_ROWS = 600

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

/** A row read for a page with its public item; `at`: its time in the feed's order, in milliseconds. */
export type Picked<R> = { row: R; item: HeadlineItem; at: number }
const timeOf = (k: string) => Date.parse(`${k.slice(0, 23)}Z`) || 0

/**
 * The cards of a page from rows already in order, one per event (cluster.ts), added to `groups`
 * (the cards the page has so far, from earlier reads). A row is used when it is dropped by the
 * filters, is a duplicate, joins a card, or starts one while the page has room. The first row that
 * would start a card past `limit` is not used, and nothing after it: the next page begins there.
 * `last`: the last row used (null: none). `end`: every row was used and the query has no more.
 * `done`: the page is finished. `more`: the query may have rows beyond these. Exported for the check.
 */
export function cardsOf<R extends { k: string; id: string }>(rows: R[], toItem: (r: R) => HeadlineItem, blocked: string[], limit: number, more: boolean, groups: EventGroup<Picked<R>>[] = []): { groups: EventGroup<Picked<R>>[]; last: Cursor | null; end: boolean; done: boolean } {
  let last: R | null = null
  let stopped = false
  for (const r of rows) {
    const item = toItem(r)
    if (cleanItems([item], blocked, 1).length && fold(groups, { row: r, item, at: timeOf(r.k) }, limit) === 'full') {
      stopped = true
      break
    }
    last = r
  }
  const end = !more && !stopped
  return { groups, last: last ? { at: last.k, id: last.id } : null, end, done: stopped || end }
}

/** The card of each group as it leaves the server: the lead report, the desks of every report in it, and the folded ones. */
async function cardsFrom(groups: EventGroup<Picked<Row>>[]): Promise<TimelineHeadline[]> {
  const leads = groups.map((g) => leadOf(g))
  const ids = leads.map((p) => p.item.id)
  const [reactions, comments] = await Promise.all([
    reactionCountsMany(ids),
    ids.length
      ? q<{ id: string; n: number }>("SELECT headline_id AS id, count(*)::int AS n FROM comments WHERE headline_id = ANY($1) AND status = 'published' GROUP BY headline_id", [ids])
      : Promise.resolve([]),
  ])
  const commentsBy = new Map(comments.map((c) => [c.id, c.n]))
  return groups.map((g, i) => {
    const lead = leads[i]
    return {
      ...lead.item,
      desks: desksOf([...(lead.row.lists ?? []), ...g.members.flatMap((m) => m.row.lists ?? [])]),
      comments: commentsBy.get(lead.item.id) ?? 0,
      reactions: reactions[lead.item.id] ?? { up: 0, down: 0 },
      ...foldFields(g, lead),
    }
  })
}

/**
 * No window: the feed goes back to the oldest headline stored (headline_items is kept for good,
 * migration 021), newest first, read off the time index (headline_items_timeline). A filter on
 * last_seen would make the index walk past every row it drops, so there is none. The one long read
 * left is the very last page of a single desk's feed, which looks through the headlines older than
 * that desk's oldest once to find there are no more; the answer is cached like any other page.
 */
export const TIMELINE_SQL = `SELECT id, url, title, description, image, source_name, source_url, published_at, lang, country, lists, first_seen, last_seen,
    to_char(coalesce(published_at, first_seen) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS k
  FROM headline_items
  WHERE lists && $1::text[]
    AND ($2::timestamptz IS NULL OR (coalesce(published_at, first_seen), id) < ($2::timestamptz, $3::text))
    AND ($5::timestamptz IS NULL OR coalesce(published_at, first_seen) >= $5::timestamptz)
  ORDER BY coalesce(published_at, first_seen) DESC, id DESC
  LIMIT $4`

/**
 * The time of the oldest headline in these lists: the floor ($5) that lets the last page of a
 * feed stop there, not walk on through every older headline of other lists to the start of the
 * table. Found by one walk up the time index from its oldest end; nothing is ever deleted, so it
 * cannot change and is kept a day. If that walk itself runs out of time (a list that began late in
 * a large table), there is no floor for now and the feed still works, only its very last page is slow.
 */
const OLDEST_SQL = `SELECT to_char(coalesce(published_at, first_seen) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS k
  FROM headline_items WHERE lists && $1::text[] ORDER BY coalesce(published_at, first_seen) ASC, id ASC LIMIT 1`
const oldestOf = (key: string, lists: string[]): Promise<string | null> =>
  cached('headlines', `timeline-oldest:${key}`, 86400, async () => (await q<{ k: string }>(OLDEST_SQL, [lists]))[0]?.k ?? null).catch(() => null)

const off = (): TimelinePage => ({ configured: headlinesOn(), images: imagesOn(), credit: CREDIT, items: [], nextCursor: null })

/** The lists a desk's own feed reads: its list, and for Africa every African edition's too. */
export const deskLists = (desk: string) => [`desk:${desk}`, ...(desk === 'africa' ? AFRICAN_EDITIONS.map((c) => `ed:${c}`) : [])]

export async function timeline(country: string | null | undefined, before: Cursor | null, limit = TIMELINE_DEFAULT, desk: string | null = null): Promise<TimelinePage> {
  if (!headlinesOn()) return off()
  // The route refuses an unknown desk; anything else calling with one gets an empty page, not a query.
  if (desk && !DESKS.includes(desk)) return { ...off(), configured: true }
  // A desk's feed is the same for every reader: the country plays no part in it.
  const edition = listKeyFor(country, null) ?? 'ed:INT'
  want(desk ? `desk:${desk}` : edition)
  const n = Math.max(1, Math.min(TIMELINE_MAX, limit))
  const images = imagesOn()
  return cached('headlines', `timeline:${desk ? `desk:${desk}` : edition}:${before ? `${before.at}|${before.id}` : ''}:${n}:${images ? 1 : 0}`, 30, async () => {
    const lists = desk ? deskLists(desk) : [edition, ...DESKS.map((d) => `desk:${d}`)]
    const blocked = await blockedTerms()
    // Only a single desk's feed needs the floor: the whole feed reads nearly every list, so its walk never runs long.
    const floor = desk ? await oldestOf(`desk:${desk}`, lists) : null
    const groups: EventGroup<Picked<Row>>[] = []
    let cursor = before
    let end = false
    // Read more than wanted, as filters drop some and reports of one event fold into one card; a few
    // rounds at most. Once the page has its cards, short reads go on while the rows still fold into them.
    for (let round = 0; round < TIMELINE_ROUNDS; round++) {
      const batch = groups.length >= n ? TRAIL_BATCH : (n - groups.length) * 3 + 8
      const rows = await q<Row>(TIMELINE_SQL, [lists, cursor?.at ?? null, cursor?.id ?? null, batch, floor])
      const page = cardsOf(rows, (r) => rowItem(r, images), blocked, n, rows.length === batch, groups)
      if (page.last) cursor = page.last
      end = page.end
      if (page.done) break
    }
    const items = await cardsFrom(groups)
    const next = end ? null : cursor
    return { configured: true, images, credit: CREDIT, items, nextCursor: next ? encodeCursor(next) : null }
  })
}

/**
 * The newest headlines of the last $2 hours in these lists, at most $3 of them: the read is bounded
 * whatever the table holds (the time index, newest first, stopping at the limit or the window's edge).
 * A time more than an hour ahead is an outlet's wrong clock and is left out.
 */
export const MOST_SQL = `SELECT id, url, title, description, image, source_name, source_url, published_at, lang, country, lists, first_seen, last_seen,
    to_char(coalesce(published_at, first_seen) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS k
  FROM headline_items
  WHERE lists && $1::text[]
    AND coalesce(published_at, first_seen) >= now() - make_interval(hours => $2::int)
    AND coalesce(published_at, first_seen) <= now() + interval '1 hour'
  ORDER BY coalesce(published_at, first_seen) DESC, id DESC
  LIMIT $3`

/** The events from rows already in order that enough outlets carry, most outlets first. Exported for the check. */
export function mostOf<R extends { k: string; id: string }>(rows: R[], toItem: (r: R) => HeadlineItem, blocked: string[], min = MOST_MIN_OUTLETS, max = MOST_EVENTS): EventGroup<Picked<R>>[] {
  return mostReportedOf(cardsOf(rows, toItem, blocked, Infinity, false).groups, min, max)
}

/**
 * Most reported now: the events of the last MOST_HOURS hours in the reader's edition and the desks
 * that at least MOST_MIN_OUTLETS separate outlets carry, most outlets first, at most MOST_EVENTS.
 * Each is its lead report as a timeline card, with the other reports folded under it. Empty when
 * no event reaches the minimum. Cached two minutes per edition.
 */
export async function mostReported(country: string | null | undefined): Promise<MostReported> {
  const base = { configured: headlinesOn(), images: imagesOn(), credit: CREDIT, hours: MOST_HOURS, minOutlets: MOST_MIN_OUTLETS, events: [] as TimelineHeadline[] }
  if (!headlinesOn()) return base
  const edition = listKeyFor(country, null) ?? 'ed:INT'
  want(edition)
  const images = imagesOn()
  return cached('headlines', `timeline-most:${edition}:${images ? 1 : 0}`, 120, async () => {
    const lists = [edition, ...DESKS.map((d) => `desk:${d}`)]
    const [blocked, rows] = await Promise.all([blockedTerms(), q<Row>(MOST_SQL, [lists, MOST_HOURS, MOST_ROWS])])
    const events = await cardsFrom(mostOf(rows, (r) => rowItem(r, images), blocked))
    return { ...base, configured: true, images, events }
  })
}
