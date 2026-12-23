/**
 * Reader polls (contract: src/live/timelineApi.ts).
 *
 *   Pulse    Once a day, on one instance, the headline of the last 24 hours with the most
 *            engagement (likes and dislikes plus published comments) gets a poll with a fixed
 *            question and fixed answers (PULSE_QUESTION, PULSE_OPTIONS), open 24 hours. With no
 *            engagement at all, the newest international headline with a picture. Nothing is ever
 *            generated: the words are the ones written here. One per UTC day (a unique index).
 *   Editor   Written by staff in the dashboard (routes.ts), about a headline or one of our stories,
 *            for everyone or one edition's readers.
 *   Votes    One per voter per poll, changeable while the poll is open. The voter is the same as for
 *            headline reactions (voterId: a signed-in reader, or a salted hash of the browser's own
 *            id, never the id or an address), and anonymous votes count once per origin and option
 *            (COUNTED_VOTER), exactly as likes do.
 */
import type { Poll } from '../../../src/live/timelineApi'
import { publish } from '../bus'
import { bump, cached } from '../cache'
import { one, q } from '../db'
import { COUNTED_VOTER } from '../headlines/details'
import { cleanItems } from '../headlines/lists'
import { LOCKS, tryLead } from '../leader'
import { log } from '../log'
import { blockedTerms } from '../webtrends/engine'

export const PULSE_QUESTION = 'How does this news leave you feeling?'
export const PULSE_OPTIONS = ['Hopeful', 'Worried', 'Angry', 'Unmoved']
export const QUESTION_MAX = 200
export const OPTION_MAX = 60
export const CURRENT_MAX = 5

/* ---------- Pure parts (checked by check.ts) ---------- */

export type PollRow = {
  id: number
  kind: 'pulse' | 'editor'
  question: string
  options: string[]
  about_kind: 'headline' | 'story' | null
  about_id: string | null
  about_title: string | null
  country: string | null
  opens_at: Date | string
  closes_at: Date | string
}

export const isClosed = (p: Pick<PollRow, 'opens_at' | 'closes_at'>, now = new Date()) => new Date(p.closes_at) <= now || new Date(p.opens_at) > now

/** Why a vote cannot be taken, or null when it can. */
export function voteProblem(p: Pick<PollRow, 'opens_at' | 'closes_at' | 'options'> | null, option: number, now = new Date()): 'not_found' | 'closed' | 'option' | null {
  if (!p) return 'not_found'
  if (!Number.isInteger(option) || option < 0 || option >= p.options.length) return 'option'
  if (isClosed(p, now)) return 'closed'
  return null
}

export const aboutPath = (kind: 'headline' | 'story', id: string) => (kind === 'headline' ? `/news/${id}` : `/story/${encodeURIComponent(id)}`)

/** A stored poll as it leaves the server. `counts` by option index; `total` is their sum. */
export function toPoll(r: PollRow, counts: Record<number, number>, mine: number | null, now = new Date()): Poll {
  const c = r.options.map((_, i) => counts[i] ?? 0)
  return {
    id: r.id,
    question: r.question,
    options: r.options,
    counts: c,
    total: c.reduce((a, b) => a + b, 0),
    mine: mine !== null && mine >= 0 && mine < r.options.length ? mine : null,
    kind: r.kind,
    about: r.about_kind && r.about_id ? { kind: r.about_kind, id: r.about_id, title: r.about_title ?? '', path: aboutPath(r.about_kind, r.about_id) } : null,
    opensAt: new Date(r.opens_at).toISOString(),
    closesAt: new Date(r.closes_at).toISOString(),
    closed: isClosed(r, now),
  }
}

/** Options as staff typed them: trimmed, none empty, none twice, 2–4 of at most OPTION_MAX characters. Null if not. */
export function cleanOptions(options: string[]): string[] | null {
  const out = options.map((o) => o.trim().replace(/\s+/g, ' '))
  if (out.length < 2 || out.length > 4 || out.some((o) => !o || o.length > OPTION_MAX)) return null
  if (new Set(out.map((o) => o.toLowerCase())).size !== out.length) return null
  return out
}

/* ---------- Reading ---------- */

const COLUMNS = 'id, kind, question, options, about_kind, about_id, about_title, country, opens_at, closes_at'

/** Votes per option for many polls in one query. */
export async function countsFor(ids: number[]): Promise<Record<number, Record<number, number>>> {
  const out: Record<number, Record<number, number>> = Object.fromEntries(ids.map((id) => [id, {}]))
  if (!ids.length) return out
  const rows = await q<{ poll_id: number; option: number; n: number }>(
    `SELECT poll_id, option, count(DISTINCT ${COUNTED_VOTER})::int AS n FROM poll_votes WHERE poll_id = ANY($1) GROUP BY poll_id, option`,
    [ids]
  )
  for (const r of rows) out[r.poll_id][r.option] = r.n
  return out
}

async function minesFor(ids: number[], voter: string | null): Promise<Map<number, number>> {
  if (!voter || !ids.length) return new Map()
  const rows = await q<{ poll_id: number; option: number }>('SELECT poll_id, option FROM poll_votes WHERE poll_id = ANY($1) AND voter = $2', [ids, voter])
  return new Map(rows.map((r) => [r.poll_id, r.option]))
}

type Counted = { row: PollRow; counts: Record<number, number> }

/** The polls open now for a reader's edition (and everyone's), newest first, with counts. Cached; the caller's own votes are added after. */
export async function currentPolls(country: string | null, voter: string | null): Promise<Poll[]> {
  const c = country && /^[A-Z]{2,3}$/.test(country) ? country : null
  const list = await cached('polls', `current:${c ?? ''}`, 15, async (): Promise<Counted[]> => {
    const rows = await q<PollRow>(
      `SELECT ${COLUMNS} FROM polls WHERE opens_at <= now() AND closes_at > now() AND (country IS NULL OR country = $1) ORDER BY opens_at DESC, id DESC LIMIT ${CURRENT_MAX}`,
      [c]
    )
    const counts = await countsFor(rows.map((r) => r.id))
    return rows.map((row) => ({ row, counts: counts[row.id] }))
  })
  const mine = await minesFor(list.map((l) => l.row.id), voter)
  return list.map((l) => toPoll(l.row, l.counts, mine.get(l.row.id) ?? null))
}

export async function onePoll(id: number, voter: string | null): Promise<Poll | null> {
  const found = await cached('polls', `one:${id}`, 15, async (): Promise<Counted | null> => {
    const row = await one<PollRow>(`SELECT ${COLUMNS} FROM polls WHERE id = $1`, [id])
    return row ? { row, counts: (await countsFor([id]))[id] } : null
  })
  if (!found) return null
  const mine = await minesFor([id], voter)
  return toPoll(found.row, found.counts, mine.get(id) ?? null)
}

/* ---------- Voting ---------- */

export type VoteResult = { poll: Poll } | { error: 'not_found' | 'closed' | 'option' }

/** Cast or change a vote. `origin` for anonymous voters only (reactionOrigin). */
export async function vote(id: number, voter: string, option: number, origin: string | null): Promise<VoteResult> {
  const row = await one<PollRow>(`SELECT ${COLUMNS} FROM polls WHERE id = $1`, [id])
  const problem = voteProblem(row ?? null, option)
  if (problem) return { error: problem }
  await q(
    `INSERT INTO poll_votes (poll_id, voter, option, at, origin) VALUES ($1, $2, $3, now(), $4)
     ON CONFLICT (poll_id, voter) DO UPDATE SET option = EXCLUDED.option, at = now(), origin = EXCLUDED.origin`,
    [id, voter, option, voter.startsWith('r:') ? null : origin]
  )
  await pollChanged(id)
  return { poll: toPoll(row!, (await countsFor([id]))[id], option) }
}

/** Cached answers are dropped and open pages told which poll changed (live.ts sends { t: 'poll', id }). */
export async function pollChanged(id: number) {
  await bump('polls')
  publish('poll', { id })
}

/* ---------- The daily pulse ---------- */

type Candidate = { id: string; title: string; url: string; source_name: string | null; source_url: string | null }

/** Open today's pulse poll if there is none yet. Returns its id, or null (already open, or no headline to ask about). */
export async function openDailyPulse(): Promise<number | null> {
  const today = await one<{ id: number }>("SELECT id FROM polls WHERE kind = 'pulse' AND (opens_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date")
  if (today) return null
  const blocked = await blockedTerms()
  const fit = (rows: Candidate[]) => rows.find((r) => cleanItems([{ title: r.title, url: r.url, source: { name: r.source_name, url: r.source_url } }], blocked, 1).length) ?? null
  const discussed = await q<Candidate & { score: number }>(
    `SELECT h.id, h.title, h.url, h.source_name, h.source_url,
       (SELECT count(*) FROM headline_reactions r WHERE r.item_id = h.id AND r.at > now() - interval '24 hours')
       + (SELECT count(*) FROM comments c WHERE c.headline_id = h.id AND c.status = 'published' AND c.created_at > now() - interval '24 hours') AS score
     FROM headline_items h
     WHERE h.id IN (SELECT item_id FROM headline_reactions WHERE at > now() - interval '24 hours'
                    UNION SELECT headline_id FROM comments WHERE headline_id IS NOT NULL AND status = 'published' AND created_at > now() - interval '24 hours')
     ORDER BY score DESC, coalesce(h.published_at, h.first_seen) DESC LIMIT 20`
  )
  let pick = fit(discussed)
  if (!pick) {
    const newest = await q<Candidate>(
      `SELECT id, title, url, source_name, source_url FROM headline_items
       WHERE 'ed:INT' = ANY(lists) AND image IS NOT NULL AND last_seen > now() - interval '24 hours'
       ORDER BY coalesce(published_at, first_seen) DESC, id DESC LIMIT 20`
    )
    pick = fit(newest)
  }
  if (!pick) return null
  const r = await one<{ id: number }>(
    `INSERT INTO polls (kind, question, options, about_kind, about_id, about_title, opens_at, closes_at)
     VALUES ('pulse', $1, $2::jsonb, 'headline', $3, $4, now(), now() + interval '24 hours')
     ON CONFLICT DO NOTHING RETURNING id`,
    [PULSE_QUESTION, JSON.stringify(PULSE_OPTIONS), pick.id, pick.title.slice(0, 300)]
  )
  if (!r) return null
  log.info(`Polls: today's pulse poll is about "${pick.title.slice(0, 80)}"`)
  await pollChanged(r.id)
  return r.id
}

/** Half a minute after start, then hourly: today's pulse poll, on one instance only. */
export function startPolls() {
  const run = async () => {
    if (!(await tryLead(LOCKS.polls, 'Polls'))) return
    await openDailyPulse().catch((e) => log.warn(`Polls: the daily poll could not be opened (${e?.message ?? e})`))
  }
  setTimeout(() => void run(), 30_000).unref()
  setInterval(() => void run(), 60 * 60_000).unref()
}
