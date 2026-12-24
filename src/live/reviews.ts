/**
 * Reader reviews and ratings of MirrorActu itself, as the site reads and writes them. The shapes
 * and routes are in ./reviewsApi.ts. Only what the API returns is ever shown: there is no
 * bundled or sample review anywhere.
 *
 * When the API has no review routes (an older server), the summary cannot be read, `available`
 * stays false, and every part of the site that shows reviews leaves itself out.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { ApiError, api } from '@/lib/api'
import { onReader, useReader } from '@/lib/reader'
import { useToast } from '@/components/overlays/Toast'
import type { Review, ReviewAspect, ReviewInput, ReviewPage, ReviewSummary } from './reviewsApi'

export type { Review, ReviewAspect, ReviewInput, ReviewSummary }

export const REVIEW_MAX = 1000
export const ASPECTS: { id: ReviewAspect; name: string; about: string }[] = [
  { id: 'trust', name: 'Trust', about: 'Sources are shown and the facts hold up' },
  { id: 'freshness', name: 'Freshness', about: 'The news is current' },
  { id: 'design', name: 'Design', about: 'Easy to read and find your way' },
  { id: 'speed', name: 'Speed', about: 'Pages open quickly' },
]
export const STAR_WORDS = ['poor', 'fair', 'good', 'very good', 'excellent']
/** "1 star: poor" … "5 stars: excellent" */
export const starLabel = (n: number) => `${n} ${n === 1 ? 'star' : 'stars'}: ${STAR_WORDS[n - 1]}`

/** As the API names them; 'helpful' is its own default (reviews with words first). */
export type ReviewSort = 'helpful' | 'newest' | 'highest' | 'lowest'
export const SORTS: { value: ReviewSort; label: string }[] = [
  { value: 'helpful', label: 'Most helpful' },
  { value: 'newest', label: 'Newest' },
  { value: 'highest', label: 'Highest rated' },
  { value: 'lowest', label: 'Lowest rated' },
]
const PAGE = 10

const message = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback)

/* ---------- One small store: the summary, and the signed-in reader's own review ---------- */

type State = {
  /** 'absent': the API has no reviews (or could not be reached). */
  status: 'idle' | 'loading' | 'ready' | 'absent'
  summary: ReviewSummary | null
  mine: Review | null
  mineLoaded: boolean
  /** Rises whenever a review is saved or deleted, so lists read again. */
  version: number
}
let state: State = { status: 'idle', summary: null, mine: null, mineLoaded: false, version: 0 }
const watchers = new Set<() => void>()
const set = (next: Partial<State>) => {
  state = { ...state, ...next }
  watchers.forEach((w) => w())
}
const subscribe = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}

const isSummary = (s: any): s is ReviewSummary => !!s && typeof s.count === 'number' && Array.isArray(s.distribution) && s.distribution.length === 5

let summaryRequest: Promise<void> | null = null
function loadSummary(force = false) {
  if (summaryRequest || (!force && state.status !== 'idle')) return summaryRequest ?? Promise.resolve()
  if (state.status === 'idle') set({ status: 'loading' })
  summaryRequest = api<ReviewSummary>('/reviews/summary')
    .then((s) => set(isSummary(s) ? { status: 'ready', summary: s } : { status: 'absent', summary: null }))
    // A refresh that fails keeps what is on screen; a first read that fails means no reviews here.
    .catch(() => state.summary || set({ status: 'absent' }))
    .then(() => {
      summaryRequest = null
    })
  return summaryRequest
}

let mineFor: number | null = null
function loadMine(readerId: number) {
  if (mineFor === readerId) return
  mineFor = readerId
  api<{ review: Review | null }>('/reviews/mine')
    .then((d) => {
      if (mineFor !== readerId) return
      set({ mine: d?.review ?? null, mineLoaded: true })
      if (d?.review) markRated()
    })
    .catch(() => mineFor === readerId && set({ mine: null, mineLoaded: true }))
}
// Signing out forgets the reader's own review at once.
onReader((s) => {
  if (!s.reader && (state.mine || mineFor !== null)) {
    mineFor = null
    set({ mine: null, mineLoaded: false })
  }
})

/**
 * The published ratings in figures. `available` is false until the API has answered, and stays
 * false when it has no reviews: show nothing then. `summary.count` may be 0 (no ratings yet).
 */
export function useReviewSummary() {
  const s = useSyncExternalStore(subscribe, () => state, () => state)
  useEffect(() => {
    void loadSummary()
  }, [])
  return { summary: s.summary, available: s.status === 'ready' && !!s.summary, status: s.status, retry: () => { set({ status: 'idle' }); void loadSummary() } }
}

/** The signed-in reader's own review (published, pending or hidden), or null. */
export function useMyReview() {
  const { reader } = useReader()
  const s = useSyncExternalStore(subscribe, () => state, () => state)
  // Asked only once the API is known to have reviews.
  const ready = s.status === 'ready'
  useEffect(() => {
    void loadSummary()
    if (reader && ready) loadMine(reader.id)
  }, [reader, ready])
  return { review: reader ? s.mine : null, loaded: !reader || s.mineLoaded }
}

/** Create or change the reader's review. Throws ApiError with a sentence to show. */
export async function saveReview(input: ReviewInput): Promise<Review> {
  const aspects = Object.fromEntries(Object.entries(input.aspects ?? {}).filter(([, v]) => v)) as ReviewInput['aspects']
  const d = await api<{ review: Review }>('/reviews/mine', { method: 'PUT', body: { rating: input.rating, aspects, text: (input.text ?? '').trim().slice(0, REVIEW_MAX) } })
  if (!d?.review) throw new ApiError('Your review could not be saved. Try again.', 0)
  set({ mine: d.review, mineLoaded: true, version: state.version + 1 })
  markRated()
  clearDraft()
  void loadSummary(true)
  return d.review
}

export async function deleteReview() {
  await api('/reviews/mine', { method: 'DELETE', body: {} })
  set({ mine: null, version: state.version + 1 })
  void loadSummary(true)
}

export const reportReview = (id: string, reason: string) => api(`/reviews/${encodeURIComponent(id)}/report`, { body: { reason } })

/* ---------- The list ---------- */

type List = { reviews: Review[]; next: string | null; status: 'loading' | 'ready' | 'error'; more: boolean }

/** Published reviews in the chosen order, a page at a time, with the "Helpful" toggle. */
export function useReviews(sort: ReviewSort) {
  const version = useSyncExternalStore(subscribe, () => state.version, () => 0)
  const { reader } = useReader()
  const toast = useToast()
  const [list, setList] = useState<List>({ reviews: [], next: null, status: 'loading', more: false })
  const run = useRef(0)

  const load = useCallback(
    (before: string | null) => {
      const mine = ++run.current
      setList((l) => (before ? { ...l, more: true } : { ...l, status: l.reviews.length ? l.status : 'loading' }))
      api<ReviewPage>(`/reviews?sort=${sort}&limit=${PAGE}${before ? `&before=${encodeURIComponent(before)}` : ''}`)
        .then((d) => {
          if (mine !== run.current) return
          const got = Array.isArray(d?.reviews) ? d.reviews : []
          setList((l) => ({ reviews: before ? [...l.reviews, ...got.filter((r) => !l.reviews.some((x) => x.id === r.id))] : got, next: d?.next ?? null, status: 'ready', more: false }))
        })
        .catch((e) => {
          if (mine !== run.current) return
          setList((l) => ({ ...l, status: l.reviews.length ? 'ready' : 'error', more: false }))
          if (before) toast(message(e, 'More reviews could not be loaded. Try again.'))
        })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sort]
  )
  // Read again when the order changes, when the reader saves or deletes a review, and when they
  // sign in or out (which reviews they marked helpful comes with the list).
  useEffect(() => load(null), [load, version, reader?.id])

  /** Marks or unmarks a review as helpful: shown at once, put back if the API says no. */
  const toggleHelpful = async (id: string) => {
    const flip = (r: Review, on: boolean, n?: number): Review => ({ ...r, mine: on, helpful: n ?? Math.max(0, r.helpful + (on ? 1 : -1)) })
    const before = list.reviews.find((r) => r.id === id)
    if (!before) return
    setList((l) => ({ ...l, reviews: l.reviews.map((r) => (r.id === id ? flip(r, !before.mine) : r)) }))
    try {
      const d = await api<{ helpful: number; mine: boolean }>(`/reviews/${encodeURIComponent(id)}/helpful`, { body: {} })
      setList((l) => ({ ...l, reviews: l.reviews.map((r) => (r.id === id ? flip(r, !!d?.mine, typeof d?.helpful === 'number' ? d.helpful : undefined) : r)) }))
    } catch (e) {
      setList((l) => ({ ...l, reviews: l.reviews.map((r) => (r.id === id ? { ...r, mine: before.mine, helpful: before.helpful } : r)) }))
      toast(message(e, 'That could not be saved. Try again.'))
    }
  }

  return { ...list, loadMore: () => list.next && !list.more && load(list.next), retry: () => load(null), toggleHelpful }
}

/* ---------- Kept in this browser ---------- */

const DRAFT_KEY = 'ma-review-draft'
const RATED_KEY = 'ma-rated'

/** A review started before signing in, so the form has it again afterwards. */
export function readDraft(): ReviewInput | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')
    return d && d.rating >= 1 && d.rating <= 5 ? { rating: d.rating, aspects: d.aspects ?? {}, text: String(d.text ?? '').slice(0, REVIEW_MAX) } : null
  } catch {
    return null
  }
}
export function writeDraft(input: ReviewInput) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(input))
  } catch {
    /* blocked */
  }
}
export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY)
  } catch {
    /* blocked */
  }
}

/** This browser has rated MirrorActu: the "How are we doing?" question is not asked again. */
export function hasRated() {
  try {
    return localStorage.getItem(RATED_KEY) === '1'
  } catch {
    return false
  }
}
function markRated() {
  try {
    localStorage.setItem(RATED_KEY, '1')
  } catch {
    /* blocked */
  }
}
