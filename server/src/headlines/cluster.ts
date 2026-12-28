/**
 * One event, many outlets: folding the reports of the same event into one group, so a feed shows
 * one card for it and says how many outlets carry it. Pure: no database, no network (checked by
 * polls/check.ts).
 *
 *   Matching   By the titles' wording only, with the matchers the lists already use (lists.ts):
 *              sameEvent in its strict form (four telling words shared, or three that are three
 *              fifths of the shorter title), or nearSame (the same headline, as a syndicated story
 *              carries it). A report joins a group when it matches any report already in it, as
 *              capEvents does, and only within FOLD_WINDOW of the group's newest report, so last
 *              month's match of the same fixture is not this week's.
 *   Mistakes   Wording can match two different events. So the count is only ever a count of
 *              outlets ("Reported by N outlets"), and the folded reports are always listed with it
 *              for the reader to check.
 *   Order      Reports arrive newest first and stay so inside a group; groups keep the order of
 *              their newest report. Nothing is lost: a report is in exactly one group, or was the
 *              same outlet's same headline again (a duplicate, as cleanItems drops it).
 */
import type { HeadlineItem } from './lists'
import { nearSame, sameEvent } from './lists'

/** At most this many other reports are listed under a card. Every one still counts as an outlet. */
export const FOLD_MAX = 8
/** Two reports further apart than this are not folded, however alike their titles. */
export const FOLD_WINDOW_MS = 48 * 3600_000
/** A pictured report this close to the newest may be the card instead of a newer one without a picture. */
export const LEAD_WINDOW_MS = 6 * 3600_000

/** One report in a group: the public item, and its time (the outlet's, or when it was first seen) in milliseconds. */
export type Member = { item: HeadlineItem; at: number }
/** The reports of one event, newest first. */
export type EventGroup<M extends Member = Member> = { members: M[] }

/** What a card lists for each folded report: enough to name it and link to its page here. Never its text or picture. */
export type FoldedReport = Pick<HeadlineItem, 'id' | 'title' | 'source' | 'publishedAt' | 'lang' | 'country'>

const host = (url: string | null | undefined) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '').toLowerCase() : ''
  } catch {
    return ''
  }
}

/** Who published it, for counting: the outlet's name, or its site when it gave no name. */
export const outletKey = (i: Pick<HeadlineItem, 'source' | 'url'>) => (i.source.name ?? '').trim().toLowerCase() || host(i.source.url) || host(i.url)

/** The two titles report the same event (see the header). */
export const sameStory = (a: string, b: string) => nearSame(a, b) || sameEvent(a, b, true)

/**
 * Put one report where it belongs. 'duplicate': the same headline already there (the same id, or
 * the same outlet with a near-identical title), not kept. 'folded': joined a group. 'new': started
 * one. 'full': it would start a group and there are already `limit` of them, so nothing changed.
 */
export function fold<M extends Member>(groups: EventGroup<M>[], m: M, limit = Infinity): 'new' | 'folded' | 'duplicate' | 'full' {
  const outlet = outletKey(m.item)
  let home: EventGroup<M> | null = null
  for (const g of groups) {
    for (const x of g.members) {
      if (x.item.id === m.item.id) return 'duplicate'
      const near = nearSame(x.item.title, m.item.title)
      if (near && outletKey(x.item) === outlet) return 'duplicate'
      if (!home && Math.abs(g.members[0].at - m.at) <= FOLD_WINDOW_MS && (near || sameEvent(x.item.title, m.item.title, true))) home = g
    }
  }
  if (home) {
    home.members.push(m)
    return 'folded'
  }
  if (groups.length >= limit) return 'full'
  groups.push({ members: [m] })
  return 'new'
}

/** How many separate outlets report the event, the card's own among them. */
export const outletsOf = (g: EventGroup) => new Set(g.members.map((m) => outletKey(m.item))).size

/**
 * The report shown as the card: the newest; or, when that one has no picture, the newest pictured
 * one published within LEAD_WINDOW of it.
 */
export function leadOf<M extends Member>(g: EventGroup<M>): M {
  const newest = g.members[0]
  if (newest.item.image) return newest
  return g.members.find((m) => !!m.item.image && newest.at - m.at <= LEAD_WINDOW_MS) ?? newest
}

/** The other reports of the group, newest first, one per outlet first (so the list names as many outlets as it can), at most `max`. */
export function foldedOf<M extends Member>(g: EventGroup<M>, lead: M, max = FOLD_MAX): FoldedReport[] {
  const rest = g.members.filter((m) => m !== lead)
  const seen = new Set([outletKey(lead.item)])
  const firsts: M[] = []
  const again: M[] = []
  for (const m of rest) {
    const k = outletKey(m.item)
    if (seen.has(k)) again.push(m)
    else {
      seen.add(k)
      firsts.push(m)
    }
  }
  const keep = new Set([...firsts, ...again].slice(0, max))
  return rest.filter((m) => keep.has(m)).map(({ item: i }) => ({ id: i.id, title: i.title, source: i.source, publishedAt: i.publishedAt, lang: i.lang, country: i.country }))
}

/** The fields a card gains: absent for an event only one report tells of. */
export function foldFields<M extends Member>(g: EventGroup<M>, lead: M): { also?: FoldedReport[]; outlets?: number } {
  return g.members.length > 1 ? { also: foldedOf(g, lead), outlets: outletsOf(g) } : {}
}

/**
 * The events carried by the most outlets: at least `min` separate outlets, most outlets first
 * (then the newer event), at most `max`. A count, never a judgement of what matters.
 */
export function mostReportedOf<M extends Member>(groups: EventGroup<M>[], min: number, max: number): EventGroup<M>[] {
  return groups
    .map((g, i) => ({ g, i, n: outletsOf(g) }))
    .filter((x) => x.n >= min)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, max)
    .map((x) => x.g)
}
