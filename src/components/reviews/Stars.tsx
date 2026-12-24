/**
 * The drawings for reviews, all inline SVG that takes its colour from the text around it:
 * stars, the star input, rating bars and the two illustrations. They use the logo's two
 * textures: solid for what readers have said, scan lines for what is still open.
 */
import React, { useId, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'

import { starLabel } from '@/live/reviews'

const STAR = 'M12 1.9l3.02 6.62 7.08.78-5.28 4.86 1.46 7.06L12 17.66l-6.28 3.56 1.46-7.06L1.9 9.3l7.08-.78z'

/** The scan-line texture, as a pattern other shapes fill with. Lines take the current colour. */
function Scan({ id, step = 3 }: { id: string; step?: number }) {
  return (
    <pattern id={id} width="24" height={step} patternUnits="userSpaceOnUse">
      <rect width="24" height={step * 0.5} fill="currentColor" />
    </pattern>
  )
}

/**
 * A row of five stars showing `value` (0 to 5, fractions drawn exactly). The filled part is
 * solid signal colour; the rest is scan lines in the text colour. Size it with a height class.
 */
export function Stars({ value, className, label }: { value: number; className?: string; /** Read aloud; omit when the figure is in the text beside it. */ label?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 132 24" className={twMerge('h-4 w-auto flex-none', className)} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <Scan id={`${id}s`} />
        {[0, 1, 2, 3, 4].map((i) => (
          <clipPath key={i} id={`${id}c${i}`}>
            <rect x="0" y="0" width={24 * Math.min(1, Math.max(0, value - i))} height="24" />
          </clipPath>
        ))}
      </defs>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i} transform={`translate(${i * 27} 0)`}>
          <path d={STAR} fill={`url(#${id}s)`} opacity="0.5" />
          <path d={STAR} fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinejoin="round" opacity="0.4" />
          <path d={STAR} clipPath={`url(#${id}c${i})`} className="fill-signal" />
        </g>
      ))}
    </svg>
  )
}

/** One star, solid or scan-lined. */
export function Star({ on, className }: { on: boolean; className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 24 24" className={twMerge('size-6', className)} aria-hidden="true">
      {on ? (
        <path d={STAR} className="fill-signal" />
      ) : (
        <>
          <defs><Scan id={id} /></defs>
          <path d={STAR} fill={`url(#${id})`} opacity="0.55" />
          <path d={STAR} fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" opacity="0.45" />
        </>
      )}
    </svg>
  )
}

/**
 * Choose 1 to 5 stars. A radio group: Tab reaches it once, the arrow keys move and choose,
 * Home and End jump to the ends. `clearable` lets the same star be pressed again to remove an
 * optional rating.
 */
export function StarInput({ value, onChange, label, size = 'lg', clearable = false, className }: {
  value: number
  onChange: (n: number) => void
  /** What is being rated, for screen readers */
  label: string
  size?: 'lg' | 'sm'
  clearable?: boolean
  className?: string
}) {
  const [hover, setHover] = useState(0)
  const group = useRef<HTMLDivElement>(null)
  const shown = hover || value
  const pick = (n: number) => {
    const next = Math.min(5, Math.max(1, n))
    onChange(next)
    group.current?.querySelector<HTMLElement>(`[data-star="${next}"]`)?.focus()
  }
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
    if (step) pick((value || (step > 0 ? 0 : 2)) + step)
    else if (e.key === 'Home') pick(1)
    else if (e.key === 'End') pick(5)
    else return
    e.preventDefault()
  }
  return (
    <div ref={group} role="radiogroup" aria-label={label} onKeyDown={onKey} onMouseLeave={() => setHover(0)} className={twMerge('flex items-center', size === 'lg' ? '-ml-1.5' : '-ml-1', className)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          data-star={n}
          aria-checked={value === n}
          aria-label={starLabel(n)}
          title={starLabel(n)}
          // One stop for Tab: the chosen star, or the first when nothing is chosen.
          tabIndex={value === n || (!value && n === 1) ? 0 : -1}
          onMouseEnter={() => setHover(n)}
          onFocus={() => setHover(0)}
          onClick={() => onChange(clearable && value === n ? 0 : n)}
          className={twMerge(
            'flex flex-none items-center justify-center rounded-full outline-none transition-transform duration-150 ease-out focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:ring-offset-transparent active:scale-90',
            size === 'lg' ? 'size-11' : 'size-9'
          )}
        >
          <Star on={n <= shown} className={size === 'lg' ? 'size-8' : 'size-[22px]'} />
        </button>
      ))}
    </div>
  )
}

/** A horizontal bar: the share that is filled is solid, the rest is scan lines. `share` is 0 to 1. */
export function RatingBar({ share, className }: { share: number; className?: string }) {
  const id = useId()
  const w = Math.min(100, Math.max(0, share * 100))
  return (
    <svg viewBox="0 0 100 6" preserveAspectRatio="none" className={twMerge('h-1.5 w-full', className)} aria-hidden="true">
      <defs>
        <pattern id={id} width="3" height="6" patternUnits="userSpaceOnUse"><rect width="1.2" height="6" fill="currentColor" /></pattern>
      </defs>
      <rect width="100" height="6" fill={`url(#${id})`} opacity="0.28" />
      <rect width={w} height="6" fill="currentColor" />
    </svg>
  )
}

/**
 * Five stars and their reflection across the signal axis: the mirror, waiting for the first
 * rating. For the page's "be the first" state.
 */
export function FirstReviewArt({ className }: { className?: string }) {
  const id = useId()
  const xs = [8, 50, 92, 134, 176]
  return (
    <svg viewBox="0 0 208 96" className={twMerge('h-24 w-auto', className)} aria-hidden="true">
      <defs>
        <Scan id={id} step={2.4} />
      </defs>
      {xs.map((x, i) => (
        <g key={x} transform={`translate(${x} ${14 - (i === 2 ? 6 : i === 1 || i === 3 ? 3 : 0)})`}>
          <path d={STAR} fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          {i === 2 && <path d={STAR} className="fill-signal" />}
        </g>
      ))}
      <line x1="0" y1="47" x2="208" y2="47" className="stroke-signal" strokeWidth="1.2" strokeDasharray="3 3" />
      {xs.map((x, i) => (
        <g key={x} transform={`translate(${x} ${80 + (i === 2 ? 6 : i === 1 || i === 3 ? 3 : 0)}) scale(1 -1)`} opacity={i === 2 ? 0.75 : 0.5}>
          <path d={STAR} fill={`url(#${id})`} />
          <path d={STAR} fill="none" stroke="currentColor" strokeWidth="0.7" strokeLinejoin="round" opacity="0.6" />
        </g>
      ))}
    </svg>
  )
}

/**
 * One star split down the logo's axis: the left half solid, the right half scan lines, the
 * signal dot on the line. For the "How are we doing?" card.
 */
export function MirrorStar({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 48 48" className={twMerge('size-12', className)} aria-hidden="true">
      <defs>
        <Scan id={id} step={2.6} />
        <clipPath id={`${id}l`}><rect x="0" y="0" width="12" height="24" /></clipPath>
        <clipPath id={`${id}r`}><rect x="12" y="0" width="12" height="24" /></clipPath>
      </defs>
      <g transform="translate(4 6) scale(1.667)">
        <path d={STAR} clipPath={`url(#${id}l)`} fill="currentColor" />
        <path d={STAR} clipPath={`url(#${id}r)`} fill={`url(#${id})`} />
      </g>
      <line x1="24" y1="0" x2="24" y2="7" className="stroke-signal" strokeWidth="1.2" strokeDasharray="2 2" />
      <line x1="24" y1="34" x2="24" y2="48" className="stroke-signal" strokeWidth="1.2" strokeDasharray="2 2" />
      <circle cx="24" cy="21" r="3" className="fill-signal" />
    </svg>
  )
}
