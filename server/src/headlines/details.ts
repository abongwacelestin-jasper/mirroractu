/**
 * The rest of a headline's page (/news/<id>), loaded after the page itself:
 *   publisher   the publisher's own metadata about the article (publisher.ts), never its text
 *   background  Wikipedia's summaries for the country and names in the headline (wiki.ts)
 *   signals     searches and Wikipedia reading lists that match the headline (Trending on the web)
 *   reactions   likes and dislikes, counts only
 * And readers' reactions and reports. Nothing here asks GNews anything.
 */
import { createHash } from 'node:crypto'

import { cached } from '../cache'
import { config } from '../config'
import { one, q } from '../db'
import { blockedTerms } from '../webtrends/engine'
import { sourceById } from '../webtrends/sources'
import { findItem, headlinesOn } from './engine'
import { type MetaRow, betterDescription, byline, publisherMeta } from './publisher'
import { type Background, background } from './wiki'
import { cleanItems, isItemId, publicItem } from './lists'

/* ---------- Trends that match a headline ---------- */

const STOP = new Set('the a an and or of to in on for at by with from as is are was were be been has have had it its this that after over into about says said new more than not but will would could can may up out off who what how why when where vs de la le les des du et en un une el los las y al da di il news today live video'.split(' '))
const words = (t: string) => t.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w.length > 2 && !STOP.has(w))

/**
 * Whether a trend (a search, a Wikipedia article) is about this headline: every telling word of
 * the trend is in the headline, with at least one of them five letters or more (so "Real" alone
 * does not match). Exported for the check.
 */
export function trendMatches(trend: string, headline: string): boolean {
  const t = words(trend)
  if (!t.length || t.length > 6) return false
  const h = new Set(words(headline))
  return t.every((w) => h.has(w)) && t.some((w) => w.length >= 5)
}

export type Signal = { source: string; label: string; title: string; url: string; note: string; place: string; credit: { name: string; url: string } }

async function signalsFor(title: string, country: string | null): Promise<Signal[]> {
  const rows = await cached('webtrends', 'news-signals-rows', 120, async () =>
    q<{ source: string; country: string; items: { title: string; url: string; note: string }[] }>(
      "SELECT source, country, items FROM web_trend_feeds WHERE fetched_at > now() - interval '36 hours' AND jsonb_array_length(items) > 0"
    )
  )
  const blocked = await blockedTerms()
  const out: Signal[] = []
  // The headline's country first, then worldwide lists.
  const ordered = [...rows.filter((r) => r.country && r.country === country), ...rows.filter((r) => r.country === '')]
  for (const r of ordered) {
    const src = sourceById(r.source)
    if (!src || !config.webTrendsSources.includes(r.source)) continue
    for (const it of r.items ?? []) {
      if (!it?.title || !trendMatches(it.title, title)) continue
      if (blocked.some((b) => it.title.toLowerCase().includes(b))) continue
      if (out.some((o) => o.title.toLowerCase() === it.title.toLowerCase() && o.source === r.source)) continue
      out.push({ source: r.source, label: src.label, title: it.title, url: it.url, note: it.note, place: r.country || 'worldwide', credit: src.credit })
    }
  }
  return out.slice(0, 4)
}

/* ---------- Reactions ---------- */

export type Reaction = -1 | 0 | 1
/** What pressing like (1) or dislike (-1) does: the same again takes it back; the other switches. Exported for the check. */
export const nextReaction = (current: Reaction, pressed: 1 | -1): Reaction => (current === pressed ? 0 : pressed)

/** Who is reacting: a signed-in reader, or a salted hash of the random id their browser keeps. Never an address. Exported for the check. */
export function voterId(readerId: number | null, device: string | null): string | null {
  if (readerId) return `r:${readerId}`
  if (!device || !/^[A-Za-z0-9_-]{16,64}$/.test(device)) return null
  return 'd:' + createHash('sha256').update(`headline-reaction|${config.analyticsSalt}|${device}`).digest('hex').slice(0, 32)
}

/**
 * Where an anonymous vote comes from: a salted hash of the network address (an IPv6 address by its
 * /64, which one household or phone holds) and the day. Never the address. Readers who are not
 * signed in choose their own device id, so their votes are counted at most once per origin (and
 * kind) per day; signed-in readers' votes always count. Exported for the check.
 */
export function reactionOrigin(ip: string, day = new Date().toISOString().slice(0, 10)): string {
  const v6 = ip.includes(':') && !/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)
  const net = v6 ? ip.toLowerCase().split('%')[0].split(':').slice(0, 4).join(':') : ip.replace(/^::ffff:/i, '')
  return createHash('sha256').update(`headline-reaction-origin|${config.analyticsSalt}|${day}|${net}`).digest('hex').slice(0, 24)
}

/** One counted vote: a reader's own; an anonymous one by its origin (older votes, with none, by voter). */
export const COUNTED_VOTER = "CASE WHEN voter LIKE 'r:%' OR origin IS NULL THEN voter ELSE 'o:' || origin END"

export async function reactionCounts(id: string) {
  const r = await one<{ up: number; down: number }>(
    `SELECT count(DISTINCT ${COUNTED_VOTER}) FILTER (WHERE value = 1)::int AS up, count(DISTINCT ${COUNTED_VOTER}) FILTER (WHERE value = -1)::int AS down FROM headline_reactions WHERE item_id = $1`,
    [id]
  )
  return { up: r?.up ?? 0, down: r?.down ?? 0 }
}

/** Counts for many headlines in one query. Every id asked for is in the answer, at 0 if nobody voted. */
export async function reactionCountsMany(ids: string[]) {
  const out: Record<string, { up: number; down: number }> = Object.fromEntries(ids.map((id) => [id, { up: 0, down: 0 }]))
  if (!ids.length) return out
  const rows = await q<{ item_id: string; up: number; down: number }>(
    `SELECT item_id, count(DISTINCT ${COUNTED_VOTER}) FILTER (WHERE value = 1)::int AS up, count(DISTINCT ${COUNTED_VOTER}) FILTER (WHERE value = -1)::int AS down
     FROM headline_reactions WHERE item_id = ANY($1) GROUP BY item_id`,
    [ids]
  )
  for (const r of rows) out[r.item_id] = { up: r.up, down: r.down }
  return out
}

export async function myReaction(id: string, voter: string | null): Promise<Reaction> {
  if (!voter) return 0
  const r = await one<{ value: number }>('SELECT value FROM headline_reactions WHERE item_id = $1 AND voter = $2', [id, voter])
  return (r?.value ?? 0) as Reaction
}

/** Set the voter's reaction (0 removes it). Returns the new counts and the voter's own reaction. */
export async function setReaction(id: string, voter: string, value: Reaction, origin: string | null = null) {
  if (value === 0) await q('DELETE FROM headline_reactions WHERE item_id = $1 AND voter = $2', [id, voter])
  else
    await q(
      `INSERT INTO headline_reactions (item_id, voter, value, at, origin) VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (item_id, voter) DO UPDATE SET value = EXCLUDED.value, at = now(), origin = EXCLUDED.origin`,
      [id, voter, value, voter.startsWith('r:') ? null : origin]
    )
  return { ...(await reactionCounts(id)), mine: value }
}

/** The headlines readers liked most in the last week (net of dislikes), still kept and not blocked. */
export async function mostLiked(limit = 5) {
  if (!headlinesOn()) return { items: [] }
  return cached('reactions', `most-liked:${limit}`, 60, async () => {
    const rows = await q<any>(
      `SELECT i.*, x.up, x.down FROM (
         SELECT item_id, count(DISTINCT ${COUNTED_VOTER}) FILTER (WHERE value = 1)::int AS up, count(DISTINCT ${COUNTED_VOTER}) FILTER (WHERE value = -1)::int AS down
         FROM headline_reactions WHERE at > now() - interval '7 days' GROUP BY item_id
       ) x JOIN headline_items i ON i.id = x.item_id
       WHERE x.up > 0 AND x.up > x.down AND i.last_seen > now() - interval '14 days'
       ORDER BY (x.up - x.down) DESC, x.up DESC, coalesce(i.published_at, i.first_seen) DESC LIMIT 30`
    )
    const blocked = await blockedTerms()
    const items = rows.map((r) => ({
      ...publicItem({ id: r.id, title: r.title, url: r.url, source: { name: r.source_name, url: r.source_url }, publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null, lang: r.lang, description: r.description, image: r.image, country: r.country }, config.headlines.images),
      likes: r.up as number,
    }))
    const kept = new Set(cleanItems(items, blocked, 30).map((i) => i.id))
    return { items: items.filter((i) => kept.has(i.id)).slice(0, Math.max(1, Math.min(10, limit))) }
  })
}

/* ---------- Reports ---------- */

export const REPORT_REASONS = ['wrong_country', 'wrong_desk', 'offensive', 'broken_link', 'duplicate', 'other'] as const

export async function reportItem(id: string, reason: (typeof REPORT_REASONS)[number], note: string | null, reporter: string) {
  const item = await findItem(id)
  if (!item) return false
  await q(
    `INSERT INTO headline_reports (item_id, title, url, outlet, reason, note, reporter) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (item_id, reporter, reason) DO UPDATE SET note = coalesce(EXCLUDED.note, headline_reports.note), status = 'open', created_at = now()`,
    [id, item.title.slice(0, 400), item.url.slice(0, 1000), item.source.name?.slice(0, 200) ?? null, reason, note, reporter.slice(0, 40)]
  )
  return true
}

/* ---------- The details answer ---------- */

export type PublisherAnswer = {
  status: 'ok' | 'none'
  authors: string[]
  section: string | null
  keywords: string[]
  siteName: string | null
  publishedAt: string | null
  modifiedAt: string | null
  image: string | null
  /** The summary to show: GNews's, or the publisher's own preview text when it is fuller. */
  description: string | null
  canonical: string | null
  lang: string | null
  paywalled: boolean
  words: number | null
  readMinutes: number | null
  fetchedAt: string | null
}

/** Exported for the check: what leaves the server for a stored record. Listed fields only. */
export function publisherAnswer(m: MetaRow | null, gnewsDescription: string | null, images: boolean): PublisherAnswer {
  const ok = m?.status === 'ok'
  const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null)
  return {
    status: ok ? 'ok' : 'none',
    // Names only: an address or a path stored as an author before the reader learned to refuse them is left out.
    authors: ok ? (m!.authors ?? []).map((n) => byline(n)).filter((n): n is string => !!n) : [],
    section: ok ? m!.section : null,
    keywords: ok ? (m!.keywords ?? []) : [],
    siteName: ok ? m!.site_name : null,
    publishedAt: ok ? iso(m!.published_at) : null,
    modifiedAt: ok ? iso(m!.modified_at) : null,
    image: ok && images ? m!.image : null,
    description: betterDescription(gnewsDescription, ok ? m!.description : null),
    canonical: ok ? m!.canonical : null,
    lang: ok ? m!.lang : null,
    paywalled: ok && m!.free === false,
    words: ok ? m!.words : null,
    readMinutes: ok && m!.words ? Math.max(1, Math.round(m!.words / 230)) : null,
    fetchedAt: ok ? iso(m!.fetched_at) : null,
  }
}

export type DetailsAnswer = {
  publisher: PublisherAnswer
  background: Background[]
  signals: Signal[]
  reactions: { up: number; down: number }
}

/** Everything the page loads after the headline itself. Null when there is no such headline. */
export async function headlineDetails(id: string): Promise<DetailsAnswer | null> {
  if (!headlinesOn() || !isItemId(id)) return null
  const item = await findItem(id)
  if (!item) return null
  const run = async (): Promise<DetailsAnswer> => {
    const [meta, bg, signals, reactions] = await Promise.all([
      // A headline kept only as a discussion's copy has no row to file the publisher's details under.
      item.archived ? Promise.resolve(null) : publisherMeta(id, item.url),
      background(item.title, item.country).catch(() => []),
      signalsFor(item.title, item.country).catch(() => []),
      reactionCounts(id),
    ])
    return { publisher: publisherAnswer(meta, item.description, config.headlines.images), background: bg, signals, reactions }
  }
  // Cached briefly once the publisher has been read; while a fetch is still pending, not at all.
  const known = await one<{ status: string }>('SELECT status FROM headline_meta WHERE id = $1', [id])
  if (known && known.status !== 'pending') return cached('reactions', `details:${id}`, 30, run)
  return run()
}

