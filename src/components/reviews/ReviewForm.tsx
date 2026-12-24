import React, { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { SignInDialog } from '@/components/comments/SignInDialog'
import { Modal } from '@/components/overlays/Modal'
import { useToast } from '@/components/overlays/Toast'
import { Button } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { currentReader, useReader } from '@/lib/reader'
import { ASPECTS, REVIEW_MAX, STAR_WORDS, Review, ReviewInput, readDraft, saveReview, useMyReview, writeDraft } from '@/live/reviews'
import { MirrorStar, StarInput } from './Stars'

/**
 * Rate MirrorActu: stars (required), four optional aspects, optional words. Used on /reviews,
 * in the "Rate MirrorActu" dialog and in the "How are we doing?" card. A reader who is not
 * signed in can fill it in; pressing the button keeps what they wrote in this browser, opens
 * the sign-in dialog, and sends it as soon as they are signed in.
 */
export function ReviewForm({ initial, startRating, rating: ratingProp, onRating, hideStars = false, onSaved, onCancel, compact = false }: {
  /** The reader's existing review, when editing */
  initial?: ReviewInput | null
  /** The star the reader tapped to get here (a new review only) */
  startRating?: number
  /** Pass both to keep the stars outside the form (the card has them in its head). */
  rating?: number
  onRating?: (n: number) => void
  hideStars?: boolean
  onSaved?: (review: Review) => void
  onCancel?: () => void
  /** Tighter, for the card and the dialog */
  compact?: boolean
}) {
  const id = useId()
  const { reader } = useReader()
  const toast = useToast()
  const [start] = useState(() => initial ?? readDraft())
  const [own, setOwn] = useState(initial ? initial.rating : startRating || start?.rating || 0)
  const rating = ratingProp ?? own
  const setRating = onRating ?? setOwn
  const [aspects, setAspects] = useState<NonNullable<ReviewInput['aspects']>>(start?.aspects ?? {})
  const [text, setText] = useState(start?.text ?? '')
  const [state, setState] = useState<'idle' | 'saving'>('idle')
  const [error, setError] = useState('')
  const [signIn, setSignIn] = useState(false)
  /** Set while the sign-in dialog is open for this form: send once the reader is signed in. */
  const waiting = useRef(false)
  const editing = !!initial

  // A draft with stars, opened in the card: tell the card which star it was.
  useEffect(() => {
    if (onRating && !ratingProp && start?.rating) onRating(start.rating)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const input = (): ReviewInput => ({ rating, aspects, text: text.trim() })
  const send = async () => {
    setState('saving')
    setError('')
    try {
      const review = await saveReview(input())
      toast(review.status === 'pending' ? 'Review sent. It appears after a check.' : editing ? 'Review updated.' : 'Review published. Thank you.', undefined, 4000)
      onSaved?.(review)
    } catch (e) {
      const why = e instanceof ApiError && e.message ? e.message : 'Your review could not be saved. Try again.'
      setError(why)
      toast(why, undefined, 5000)
    } finally {
      setState('idle')
    }
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (state === 'saving') return
    if (!rating) return setError('Choose a star rating first.')
    if (text.length > REVIEW_MAX) return setError(`Shorten your review to ${REVIEW_MAX} characters.`)
    if (!reader) {
      writeDraft(input())
      waiting.current = true
      return setSignIn(true)
    }
    void send()
  }
  // Signed in from the dialog (the 6-digit code): send what they wrote.
  useEffect(() => {
    if (!reader || !waiting.current) return
    waiting.current = false
    setSignIn(false)
    void send()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader])

  const left = REVIEW_MAX - text.length
  return (
    <form noValidate onSubmit={submit} className="min-w-0">
      {!hideStars && (
        <div>
          <p id={`${id}-q`} className={compact ? 'text-[15px] font-semibold' : 'text-[17px] font-semibold'}>How would you rate MirrorActu?</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3">
            <StarInput value={rating} onChange={(n) => { setRating(n); setError('') }} label="Your rating of MirrorActu" />
            <p aria-hidden="true" className="min-h-5 text-[14.5px] font-semibold text-signal-deep first-letter:uppercase">{rating ? STAR_WORDS[rating - 1] : ''}</p>
          </div>
        </div>
      )}

      <fieldset className={hideStars ? '' : 'mt-3 border-t border-rule pt-3'}>
        <legend className="float-left w-full text-[13.5px] text-muted">Rate the parts, if you like</legend>
        <div className="clear-both grid pt-1">
          {ASPECTS.map((a) => (
            <div key={a.id} className="flex min-w-0 items-center justify-between gap-2 border-b border-rule py-px last:border-0">
              <span className="min-w-0 truncate text-[14.5px] font-medium" title={a.about}>{a.name}</span>
              <StarInput size="sm" clearable value={aspects[a.id] ?? 0} onChange={(n) => setAspects((s) => ({ ...s, [a.id]: n || undefined }))} label={`${a.name}: ${a.about}`} className="text-muted" />
            </div>
          ))}
        </div>
      </fieldset>

      <div className="mt-3">
        <label htmlFor={`${id}-t`} className="flex items-baseline justify-between gap-3 text-[13.5px] text-muted">
          <span>Your review, if you want to add one</span>
          <span className={`flex-none tabular-nums ${left < 0 ? 'font-semibold text-signal-deep' : ''}`} aria-live={left < 50 ? 'polite' : 'off'}>{`${text.length} of ${REVIEW_MAX}`}</span>
        </label>
        <textarea
          id={`${id}-t`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={compact ? 3 : 4}
          maxLength={REVIEW_MAX + 200}
          aria-invalid={left < 0}
          placeholder="What works for you, and what should we do better?"
          className="mt-1 block w-full resize-y rounded-[10px] border border-rule-strong bg-white px-3.5 py-2.5 text-base leading-snug text-ink outline-none placeholder:text-faint focus:border-ink focus:ring-2 focus:ring-signal"
        />
      </div>

      <p role="alert" className={`text-[14px] font-medium text-signal-deep ${error ? 'mt-2' : ''}`}>{error}</p>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" variant="ink" disabled={state === 'saving'} className="disabled:opacity-60">
          {state === 'saving' ? 'Sending…' : editing ? 'Save changes' : reader ? 'Publish review' : 'Sign in and publish'}
        </Button>
        {onCancel && <button type="button" onClick={onCancel} className="min-h-10 px-1 text-[14px] text-muted hover:text-ink">Cancel</button>}
      </div>
      <p className="mt-2.5 text-[12.5px] leading-snug text-muted">
        {reader
          ? reader.displayName
            ? `Reviews are public and shown with your display name, ${reader.displayName}.`
            : 'Reviews are public. Yours is shown as “A reader” until you choose a display name on your account page.'
          : 'Reviews are public and shown with your display name. We email you a sign-in link: there is no password.'}{' '}
        <Link to="/community" className="underline underline-offset-2 hover:text-ink">Community guidelines</Link>
      </p>

      <SignInDialog
        open={signIn}
        onClose={() => {
          setSignIn(false)
          // Closed without signing in here: the link in the email brings them back to the form.
          if (!currentReader()) waiting.current = false
        }}
        next="/reviews#write"
        reason="Sign in to publish your review. What you wrote is kept in this browser."
      />
    </form>
  )
}

/**
 * After sending: the mirror star with a tick drawn on it, thanks, and what happens next (it
 * counts now, or it waits for a check).
 */
export function ThankYou({ review, onDone }: { review: Review; onDone: () => void }) {
  const pending = review.status === 'pending'
  return (
    <div role="status" className="flex items-start gap-4 py-1">
      <span className="star-pop relative flex-none text-ink">
        <MirrorStar className="size-14" />
        <svg viewBox="0 0 24 24" className="absolute -bottom-1 -right-1 size-7" aria-hidden="true">
          <circle cx="12" cy="12" r="11" className="fill-signal" />
          <path d="M6.5 12.5l3.6 3.6 7.4-8" fill="none" stroke="#0e1424" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="check-draw" />
        </svg>
      </span>
      <div className="min-w-0">
        <h3 className="font-serif text-[26px] font-normal leading-[1.05]">Thank you.</h3>
        <p className="mt-1 text-[15px] text-muted">{pending ? 'Your review will appear after a check. Only you can see it until then.' : 'Your rating counts now, and it is on the reviews page.'}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button variant="ink" size="sm" onClick={onDone}>Done</Button>
          <Link to="/reviews" onClick={onDone} className="text-[14px] font-semibold underline decoration-signal decoration-2 underline-offset-4">Reader reviews</Link>
        </div>
      </div>
    </div>
  )
}

/** The form in a dialog, opened by "Rate MirrorActu" or by tapping a star (`rating`). */
export function ReviewDialog({ open, onClose, rating }: { open: boolean; onClose: () => void; rating?: number }) {
  const { review } = useMyReview()
  const [saved, setSaved] = useState<Review | null>(null)
  useEffect(() => {
    if (open) setSaved(null)
  }, [open])
  const title = saved ? 'Thank you' : review ? 'Edit your review' : 'Rate MirrorActu'
  return (
    <Modal open={open} onClose={onClose} title={title} className="sm:max-w-[540px] sm:p-8">
      {saved ? (
        <ThankYou review={saved} onDone={onClose} />
      ) : (
        <>
          <div className="mb-4 flex items-center gap-3 pr-8">
            <MirrorStar className="size-11 flex-none text-ink" />
            <div>
              <h2 className="text-[26px] font-extrabold leading-none tracking-[-0.03em]">{title}</h2>
              <p className="mt-1 text-[14px] text-muted">One rating per reader. You can change it at any time.</p>
            </div>
          </div>
          <ReviewForm key={`${review?.id ?? 'new'}-${rating ?? 0}`} compact startRating={rating} initial={review ? { rating: review.rating, aspects: review.aspects, text: review.text } : null} onSaved={setSaved} />
        </>
      )}
    </Modal>
  )
}
