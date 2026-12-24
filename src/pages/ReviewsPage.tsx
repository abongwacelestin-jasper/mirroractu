/**
 * /reviews: what readers say about MirrorActu. The figures and every review come from the API
 * (src/live/reviews.ts); nothing here is written by us. With no ratings yet the page shows no
 * figures at all, only the invitation to write the first.
 */
import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { SignInDialog } from '@/components/comments/SignInDialog'
import { StickyRail } from '@/components/layout/StickyRail'
import { useToast } from '@/components/overlays/Toast'
import { GhostFigures, GhostReviews, HeroInvite, HowItWorks } from '@/components/reviews/EmptyState'
import { ReviewDialog, ReviewForm } from '@/components/reviews/ReviewForm'
import { basedOn } from '@/components/reviews/ReviewStrip'
import { RatingBar, Star, Stars } from '@/components/reviews/Stars'
import { Button, Container, PageHeader } from '@/components/ui'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { getCountry } from '@/data/geo'
import { ApiError } from '@/lib/api'
import { useReader } from '@/lib/reader'
import { ASPECTS, Review, ReviewSort, ReviewSummary, SORTS, deleteReview, readDraft, reportReview, starLabel, useMyReview, useReviewSummary, useReviews } from '@/live/reviews'

const day = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}
const count = (n: number) => n.toLocaleString('en')

export function ReviewsPage() {
  const { summary, available, status, retry } = useReviewSummary()
  const rated = !!summary && summary.count > 0 && summary.average !== null
  // "Rate MirrorActu" and a tapped star open the form in a dialog, with that star chosen.
  const [dialog, setDialog] = useState<{ open: boolean; rating?: number }>({ open: false })
  const rate = (rating?: number) => setDialog({ open: true, rating: typeof rating === 'number' ? rating : undefined })

  return (
    <>
      <PageHeader
        title="Reader reviews"
        intro="What readers think of MirrorActu, in their own words. One rating per reader, and you can change yours at any time."
        aside={
          rated ? (
            <div className="flex items-end gap-4 lg:flex-col lg:items-end lg:gap-2">
              <p className="text-[76px] font-extrabold leading-[0.8] tracking-[-0.055em] tabular-nums lg:text-[104px]" aria-label={`Rated ${summary!.average!.toFixed(1)} out of 5`}>{summary!.average!.toFixed(1)}</p>
              <div className="lg:text-right">
                <Stars value={summary!.average!} className="h-6 text-mirror lg:ml-auto" />
                <p className="mt-1.5 text-[14px] text-mirror-light">{basedOn(summary!.count)}</p>
              </div>
            </div>
          ) : available ? (
            <HeroInvite onRate={rate} />
          ) : undefined
        }
      />
      {available && summary ? (
        <Body summary={summary} rated={rated} onRate={rate} />
      ) : status === 'absent' ? (
        <Container className="py-10">
          <p className="max-w-[46ch] font-serif text-[22px] leading-snug">Reviews could not be loaded just now.</p>
          <p className="mt-2 max-w-[52ch] text-muted">Check your connection and try again. Nothing you wrote is lost: a review in progress is kept in this browser.</p>
          <Button variant="ink" className="mt-4" onClick={retry}>Try again</Button>
        </Container>
      ) : (
        <Container className="py-10" aria-busy="true"><div className="h-40 animate-pulse bg-paper" /></Container>
      )}
      <ReviewDialog open={dialog.open} rating={dialog.rating} onClose={() => setDialog((d) => ({ ...d, open: false }))} />
    </>
  )
}

function Body({ summary, rated, onRate }: { summary: ReviewSummary; rated: boolean; onRate: (rating?: number) => void }) {
  const [sort, setSort] = useState<ReviewSort>('helpful')
  const list = useReviews(sort)
  const { review: mine } = useMyReview()
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === '#write') document.getElementById('write')?.scrollIntoView({ block: 'start' })
  }, [hash])

  const shown = ASPECTS.filter((a) => summary.aspects[a.id]?.count)
  return (
    <>
      {/* No rating yet: how it works, and drawings of the figures to come (never figures). */}
      {!rated && <HowItWorks />}
      {!rated && <GhostFigures />}
      {rated && (
        <section aria-label="Ratings in figures" className="border-b border-rule bg-paper">
          <Container className={`grid gap-x-12 gap-y-6 py-6 lg:py-7 ${shown.length ? 'md:grid-cols-2' : ''}`}>
            <div className="min-w-0">
              <h2 className="text-[13.5px] font-semibold text-muted">How the ratings are spread</h2>
              <ol className="mt-2 grid gap-1.5">
                {[5, 4, 3, 2, 1].map((n) => {
                  const c = summary.distribution[n - 1] ?? 0
                  return (
                    <li key={n} className="grid grid-cols-[34px_minmax(0,1fr)_minmax(86px,auto)] items-center gap-3 text-[14px] tabular-nums" aria-label={`${n} ${n === 1 ? 'star' : 'stars'}: ${count(c)} of ${count(summary.count)}`}>
                      <span className="flex items-center gap-1 font-semibold">{n}<Star on className="size-3.5" /></span>
                      <RatingBar share={summary.count ? c / summary.count : 0} className="h-2 text-ink" />
                      <span className="text-right text-muted">{`${count(c)} (${Math.round((summary.count ? c / summary.count : 0) * 100)}%)`}</span>
                    </li>
                  )
                })}
              </ol>
            </div>
            {shown.length > 0 && (
              <div className="min-w-0">
                <h2 className="text-[13.5px] font-semibold text-muted">Rated part by part</h2>
                <dl className="mt-2 grid gap-1.5">
                  {shown.map((a) => {
                    const v = summary.aspects[a.id]!
                    return (
                      <div key={a.id} className="grid grid-cols-[minmax(76px,auto)_minmax(0,1fr)_minmax(86px,auto)] items-center gap-3 text-[14px] tabular-nums">
                        <dt className="font-semibold" title={a.about}>{a.name}</dt>
                        <RatingBar share={v.average / 5} className="h-2 text-ink" />
                        <dd className="text-right"><b className="font-semibold">{v.average.toFixed(1)}</b> <span className="text-muted">{`from ${count(v.count)}`}</span></dd>
                      </div>
                    )
                  })}
                </dl>
                {summary.withText > 0 && <p className="mt-2.5 text-[13.5px] text-muted">{summary.withText === 1 ? '1 reader also wrote a review.' : `${count(summary.withText)} readers also wrote a review.`}</p>}
              </div>
            )}
          </Container>
        </section>
      )}

      <Container className="grid gap-x-12 gap-y-7 py-7 lg:grid-cols-[minmax(0,1fr)_400px] lg:py-9">
        <aside className="min-w-0 lg:order-2">
          <StickyRail><Write first={!rated} /></StickyRail>
        </aside>

        <section aria-labelledby="reviews-h" className="min-w-0 lg:order-1">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b-2 border-ink pb-2.5">
            <h2 id="reviews-h" className="text-[24px]">What readers wrote</h2>
            <div className="hidden gap-1 sm:flex" role="group" aria-label="Order">
              {SORTS.map((s) => (
                <button key={s.value} type="button" aria-pressed={sort === s.value} onClick={() => setSort(s.value)} className="rounded-full px-3 py-1.5 text-[13.5px] font-semibold text-muted transition-colors hover:text-ink aria-pressed:bg-ink aria-pressed:text-white">{s.label}</button>
              ))}
            </div>
            <ChoiceMenu className="sm:hidden" label="Order" value={sort} options={SORTS} onChange={(v) => setSort(v as ReviewSort)} />
          </div>

          {list.status === 'loading' && <div aria-busy="true" className="grid gap-px">{[0, 1, 2].map((i) => <div key={i} className="mt-4 h-24 animate-pulse bg-paper" />)}</div>}
          {list.status === 'error' && (
            <p className="py-5 text-muted">The reviews could not be loaded. <button type="button" onClick={list.retry} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">Try again</button></p>
          )}
          {/* No written review published yet: outline cards show the layout, captioned as a preview. */}
          {list.status === 'ready' && list.reviews.length === 0 && <GhostReviews onRate={() => onRate()} />}
          <ol>
            {list.reviews.map((r) => <ReviewItem key={r.id} review={r} own={mine?.id === r.id} onHelpful={() => list.toggleHelpful(r.id)} />)}
          </ol>
          {list.next && (
            <div className="pt-5">
              <Button variant="line" disabled={list.more} onClick={() => list.loadMore()} className="disabled:opacity-60">{list.more ? 'Loading…' : 'Show more reviews'}</Button>
            </div>
          )}
        </section>
      </Container>
    </>
  )
}

/** The reader's own place on the page: sign in, the form, or their review with Edit and Delete. */
function Write({ first = false }: { first?: boolean }) {
  const { reader, loaded } = useReader()
  const { review, loaded: mineLoaded } = useMyReview()
  const [editing, setEditing] = useState(false)
  const [signIn, setSignIn] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const toast = useToast()
  const box = 'scroll-mt-28 border-t-[3px] border-ink bg-white pt-4'

  if (!loaded || (reader && !mineLoaded)) return <div id="write" aria-busy="true" className={box}><div className="h-32 animate-pulse bg-paper" /></div>

  if (!reader) {
    return (
      <section id="write" aria-labelledby="write-h" className={box}>
        <h2 id="write-h" className="text-[24px]">{first ? 'Write the first review' : 'Write a review'}</h2>
        <p className="mt-1.5 max-w-[46ch] text-[15px] text-muted">Rate MirrorActu from one to five stars and say why. Reviews are public and carry your display name, so they need a free reader account.</p>
        <Button variant="ink" className="mt-4" onClick={() => setSignIn(true)}>{readDraft() ? 'Sign in to finish your review' : 'Write a review'}</Button>
        <SignInDialog open={signIn} onClose={() => setSignIn(false)} next="/reviews#write" reason="Sign in to write a review." />
      </section>
    )
  }

  if (review && !editing) {
    return (
      <section id="write" aria-labelledby="write-h" className={box}>
        <h2 id="write-h" className="text-[24px]">Your review</h2>
        {review.status === 'pending' && <p role="status" className="mt-2 flex items-start gap-2.5 bg-paper px-3.5 py-2.5 text-[14.5px]"><i aria-hidden="true" className="mt-[7px] size-2 flex-none rounded-full bg-dew" />Awaiting a check before it appears. Only you can see it for now.</p>}
        {review.status === 'hidden' && <p role="status" className="mt-2 bg-paper px-3.5 py-2.5 text-[14.5px]">A moderator has hidden this review from other readers. You can change it and send it again.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Stars value={review.rating} className="h-5 text-ink" label={starLabel(review.rating)} />
          <span className="text-[13.5px] text-muted">{`${review.editedAt ? 'Edited' : 'Written'} ${day(review.editedAt ?? review.createdAt)}`}</span>
        </div>
        {review.text && <p className="mt-2 whitespace-pre-line break-words font-serif text-[17.5px] leading-[1.45]">{review.text}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button variant="ink" size="sm" onClick={() => setEditing(true)}>Edit your review</Button>
          {confirm ? (
            <span className="text-[14px]">
              Delete it for good?{' '}
              <button
                type="button"
                className="font-semibold text-signal-deep underline underline-offset-2"
                onClick={async () => {
                  try {
                    await deleteReview()
                    toast('Review deleted.')
                  } catch (e) {
                    toast(e instanceof ApiError && e.message ? e.message : 'Your review could not be deleted. Try again.')
                  }
                  setConfirm(false)
                }}
              >
                Yes, delete
              </button>{' '}
              <button type="button" className="text-muted underline underline-offset-2" onClick={() => setConfirm(false)}>Keep it</button>
            </span>
          ) : (
            <button type="button" className="min-h-10 px-1 text-[14px] text-muted hover:text-ink" onClick={() => setConfirm(true)}>Delete</button>
          )}
        </div>
      </section>
    )
  }

  return (
    <section id="write" aria-labelledby="write-h" className={box}>
      <h2 id="write-h" className="mb-2 text-[24px]">{review ? 'Edit your review' : first ? 'Write the first review' : 'Write a review'}</h2>
      <ReviewForm
        key={review?.id ?? 'new'}
        initial={review ? { rating: review.rating, aspects: review.aspects, text: review.text } : null}
        onSaved={() => setEditing(false)}
        onCancel={review ? () => setEditing(false) : undefined}
      />
    </section>
  )
}

const REASONS = ['Spam or advertising', 'Abusive or hateful', 'Not about MirrorActu', 'Something else']

function ReviewItem({ review: r, own, onHelpful }: { review: Review; own: boolean; onHelpful: () => void }) {
  const { reader } = useReader()
  const toast = useToast()
  const [signIn, setSignIn] = useState(false)
  const [menu, setMenu] = useState(false)
  const [reported, setReported] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const country = r.country ? getCountry(r.country) : null
  const place = country && country.code !== 'INT' ? country.name : ''

  useEffect(() => {
    if (!menu) return
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', away)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', away)
    }
  }, [menu])

  const report = async (reason: string) => {
    setMenu(false)
    try {
      await reportReview(r.id, reason)
      setReported(true)
      toast('Reported. A moderator will read it.')
    } catch (e) {
      toast(e instanceof ApiError && e.message ? e.message : 'The report could not be sent. Try again.')
    }
  }

  return (
    <li className="border-b border-rule py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Stars value={r.rating} className="h-[18px] text-ink" label={starLabel(r.rating)} />
          <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-[14px] text-muted">
            <b className="text-[15px] font-semibold text-ink">{r.author ?? 'A reader'}</b>
            {own && <span className="rounded-full bg-ink px-2 py-px text-[11.5px] font-semibold text-white">You</span>}
            {place && <span>{place}</span>}
            <time dateTime={r.createdAt}>{day(r.createdAt)}</time>
            {r.editedAt && <span title={`Edited ${day(r.editedAt)}`}>edited</span>}
          </p>
        </div>
        {!own && (
          <div ref={menuRef} className="relative -mr-2 -mt-1.5 flex-none">
            <button type="button" aria-label="More about this review" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)} className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
              <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
            </button>
            {menu && (
              <div role="menu" aria-label="Report this review" className="absolute right-0 top-full z-20 w-[230px] border border-rule bg-white py-1.5 shadow-[0_18px_40px_-14px_rgba(14,20,36,.45)]">
                <p className="px-3.5 pb-1 pt-1 text-[12.5px] text-muted">{reported ? 'You reported this review.' : 'Report this review as'}</p>
                {!reported && REASONS.map((reason) => (
                  <button key={reason} type="button" role="menuitem" onClick={() => report(reason)} className="block w-full px-3.5 py-2 text-left text-[14.5px] hover:bg-paper">{reason}</button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {r.text && <p className="mt-2 max-w-[68ch] whitespace-pre-line break-words font-serif text-[17.5px] leading-[1.45]">{r.text}</p>}
      {r.aspects && Object.keys(r.aspects).length > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-[13.5px] text-muted tabular-nums">
          {ASPECTS.filter((a) => r.aspects?.[a.id]).map((a) => <span key={a.id}>{`${a.name} ${r.aspects![a.id]}/5`}</span>)}
        </p>
      )}

      {r.reply?.text && (
        <div className="mt-3 max-w-[68ch] border-l-[3px] border-signal bg-paper px-3.5 py-2.5">
          <p className="text-[13px] font-semibold"><span translate="no">MirrorActu</span> replied{r.reply.at && day(r.reply.at) ? <span className="font-normal text-muted">{` on ${day(r.reply.at)}`}</span> : null}</p>
          <p className="mt-1 whitespace-pre-line break-words text-[15px] leading-snug">{r.reply.text}</p>
        </div>
      )}

      {!own && (
        <button
          type="button"
          aria-pressed={!!r.mine}
          onClick={() => (reader ? onHelpful() : setSignIn(true))}
          className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-full border border-rule-strong px-3.5 text-[13.5px] font-semibold tabular-nums transition-colors hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 10v11H3V10zM7 10l4.5-7.5a2 2 0 0 1 3.4 1.9L13.5 10H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 21H7" /></svg>
          {`Helpful (${count(r.helpful)})`}
        </button>
      )}
      {signIn && <SignInDialog open={signIn} onClose={() => setSignIn(false)} next="/reviews" reason="Sign in to mark reviews as helpful." />}
    </li>
  )
}
