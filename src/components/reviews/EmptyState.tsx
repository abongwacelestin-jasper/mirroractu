/**
 * What /reviews shows before anyone has rated or written: drawings of how the ratings and the
 * reviews will look, and how to add the first. Everything here is a drawing of the layout, never
 * a review: no names, no words, no scores, no counts (dashes stand where figures will go), and
 * each block says once that it is a preview. Screen readers get that sentence and none of the
 * drawings. The moment real data arrives, the page stops rendering these.
 */
import React, { useEffect, useRef, useState } from 'react'
import { m as motion, useReducedMotion } from 'framer-motion'

import { Button, Container } from '@/components/ui'
import { ASPECTS } from '@/live/reviews'
import { InviteStars, Star, Stars } from './Stars'

const EASE = [0.23, 1, 0.32, 1] as const

/** Marks its element [data-seen] the first time it is scrolled into view; CSS starts the drawing then. */
function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return [ref, seen] as const
}

/** The hero's right side when there is no rating yet: the stars to tap, the line and the button. */
export function HeroInvite({ onRate }: { onRate: (rating?: number) => void }) {
  return (
    <div className="min-w-0 lg:text-right">
      <InviteStars size="lg" label="Rate MirrorActu" onPick={onRate} className="text-mirror lg:-mr-2 lg:ml-auto lg:justify-end" />
      <p className="mt-1 font-serif text-[22px] leading-tight text-white sm:text-[24px]">Be the first to rate MirrorActu.</p>
      <Button className="mt-3" onClick={() => onRate()}>Rate MirrorActu</Button>
    </div>
  )
}

/** One preview bar: a dashed outline with a scan-line fill that grows, then settles at half, like all the others. */
function GhostBar({ i, peak }: { i: number; peak: number }) {
  return (
    <span className="block h-2 border border-dashed border-rule-strong">
      <span className="ghost-grow block h-full bg-ink/15" style={{ ['--i' as string]: i, ['--peak' as string]: peak }} />
    </span>
  )
}

/** "How ratings will look": the spread from five stars to one, and the four parts, with no figures. */
export function GhostFigures() {
  const [ref, seen] = useSeen<HTMLDivElement>()
  return (
    <section aria-label="Preview of how ratings will be shown" className="border-b border-rule bg-paper">
      <Container className="py-6 lg:py-7">
        <p className="text-[14.5px]"><b className="font-semibold">How ratings will look.</b> <span className="text-muted">A preview of the layout: no one has rated yet, so there are no figures.</span></p>
        <div ref={ref} data-seen={seen ? '' : undefined} aria-hidden="true" className="mt-3 grid gap-x-12 gap-y-5 md:grid-cols-2">
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-muted">How the ratings are spread</p>
            <div className="mt-2 grid gap-1.5">
              {[5, 4, 3, 2, 1].map((n, i) => (
                <div key={n} className="grid grid-cols-[34px_minmax(0,1fr)_28px] items-center gap-3 text-[14px]">
                  <span className="flex items-center gap-1 font-semibold text-muted">{n}<Star on={false} className="size-3.5" /></span>
                  <GhostBar i={i} peak={[0.95, 0.8, 0.7, 0.62, 0.56][i]} />
                  <span className="text-right text-faint">–</span>
                </div>
              ))}
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-muted">Rated part by part</p>
            <div className="mt-2 grid gap-1.5">
              {ASPECTS.map((a, i) => (
                <div key={a.id} className="grid grid-cols-[84px_minmax(0,1fr)_28px] items-center gap-3 text-[14px]">
                  <span className="font-semibold text-muted">{a.name}</span>
                  <GhostBar i={i + 3} peak={[0.9, 0.75, 0.85, 0.7][i]} />
                  <span className="text-right text-faint">–</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}

/** Grey lines standing for a reader's words, with a light band passing over them. */
function Lines({ widths }: { widths: string[] }) {
  return (
    <span className="mt-2.5 grid max-w-[60ch] gap-2">
      {widths.map((w, i) => <span key={i} className="shimmer block h-3 bg-paper-2/80" style={{ width: w, animationDelay: `${i * 120}ms` }} />)}
    </span>
  )
}

/**
 * "How reviews will look": outline cards in the real list layout, captioned once. Shown while no
 * written review is published. The first card carries the invitation.
 */
export function GhostReviews({ onRate }: { onRate: () => void }) {
  const reduce = useReducedMotion()
  const cards = [['92%', '78%', '40%'], ['85%', '55%'], ['70%']]
  return (
    <div role="group" aria-label="Preview of how reviews will appear">
      <p className="mt-3 text-[14.5px] text-muted">Preview: this is how reader reviews will appear. None have been written yet.</p>
      <ol>
        {cards.map((widths, i) => (
          <motion.li
            key={i}
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.45, delay: i * 0.1, ease: EASE }}
            className="border-b border-dashed border-rule-strong py-4"
            style={{ opacity: reduce ? 1 - i * 0.22 : undefined }}
          >
            <div aria-hidden="true" style={{ opacity: 1 - i * 0.24 }}>
              <Stars value={0} className="h-[18px] text-ink" />
              <p className="mt-1.5 flex flex-wrap gap-x-2 text-[14px] text-faint">
                <span className="font-semibold text-muted">A reader</span>
                <span>Your country</span>
                <span>Today</span>
              </p>
              <Lines widths={widths} />
              <span className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-full border border-dashed border-rule-strong px-3.5 text-[13.5px] font-semibold text-faint">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10v11H3V10zM7 10l4.5-7.5a2 2 0 0 1 3.4 1.9L13.5 10H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 21H7" /></svg>
                Helpful (–)
              </span>
            </div>
            {i === 0 && (
              <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-l-[3px] border-signal bg-signal-wash px-3.5 py-2.5">
                <span className="font-serif text-[19px] leading-tight">Yours could be the first.</span>
                <Button variant="ink" size="sm" onClick={onRate}>Rate MirrorActu</Button>
              </p>
            )}
          </motion.li>
        ))}
      </ol>
    </div>
  )
}

const STEPS: { title: string; text: string; icon: React.ReactNode }[] = [
  {
    title: 'Rate',
    text: 'One to five stars. That alone is enough.',
    icon: <path d="M24 9.5l4.4 9.6 10.3 1.1-7.7 7.1 2.1 10.3L24 32.4l-9.1 5.2L17 27.3l-7.7-7.1 10.3-1.1z" />,
  },
  {
    title: 'Say why, if you like',
    text: 'Rate trust, freshness, design and speed, and add a few words.',
    icon: <><path d="M9 11h30v20H22l-8 7v-7H9z" /><path d="M15 18h18M15 24h11" /></>,
  },
  {
    title: 'It appears here',
    text: 'Stars alone count at once. A written review from a new reader is checked first, then appears with its stars.',
    icon: <><rect x="8" y="10" width="32" height="28" /><path d="M14 18h12M14 24h20M14 30h9" /><circle cx="35" cy="35" r="8" className="fill-signal stroke-none" /><path d="M31.2 35.2l2.6 2.6 5-5.4" className="stroke-ink" /></>,
  },
]

/** Rate, say why, it appears here: the three steps, drawn. They rise in once, in order. */
export function HowItWorks() {
  const reduce = useReducedMotion()
  return (
    <section aria-labelledby="how-h" className="border-b border-rule">
      <Container className="py-6 lg:py-7">
        <h2 id="how-h" className="sr-only">How rating works</h2>
        <ol className="grid gap-x-10 gap-y-4 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <motion.li
              key={s.title}
              initial={reduce ? false : { opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-30px' }}
              transition={{ duration: 0.45, delay: i * 0.12, ease: EASE }}
              className="grid grid-cols-[48px_minmax(0,1fr)] items-start gap-x-3.5 border-t border-ink pt-3"
            >
              <svg viewBox="0 0 48 48" className="size-12 text-ink" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{s.icon}</svg>
              <div className="min-w-0">
                <p className="text-[17px] font-semibold leading-tight"><span className="mr-1.5 tabular-nums text-signal-deep">{i + 1}</span>{s.title}</p>
                <p className="mt-1 text-[14.5px] text-muted">{s.text}</p>
              </div>
            </motion.li>
          ))}
        </ol>
      </Container>
    </section>
  )
}
