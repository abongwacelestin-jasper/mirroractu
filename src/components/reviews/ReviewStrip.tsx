import React, { Suspense, lazy, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { Container, buttonClass } from '@/components/ui'
import { useMyReview, useReviewSummary } from '@/live/reviews'
import { InviteStars, Stars } from './Stars'

// The form arrives when "Rate MirrorActu" is first pressed, not with every page.
const ReviewDialog = lazy(() => import('./ReviewForm').then((m) => ({ default: m.ReviewDialog })))

/** "Based on 1,204 reader ratings", as one sentence. */
export const basedOn = (count: number) => (count === 1 ? 'Based on 1 reader rating' : `Based on ${count.toLocaleString('en')} reader ratings`)

/**
 * What readers say about MirrorActu, in one line: the average, the stars, how many ratings,
 * a link to the reviews and a button to rate. With no ratings yet it invites the first one and
 * shows no figures. It draws nothing at all until the API has answered with a summary.
 *
 *   tone="light"  a band for the lower part of the front page
 *   tone="dark"   a row inside the footer
 */
export function ReviewStrip({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const { summary, available } = useReviewSummary()
  const { review } = useMyReview()
  const [open, setOpen] = useState(false)
  const [used, setUsed] = useState(false)
  /** The star tapped in the row, when that is how the dialog was opened. */
  const [picked, setPicked] = useState<number | undefined>()
  const rate = (n?: number) => {
    setPicked(n)
    setUsed(true)
    setOpen(true)
  }
  const { pathname } = useLocation()
  const dark = tone === 'dark'
  // The footer's row stands aside where the page above it already says the same.
  if (!available || !summary || (dark && pathname === '/reviews')) return null
  const rated = summary.count > 0 && summary.average !== null
  const body = (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-3 ${dark ? 'border-b border-rule-dark py-4' : 'border-y border-ink py-4'}`}>
      {rated ? (
        <Link to="/reviews" className="group flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1" aria-label={`MirrorActu is rated ${summary.average!.toFixed(1)} out of 5. ${basedOn(summary.count)}. Read the reviews`}>
          <span className={`text-[40px] font-extrabold leading-none tracking-[-0.045em] tabular-nums ${dark ? 'text-white' : ''}`}>{summary.average!.toFixed(1)}</span>
          <span className="min-w-0">
            <Stars value={summary.average!} className={`h-[18px] ${dark ? 'text-mirror' : 'text-ink'}`} />
            <span className={`mt-1 block text-[13.5px] decoration-signal decoration-2 underline-offset-4 group-hover:underline ${dark ? 'text-mirror-light' : 'text-muted'}`}>{basedOn(summary.count)}</span>
          </span>
        </Link>
      ) : (
        <div className="flex min-w-0 items-center gap-3">
          {/* A real control: the stars light in turn, follow the pointer, and a tap opens the form with that star. */}
          <InviteStars label="Rate MirrorActu" onPick={rate} className={`flex-none ${dark ? 'text-mirror' : 'text-ink'}`} />
          <p className="min-w-0">
            <span className={`block text-[17px] font-semibold leading-tight ${dark ? 'text-white' : ''}`}>How are we doing?</span>
            <span className={`block text-[13.5px] ${dark ? 'text-mirror-light' : 'text-muted'}`}>No one has rated MirrorActu yet. Be the first.</span>
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:ml-auto">
        {rated && <Link to="/reviews" className={`text-[14px] font-semibold underline decoration-signal decoration-2 underline-offset-4 ${dark ? 'text-white' : ''}`}>Read the reviews</Link>}
        <button type="button" onClick={() => rate()} className={buttonClass({ variant: dark ? 'solid' : 'ink', size: 'sm' })}>{review ? 'Edit your review' : 'Rate MirrorActu'}</button>
      </div>
      {used && <Suspense fallback={null}><ReviewDialog open={open} rating={picked} onClose={() => setOpen(false)} /></Suspense>}
    </div>
  )
  if (dark) return <section aria-label="Reader ratings">{body}</section>
  return (
    <section aria-label="Reader ratings" className="py-7">
      <Container>{body}</Container>
    </section>
  )
}

/** The footer's link to the reviews page, there only when the site has reviews. */
export function ReviewsFootLink({ className }: { className?: string }) {
  const { available } = useReviewSummary()
  return available ? <li><Link to="/reviews" className={className}>Reader reviews</Link></li> : null
}
