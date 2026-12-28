/**
 * The "For you" timeline's API contract, shared by the server (server/src/timeline/) and the site
 * (src/live/timeline.ts, src/pages/ForYouPage.tsx). Types only: no runtime code here, so the server
 * may import it (the Dockerfile copies this file into the API image).
 *
 *   GET  /api/v1/timeline?country=RW&before=<cursor>&limit=20&cat=world
 *        Headlines from other outlets, newest first, across the reader's edition and every desk,
 *        each headline once, as far back as headlines are kept (the oldest stored). With `cat`, one desk's own feed instead (the
 *        desk pages' feed that keeps going; `country` is then ignored, an unknown desk is a 400). Keyset paging on (published_at, id): `nextCursor` is
 *        null at the end. Cached ~30 s per (country, cat, before, limit). Public.
 *        One card per event: reports of the same event read for the same page are folded under the
 *        newest as `also`, with `outlets` (both absent for an event one report tells of, and from
 *        an API older than this). Matched by the titles' wording, so it is only ever a count.
 *
 *   GET  /api/v1/timeline/most-reported?country=RW
 *        The events of the last `hours` hours, in the reader's edition and the desks, that at
 *        least `minOutlets` separate outlets carry: most outlets first, at most 6, each as its
 *        lead report with the others folded under it. From the newest 600 headlines of those
 *        hours. `events` is empty when no event reaches the minimum. Cached ~2 min per edition. Public.
 *
 *   GET  /api/v1/polls/current?country=RW
 *        The polls open now (newest first, at most 5), with their counts.
 *   GET  /api/v1/polls/:id               One poll with its counts, open or closed.
 *        Both take an optional X-Device-Id header; `mine` is that device's vote (or null).
 *   POST /api/v1/polls/:id/vote   { option: number, device: string }
 *        One vote per device per poll; voting again changes the vote. Returns the Poll. Rate-limited.
 *        Pushes { t: 'poll', id } on the site socket so open pages refresh the counts.
 *
 *   Admin (staff session): GET/POST /api/v1/admin/polls, PATCH/DELETE /api/v1/admin/polls/:id
 */

/** Same shape as Headline in src/live/headlines.ts, plus the desks it was listed under. */
export type TimelineHeadline = {
  id: string
  title: string
  url: string
  source: { name: string | null; url: string | null }
  publishedAt: string | null
  lang: string | null
  description: string | null
  image: string | null
  country: string | null
  /** Desks whose lists it appeared in ('africa', 'business'…), first first. Empty for edition-only. */
  desks: string[]
  /** Published comments on its discussion (/news/:id), 0 when none. */
  comments: number
  /** Like/dislike counts, as GET /headlines/reactions gives them. */
  reactions: { up: number; down: number }
  /**
   * The other reports of the same event folded under this one, newest first, at most 8. Each has
   * its own page here (/news/:id). Absent when there are none.
   */
  also?: FoldedReport[]
  /** How many separate outlets report the event, this one's among them (can be more than `also` lists). Absent with `also`. */
  outlets?: number
}

/** A report folded under a card: what names it and links to its page. */
export type FoldedReport = {
  id: string
  title: string
  source: { name: string | null; url: string | null }
  publishedAt: string | null
  lang: string | null
  country: string | null
}

export type MostReported = {
  configured: boolean
  images: boolean
  credit: { name: string; url: string }
  /** The hours looked back. */
  hours: number
  /** The fewest separate outlets an event needs to be listed. */
  minOutlets: number
  /** Most outlets first; every one has `also` and `outlets`. */
  events: TimelineHeadline[]
}

export type TimelinePage = {
  configured: boolean
  images: boolean
  credit: { name: string; url: string }
  items: TimelineHeadline[]
  /** Pass as `before` for the next page; null when there is no more. */
  nextCursor: string | null
}

export type Poll = {
  id: number
  question: string
  options: string[]
  /** Votes per option, same order as `options`. */
  counts: number[]
  total: number
  /** This device's vote (index into options), or null. */
  mine: number | null
  /** 'pulse': the automatic daily poll on the day's most-discussed headline. 'editor': written by staff. */
  kind: 'pulse' | 'editor'
  /** The headline or story it is about, if any. */
  about: { kind: 'headline' | 'story'; id: string; title: string; path: string } | null
  opensAt: string
  closesAt: string
  closed: boolean
}

export type PollsAnswer = { polls: Poll[] }
