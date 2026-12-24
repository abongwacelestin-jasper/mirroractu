import React, { useEffect, useState } from 'react'
import { AnimatePresence, m as motion, useReducedMotion } from 'framer-motion'

import { modalOpen, usePromptTurn, useSheet } from '@/lib/prompts'
import { useStoredValue } from '@/lib/store'
import { Review, hasRated, starLabel, useMyReview, useReviewSummary } from '@/live/reviews'
import { ReviewForm, ThankYou } from './ReviewForm'
import { MirrorStar, StarInput, Stars } from './Stars'

const EASE = [0.23, 1, 0.32, 1] as const
/** How long into a page before it may ask, and how long it stays away once closed. */
const SHOW_AFTER_MS = 20000
export const RATE_REST_MS = 30 * 24 * 60 * 60 * 1000

/**
 * "How are we doing?": a small card (bottom right; a sheet above the tab bar on phones) with
 * five stars. One tap on a star opens the short form in place. Layout decides who may be asked
 * (a reader who has come back on three days or opened five items, never on a first visit); the
 * prompt queue decides when (src/lib/prompts.ts: never on a session's first page, never over
 * another panel or a dialog, one prompt a session). It is never shown again once the reader has
 * rated, and rests for 30 days after being closed. A reader who is not signed in picks stars
 * and writes first, and is asked to sign in only on sending.
 */
export function RatePrompt({ enabled }: { enabled: boolean }) {
  const { available } = useReviewSummary()
  const { review } = useMyReview()
  const [asked, setAsked] = useStoredValue('ma-rate-asked', '0')
  const [open, setOpen] = useState(false)
  const [rating, setRating] = useState(0)
  const [saved, setSaved] = useState<Review | null>(null)
  const reduce = useReducedMotion()
  const rested = Date.now() - Number(asked) > RATE_REST_MS

  const [turn, done] = usePromptTurn('rate', enabled && available && rested && !review && !hasRated(), SHOW_AFTER_MS)
  useEffect(() => {
    if (turn) setOpen(true)
  }, [turn])
  useSheet('rate', open)

  const close = () => {
    setOpen(false)
    setAsked(String(Date.now()))
    done()
  }
  // Escape closes it wherever focus is, the text box included, unless a dialog (sign-in) is on top.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !modalOpen()) close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          role="complementary"
          aria-label="How are we doing?"
          initial={{ y: '110%' }}
          animate={{ y: 0 }}
          exit={{ y: '110%' }}
          transition={{ duration: reduce ? 0 : 0.42, ease: EASE }}
          className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-[57] max-h-[calc(100dvh-76px-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain bg-white text-ink shadow-[0_-24px_60px_-20px_rgba(14,20,36,.7)] sm:inset-x-auto sm:right-5 sm:w-[400px] sm:shadow-[0_24px_60px_-16px_rgba(14,20,36,.6)] lg:bottom-5"
        >
          <div className="relative bg-ink text-white">
            <motion.div aria-hidden="true" className="axis-x h-0.5 origin-left" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: reduce ? 0 : 0.7, delay: 0.25, ease: EASE }} />
            <div className="px-5 pb-3.5 pt-4 pr-12">
              <div className="flex items-center gap-3">
                <MirrorStar className="size-11 flex-none" />
                <div className="min-w-0">
                  <h2 className="font-serif text-[27px] font-normal leading-[1.05]">How are we doing?</h2>
                  <p className="text-[13.5px] text-mirror-light">{saved ? 'Sent.' : rating ? `You chose ${starLabel(rating)}.` : 'Tap a star to rate MirrorActu.'}</p>
                </div>
              </div>
              {saved ? <Stars value={saved.rating} className="ml-1.5 mt-3.5 h-6 text-mirror" label={starLabel(saved.rating)} /> : <StarInput value={rating} onChange={setRating} label="Your rating of MirrorActu" className="mt-2 text-mirror" />}
            </div>
          </div>
          <AnimatePresence initial={false}>
            {saved && (
              <motion.div key="thanks" initial={{ opacity: 0, y: reduce ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduce ? 0 : 0.3, ease: EASE }} className="px-5 pb-5 pt-4">
                <ThankYou review={saved} onDone={() => { setOpen(false); done() }} />
              </motion.div>
            )}
            {rating > 0 && !saved && (
              <motion.div key="form" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} transition={{ duration: reduce ? 0 : 0.3, ease: EASE }} className="overflow-hidden">
                <div className="px-5 pb-5 pt-3.5">
                  <ReviewForm compact hideStars rating={rating} onRating={setRating} onSaved={setSaved} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <button type="button" onClick={close} aria-label="Close" className="absolute right-1 top-2 flex size-11 items-center justify-center rounded-full text-2xl text-mirror hover:bg-white/10 hover:text-white">×</button>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
