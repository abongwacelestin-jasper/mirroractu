/**
 * Reader reviews and ratings of MirrorActu itself: the contract between the API and the site.
 * Only real reviews written by readers are ever shown; nothing here is seeded or invented.
 *
 * Routes (all under /api/v1):
 *   GET  /reviews/summary              -> ReviewSummary            (public, cached)
 *   GET  /reviews?sort=&before=&limit= -> ReviewPage               (public; published reviews only)
 *   GET  /reviews/mine                 -> { review: Review | null } (signed-in reader)
 *   PUT  /reviews/mine                 -> { review: Review }        body: ReviewInput (create or edit)
 *   DELETE /reviews/mine               -> { ok: true }
 *   POST /reviews/:id/helpful          -> { helpful: number, mine: boolean }  (signed-in; toggles)
 *   POST /reviews/:id/report           -> { ok: true }              body: { reason: string }
 */
export type ReviewAspect = 'trust' | 'freshness' | 'design' | 'speed'

export type Review = {
  id: string
  /** 1 to 5 */
  rating: number
  /** Optional per-aspect ratings, 1 to 5 */
  aspects?: Partial<Record<ReviewAspect, number>>
  /** The reader's words; may be empty for a rating without text. Plain text. */
  text: string
  /** Display name the reader chose for their account, or null (shown as "A reader"). */
  author: string | null
  /** ISO 3166-1 alpha-2 of the edition the reader used when writing, if known */
  country: string | null
  createdAt: string
  /** Set when the reader edited it later */
  editedAt: string | null
  helpful: number
  /** Whether the signed-in reader marked it helpful */
  mine?: boolean
  /** A reply from MirrorActu staff, if any */
  reply?: { text: string; at: string } | null
  /** Only on /reviews/mine: 'published' | 'pending' (awaiting moderation) | 'hidden' */
  status?: 'published' | 'pending' | 'hidden'
}

export type ReviewInput = { rating: number; aspects?: Partial<Record<ReviewAspect, number>>; text?: string }

export type ReviewSummary = {
  /** Published ratings counted */
  count: number
  /** Mean rating to one decimal, or null when count is 0 */
  average: number | null
  /** How many ratings at each star, index 0 = one star … index 4 = five stars */
  distribution: [number, number, number, number, number]
  aspects: Partial<Record<ReviewAspect, { average: number; count: number }>>
  /** How many reviews carry text */
  withText: number
  updatedAt: string
}

export type ReviewPage = { reviews: Review[]; /** pass as `before` for the next page; null at the end */ next: string | null }
