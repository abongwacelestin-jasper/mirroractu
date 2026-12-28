import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Headphones } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { Button, ButtonLink, TextLink } from '@/components/ui'
import { BriefHeadline, BriefPart, PART_TITLE, markBriefRead, useSeen } from '@/live/brief'
import { QUEUE_MAX, enqueue, next, useListen } from '@/live/listen'

/*
 * The Brief's furniture: the numbered part every block sits in, the contents list in the header
 * (which fills in as the reader moves down the page), the Listen button (the site's own player,
 * given the Brief's headlines as a queue) and the "caught up" end.
 */

const two = (n: number) => String(n).padStart(2, '0')
const partId = (part: BriefPart) => `brief-${part}`
const calm = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** One numbered part of the Brief: "02/05", its title, a note on the right (its source, its age). */
export function Chapter({ part, n, of, note, to, linkLabel, children, className }: { part: BriefPart; n: number; of: number; note?: React.ReactNode; to?: string; linkLabel?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={partId(part)} data-brief-part={part} aria-labelledby={`${partId(part)}-h`} className={twMerge('scroll-mt-28 border-t-2 border-ink pb-8 pt-3 lg:pb-10', className)}>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3.5 gap-y-1 lg:mb-4">
        <span aria-hidden="true" className="font-mono text-[12.5px] font-semibold tabular-nums text-signal-deep">
          {two(n)}
          <span className="font-normal text-faint">{`/${two(of)}`}</span>
        </span>
        <h2 id={`${partId(part)}-h`} tabIndex={-1} className="text-[clamp(22px,2.1vw,29px)] font-bold leading-none tracking-[-0.03em] outline-none">
          <span className="sr-only">{`Part ${n} of ${of}: `}</span>
          {PART_TITLE[part]}
        </h2>
        {note && <div className="text-[12.5px] text-muted sm:ml-auto">{note}</div>}
        {to && <TextLink to={to} className={twMerge('text-[13.5px]', !note && 'ml-auto')}>{linkLabel}</TextLink>}
      </div>
      {children}
    </section>
  )
}

/** Which parts the reader has moved past: a part counts once its foot is above the middle of the screen. */
function usePartsRead(parts: BriefPart[]): Set<BriefPart> {
  const [done, setDone] = useState<Set<BriefPart>>(() => new Set())
  const key = parts.join(',')
  useEffect(() => {
    let raf = 0
    const look = () => {
      raf = 0
      const passed = parts.filter((p) => {
        const r = document.getElementById(partId(p))?.getBoundingClientRect()
        return !!r && r.height > 0 && r.bottom < window.innerHeight * 0.6
      })
      setDone((was) => (passed.every((p) => was.has(p)) ? was : new Set([...was, ...passed])))
    }
    const on = () => (raf ||= window.requestAnimationFrame(look))
    look()
    window.addEventListener('scroll', on, { passive: true })
    return () => {
      window.removeEventListener('scroll', on)
      window.cancelAnimationFrame(raf)
    }
  }, [key])
  return done
}

/** The Brief's contents, in the page's ink header: each part a link to it, ticked once read; the bar is how far through. */
export function Contents({ parts }: { parts: BriefPart[] }) {
  const done = usePartsRead(parts)
  const read = parts.filter((p) => done.has(p)).length
  const go = (e: React.MouseEvent, part: BriefPart) => {
    const el = document.getElementById(partId(part))
    if (!el) return
    e.preventDefault()
    el.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' })
    document.getElementById(`${partId(part)}-h`)?.focus({ preventScroll: true })
  }
  return (
    <nav aria-label="In today’s Brief">
      <div role="progressbar" aria-valuemin={0} aria-valuemax={parts.length} aria-valuenow={read} aria-label="Parts of the Brief read" className="flex gap-1">
        {parts.map((p) => <i key={p} className={twMerge('block h-1 flex-1 motion-safe:transition-colors motion-safe:duration-300', done.has(p) ? 'bg-signal' : 'bg-mirror/30')} />)}
      </div>
      <ol className="no-scrollbar mt-2.5 flex gap-x-1.5 overflow-x-auto lg:grid lg:grid-cols-2 lg:gap-x-6 lg:overflow-visible">
        {parts.map((p, i) => (
          <li key={p} className="flex-none">
            <a
              href={`#${partId(p)}`}
              onClick={(e) => go(e, p)}
              data-track="brief:contents"
              className="group flex items-center gap-2 rounded-full border border-rule-dark px-3 py-1.5 text-[13.5px] font-semibold text-white transition-colors duration-150 hover:border-mirror lg:rounded-none lg:border-0 lg:border-b lg:border-rule-dark lg:px-0 lg:py-[7px]"
            >
              <span aria-hidden="true" className={twMerge('font-mono text-[12px] tabular-nums', done.has(p) ? 'text-mirror' : 'text-signal')}>{two(i + 1)}</span>
              <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{PART_TITLE[p]}</span>
              {done.has(p) && <Check aria-hidden="true" className="size-3.5 flex-none text-signal lg:ml-auto" strokeWidth={2.6} />}
              {done.has(p) && <span className="sr-only">(read)</span>}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * Listen to the Brief: its headlines are handed to the site's player as a queue and the first one
 * starts. Each is read from its own page (the headline, the outlet, what the outlet published), in
 * a voice for its language. Not shown where the browser cannot speak.
 */
export function ListenBrief({ items, className }: { items: BriefHeadline[]; className?: string }) {
  const listen = useListen()
  if (!listen.supported || !items.length) return null
  const n = Math.min(items.length, QUEUE_MAX)
  const queued = items.filter((h) => listen.track?.id === h.id || listen.queue.some((q) => q.id === h.id)).length
  const on = queued > 0 && listen.status !== 'idle'
  return (
    <button
      type="button"
      data-track="brief:listen"
      aria-pressed={on}
      disabled={listen.status === 'loading'}
      onClick={() => {
        if (on) return
        for (const h of items.slice(0, n)) enqueue({ id: h.id, title: h.title, outlet: h.source.name })
        void next()
      }}
      className={twMerge('inline-flex items-center gap-2 rounded-full border border-rule-dark px-4 py-2 text-[14px] font-semibold text-white transition-colors duration-150 hover:border-mirror disabled:opacity-60 aria-pressed:border-signal', className)}
    >
      <Headphones aria-hidden="true" className="size-4 text-signal" />
      {on ? `Playing: ${queued} ${queued === 1 ? 'headline' : 'headlines'} in the player` : `Listen: ${n} headlines`}
    </button>
  )
}

/**
 * The end of the Brief, which is not the end of the page: what the reader has just been through,
 * counted, and the ways on. The endless feed follows it. Reaching it records the visit, so the
 * next one can say what is new since.
 */
export function CaughtUp({ parts, headlines, outlets, asOf }: { parts: number; headlines: number; outlets: number; asOf: string | null }) {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useSeen(ref)
  useEffect(() => {
    if (seen) markBriefRead()
  }, [seen])
  const time = asOf ? new Date(asOf).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null
  return (
    <section aria-labelledby="brief-end" className="border-t-2 border-ink pb-2 pt-4">
      <div ref={ref} className="grid items-end gap-x-10 gap-y-5 rounded-[10px] bg-paper p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-signal-deep">
            <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-signal text-ink"><Check className="size-3.5" strokeWidth={3} /></span>
            {`${parts} of ${parts}`}
          </p>
          <h2 id="brief-end" className="mt-2 font-serif text-[clamp(28px,3.2vw,44px)] font-normal leading-[1.05] tracking-[-0.015em]">You are caught up.</h2>
          <p className="mt-2 max-w-[62ch] text-[15px] leading-[1.45] text-muted">
            {`That was today’s Brief${time ? ` as of ${time}` : ''}: ${headlines} ${headlines === 1 ? 'headline' : 'headlines'} from ${outlets} ${outlets === 1 ? 'outlet' : 'outlets'}, as they published them, and the site’s live figures. `}
            It is put together again as its sources update. The newest from every desk carries on below, as far back as you care to go.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <ButtonLink to="/coming-up" variant="ink" size="sm" data-track="brief:end:coming-up">What is coming up</ButtonLink>
          <ButtonLink to="/for-you" variant="line" size="sm" data-track="brief:end:for-you">For you</ButtonLink>
          <Button
            variant="line"
            size="sm"
            data-track="brief:end:top"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' })
              document.getElementById('content')?.focus({ preventScroll: true })
            }}
          >
            <ArrowUp aria-hidden="true" className="size-4" />
            Back to the top
          </Button>
        </div>
      </div>
    </section>
  )
}
