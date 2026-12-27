import React, { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Container } from '@/components/ui'
import type { StyleCredit } from '@/live/styleApi'

/*
 * What the style desks' sections and pages share: how a label name and a count are set, the
 * breadcrumb, a source's credit line, the link to a function's ingredients, the states a record's
 * page can be in, and the page title of a record once it has loaded.
 */

export const count = (n: number) => n.toLocaleString('en-GB')
export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
export const longDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Abbreviations that labels print, and readers know, in capitals. */
const CAPITALS = new Set(['CI', 'PEG', 'PPG', 'EDTA', 'BHT', 'BHA', 'DMDM', 'MEA', 'DEA', 'TEA', 'PVP', 'VP', 'PCA', 'SD', 'HCL', 'MIPA', 'PABA', 'UV'])
/** "GLYCERIN" → "Glycerin", "CI 19140" stays: the label's spelling, set in ordinary case. */
export const calm = (inci: string) => inci.replace(/\p{L}+/gu, (w) => (CAPITALS.has(w.toUpperCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))

/** Where the ingredients with one function are listed. */
export const functionPath = (name: string) => `/beauty/ingredients?function=${encodeURIComponent(name)}`

/** A function, as a link to every ingredient that has it. */
export function FunctionLink({ name, dark, n, className }: { name: string; dark?: boolean; n?: number; className?: string }) {
  return (
    <Link
      to={functionPath(name)}
      data-track="ingredient:function"
      className={twMerge(
        'inline-flex items-baseline gap-1.5 rounded-full border px-3 py-[4px] text-[13.5px] leading-[1.35] transition-colors duration-150',
        dark ? 'border-rule-dark text-white hover:border-signal hover:text-signal' : 'border-rule-strong text-ink hover:border-ink hover:bg-ink hover:text-white',
        className
      )}
    >
      <span>{cap(name)}</span>
      {n != null && <span className={twMerge('text-[12px] tabular-nums', dark ? 'text-mirror' : 'text-muted')}>{n}</span>}
    </Link>
  )
}

/** Where this page sits: links back up, the page itself last and not a link. */
export function Crumbs({ items, dark = true }: { items: [label: string, to?: string][]; dark?: boolean }) {
  return (
    <nav aria-label="Breadcrumb" className={twMerge('text-[13px]', dark ? 'text-mirror-light' : 'text-muted')}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {items.map(([label, to], i) => (
          <li key={i} className="flex min-w-0 items-center gap-2">
            {i > 0 && <span aria-hidden="true" className={dark ? 'text-mirror/60' : 'text-faint'}>/</span>}
            {to ? (
              <Link to={to} className={twMerge('underline decoration-transparent underline-offset-[4px] transition-colors duration-150 hover:decoration-signal', dark ? 'hover:text-white' : 'hover:text-ink')}>{label}</Link>
            ) : (
              <span aria-current="page" className={twMerge('max-w-[46ch] truncate', dark ? 'text-white' : 'text-ink')}>{label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** "Names, functions and counts: Open Beauty Facts, Open Database License." and whatever follows. */
export function Credit({ lead, credit, href, dark, children, className }: { lead: string; credit: StyleCredit; href?: string; dark?: boolean; children?: React.ReactNode; className?: string }) {
  return (
    <p className={twMerge('max-w-[84ch] text-[12.5px] leading-[1.5]', dark ? 'text-mirror' : 'text-muted', className)}>
      {lead}{' '}
      <a href={href ?? credit.url} target="_blank" rel="noopener noreferrer" translate="no" className={twMerge('font-semibold underline decoration-signal decoration-2 underline-offset-[3px]', dark ? 'text-mirror-light hover:text-white' : 'text-ink hover:decoration-current')}>{credit.name}</a>
      {', '}
      <a href={credit.licenceUrl} target="_blank" rel="noopener noreferrer license" className={twMerge('underline underline-offset-[3px]', dark ? 'decoration-rule-dark hover:text-white' : 'decoration-rule-strong hover:decoration-current')}>{credit.licence}</a>
      {'. '}
      {children}
    </p>
  )
}

/**
 * A link to a section of a desk page (/beauty#check-a-label) arrives before the section does: its
 * source is asked first. Once it is there, the page moves to it, once.
 */
export function useHashArrival(id: string, there: boolean) {
  const done = useRef(false)
  useEffect(() => {
    if (!there || done.current || window.location.hash !== `#${id}`) return
    done.current = true
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }))
  }, [id, there])
}

/** A row of a record: what the field is, then what the source says. */
export function Fact({ label, children, dark }: { label: string; children: React.ReactNode; dark?: boolean }) {
  return (
    <div className={twMerge('grid grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)] gap-x-5 border-b py-2.5 max-[420px]:grid-cols-1 max-[420px]:gap-y-0.5', dark ? 'border-rule-dark' : 'border-rule')}>
      <dt className={twMerge('text-[13px]', dark ? 'text-mirror' : 'text-muted')}>{label}</dt>
      <dd className="min-w-0 break-words text-[15px]">{children}</dd>
    </div>
  )
}

/**
 * The title and description of a record's page, once the record is in: the address alone cannot
 * say them (src/lib/meta.ts gives the page a general title until then). The same details are in
 * the page as served (server/src/style/seo.ts).
 */
export function usePageTitle(title: string | null, description?: string | null, noindex = false) {
  useEffect(() => {
    if (!title) return
    const set = (selector: string, value: string) => document.head.querySelector(selector)?.setAttribute('content', value)
    document.title = `${title} | MirrorActu`
    set('meta[property="og:title"]', title)
    set('meta[name="twitter:title"]', title)
    if (description) for (const s of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) set(s, description)
    set('meta[name="robots"]', noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1')
  }, [title, description, noindex])
}

/** The page's heading takes the focus when its record arrives, so a screen reader starts at the name. */
export function useHeadingFocus<T extends HTMLElement>(key: string | null) {
  const ref = useRef<T>(null)
  const first = useRef(true)
  useEffect(() => {
    if (!key) return
    // Not on the page a reader arrived at: there the browser's own start of page is right.
    if (first.current && !window.history.state?.idx) {
      first.current = false
      return
    }
    first.current = false
    ref.current?.focus({ preventScroll: true })
  }, [key])
  return ref
}

/** The ink head of a record's page while the record is on its way: the breadcrumb, and the shape of what is coming. */
export function RecordLoading({ crumbs, label }: { crumbs: [string, string?][]; label: string }) {
  return (
    <section aria-busy="true" className="bg-ink text-white">
      <Container className="pb-8 pt-5 lg:pb-11 lg:pt-7">
        <Crumbs items={crumbs} />
        <p role="status" className="sr-only">{label}</p>
        <div aria-hidden="true" className="mt-7">
          <div className="shimmer-dark h-3.5 w-28 rounded-full bg-ink-3" />
          <div className="shimmer-dark mt-4 h-[clamp(44px,6vw,84px)] w-[min(82%,640px)] rounded-[6px] bg-ink-3" />
          <div className="shimmer-dark mt-4 h-4 w-[min(60%,420px)] rounded-full bg-ink-3" />
          <div className="mt-6 flex gap-2">
            {[88, 120, 96].map((w) => <div key={w} style={{ width: w }} className="shimmer-dark h-8 rounded-full bg-ink-3" />)}
          </div>
        </div>
      </Container>
      <div aria-hidden="true" className="axis-x h-0.5" />
    </section>
  )
}

/** A record that is not there, or could not be read: what happened, and the way on. */
export function RecordNotice({ crumbs, title, children, actions }: { crumbs: [string, string?][]; title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <>
      <section className="bg-ink text-white">
        <Container className="pb-8 pt-5 lg:pb-11 lg:pt-7">
          <Crumbs items={crumbs} />
          <h1 className="mt-6 max-w-[18em] text-[clamp(30px,4.2vw,56px)] font-bold leading-[0.98] tracking-[-0.04em]">{title}</h1>
          <p className="mt-3 max-w-[38em] font-serif text-[17px] font-light leading-[1.4] text-mirror-light sm:text-[19px]">{children}</p>
          {actions && <div className="mt-6 flex flex-wrap gap-2.5">{actions}</div>}
        </Container>
        <div aria-hidden="true" className="axis-x h-0.5" />
      </section>
      <div className="min-h-[18vh] bg-paper" />
    </>
  )
}

/** A section's heading inside a record's page: the short rule, then the title. */
export function Heading({ id, children, note, dark }: { id?: string; children: React.ReactNode; note?: React.ReactNode; dark?: boolean }) {
  return (
    <div className="mb-4">
      <span aria-hidden="true" className={twMerge('mb-2.5 block h-[3px] w-10', dark ? 'bg-signal' : 'bg-ink')} />
      <h2 id={id} className="text-[clamp(22px,2vw,28px)] font-bold tracking-[-0.03em]">{children}</h2>
      {note && <p className={twMerge('mt-1.5 max-w-[60ch] text-[14.5px]', dark ? 'text-mirror' : 'text-muted')}>{note}</p>}
    </div>
  )
}
