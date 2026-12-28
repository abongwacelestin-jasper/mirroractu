import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'

/**
 * The building blocks of "How we work" (pages/StandardsPage.tsx): a numbered section, a figure
 * that draws itself in the first time it is seen, the numbered legend beside it, and an
 * expandable detail. Nothing here hides content from a browser without JavaScript: the figures
 * rest in their finished state and the details are native <details>.
 */

/**
 * Motion for the figures, kept with them (the site's stylesheet is not touched). A figure is
 * "armed" by script before it is painted and "seen" when it enters the screen; lines then draw
 * and nodes rise, once. Without script, or with reduced motion, nothing is ever hidden.
 */
export const STANDARDS_CSS = `
.std-line { stroke-dasharray: 1; }
@keyframes std-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes std-in { from { opacity: 0; transform: translateY(5px); } }
@media (prefers-reduced-motion: no-preference) {
  .std-fig[data-armed]:not([data-seen]) .std-line { stroke-dashoffset: 1; }
  .std-fig[data-armed]:not([data-seen]) .std-node { opacity: 0; }
  .std-fig[data-seen] .std-line { animation: std-draw 0.7s cubic-bezier(0.23, 1, 0.32, 1) both; animation-delay: calc(var(--i, 0) * 80ms + 120ms); }
  .std-fig[data-seen] .std-node { animation: std-in 0.5s cubic-bezier(0.23, 1, 0.32, 1) both; animation-delay: calc(var(--i, 0) * 80ms); }
}
`

/** The id of the section currently under the top third of the viewport. */
export function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0])
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (hit) setActive(hit.target.id)
      },
      { rootMargin: '-25% 0px -65% 0px' }
    )
    ids.forEach((id) => {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [ids.join()])
  return active
}

/** After a jump link has scrolled to a section, the keyboard carries on from its heading. */
export function focusSection(id: string) {
  document.getElementById(`${id}-h`)?.focus({ preventScroll: true })
}

export function Section({ n, id, title, lede, children }: { n: number; id: string; title: string; lede?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-40 border-t border-rule py-10 first:border-t-0 lg:scroll-mt-24 lg:py-12">
      <header className="mb-6 max-w-[46rem]">
        <p aria-hidden="true" className="mb-2 font-mono text-xs tabular-nums text-signal-deep">{String(n).padStart(2, '0')}</p>
        <h2 id={`${id}-h`} tabIndex={-1} className="text-[28px] outline-none sm:text-[34px]">{title}</h2>
        {lede && <p className="mt-2.5 font-serif text-[18px] leading-[1.4] text-muted sm:text-[19.5px]">{lede}</p>}
      </header>
      {children}
    </section>
  )
}

/** A smaller heading inside a section. `id` makes it a place other pages can link to. */
export function Sub({ id, children, className }: { id?: string; children: React.ReactNode; className?: string }) {
  return <h3 id={id} className={twMerge('scroll-mt-40 text-[19px] font-semibold tracking-[-0.015em] lg:scroll-mt-24', className)}>{children}</h3>
}

/** Text and legend on the left, the drawing on the right; stacked (drawing first) on phones. */
export function WithFigure({ figure, children }: { figure: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,340px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,430px)]">
      <div className="order-2 min-w-0 md:order-1">{children}</div>
      <div className="order-1 min-w-0 md:sticky md:top-[164px] md:order-2 lg:top-[104px] xl:top-[calc(104px+var(--head-x))]">{figure}</div>
    </div>
  )
}

/**
 * A drawing with its caption. The drawing is one image to a screen reader (its title and
 * description say what it shows); the caption and the legend beside it say the same in text.
 */
export function Figure({ caption, children, className, dark = false }: { caption: React.ReactNode; children: React.ReactNode; className?: string; dark?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    el.setAttribute('data-armed', '')
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          el.setAttribute('data-seen', '')
          io.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <figure ref={ref} className={twMerge('std-fig mx-auto w-full max-w-[440px]', className)}>
      <div className={dark ? '' : 'rounded-[6px] bg-paper p-3 text-ink sm:p-5'}>{children}</div>
      <figcaption className={twMerge('mt-2.5 text-[13px] leading-snug', dark ? 'text-mirror-light' : 'text-muted')}>{caption}</figcaption>
    </figure>
  )
}

/** The numbered points of a figure, in words. The numbers match the marks in the drawing. */
export function Legend({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <ol className="border-b border-rule">
      {items.map(([title, text], i) => (
        <li key={title} className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-2 border-t border-rule py-3.5">
          <span aria-hidden="true" className="mt-0.5 grid size-[22px] place-items-center rounded-full bg-ink text-[12px] font-bold tabular-nums text-white">{i + 1}</span>
          <div>
            <b className="block text-[16.5px] font-semibold leading-snug">{title}</b>
            <span className="mt-1 block text-[15px] text-muted">{text}</span>
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Longer detail, closed until asked for. A native <details>: it opens without any script. */
export function More({ summary, children, className }: { summary: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <details className={twMerge('group border-y border-rule', className)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[16.5px] font-semibold">
        <span>{summary}</span>
        <span aria-hidden="true" className="flex-none text-[20px] font-normal leading-none text-signal-deep group-open:hidden">+</span>
        <span aria-hidden="true" className="hidden flex-none text-[20px] font-normal leading-none text-signal-deep group-open:inline">–</span>
      </summary>
      <div className="pb-5">{children}</div>
    </details>
  )
}

export function Tick({ children, no = false }: { children: React.ReactNode; no?: boolean }) {
  return (
    <li className="grid grid-cols-[22px_1fr] border-b border-rule py-2.5 first:border-t">
      <span aria-hidden="true" className={twMerge('font-semibold', no ? 'text-signal-deep' : 'text-ink')}>{no ? '×' : '✓'}</span>
      <span>{no && <span className="sr-only">Not allowed: </span>}{children}</span>
    </li>
  )
}

/** A short titled point in a grid of them. */
export function Point({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="border-t border-ink py-3.5">
      <b className="block text-[16.5px] font-semibold leading-snug">{title}</b>
      <span className="mt-1 block text-[14.5px] text-muted">{children}</span>
    </li>
  )
}
