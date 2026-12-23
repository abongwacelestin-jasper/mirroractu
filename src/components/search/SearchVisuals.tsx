import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import React, { useState } from 'react'
import { AnimatePresence, m as motion, useReducedMotion } from 'framer-motion'
import { ChevronDown, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OutLink, OutletIcon, OutletMark, shortAgo } from '@/components/feed/Headlines'
import { Headline, newsPath } from '@/live/headlines'
import { ago } from '@/live/webTrends'

import type { Group } from './cluster'

/* ---------- Text ---------- */

/**
 * Text with ⟦matched⟧ words, as a highlighter would mark them. A <span>, not <mark>: Google's
 * page translator treats <mark> as a break in the sentence and glues the words either side.
 */
export function Marked({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/[⟦⟧]/)
  return (
    <span className={className}>
      {parts.map((p, i) => (i % 2 ? <span key={i} data-hit className="rounded-[2px] bg-[linear-gradient(transparent_58%,rgb(255_90_54/0.28)_58%)]">{p}</span> : <React.Fragment key={i}>{p}</React.Fragment>))}
    </span>
  )
}

/** Many outlets start their summary with the headline again: leave that out of the snippet. */
export function withoutTitle(snippet: string | null, title: string) {
  if (!snippet) return null
  const plain = snippet.replace(/[⟦⟧]/g, '')
  const t = title.trim()
  if (!plain.toLowerCase().startsWith(t.toLowerCase())) return snippet
  let seen = 0
  let i = 0
  while (i < snippet.length && seen < t.length) {
    if (snippet[i] !== '⟦' && snippet[i] !== '⟧') seen++
    i++
  }
  const open = (snippet.slice(0, i).match(/⟦/g) ?? []).length > (snippet.slice(0, i).match(/⟧/g) ?? []).length
  let tail = snippet.slice(i)
  if (open && tail.startsWith('⟧')) tail = tail.slice(1)
  else if (open) tail = '⟦' + tail
  const rest = tail.replace(/^[\s\-–—:|.]+/, '')
  return rest.replace(/[⟦⟧]/g, '').trim().length > 20 ? rest.trim() : null
}

/** "12 minutes ago" within the week, then the date. */
export function When({ iso, short = false, className }: { iso: string | null; short?: boolean; className?: string }) {
  if (!iso) return null
  const old = Date.now() - new Date(iso).getTime() > 7 * 86400000
  const text = short ? shortAgo(iso) : old ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ago(iso)
  return <time dateTime={iso} title={new Date(iso).toLocaleString('en-GB')} className={twMerge('tabular-nums', className)}>{text}</time>
}

/* ---------- Pictures ---------- */

/**
 * The outlet's picture at a fixed shape (nothing jumps), lazy, no referrer sent, fading in once
 * decoded over a quiet pulse. No picture, a broken one or a tracking pixel: the outlet's monogram
 * on the brand's scan-line ground, never an empty box.
 */
export function Pic({ h, ratio, className, dark = false, eager = false, credit = true, zoom = true, mark = 'md' }: { h: Headline; ratio: string; className?: string; dark?: boolean; eager?: boolean; credit?: boolean | 'wide'; zoom?: boolean; mark?: 'sm' | 'md' | 'lg' }) {
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>(h.image ? 'loading' : 'failed')
  const failed = state === 'failed'
  return (
    <div className={twMerge('media', ratio, failed ? (dark ? 'plate-dark' : 'plate') : dark ? 'bg-ink-3' : 'bg-paper-2', state === 'loading' && 'motion-safe:animate-pulse', className)}>
      {!failed && (
        <img
          src={h.image!}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          // The first picture on the page is usually the largest thing on it: fetched ahead of the rest.
          // Lower case, which React 18 passes through as it is (it does not know fetchPriority yet).
          {...(eager ? { fetchpriority: 'high' } : {})}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => setState(e.currentTarget.naturalWidth < 40 ? 'failed' : 'ok')}
          onError={() => setState('failed')}
          className={twMerge('absolute inset-0 size-full object-cover transition-[opacity,transform] duration-700 ease-[var(--ease-out-strong)]', state === 'ok' ? 'opacity-100' : 'opacity-0', zoom && 'motion-safe:group-hover:scale-[1.04]')}
        />
      )}
      {failed && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
          <OutletMark name={h.source.name} className={mark === 'sm' ? 'size-8 text-[12px]' : mark === 'md' ? 'size-9 text-[13px] sm:size-12 sm:text-[17px]' : 'size-16 text-[24px]'} />
          {mark !== 'sm' && <span className={twMerge('max-w-full truncate text-[12.5px] font-semibold max-sm:hidden', dark ? 'text-mirror-light' : 'text-muted')} translate="no">{h.source.name ?? 'Another outlet'}</span>}
        </span>
      )}
      {state === 'ok' && credit && (
        <span className={twMerge('absolute bottom-2 right-2 z-[1] max-w-[calc(100%-16px)] truncate rounded-[3px] bg-ink/70 px-1.5 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm', credit === 'wide' && 'max-sm:hidden')} translate="no">Image: {h.source.name ?? 'the outlet'}</span>
      )}
    </div>
  )
}

/** A few outlets' icons, overlapping, as a stack of papers. */
export function Stack({ items, max = 4, size = 20, dark = false }: { items: Headline[]; max?: number; size?: number; dark?: boolean }) {
  const seen = new Set<string>()
  const one = items.filter((h) => {
    const k = h.source.name ?? h.id
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return (
    <span aria-hidden="true" className="flex flex-none items-center">
      {one.slice(0, max).map((h, i) => (
        <span key={h.id} className={twMerge('rounded-[4px] ring-2', dark ? 'ring-ink' : 'ring-white', i > 0 && '-ml-1.5')} style={{ zIndex: max - i }}>
          <OutletIcon h={h} size={size} dark={dark} />
        </span>
      ))}
    </span>
  )
}

/** A reveal for lists: each item rises a little after the one before. Nothing moves with reduced motion. */
export function Rise({ i, children, className, as = 'li' }: { i: number; children: React.ReactNode; className?: string; as?: 'li' | 'div' }) {
  const reduce = useReducedMotion()
  const M = as === 'li' ? motion.li : motion.div
  if (reduce) return as === 'li' ? <li className={className}>{children}</li> : <div className={className}>{children}</div>
  return (
    <M className={className} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1], delay: Math.min(i % 12, 8) * 0.04 }}>
      {children}
    </M>
  )
}

/* ---------- Results ---------- */

type Hit = Headline & { titleHl: string; snippet: string | null; desks: string[] }

/** "Reported by 7 outlets", with their icons; opens the other versions under it. */
function Coverage({ g, open, setOpen, dark = false }: { g: Group<Hit>; open: boolean; setOpen: (v: boolean) => void; dark?: boolean }) {
  if (!g.more.length) return null
  const n = g.outlets.length
  const all = [g.lead, ...g.more]
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className={twMerge('group/cov mt-3 inline-flex items-center gap-2.5 rounded-full py-1 pl-1 pr-3 text-[13px] font-semibold ring-1 ring-inset transition-colors pointer-coarse:min-h-10', dark ? 'text-white ring-white/20 hover:ring-white/50' : 'text-ink ring-rule-strong hover:ring-ink')}
    >
      <Stack items={all} dark={dark} />
      <span>{n > 1 ? `Reported by ${n} outlets` : `${all.length} reports from ${g.outlets[0] ?? 'one outlet'}`}</span>
      <ChevronDown aria-hidden="true" className={twMerge('size-4 transition-transform duration-200', open && 'rotate-180')} />
    </button>
  )
}

function Versions({ g, open, onOpen }: { g: Group<Hit>; open: boolean; onOpen: () => void }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden">
          {g.more.map((h) => (
            <li key={h.id} className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-2.5 border-t border-rule py-2.5 first:mt-3">
              <OutletIcon h={h} size={18} className="mt-0.5" />
              <span className="min-w-0">
                <Link data-result to={newsPath(h.id)} onClick={onOpen} lang={h.lang ?? undefined} className="block text-[14.5px] font-semibold leading-[1.3] decoration-signal decoration-2 underline-offset-4 outline-none hover:underline focus-visible:underline">
                  <Marked text={h.titleHl} />
                </Link>
                <span className="mt-0.5 flex items-center gap-2 text-[12px] text-muted">
                  <span className="truncate font-semibold" translate="no">{h.source.name ?? 'Another outlet'}</span>
                  <When iso={h.publishedAt} />
                  <OutLink h={h} />
                </span>
              </span>
            </li>
          ))}
        </motion.ul>
      )}
    </AnimatePresence>
  )
}

function Meta({ h, desk }: { h: Hit; desk?: string | null }) {
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] text-muted">
      <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
        <OutletIcon h={h} size={16} />
        <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
      </span>
      {desk && <span>{desk}</span>}
      <When iso={h.publishedAt} />
      <OutLink h={h} />
    </p>
  )
}

/** The best match, large: the picture and the headline side by side (stacked on phones). */
export function TopResult({ g, desk, onOpen }: { g: Group<Hit>; desk?: string | null; onOpen: () => void }) {
  const [open, setOpen] = useState(false)
  const h = g.lead
  const snippet = withoutTitle(h.snippet, h.title)
  return (
    <article className="grid gap-x-8 gap-y-4 md:grid-cols-12">
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" onClick={onOpen} className="group block md:col-span-7 xl:col-span-12">
        <Pic h={h} ratio="aspect-[16/10] xl:aspect-[2/1]" eager mark="lg" />
      </Link>
      <div className="min-w-0 md:col-span-5 xl:col-span-12">
        <Meta h={h} desk={desk} />
        <Link data-result to={newsPath(h.id)} onClick={onOpen} lang={h.lang ?? undefined} className="group mt-2.5 block outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-4">
          <Marked text={h.titleHl} className="block text-[clamp(23px,1.9vw,28px)] font-bold leading-[1.1] xl:text-[26px] tracking-[-0.025em] decoration-signal decoration-2 underline-offset-[6px] group-hover:underline" />
        </Link>
        {snippet && <Marked text={snippet} className="mt-2.5 line-clamp-3 font-serif text-[16.5px] leading-[1.45] text-muted" />}
        <Coverage g={g} open={open} setOpen={setOpen} />
        <Versions g={g} open={open} onOpen={onOpen} />
      </div>
    </article>
  )
}

/** One result (or one event, with the other outlets' versions folded under it). */
export function GroupCard({ g, desk, onOpen }: { g: Group<Hit>; desk?: string | null; onOpen: () => void }) {
  const [open, setOpen] = useState(false)
  const h = g.lead
  const snippet = withoutTitle(h.snippet, h.title)
  return (
    <article className="grid grid-cols-[minmax(0,1fr)_112px] gap-x-4 border-b border-rule pb-5 sm:block sm:border-b-0 sm:pb-0 xl:grid xl:grid-cols-[minmax(0,1fr)_176px] xl:gap-x-6 xl:border-b xl:pb-5">
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" onClick={onOpen} className="group order-2 block self-start sm:mb-3.5 xl:mb-0">
        <Pic h={h} ratio="aspect-[4/3] sm:aspect-[16/9] xl:aspect-[3/2]" credit="wide" />
      </Link>
      <div className="order-1 min-w-0">
        <Meta h={h} desk={desk} />
        <Link data-result to={newsPath(h.id)} onClick={onOpen} lang={h.lang ?? undefined} className="group mt-1.5 block outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-4">
          <Marked text={h.titleHl} className="block text-[17.5px] font-bold leading-[1.2] tracking-[-0.018em] decoration-signal decoration-2 underline-offset-4 group-hover:underline sm:text-[19px]" />
        </Link>
        {snippet && <Marked text={snippet} className="mt-1.5 line-clamp-2 font-serif text-[15.5px] leading-[1.45] text-muted max-sm:hidden" />}
      </div>
      <div className="order-3 col-span-2 min-w-0">
        <Coverage g={g} open={open} setOpen={setOpen} />
        <Versions g={g} open={open} onOpen={onOpen} />
      </div>
    </article>
  )
}

/** "In pictures": the results that came with a picture, as a grid (four on phones, eight from 640px). */
export function PictureStrip({ items, onOpen }: { items: Headline[]; onOpen: () => void }) {
  if (items.length < 4) return null
  return (
    <section aria-labelledby="in-pictures" className="mt-10">
      <h2 id="in-pictures" className="text-[19px] font-bold tracking-[-0.02em]">In pictures</h2>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 xl:gap-4">
        {items.map((h) => (
          <li key={h.id} className="min-w-0 nth-[n+9]:hidden max-sm:nth-[n+5]:hidden">
            <Link to={newsPath(h.id)} onClick={onOpen} lang={h.lang ?? undefined} className="group block outline-none focus-visible:ring-2 focus-visible:ring-signal">
              <Pic h={h} ratio="aspect-[4/5]" credit={false} />
              <span className="mt-2 line-clamp-2 text-[13.5px] font-semibold leading-[1.28] xl:line-clamp-4">{h.title}</span>
              <span className="mt-0.5 block truncate text-[12px] text-muted" translate="no">Image: {h.source.name ?? 'the outlet'}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Quick filters from the answer itself: the outlets and desks the results come from. */
export function FacetBar({ outlets, desks, outlet, desk, setOutlet, setDesk, iconFor }: {
  outlets: { name: string; n: number }[]
  desks: { id: string; name: string; n: number }[]
  outlet: string
  desk: string
  setOutlet: (o: string) => void
  setDesk: (d: string) => void
  iconFor: (name: string) => Headline | undefined
}) {
  if (outlets.length < 2 && desks.length < 2 && !outlet && !desk) return null
  const chip = 'flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full py-[6px] pl-2.5 pr-3 text-[13.5px] font-medium text-muted ring-1 ring-inset ring-rule transition-[color,background-color,box-shadow] duration-150 hover:text-ink hover:ring-rule-strong aria-pressed:bg-ink aria-pressed:text-white aria-pressed:ring-ink'
  const byDesk = desks.length > 1 || !!desk
  const byOutlet = outlets.length > 1 || !!outlet
  return (
    <>
    {/* Phones: two dropdowns in place of a row of chips that ran off the side. */}
    <div role="group" aria-label="Narrow the results" className={twMerge('mt-3 grid gap-2 sm:hidden', byDesk && byOutlet && 'grid-cols-2')}>
      {byDesk && <ChoiceMenu className="h-10 px-3 text-[14px]" label="Desk" value={desk} options={[{ value: '', label: 'All' }, ...desks.map((d) => ({ value: d.id, label: d.name, note: d.n }))]} onChange={setDesk} />}
      {byOutlet && <ChoiceMenu className="h-10 px-3 text-[14px]" label="Outlet" value={outlet} options={[{ value: '', label: 'All' }, ...outlets.map((o) => ({ value: o.name, label: o.name, note: o.n }))]} onChange={setOutlet} />}
    </div>
    <div role="group" aria-label="Narrow the results" className="mt-3 hidden flex-wrap gap-1.5 gap-y-2 pb-0.5 sm:flex">
      {desks.map((d) => (
        <button key={d.id} type="button" aria-pressed={desk === d.id} onClick={() => setDesk(desk === d.id ? '' : d.id)} className={twMerge(chip, 'pl-3')}>
          {d.name}
          <span className="text-[11.5px] tabular-nums opacity-60">{d.n}</span>
        </button>
      ))}
      {desks.length > 0 && outlets.length > 0 && <span aria-hidden="true" className="mx-1 w-px flex-none self-stretch bg-rule" />}
      {outlets.map((o) => {
        const h = iconFor(o.name)
        return (
          <button key={o.name} type="button" aria-pressed={outlet === o.name} onClick={() => setOutlet(outlet === o.name ? '' : o.name)} className={chip}>
            {h ? <OutletIcon h={h} size={16} /> : <OutletMark name={o.name} className="size-4 text-[7.5px]" />}
            <span translate="no">{o.name}</span>
            <span className="text-[11.5px] tabular-nums opacity-60">{o.n}</span>
          </button>
        )
      })}
    </div>
    </>
  )
}

/** While the first answer loads: the shapes of what is coming. */
export function ResultsSkeleton() {
  const bar = 'rounded-[3px] bg-paper-2 motion-safe:animate-pulse'
  return (
    <div aria-hidden="true" className="mt-6">
      <div className="grid gap-x-8 gap-y-4 md:grid-cols-12">
        <div className={twMerge(bar, 'aspect-[16/10] md:col-span-7 xl:col-span-12 xl:aspect-[2/1]')} />
        <div className="space-y-3 md:col-span-5 xl:col-span-12">
          <div className={twMerge(bar, 'h-3.5 w-40')} />
          <div className={twMerge(bar, 'h-8 w-full')} />
          <div className={twMerge(bar, 'h-8 w-4/5')} />
          <div className={twMerge(bar, 'h-4 w-full')} />
          <div className={twMerge(bar, 'h-4 w-3/4')} />
        </div>
      </div>
      <div className="mt-10 grid gap-x-7 gap-y-8 sm:grid-cols-2 xl:grid-cols-1">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-2.5">
            <div className={twMerge(bar, 'aspect-[16/9] max-sm:hidden xl:hidden')} />
            <div className={twMerge(bar, 'h-3.5 w-32')} />
            <div className={twMerge(bar, 'h-5 w-full')} />
            <div className={twMerge(bar, 'h-5 w-2/3')} />
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------- Before anything is typed ---------- */

/** The edition's top stories under the search box, on the ink: a lead with its picture full, four beside it. */
export function TopNow({ items, title }: { items: Headline[]; title: string }) {
  const pictured = [...items.filter((h) => h.image), ...items.filter((h) => !h.image)]
  const [lead, ...rest] = pictured
  if (!lead) return <TopNowSkeleton />
  const four = rest.slice(0, 4)
  return (
    <div>
      <h2 className="flex items-center gap-2.5 text-[15px] font-semibold text-white">
        <span aria-hidden="true" className="size-2 rounded-full bg-signal" /> {title}
      </h2>
      <div className="mt-3.5 grid gap-x-5 gap-y-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:grid-cols-1">
        <Link to={newsPath(lead.id)} data-result lang={lead.lang ?? undefined} className="group relative block overflow-hidden rounded-[var(--radius-media)] outline-none focus-visible:ring-2 focus-visible:ring-signal">
          <Pic h={lead} ratio="aspect-[4/3] sm:aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[420px] xl:aspect-[16/9] xl:h-auto xl:min-h-0" dark eager credit={false} mark="lg" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgb(14_20_36/0.95)_8%,rgb(14_20_36/0.55)_45%,transparent_75%)]" />
          <span className="absolute inset-x-0 bottom-0 p-4 sm:p-6">
            <span className="flex items-center gap-2 text-[12.5px] text-mirror-light">
              <OutletIcon h={lead} size={16} dark />
              <span className="truncate font-semibold text-white" translate="no">{lead.source.name ?? 'Another outlet'}</span>
              <When iso={lead.publishedAt} />
            </span>
            <span className="mt-2 block max-w-[24ch] text-[clamp(22px,2.7vw,38px)] font-bold leading-[1.04] xl:text-[28px] xl:leading-[1.08] tracking-[-0.03em] text-white decoration-signal decoration-2 underline-offset-[6px] group-hover:underline">{lead.title}</span>
            {lead.image && <span className="mt-2.5 block text-[10.5px] font-medium text-mirror" translate="no">Image: {lead.source.name ?? 'the outlet'}</span>}
          </span>
        </Link>
        <ul className="grid grid-cols-2 gap-x-3.5 gap-y-5 sm:gap-x-5">
          {four.map((h) => (
            <li key={h.id} className="min-w-0">
              <Link to={newsPath(h.id)} data-result lang={h.lang ?? undefined} className="group block outline-none focus-visible:ring-2 focus-visible:ring-signal">
                <Pic h={h} ratio="aspect-[3/2]" dark />
                <span className="mt-2.5 line-clamp-3 text-[14.5px] font-semibold leading-[1.25] tracking-[-0.01em] text-white sm:text-[15.5px] decoration-signal decoration-2 underline-offset-4 group-hover:underline">{h.title}</span>
                <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-mirror">
                  <OutletIcon h={h} size={14} dark />
                  <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
                  <When iso={h.publishedAt} short className="ml-auto flex-none" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function TopNowSkeleton() {
  const bar = 'rounded-[var(--radius-media)] bg-ink-3 motion-safe:animate-pulse'
  return (
    <div aria-hidden="true" className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:grid-cols-1">
      <div className={twMerge(bar, 'aspect-[16/10] lg:aspect-auto lg:min-h-[420px] xl:aspect-[16/9] xl:min-h-0')} />
      <div className="hidden grid-cols-2 gap-5 sm:grid">{[0, 1, 2, 3].map((i) => <div key={i} className={twMerge(bar, 'aspect-[3/2]')} />)}</div>
    </div>
  )
}

/** A desk as a tile: its newest headline's picture behind the desk's name and that headline. */
export function DeskTile({ name, h, to }: { name: string; h: Headline | undefined; to: string }) {
  return (
    <Link to={to} data-result className="group relative block overflow-hidden rounded-[var(--radius-media)] bg-ink outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2">
      {h ? <Pic h={h} ratio="aspect-[4/5] sm:aspect-[5/6] xl:aspect-[16/9]" dark credit={false} mark="sm" className="opacity-90" /> : <div className="plate-dark aspect-[4/5] sm:aspect-[5/6] xl:aspect-[16/9]" />}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgb(14_20_36/0.7),transparent_38%,rgb(14_20_36/0.92)_72%)]" />
      <span className="absolute inset-x-0 top-0 flex items-baseline justify-between gap-2 p-3">
        <span className="text-[19px] font-bold tracking-[-0.02em] text-white">{name}</span>
        {h?.publishedAt && <When iso={h.publishedAt} short className="text-[12px] font-semibold text-mirror-light" />}
      </span>
      {h && (
        <span className="absolute inset-x-0 bottom-0 p-3">
          <span className="line-clamp-3 text-[13.5px] font-semibold leading-[1.25] text-white" lang={h.lang ?? undefined}>{h.title}</span>
          <span className="mt-1 block truncate text-[11px] text-mirror" translate="no">{h.source.name ?? 'Another outlet'}</span>
        </span>
      )}
    </Link>
  )
}

/** A plain card for a list of headlines: picture, headline, outlet and age. */
export function PicCard({ h }: { h: Headline }) {
  return (
    <Link to={newsPath(h.id)} data-result lang={h.lang ?? undefined} className="group grid grid-cols-[minmax(0,1fr)_104px] gap-x-3.5 outline-none focus-visible:ring-2 focus-visible:ring-signal sm:block xl:grid xl:grid-cols-[minmax(0,1fr)_136px] xl:gap-x-5">
      <Pic h={h} ratio="aspect-[4/3] sm:aspect-[3/2]" credit={false} mark="sm" className="order-2 self-start sm:mb-2.5 xl:mb-0" />
      <span className="order-1 min-w-0">
        <span className="line-clamp-3 text-[15.5px] font-semibold leading-[1.27] tracking-[-0.01em] decoration-signal decoration-2 underline-offset-4 group-hover:underline xl:text-[17px]">{h.title}</span>
        <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted">
          <OutletIcon h={h} size={14} />
          <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
          <When iso={h.publishedAt} short className="ml-auto flex-none sm:ml-1" />
        </span>
      </span>
    </Link>
  )
}

/** A search to start: the query, with a small picture from a matching headline when there is one. */
export function QueryChip({ q, h, go, note }: { q: string; h?: Headline; go: (q: string) => void; note?: string }) {
  return (
    <button type="button" onClick={() => go(q)} title={note ? `${q}: ${note}` : q} className="group inline-flex max-w-full items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3.5 text-[14px] font-medium ring-1 ring-inset ring-rule-strong transition-[box-shadow] hover:ring-ink">
      {h ? (
        <span className="relative size-7 flex-none overflow-hidden rounded-full bg-paper-2">
          <img src={h.image!} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} className="size-full object-cover" />
        </span>
      ) : (
        <span className="flex size-7 flex-none items-center justify-center rounded-full bg-paper"><Search aria-hidden="true" className="size-3.5 text-muted" /></span>
      )}
      <span className="truncate">{q}</span>
    </button>
  )
}
