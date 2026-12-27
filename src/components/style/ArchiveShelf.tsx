import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { Container, Hl } from '@/components/ui'
import { useArchive } from '@/live/style'
import type { ArchiveItem, StyleDesk } from '@/live/styleApi'
import { ago } from '@/live/webTrends'

/*
 * From the archive: a shelf of objects from The Metropolitan Museum of Art's Open Access
 * collection, drawn afresh every few hours. Each plate is the museum's own record: what it is, who
 * made it, when, of what, and the museum's credit line, on a link to the object's page there. The
 * pictures are the museum's public-domain photographs (CC0), shown whole on a white mount, never
 * cropped. Nothing here is written by us.
 *
 * A row that scrolls sideways, one plate snapping at a time; arrows from 640px. A picture that
 * does not load takes its plate with it, and with fewer than four plates, or the API's shelf
 * empty or off, the section is left out altogether.
 */

const COPY: Record<StyleDesk, { title: string; note: string }> = {
  fashion: { title: 'From the archive', note: 'Dresses, coats, hats and shoes from the Costume Institute of The Met, as the museum records them.' },
  lifestyle: { title: 'From the archive', note: 'Things made for the home and the table, from The Met’s collection, as the museum records them.' },
  beauty: { title: 'From the archive', note: 'What scent, colour and ointment were kept in, and what people groomed with, from The Met’s collection.' },
}

export function ArchiveShelf({ desk, className }: { desk: StyleDesk; className?: string }) {
  const { status, shelf } = useArchive(desk)
  const [broken, setBroken] = useState<number[]>([])
  const rail = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })

  const items = (shelf?.items ?? []).filter((i) => !broken.includes(i.id))
  const shown = status === 'ready' && items.length >= 4

  // Which arrows have somewhere to go.
  useEffect(() => {
    const el = rail.current
    if (!el || !shown) return
    const measure = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      el.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [shown, items.length])

  if (!shown || !shelf) return null
  const { title, note } = COPY[desk]
  const id = `archive-${desk}`
  const step = (dir: 1 | -1) => {
    const el = rail.current
    if (!el) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.8), behavior: calm ? 'auto' : 'smooth' })
  }

  return (
    <section aria-labelledby={id} className={twMerge('border-b border-rule bg-paper py-8 lg:py-11', className)}>
      <Container>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 lg:mb-6">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id={id} className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">{title}</h2>
            <p className="mt-1.5 max-w-[62ch] text-[14.5px] text-muted">
              {note} {shelf.fetchedAt ? `A new selection every few hours; this one was drawn ${ago(shelf.fetchedAt)}.` : ''}
            </p>
          </div>
          <div className="hidden flex-none gap-2 sm:flex">
            <RailButton label="Earlier objects" disabled={edge.start} onClick={() => step(-1)}><ArrowLeft size={17} strokeWidth={2.2} aria-hidden="true" /></RailButton>
            <RailButton label="More objects" disabled={edge.end} onClick={() => step(1)}><ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" /></RailButton>
          </div>
        </div>
      </Container>

      {/* The row runs to the screen's edge on the right, and starts on the page's own margin. */}
      <div className="mx-auto w-full max-w-[1440px]">
        <ul
          ref={rail}
          aria-label={`${items.length} objects from ${shelf.credit.name}`}
          className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain scroll-px-[18px] px-[18px] pb-1 sm:scroll-px-6 sm:gap-5 sm:px-6 lg:scroll-px-10 lg:px-10 [&::-webkit-scrollbar]:hidden"
        >
          {items.map((item, i) => (
            <li key={item.id} className="w-[min(68vw,264px)] flex-none snap-start sm:w-[264px] lg:w-[278px]">
              <Plate item={item} n={i + 1} onFail={() => setBroken((b) => [...b, item.id])} />
            </li>
          ))}
        </ul>
      </div>

      <Container>
        <p className="mt-5 max-w-[80ch] text-[12.5px] leading-[1.5] text-muted">
          Objects, descriptions and pictures:{' '}
          <a href={shelf.credit.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current" translate="no">{shelf.credit.name}</a>
          {', '}
          <a href={shelf.credit.licenceUrl} target="_blank" rel="noopener noreferrer license" className="underline decoration-rule-strong underline-offset-[3px] hover:decoration-current">{shelf.credit.licence}</a>
          . Works in the public domain; each opens on the museum’s own page.
        </p>
      </Container>
    </section>
  )
}

function RailButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-10 place-items-center rounded-full border border-rule-strong bg-white text-ink transition-[color,background-color,border-color,opacity] duration-150 hover:border-ink hover:bg-ink hover:text-white disabled:pointer-events-none disabled:opacity-35"
    >
      {children}
    </button>
  )
}

/** One object: its picture whole on a white mount, then the museum's label. */
function Plate({ item, n, onFail }: { item: ArchiveItem; n: number; onFail: () => void }) {
  // Maker first when the museum names one; otherwise where it is from.
  const by = item.maker ?? item.culture
  const facts = [item.date, item.medium].filter(Boolean).join(' · ')
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      data-track="archive:open"
      className="group flex h-full flex-col focus-visible:outline-offset-4"
    >
      <span className="media relative block aspect-[4/5] bg-white">
        <img
          src={item.image}
          alt={[item.kind ?? item.title, by, item.date].filter(Boolean).join(', ')}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={onFail}
          className="absolute inset-0 size-full object-contain p-3 transition-transform duration-700 ease-[var(--ease-out-strong)] motion-safe:group-hover:scale-[1.035]"
        />
        <span aria-hidden="true" className="absolute left-2.5 top-2.5 text-[11.5px] font-semibold tabular-nums text-faint">{String(n).padStart(2, '0')}</span>
        <span aria-hidden="true" className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-ink text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
          <ArrowUpRight size={15} strokeWidth={2.2} />
        </span>
      </span>
      <span className="mt-3 block min-w-0">
        {item.kind && <span className="mb-0.5 block text-[12.5px] font-semibold text-signal-deep">{item.kind}</span>}
        <span className="line-clamp-2 block text-[17px] font-bold leading-[1.2] tracking-[-0.015em]"><Hl>{item.title}</Hl></span>
        {by && <span className="mt-1 line-clamp-1 block text-[14px] text-ink" translate={item.maker ? 'no' : undefined}>{by}</span>}
        {facts && <span className="mt-1 line-clamp-2 block font-serif text-[14.5px] leading-[1.35] text-muted">{facts}</span>}
        {item.creditLine && <span className="mt-2 line-clamp-2 block border-t border-rule pt-2 text-[11.5px] leading-[1.4] text-muted">{item.creditLine}</span>}
      </span>
    </a>
  )
}
