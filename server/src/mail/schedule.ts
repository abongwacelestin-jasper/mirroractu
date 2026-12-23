/**
 * The morning email, sent by itself. On only with MORNING_EDITION=true (config.ts); otherwise
 * editions go out only when an editor sends one from the dashboard.
 *
 *   When      Every edition (a country, or 'INT') at 06:30 in that country's time zone (the zones
 *             TV listings use, from src/data/geo.ts). Readers with no country, or one without an
 *             edition, get the international edition at 06:30 Africa/Lagos (UTC+1). An edition not
 *             sent by 11:00 local time (the API was down) waits for the next morning.
 *   What      MirrorActu's own stories first published in the last 24 hours. With fewer than 8, the
 *             freshest headlines from other outlets fill it to 8 (the edition's list, then the
 *             international one), each labelled with the outlet, showing only its own summary and
 *             linking to its page on MirrorActu and to the original. Nothing to say: nothing sent.
 *   Once      Each edition is claimed for the day by inserting its morning_editions row: whichever
 *             instance's INSERT goes through sends it, so restarts and several instances never send
 *             it twice. Each reader is marked with the day they were sent it (subscribers.
 *             morning_sent_on); a send that stopped half way is resumed after 15 minutes of silence,
 *             to the readers not yet marked.
 *   Editors   If an editor sent an edition from the dashboard in the last 12 hours, the automatic
 *             one is skipped for that day.
 */
import { getCountry } from '../../../src/data/geo'
import { config } from '../config'
import { one, q } from '../db'
import { headlines } from '../headlines/engine'
import { nearSame } from '../headlines/lists'
import { ZONE } from '../tv/tvmaze'
import { type Mail, type Outgoing, sendMany, siteUrl } from './send'
import { listHeaders, recentStories, trendsFor, unsubscribeLink } from './service'
import * as T from './templates'

type Log = { info: (msg: string) => void; warn: (msg: string) => void; error: (msg: string) => void }

/** Minutes after local midnight: send from 06:30, give up at 11:00. */
export const SEND_AT = 6 * 60 + 30
export const LAST_AT = 11 * 60
/** Own stories wanted; below this, outside headlines fill the edition up to it. */
export const EDITION_SIZE = 8
/** Readers with no edition of their own. */
export const DEFAULT_ZONE = 'Africa/Lagos'
const TICK_MS = 5 * 60_000
const STALE_CLAIM_MIN = 15
const OUTSIDE_MAX_AGE_H = 36
const MARK = 'https://unsubscribe.invalid/token'

/* ---------- Pure parts (checked by check-morning.ts) ---------- */

export const editionOf = (country: string | null | undefined) => getCountry((country ?? '').toUpperCase() || undefined).code
export const zoneOf = (edition: string) => ZONE[edition] ?? DEFAULT_ZONE

/** The local day ('YYYY-MM-DD') and minutes after midnight in `zone` at `now`. */
export function localClock(zone: string, now: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((p) => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** The local day to send for, if `zone` is inside its morning window at `now`; otherwise null. */
export function dueDay(zone: string, now: Date): string | null {
  const { day, minutes } = localClock(zone, now)
  return minutes >= SEND_AT && minutes < LAST_AT ? day : null
}

export const editionDate = (zone: string, now: Date) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: zone }).format(now)

type Headline = { id: string; title: string; url: string; source: { name: string | null }; description: string | null; publishedAt: string | null }

const outletName = (h: Headline) => {
  if (h.source.name?.trim()) return h.source.name.trim()
  try {
    return new URL(h.url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

/**
 * Outside headlines to add to `ownCount` own stories: none when there are enough of our own,
 * otherwise enough to reach EDITION_SIZE. Fresh ones only, each once (by id or a near-identical
 * title), and only those whose outlet can be named.
 */
export function fillWith(ownCount: number, lists: Headline[][], site: string, now: Date, size = EDITION_SIZE): T.OutsideLine[] {
  const want = Math.max(0, size - ownCount)
  if (!want) return []
  const out: T.OutsideLine[] = []
  const seen: Headline[] = []
  for (const h of lists.flat()) {
    if (out.length >= want) break
    const outlet = outletName(h)
    if (!outlet || !/^https?:\/\//i.test(h.url)) continue
    if (h.publishedAt && now.getTime() - new Date(h.publishedAt).getTime() > OUTSIDE_MAX_AGE_H * 3600_000) continue
    if (seen.some((s) => s.id === h.id || nearSame(s.title, h.title))) continue
    seen.push(h)
    out.push({ title: h.title, outlet, summary: h.description, url: `${site}/news/${h.id}`, source: h.url })
  }
  return out
}

export function subjectFor(stories: T.EditionStory[], outside: T.OutsideLine[]) {
  if (stories[0]) return `MirrorActu morning: ${stories[0].h}`
  return `MirrorActu morning: ${outside[0].title} (${outside[0].outlet})`
}

/* ---------- Building an edition ---------- */

/** The edition for `edition` (a country code or 'INT') at `now`, or null when there is nothing to send. */
export async function buildMorning(edition: string, now = new Date(), unsubscribeUrl = MARK, assets?: string): Promise<{ mail: Mail; own: number; outside: number } | null> {
  const zone = zoneOf(edition)
  const country = edition === 'INT' ? null : edition
  const stories = await recentStories(24, EDITION_SIZE)
  let outside: T.OutsideLine[] = []
  if (stories.length < EDITION_SIZE) {
    const lists: Headline[][] = []
    if (country) lists.push((await headlines(country, null, 20, { hurry: false })).items)
    lists.push((await headlines(null, null, 20, { hurry: false })).items)
    outside = fillWith(stories.length, lists, siteUrl(), now)
  }
  if (!stories.length && !outside.length) return null
  const mail = T.newsletter({ site: siteUrl(), assets }, { subject: subjectFor(stories, outside), stories, outside, unsubscribeUrl, date: editionDate(zone, now), ...(await trendsFor(country)) })
  return { mail, own: stories.length, outside: outside.length }
}

/* ---------- Sending ---------- */

type Reader = { id: number; email: string; token: string; country: string | null; sent_on: string | null }

async function claim(edition: string, day: string, zone: string) {
  const fresh = await one('INSERT INTO morning_editions (edition, day, zone) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING edition', [edition, day, zone])
  if (fresh) return 'new'
  // Another instance started it and went quiet (it died part way): carry on where it stopped.
  const resumed = await one(
    "UPDATE morning_editions SET claimed_at = now(), note = 'resumed' WHERE edition = $1 AND day = $2 AND status = 'sending' AND claimed_at < now() - make_interval(mins => $3) RETURNING edition",
    [edition, day, STALE_CLAIM_MIN]
  )
  return resumed ? 'resumed' : null
}

const finish = (edition: string, day: string, status: 'sent' | 'failed' | 'skipped', note?: string) =>
  q('UPDATE morning_editions SET status = $3, note = coalesce($4, note), finished_at = now() WHERE edition = $1 AND day = $2', [edition, day, status, note ?? null])

async function sendOne(edition: string, day: string, readers: Reader[], now: Date, log: Log) {
  const zone = zoneOf(edition)
  const how = await claim(edition, day, zone)
  if (!how) return
  if (how === 'new' && (await one("SELECT 1 FROM newsletters WHERE status IN ('sending', 'sent') AND created_at > now() - interval '12 hours'"))) {
    await finish(edition, day, 'skipped', 'An editor sent an edition from the dashboard in the last 12 hours.')
    log.info(`Morning email ${edition} ${day}: skipped, an editor sent one from the dashboard`)
    return
  }
  const built = await buildMorning(edition, now)
  if (!built) {
    await finish(edition, day, 'skipped', 'Nothing to send: no stories of our own and no fresh headlines.')
    log.warn(`Morning email ${edition} ${day}: skipped, nothing to send`)
    return
  }
  const { mail } = built
  await q('UPDATE morning_editions SET subject = $3, own_stories = $4, outside = $5, recipients = recipients + $6 WHERE edition = $1 AND day = $2', [edition, day, mail.subject.slice(0, 300), built.own, built.outside, readers.length])
  let sent = 0
  let failed = 0
  for (let i = 0; i < readers.length; i += 100) {
    const ids = readers.slice(i, i + 100).map((r) => r.id)
    // Still subscribed, and not yet sent today (by this send or one that stopped half way).
    const live = new Set((await q<{ id: number }>("SELECT id FROM subscribers WHERE id = ANY($1) AND status = 'confirmed' AND (morning_sent_on IS NULL OR morning_sent_on < $2::date)", [ids, day])).map((r) => Number(r.id)))
    const chunk = readers.slice(i, i + 100).filter((r) => live.has(Number(r.id)))
    if (!chunk.length) continue
    const out: Outgoing[] = chunk.map((r) => {
      const mine = unsubscribeLink(r.token)
      return { to: r.email, kind: 'newsletter.morning', mail: { subject: mail.subject, html: mail.html.split(MARK).join(mine), text: mail.text.split(MARK).join(mine) }, headers: listHeaders(r.token) }
    })
    const r = await sendMany(out)
    sent += r.sent
    failed += r.failed
    // Marked whatever the outcome: one attempt a day, never a retry storm against the mail service.
    await q('UPDATE subscribers SET morning_sent_on = $2::date WHERE id = ANY($1)', [chunk.map((x) => x.id), day])
    await q('UPDATE morning_editions SET delivered = delivered + $3, failed = failed + $4, claimed_at = now() WHERE edition = $1 AND day = $2', [edition, day, r.sent, r.failed])
  }
  await finish(edition, day, sent === 0 && failed > 0 ? 'failed' : 'sent')
  log.info(`Morning email ${edition} ${day}: ${sent} sent, ${failed} not sent (${built.own} own stories, ${built.outside} outside headlines)`)
}

let running = false

/** One pass: every edition whose morning it is, with readers not yet sent today. Exported for tests. */
export async function morningTick(log: Log, now = new Date()) {
  if (running) return
  running = true
  try {
    const readers = await q<Reader>("SELECT id, email, token, country, morning_sent_on::text AS sent_on FROM subscribers WHERE status = 'confirmed' ORDER BY id")
    const byEdition = new Map<string, Reader[]>()
    for (const r of readers) {
      const e = editionOf(r.country)
      if (!byEdition.has(e)) byEdition.set(e, [])
      byEdition.get(e)!.push(r)
    }
    for (const [edition, list] of byEdition) {
      const day = dueDay(zoneOf(edition), now)
      if (!day) continue
      const waiting = list.filter((r) => !r.sent_on || r.sent_on < day)
      if (!waiting.length) continue
      try {
        await sendOne(edition, day, waiting, now, log)
      } catch (e: any) {
        log.error(`Morning email ${edition} ${day} failed: ${e?.message ?? e}`)
        await finish(edition, day, 'failed', String(e?.message ?? e).slice(0, 300)).catch(() => {})
      }
    }
  } finally {
    running = false
  }
}

/** Start the daily morning email. Does nothing unless MORNING_EDITION=true. */
export function startMorningEdition(log: Log = console) {
  if (!config.morningEdition) return
  log.info('Morning email: sends itself each day at 06:30 in each edition’s time zone')
  const run = () => void morningTick(log).catch((e) => log.error(`Morning email: ${e?.message ?? e}`))
  setTimeout(run, 20_000).unref()
  setInterval(run, TICK_MS).unref()
}
