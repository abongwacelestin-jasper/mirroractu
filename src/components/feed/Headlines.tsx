import React, { useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Container, Hl, MonoDate } from '@/components/ui'
import { getCountry } from '@/data/geo'
import { ago } from '@/live/webTrends'
import { Headline, HeadlineList, newsPath, useHeadlines } from '@/live/headlines'

/**
 * "Headlines from around the web": what other outlets are reporting, from GNews. Not MirrorActu
 * reporting, and every block says so. Each headline opens its own page on MirrorActu (/news/:id:
 * the outlet's headline, its short description and picture, credited, and a button to the
 * original); the small arrow beside it goes straight to the outlet. Never the articles' text.
 * Pictures are the outlets' own, shown from their addresses (never copied), credited, and replaced
 * by the outlet's initials when missing or broken. Every block hides itself when it has nothing.
 *
 *   <Headlines />                         the front page: a full-width band
 *   <Headlines skip={7} />                the same, after the first seven (shown above it)
 *   <Headlines desk="business" compact /> a side column
 *   <Headlines desk="business" lead />    a main column
 *   <DeskFeed list={…} desk="africa" />   a desk page's full feed (country filters on Africa)
 *   <HeadlinesStage list={…} />           the front page's lead when our own stories are old
 */
export function Headlines({ desk, compact = false, lead = false, skip = 0, title = 'Headlines from around the web' }: { desk?: string; compact?: boolean; lead?: boolean; skip?: number; title?: string }) {
  // The front page's stage and band share one answer of 25 (the same request).
  const list = useHeadlines(desk, lead ? 16 : skip ? 25 : 10)
  if (!list || !list.configured) return null
  const items = list.items.slice(skip)
  if (items.length === 0) return null
  const idBase = `headlines-${desk ?? 'edition'}-${lead ? 'lead' : compact ? 'side' : 'band'}`

  if (lead) {
    const [top, ...rest] = items
    return (
      <section aria-labelledby={idBase} data-reveal className="mt-2">
        <Eyebrow list={list} />
        <h2 id={idBase} className="mb-3 mt-1 text-[26px] font-extrabold tracking-[-0.03em]">{title}</h2>
        <NotOurs />
        <div className="mt-6"><HeadlineLead h={top} /></div>
        <div className="mt-8 grid gap-x-6 gap-y-8 border-t border-rule pt-7 sm:grid-cols-2">
          {rest.slice(0, 4).map((h) => <HeadlineCard key={h.id} h={h} />)}
        </div>
        {rest.length > 4 && <ul className="mt-6 border-t border-rule">{rest.slice(4, 15).map((h) => <HeadlineRow key={h.id} h={h} />)}</ul>}
        <Credit list={list} />
      </section>
    )
  }

  if (compact) {
    return (
      <section aria-labelledby={idBase} data-reveal className="mb-10">
        <h2 id={idBase} className="mb-1.5 border-t-2 border-ink pt-3 text-base tracking-normal">{title}</h2>
        <NotOurs small />
        <ul className="mt-2">{items.slice(0, 6).map((h) => <HeadlineRow key={h.id} h={h} thumb />)}</ul>
        <Credit list={list} />
      </section>
    )
  }

  return (
    <section aria-labelledby={idBase} className="border-t border-rule">
      <Container className="py-10 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <Eyebrow list={list} />
            <h2 id={idBase} className="mt-1 text-[30px] font-extrabold tracking-[-0.035em]">{skip ? 'More headlines from around the web' : title}</h2>
          </div>
          <div className="max-w-[46ch]"><NotOurs /></div>
        </div>
        <div className="mt-7 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {items.slice(0, 4).map((h) => <HeadlineCard key={h.id} h={h} />)}
        </div>
        {items.length > 4 && <ul className="mt-8 border-t border-rule sm:columns-2 sm:gap-x-8">{items.slice(4, 10).map((h) => <HeadlineRow key={h.id} h={h} />)}</ul>}
        <Credit list={list} />
      </Container>
    </section>
  )
}

/* ---------- The front page's lead, when our own stories are old ---------- */

/** Dark, on the stage: the newest headline large with its description and picture, then four more. */
export function HeadlinesStage({ list, count = 7 }: { list: HeadlineList; count?: number }) {
  const [top, ...rest] = list.items.slice(0, count)
  if (!top) return null
  return (
    <Container className="pb-10 pt-6 lg:pb-14 lg:pt-10">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-signal">The latest · from other outlets{list.name ? ` · ${list.name}` : ''}</p>
        <p className="text-[13px] text-mirror">{list.fetchedAt && <>Updated <time dateTime={list.fetchedAt}>{ago(list.fetchedAt)}</time></>}{list.stale && <> · <b className="text-white">may be out of date</b></>}</p>
      </div>
      <HeadlineLead h={top} dark heading="h1" />
      <p className="mt-6 border-l-2 border-signal pl-4 text-[13.5px] text-mirror-light">
        <b className="text-white">Not MirrorActu reporting.</b> Headlines from other outlets, as they published them. We have not checked them. Each opens a page here with the outlet’s own summary and a link to the original.
      </p>
      {rest.length > 0 && (
        <ul className="mt-8 grid gap-x-6 gap-y-7 border-t border-rule-dark pt-7 sm:grid-cols-2 lg:grid-cols-3">
          {rest.map((h) => <li key={h.id} className="min-w-0"><HeadlineCard h={h} dark as="div" /></li>)}
        </ul>
      )}
    </Container>
  )
}

/* ---------- A desk's full feed ---------- */

/**
 * Everything the desk has from other outlets, newest first: a lead, a grid of cards, then a dense
 * list, revealed in steps. With headlines from several countries (Africa), filters by country.
 */
export function DeskFeed({ list, deskName, title }: { list: HeadlineList; deskName: string; title?: string }) {
  const [country, setCountry] = useState<string>('all')
  const [shown, setShown] = useState(30)
  const countries = useMemo(() => {
    const n = new Map<string, number>()
    for (const h of list.items) if (h.country && getCountry(h.country).code === h.country) n.set(h.country, (n.get(h.country) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1] || getCountry(a[0]).name.localeCompare(getCountry(b[0]).name))
  }, [list.items])
  const filters = list.list === 'desk:africa' && countries.length > 1
  const items = country === 'all' ? list.items : list.items.filter((h) => h.country === country)
  if (list.items.length === 0) return null
  const [top, ...rest] = items
  const cards = rest.slice(0, 6)
  const rows = rest.slice(6, shown)
  const id = `deskfeed-${list.list ?? 'x'}`

  return (
    <section aria-labelledby={id} data-reveal>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-t-2 border-ink pt-4">
        <div className="min-w-0">
          <Eyebrow list={list} />
          <h2 id={id} className="mt-1 text-[clamp(24px,3vw,32px)] font-extrabold tracking-[-0.035em]">{title ?? `${deskName} from around the web`}</h2>
        </div>
        <p className="text-[13px] text-muted">{list.items.length} headlines, newest first</p>
      </div>
      <div className="mt-3"><NotOurs /></div>

      {filters && (
        <div role="tablist" aria-label="Country" className="no-scrollbar -mx-[18px] mt-5 flex gap-2 overflow-x-auto px-[18px] sm:mx-0 sm:flex-wrap sm:px-0">
          {[['all', list.items.length] as [string, number], ...countries].map(([c, n]) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={country === c}
              onClick={() => {
                setCountry(c)
                setShown(30)
              }}
              className="flex-none whitespace-nowrap rounded-full border border-rule px-3.5 py-1.5 text-sm transition-colors duration-150 hover:border-ink aria-selected:border-ink aria-selected:bg-ink aria-selected:text-white"
            >
              {c === 'all' ? 'All' : getCountry(c).name}
              <span className="ml-1 text-[12px] tabular-nums opacity-70">{n}</span>
            </button>
          ))}
        </div>
      )}

      {top && <div className="mt-6"><HeadlineLead h={top} /></div>}
      {cards.length > 0 && (
        <div className="mt-8 grid gap-x-6 gap-y-8 border-t border-rule pt-7 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((h) => <HeadlineCard key={h.id} h={h} />)}
        </div>
      )}
      {rows.length > 0 && <ul className="mt-8 border-t-2 border-ink">{rows.map((h) => <HeadlineRow key={h.id} h={h} thumb />)}</ul>}
      {rest.length > shown && (
        <button type="button" onClick={() => setShown(shown + 20)} className="mt-5 rounded-full border border-ink px-5 py-2.5 text-[15px] font-semibold transition-colors hover:bg-ink hover:text-white">
          Show more headlines
        </button>
      )}
      <Credit list={list} />
    </section>
  )
}

/* ---------- Cards ---------- */

/** The page for a headline on MirrorActu, and the outlet's own address beside it. */
const Title = ({ h, className, dark }: { h: Headline; className?: string; dark?: boolean }) => (
  <Link to={newsPath(h.id)} className={twMerge('group block', className)} data-track="headline:open" lang={h.lang ?? undefined}>
    <Hl>{h.title}</Hl>
    <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
  </Link>
)

/** The big one: picture beside (or above, on phones) the headline and the outlet's description. */
export function HeadlineLead({ h, dark = false, heading = 'h3' }: { h: Headline; dark?: boolean; heading?: 'h1' | 'h2' | 'h3' }) {
  const H = heading
  // No picture: a typographic lead, the headline across the page, the outlet's mark beside it.
  if (!h.image) {
    return (
      <article className="grid gap-x-8 gap-y-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-9">
          <SourceLine h={h} dark={dark} />
          <H className={twMerge('mt-2 text-[clamp(32px,4.6vw,64px)] leading-[1] tracking-[-0.04em]', dark ? 'text-white' : 'text-ink')}>
            <Title h={h} dark={dark} />
          </H>
          {h.description && <p className={twMerge('mt-4 max-w-[38em] font-serif text-[20px] leading-[1.3] sm:text-[23px]', dark ? 'text-mirror-light' : 'text-muted')} lang={h.lang ?? undefined}>{h.description}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px]">
            <Link to={newsPath(h.id)} className={twMerge('font-semibold underline decoration-signal decoration-2 underline-offset-4', dark ? 'text-white' : 'text-ink')}>Read the summary</Link>
            <OutLink h={h} dark={dark} label />
          </div>
        </div>
        <div aria-hidden="true" className={twMerge('hidden items-end justify-end border-l pl-8 lg:col-span-3 lg:flex', dark ? 'border-rule-dark' : 'border-rule')}>
          <span className={twMerge('text-[clamp(64px,8vw,132px)] font-extrabold leading-[0.85] tracking-[-0.06em]', toneOf(h.source.name ?? '?', dark))} translate="no">{initials(h.source.name)}</span>
        </div>
      </article>
    )
  }
  return (
    <article className="grid gap-x-8 gap-y-5 lg:grid-cols-12">
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="block lg:col-span-7">
        <HeadlineImage h={h} ratio="aspect-[16/9]" dark={dark} eager />
      </Link>
      <div className="min-w-0 lg:col-span-5">
        <SourceLine h={h} dark={dark} />
        <H className={twMerge('mt-2 text-[clamp(28px,3.4vw,46px)] leading-[1.02] tracking-[-0.035em]', dark ? 'text-white' : 'text-ink')}>
          <Title h={h} dark={dark} />
        </H>
        {h.description && <p className={twMerge('mt-4 max-w-[34em] font-serif text-[19px] leading-[1.3] sm:text-[21px]', dark ? 'text-mirror-light' : 'text-muted')} lang={h.lang ?? undefined}>{h.description}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px]">
          <Link to={newsPath(h.id)} className={twMerge('font-semibold underline decoration-signal decoration-2 underline-offset-4', dark ? 'text-white' : 'text-ink')}>Read the summary</Link>
          <OutLink h={h} dark={dark} label />
        </div>
      </div>
    </article>
  )
}

/** A card: picture, outlet, headline, a few lines of the outlet's description. */
export function HeadlineCard({ h, dark = false, as = 'article' }: { h: Headline; dark?: boolean; as?: 'article' | 'div' }) {
  const Tag = as
  return (
    <Tag className="flex min-w-0 flex-col">
      {/* No picture: on phones the card is text only; wider, the outlet's mark keeps the grid even. */}
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className={h.image ? 'block' : 'hidden sm:block'}>
        <HeadlineImage h={h} ratio="aspect-[3/2]" dark={dark} />
      </Link>
      <div className="mt-3 flex items-start justify-between gap-2">
        <SourceLine h={h} dark={dark} />
        <OutLink h={h} dark={dark} />
      </div>
      <h3 className={twMerge('mt-1.5 text-[19px] leading-[1.18] tracking-[-0.015em]', dark ? 'text-white' : 'text-ink')}><Title h={h} dark={dark} /></h3>
      {h.description && <p className={twMerge('mt-2 line-clamp-3 text-[14.5px] leading-[1.45]', dark ? 'text-mirror' : 'text-muted')} lang={h.lang ?? undefined}>{h.description}</p>}
    </Tag>
  )
}

/** A dense row: time, headline, outlet; a small picture with `thumb`. */
export function HeadlineRow({ h, thumb = false, dark = false }: { h: Headline; thumb?: boolean; dark?: boolean }) {
  return (
    <li className={twMerge('break-inside-avoid border-b py-3', dark ? 'border-rule-dark' : 'border-rule', thumb && 'grid grid-cols-[minmax(0,1fr)_84px] gap-x-4')}>
      <div className="min-w-0">
        <h3 className={twMerge('text-[16px] font-semibold leading-snug tracking-normal', dark ? 'text-white' : 'text-ink')}>
          <Title h={h} dark={dark} />
        </h3>
        <div className="mt-1 flex items-center gap-2"><SourceLine h={h} dark={dark} small /><OutLink h={h} dark={dark} /></div>
      </div>
      {thumb && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="block self-start">
          <HeadlineImage h={h} ratio="aspect-square" small dark={dark} />
        </Link>
      )}
    </li>
  )
}

/* ---------- Pieces ---------- */

/** "Kenya · The Standard · 12 minutes ago". */
export function SourceLine({ h, dark = false, small = false }: { h: Headline; dark?: boolean; small?: boolean }) {
  const place = h.country ? getCountry(h.country) : null
  return (
    <p className={twMerge('min-w-0 text-[12.5px] leading-snug', small ? '' : 'font-semibold', dark ? 'text-mirror-light' : 'text-muted')}>
      {h.source.name && <span translate="no" className={small ? '' : dark ? 'text-white' : 'text-ink'}>{h.source.name}</span>}
      {place && place.code !== 'INT' && <> · {place.name}</>}
      {h.publishedAt && <> · <time dateTime={h.publishedAt} className="font-normal">{ago(h.publishedAt)}</time></>}
    </p>
  )
}

/** The small arrow that goes straight to the outlet, in a new tab. */
export function OutLink({ h, dark = false, label = false }: { h: Headline; dark?: boolean; label?: boolean }) {
  const name = h.source.name ?? 'the outlet'
  return (
    <a
      href={h.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      data-track="headline:out"
      title={`Open at ${name}`}
      aria-label={label ? undefined : `Open at ${name} (another site)`}
      className={twMerge('inline-flex flex-none items-center gap-1 rounded-full transition-colors', label ? 'font-semibold' : 'p-1 -m-1', dark ? 'text-mirror hover:text-white' : 'text-muted hover:text-ink')}
    >
      {label && <span>Go to {name}</span>}
      <ArrowUpRight className="size-4" aria-hidden="true" />
    </a>
  )
}

// Quiet surfaces, the outlet's colour only in its initials: a page of headlines without pictures stays calm.
const MARK_TONES = ['text-signal', 'text-ink', 'text-muted', 'text-[#b5651d]', 'text-[#2f5d8a]', 'text-[#5b6b3a]']
const MARK_TONES_DARK = ['text-signal', 'text-white', 'text-mirror', 'text-dew', 'text-[#8fb7e0]', 'text-[#b9c98f]']
const hashOf = (name: string) => [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)
const toneOf = (name: string, dark = false) => (dark ? MARK_TONES_DARK : MARK_TONES)[hashOf(name) % MARK_TONES.length]
export const initials = (name: string | null) =>
  (name ?? '?')
    .replace(/^(the|la|le|les|el)\s+/i, '')
    .split(/[\s.\-–]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

/** The outlet's initials on its own colour: stands in for a picture. */
export function OutletMark({ name, className, big = false }: { name: string | null; className?: string; big?: boolean }) {
  return (
    <span aria-hidden="true" className={twMerge('flex items-center justify-center bg-paper font-extrabold tracking-[-0.04em]', toneOf(name ?? '?'), big ? 'text-[clamp(40px,7vw,88px)]' : 'text-[15px]', className)} translate="no">
      {initials(name)}
    </span>
  )
}

/**
 * The outlet's picture, from the outlet's own address: lazy, a fixed shape so nothing jumps, no
 * referrer sent. Missing or broken: the outlet's initials and name on its colour instead.
 */
export function HeadlineImage({ h, ratio, className, small = false, dark = false, eager = false, credit = true }: { h: Headline; ratio: string; className?: string; small?: boolean; dark?: boolean; eager?: boolean; credit?: boolean }) {
  const [failed, setFailed] = useState(false)
  const show = h.image && !failed
  return (
    <div className={twMerge('relative overflow-hidden', ratio, dark ? 'bg-ink-2' : 'bg-paper', className)}>
      {show ? (
        <img
          src={h.image!}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.02]"
        />
      ) : small ? (
        <OutletMark name={h.source.name} className={twMerge('absolute inset-0', dark && 'bg-ink-2', dark && toneOf(h.source.name ?? '?', true))} />
      ) : (
        <div className={twMerge('absolute inset-0 flex flex-col justify-between border p-4', dark ? 'border-rule-dark' : 'border-rule')}>
          <span className={twMerge('font-mono text-[10.5px] uppercase tracking-[0.14em]', dark ? 'text-mirror' : 'text-muted')}>From other outlets</span>
          <span>
            <span aria-hidden="true" className={twMerge('block text-[clamp(34px,5vw,64px)] font-extrabold leading-none tracking-[-0.05em]', toneOf(h.source.name ?? '?', dark))} translate="no">{initials(h.source.name)}</span>
            <span className={twMerge('mt-1 block text-[13px] font-semibold', dark ? 'text-mirror-light' : 'text-ink')} translate="no">{h.source.name}</span>
          </span>
        </div>
      )}
      {show && !small && credit && (
        <span className="absolute bottom-0 left-0 bg-ink/75 px-2 py-0.5 text-[11px] text-white" translate="no">Image: {h.source.name ?? 'the outlet'}</span>
      )}
    </div>
  )
}

function Eyebrow({ list }: { list: HeadlineList }) {
  return <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-signal">From other outlets{list.name && !list.list?.startsWith('desk:') ? ` · ${list.name}` : ''}{list.fetchedAt ? ` · updated ${ago(list.fetchedAt)}` : ''}</p>
}

export function NotOurs({ small = false, dark = false }: { small?: boolean; dark?: boolean }) {
  return (
    <p className={twMerge('border-l-2 border-signal pl-4', small ? 'text-[12.5px]' : 'text-[13.5px]', dark ? 'text-mirror-light' : 'text-muted')}>
      <b className={dark ? 'text-white' : 'text-ink'}>Not MirrorActu reporting.</b> Headlines from other outlets, as they published them. We have not checked them.{small ? '' : ' Each opens a page here with the outlet’s summary; the arrow goes straight to the outlet.'}
    </p>
  )
}

export function Credit({ list, className }: { list: Pick<HeadlineList, 'credit' | 'fetchedAt' | 'stale'>; className?: string }) {
  return (
    <p className={twMerge('mt-3 text-[12px] text-muted', className)}>
      Headlines via <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]" translate="no">{list.credit.name}</a>
      {list.fetchedAt && <> · updated <time dateTime={list.fetchedAt}>{ago(list.fetchedAt)}</time></>}
      {list.stale && <> · <b className="text-ink">may be out of date</b></>}
    </p>
  )
}

/** "Updated 4 minutes ago", for live blocks. */
export function Freshness({ at, className }: { at: string | null; className?: string }) {
  if (!at) return null
  return <MonoDate className={twMerge('text-muted', className)}>Updated <time dateTime={at}>{ago(at)}</time></MonoDate>
}
