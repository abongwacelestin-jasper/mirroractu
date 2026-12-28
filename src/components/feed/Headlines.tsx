import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Bookmark, EyeOff, Share2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Container, Hl, LiveDot, MonoDate } from '@/components/ui'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { getCountry } from '@/data/geo'
import { ago } from '@/live/webTrends'
import { Headline, HeadlineList, newsPath, useHeadlines, withoutHidden } from '@/live/headlines'
import { FootLinks } from '@/components/layout/FootLinks'
import { useDeskMore } from '@/live/timeline'
import { useEdition } from '@/lib/edition'
import { useHiddenOutlets } from '@/lib/store'
import { ActionMenu, useHideOutlet, useSaveHeadline } from '@/components/news/NewsActions'
import { useShare } from '@/lib/share'

/**
 * "Headlines from around the web": what other outlets are reporting, from GNews. Not MirrorActu
 * reporting, and every block says so. Each headline opens its own page on MirrorActu (/news/:id:
 * the outlet's headline, its short description and picture, credited, and a button to the
 * original); the small arrow beside it goes straight to the outlet. Never the articles' text.
 * Pictures are the outlets' own, shown from their addresses (never copied), credited. Where an
 * outlet sent no picture, the card is set in type on the brand's scan-line ground instead of a
 * grey placeholder. Every block hides itself when it has nothing.
 *
 *   <Headlines />                         the front page: a full-width band
 *   <Headlines skip={7} />                the same, after the first seven (shown above it)
 *   <Headlines desk="business" compact /> a side column
 *   <Headlines desk="business" lead />    a main column
 *   <DeskFeed list={…} desk="africa" />   a desk page's full feed (country filters on Africa)
 *   <HeadlinesStage list={…} />           the front page's lead when our own stories are old
 */
export function Headlines({ desk, compact = false, lead = false, skip = 0, limit, title = 'Headlines from around the web' }: { desk?: string; compact?: boolean; lead?: boolean; skip?: number; /** How many to ask for, where another block on the page already asks for that many (one request). */ limit?: number; title?: string }) {
  // The front page's stage and band share one answer of 25 (the same request).
  const list = useHeadlines(desk, limit ?? (lead ? 16 : skip ? 25 : 10))
  if (!list || !list.configured) return null
  const items = list.items.slice(skip)
  if (items.length === 0) return null
  const idBase = `headlines-${desk ?? 'edition'}-${lead ? 'lead' : compact ? 'side' : 'band'}`

  if (lead) {
    const [top, ...rest] = items
    return (
      <section aria-labelledby={idBase} data-reveal className="mt-2">
        <span aria-hidden="true" className="mb-3 block h-[3px] w-10 bg-ink" />
        <h2 id={idBase} className="text-[26px] font-bold tracking-[-0.03em]">{title}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5"><Updated list={list} /><NotOurs small /></div>
        <div className="mt-5"><HeadlineLead h={top} /></div>
        <div className="mt-6 grid gap-x-6 gap-y-7 border-t border-rule pt-5 sm:grid-cols-3">
          {rest.slice(0, 3).map((h) => <HeadlineCard key={h.id} h={h} />)}
        </div>
        {rest.length > 3 && <ul className="mt-6 grid border-t border-rule md:grid-cols-2 md:gap-x-8">{rest.slice(3, 15).map((h) => <HeadlineRow key={h.id} h={h} thumb dense />)}</ul>}
        <Credit list={list} />
      </section>
    )
  }

  if (compact) {
    return (
      <section aria-labelledby={idBase} data-reveal className="mb-10">
        <span aria-hidden="true" className="mb-2.5 block h-[3px] w-8 bg-ink" />
        <h2 id={idBase} className="text-[17px] tracking-[-0.01em]">{title}</h2>
        <div className="mt-1.5"><NotOurs small /></div>
        <ul className="mt-2">{items.slice(0, 6).map((h) => <HeadlineRow key={h.id} h={h} thumb />)}</ul>
        <Credit list={list} />
      </section>
    )
  }

  // The band: a feature (the newest with a picture), four more around it, then a list in two columns.
  const pictured = items.findIndex((h) => !!h.image)
  const feature = items[Math.max(0, pictured)]
  const others = items.filter((h) => h !== feature)
  const around = others.slice(0, 4)
  // Everything else the answer holds, as a dense list: nothing loaded is left unshown.
  const listed = others.slice(4)
  return (
    <section aria-labelledby={idBase} className="border-t border-rule">
      <Container className="py-7 lg:py-9">
        <div data-reveal="left" className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id={idBase} className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">{skip ? 'More headlines from around the web' : title}</h2>
            <div className="mt-2"><Updated list={list} /></div>
          </div>
          <NotOurs className="max-w-[52ch]" />
        </div>
        <div className="mt-5 grid gap-x-6 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {feature && <div className="min-w-0 sm:col-span-2 lg:row-span-2"><HeadlineCard h={feature} size="feature" /></div>}
          {around.map((h) => <HeadlineCard key={h.id} h={h} />)}
        </div>
        {listed.length > 0 && <ul className="mt-6 grid border-t border-rule sm:grid-cols-2 sm:gap-x-8 xl:grid-cols-3">{listed.map((h) => <HeadlineRow key={h.id} h={h} thumb dense />)}</ul>}
        <Credit list={list} />
      </Container>
    </section>
  )
}

/* ---------- The front page's lead, when our own stories are old ---------- */

/**
 * Dark, on the stage: the newest headline large, then "Latest", the next ones as a timeline down
 * the right. The dashed signal axis of the logo runs between the two.
 */
export function HeadlinesStage({ list, count = 7 }: { list: HeadlineList; count?: number }) {
  const [top, ...rest] = list.items.slice(0, count)
  if (!top) return null
  return (
    <Container className="pb-10 pt-6 lg:pb-14 lg:pt-9">
      <div className="grid gap-y-9 lg:grid-cols-[minmax(0,1fr)_1px_minmax(0,380px)] lg:gap-x-10 xl:grid-cols-[minmax(0,1fr)_1px_420px] xl:gap-x-12">
        <div className="min-w-0">
          <HeadlineLead h={top} dark heading="h1" stage />
        </div>
        <div aria-hidden="true" className="axis-y-wide hidden lg:block" />
        {rest.length > 0 && (
          <section aria-labelledby="stage-latest" className="min-w-0">
            <div className="flex items-center justify-between gap-4 border-b border-rule-dark pb-3">
              <h2 id="stage-latest" className="flex items-center gap-2.5 text-[17px] tracking-[-0.01em] text-white">
                <LiveDot /> Latest
              </h2>
              {list.fetchedAt && <p className="text-[12.5px] text-mirror">Updated <time dateTime={list.fetchedAt}>{ago(list.fetchedAt)}</time></p>}
            </div>
            <ol>{rest.map((h) => <TimelineRow key={h.id} h={h} dark />)}</ol>
          </section>
        )}
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-rule-dark pt-4">
        <NotOurs dark />
        {list.stale && <p className="text-[13px] font-semibold text-white">These headlines may be out of date.</p>}
      </div>
    </Container>
  )
}

/* ---------- A desk's full feed ---------- */

/**
 * Everything the desk has from other outlets, newest first: a lead, a grid of cards, then a dense
 * list that keeps going. Past the list the page opened with, the desk's older headlines load a
 * page at a time as the reader nears the end, as far back as headlines are kept. With headlines from several
 * countries (Africa), filters by country; while one is chosen, more is loaded on request (a
 * country with little in each page would otherwise keep asking).
 */
export function DeskFeed({ list, deskName, title, above }: { list: HeadlineList; deskName: string; title?: string; /** Headlines of this desk already shown above the feed (the page's header): never repeated in it. */ above?: { id: string }[] }) {
  const [country, setCountry] = useState<string>('all')
  const [edition] = useEdition()
  const [hidden] = useHiddenOutlets()
  const deskId = list.list?.startsWith('desk:') ? list.list.slice(5) : null
  const further = useDeskMore(deskId, edition.code, list.items)
  const hiddenKey = hidden.join('|')
  const aboveKey = above?.map((h) => h.id).join('|') ?? ''
  const all = useMemo(() => [...list.items, ...withoutHidden(further.items, hidden).filter((h) => !aboveKey.split('|').includes(h.id))], [list.items, further.items, hiddenKey, aboveKey])
  const countries = useMemo(() => {
    const n = new Map<string, number>()
    // Only the desk's own countries: the Africa desk filters by African editions, never by where an outlet is based.
    const africa = list.list === 'desk:africa'
    for (const h of all) if (h.country && getCountry(h.country).code === h.country && (!africa || getCountry(h.country).region === 'Africa')) n.set(h.country, (n.get(h.country) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1] || getCountry(a[0]).name.localeCompare(getCountry(b[0]).name))
  }, [all])
  const filters = list.list === 'desk:africa' && countries.length > 1
  const items = country === 'all' ? all : all.filter((h) => h.country === country)
  if (list.items.length === 0) return null
  const [top, ...rest] = items
  // Three cards with the outlet's summary, four smaller ones under them, then the list by day.
  const cards = rest.slice(0, 3)
  const small = rest.slice(3, 7)
  const rows = rest.slice(7)
  const id = `deskfeed-${list.list ?? 'x'}`

  return (
    <section aria-labelledby={id} data-reveal>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <span aria-hidden="true" className="mb-3 block h-[3px] w-10 bg-ink" />
          <h2 id={id} className="text-[clamp(24px,2.6vw,34px)] font-bold tracking-[-0.03em]">{title ?? `${deskName} from around the web`}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Updated list={list} />
            <span className="text-[12.5px] text-muted tabular-nums" aria-live="polite">{all.length} headlines, newest first</span>
          </div>
        </div>
        <NotOurs className="max-w-[46ch]" />
      </div>

      {filters && (
        <div className="relative mt-5 border-y border-rule py-2.5">
          {/* Phones and tablets: the countries are one menu. */}
          <ChoiceMenu
            className="sm:max-w-[340px] lg:hidden"
            label="Country"
            value={country}
            options={[['all', all.length] as [string, number], ...countries].map(([c, n]) => ({ value: c, label: c === 'all' ? 'All countries' : getCountry(c).name, note: n }))}
            onChange={setCountry}
          />
          <div role="tablist" aria-label="Country" className="no-scrollbar hidden gap-1.5 overflow-x-auto pr-12 [mask-image:linear-gradient(to_right,black_calc(100%-48px),transparent)] lg:flex">
            {[['all', all.length] as [string, number], ...countries].map(([c, n]) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={country === c}
                onClick={() => setCountry(c)}
                className="group flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-[7px] text-[14px] font-medium text-muted ring-1 ring-inset ring-rule transition-[color,background-color,box-shadow] duration-150 hover:text-ink hover:ring-rule-strong aria-selected:bg-ink aria-selected:text-white aria-selected:ring-ink"
              >
                {c === 'all' ? 'All countries' : getCountry(c).name}
                <span className="rounded-full bg-paper px-1.5 text-[11.5px] font-semibold tabular-nums text-muted group-aria-selected:bg-white/15 group-aria-selected:text-white">{n}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {top && <div className="mt-5"><HeadlineLead h={top} /></div>}
      {/* Sized by the column, not the window: beside the side column the cards have less room than the page. */}
      <div className="@container">
        {cards.length > 0 && (
          <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-rule pt-5 @lg:grid-cols-3 @lg:gap-x-6">
            {cards.map((h, i) => <div key={h.id} className={twMerge('min-w-0', i === 0 && '@max-lg:col-span-2')}><HeadlineCard h={h} tight={i > 0} /></div>)}
          </div>
        )}
        {small.length > 0 && (
          <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-rule pt-5 @2xl:grid-cols-4 @2xl:gap-x-5">
            {small.map((h) => <HeadlineCard key={h.id} h={h} size="sm" />)}
          </div>
        )}
      </div>
      <HeadlineDays items={rows} />
      <LoadMore more={further.more} loading={further.loading} auto={country === 'all' && !further.failed} onMore={further.load} label={further.failed ? 'Try again' : `Show more ${country === 'all' ? deskName : getCountry(country).name} headlines`}>
        {deskId && <p className="mt-5 border-t-2 border-ink pt-3 text-[15px] font-semibold text-ink">That is every {deskName} headline we hold, back to the oldest.</p>}
      </LoadMore>
      <Credit list={list} />
    </section>
  )
}

const DAY = 86400000
const dayStart = (t: number) => new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate()).getTime()
const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const shortDayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

/**
 * A long list of headlines, set out by the day each was published (the reader's own day): "Earlier
 * today", "Yesterday", then the date, so a feed that goes back weeks stays easy to place. Only days
 * that have headlines get a heading. A headline with no time stays with the one before it.
 */
export function HeadlineDays({ items, cols = 'md:grid-cols-2 md:gap-x-8', className }: { items: Headline[]; /** The list's columns. */ cols?: string; className?: string }) {
  const days = useMemo(() => {
    const today = dayStart(Date.now())
    const groups: { key: number; rows: Headline[] }[] = []
    const at = new Map<number, Headline[]>()
    let last = today
    for (const h of items) {
      const t = h.publishedAt ? new Date(h.publishedAt).getTime() : NaN
      // A time in the future (an outlet's clock) counts as today.
      const key = Number.isNaN(t) ? last : Math.min(today, dayStart(t))
      last = key
      let rows = at.get(key)
      if (!rows) {
        rows = []
        at.set(key, rows)
        groups.push({ key, rows })
      }
      rows.push(h)
    }
    return groups.map((g) => {
      const back = Math.round((today - g.key) / DAY)
      return { ...g, label: back === 0 ? 'Earlier today' : back === 1 ? 'Yesterday' : dayFormat.format(g.key), date: back < 2 ? shortDayFormat.format(g.key) : null }
    })
  }, [items])
  if (!days.length) return null
  return (
    <div className={className}>
      {days.map((d) => (
        <React.Fragment key={d.key}>
          <h3 className="mt-6 flex items-baseline gap-2.5 border-b border-ink pb-1.5 text-[13.5px] font-semibold tracking-normal text-ink">
            <span>{d.label}</span>
            {d.date && <span className="text-[12.5px] font-normal text-muted">{d.date}</span>}
            <span className="ml-auto text-[12.5px] font-normal tabular-nums text-muted">{d.rows.length} {d.rows.length === 1 ? 'headline' : 'headlines'}</span>
          </h3>
          <ul className={twMerge('grid', cols)}>{d.rows.map((h) => <HeadlineRow key={h.id} h={h} thumb dense />)}</ul>
        </React.Fragment>
      ))}
    </div>
  )
}

/**
 * The end of what a feed has loaded. While there is more, the next page is asked for by itself as
 * the reader nears this point (`auto`), or with a button where it should wait to be asked. At the
 * very end it shows `children`.
 */
export function LoadMore({ more, loading, auto = true, onMore, label = 'Show more headlines', cols = 'md:grid-cols-2 md:gap-x-8', children }: { more: boolean; loading: boolean; auto?: boolean; onMore: () => void; label?: string; /** The columns of the list above it, so the loading rows continue that list. */ cols?: string; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  // Watched again after each page, so pages that add little keep the feed filling by itself.
  useEffect(() => {
    const el = ref.current
    if (!el || !more || loading || !auto || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && onMore(), { rootMargin: '900px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, loading, auto, onMore])
  if (!more) return <>{children}<FootLinks className="mt-4" /></>
  return (
    <div ref={ref}>
      {/* The footer's own destinations, here because a feed that keeps loading keeps the footer out of reach. */}
      <FootLinks className="border-b border-rule py-3" />
      {loading || auto ? (
        <div role="status" aria-label="Loading more headlines" className={twMerge('grid', cols)}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={twMerge('grid grid-cols-[minmax(0,1fr)_72px] gap-x-3.5 border-b border-rule py-3', i > 1 && 'max-md:hidden')}>
              <div className="space-y-2">
                <div className="shimmer h-4 w-11/12 rounded bg-paper" />
                <div className="shimmer h-4 w-3/5 rounded bg-paper" />
                <div className="shimmer h-3 w-32 rounded bg-paper" />
              </div>
              <div className="shimmer aspect-square rounded-[var(--radius-media)] bg-paper" />
            </div>
          ))}
        </div>
      ) : (
        <button type="button" onClick={onMore} data-track="deskfeed:more" className="mt-5 rounded-full border border-rule-strong px-5 py-2.5 text-[15px] font-semibold transition-colors hover:border-ink hover:bg-ink hover:text-white">
          {label}
        </button>
      )}
    </div>
  )
}

/* ---------- Cards ---------- */

/** The page for a headline on MirrorActu, and the outlet's own address beside it. */
const Title = ({ h, className }: { h: Headline; className?: string; dark?: boolean }) => (
  <Link to={newsPath(h.id)} className={twMerge('group block', className)} data-track="headline:open" lang={h.lang ?? undefined}>
    <Hl>{h.title}</Hl>
    <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
  </Link>
)

/** The big one: picture beside (or above, on phones) the headline and the outlet's description. */
export function HeadlineLead({ h, dark = false, heading = 'h3', stage = false }: { h: Headline; dark?: boolean; heading?: 'h1' | 'h2' | 'h3'; stage?: boolean }) {
  const H = heading
  const [failed, setFailed] = useState(false)
  const desc = h.description && (
    <p className={twMerge('mt-3 line-clamp-4 max-w-[36em] font-serif text-[17px] leading-[1.42] sm:text-[18px]', dark ? 'text-mirror-light' : 'text-muted')} lang={h.lang ?? undefined}>
      {h.description}
    </p>
  )
  const actions = (
    <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]">
      <Link to={newsPath(h.id)} className={twMerge('font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current', dark ? 'text-white' : 'text-ink')}>Read the summary</Link>
      <OutLink h={h} dark={dark} label />
    </div>
  )
  // No picture: a typographic lead, the headline across the page, the outlet named large under it.
  if (!h.image || failed) {
    return (
      <article className="min-w-0">
        <SourceLine h={h} dark={dark} icon />
        <H className={twMerge('mt-3 max-w-[24ch] text-[clamp(28px,3.4vw,48px)] font-bold leading-[1] tracking-[-0.04em]', stage && 'lg:text-[clamp(40px,4.4vw,68px)]', dark ? 'text-white' : 'text-ink')}>
          <Title h={h} dark={dark} />
        </H>
        {desc}
        {actions}
      </article>
    )
  }
  if (stage) {
    // On the stage the headline comes first, across the column; the picture and the outlet's summary share the row under it.
    return (
      <article className="min-w-0">
        <SourceLine h={h} dark={dark} icon />
        <H className={twMerge('mt-3 max-w-[22ch] text-[clamp(34px,4.2vw,64px)] font-bold leading-[0.98] tracking-[-0.04em]', dark ? 'text-white' : 'text-ink')}>
          <Title h={h} dark={dark} />
        </H>
        <div className="mt-6 grid gap-x-7 gap-y-4 md:grid-cols-12">
          <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block md:col-span-7">
            <HeadlineImage h={h} ratio="aspect-[16/10]" dark eager onFail={() => setFailed(true)} />
          </Link>
          <div className="min-w-0 md:col-span-5 [&>p:first-child]:mt-0">
            {h.description && (
              <p className={twMerge('line-clamp-5 font-serif text-[18px] leading-[1.45] sm:line-clamp-none sm:text-[19px]', dark ? 'text-mirror-light' : 'text-muted')} lang={h.lang ?? undefined}>
                {h.description}
              </p>
            )}
            {actions}
          </div>
        </div>
      </article>
    )
  }
  return (
    <article className="grid gap-x-7 gap-y-4 md:grid-cols-12">
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block md:col-span-6">
        <HeadlineImage h={h} ratio="aspect-[16/10]" dark={dark} eager onFail={() => setFailed(true)} />
      </Link>
      <div className="min-w-0 md:col-span-6 lg:pt-0.5">
        <SourceLine h={h} dark={dark} icon />
        <H className={twMerge('mt-2 text-[clamp(24px,2.2vw,32px)] font-bold leading-[1.06] tracking-[-0.03em]', dark ? 'text-white' : 'text-ink')}>
          <Title h={h} dark={dark} />
        </H>
        {desc}
        {actions}
      </div>
    </article>
  )
}

/**
 * A card: picture, outlet, headline, a few lines of the outlet's description. Without a picture the
 * headline itself is set large on the scan-line ground, where the picture would be.
 */
export function HeadlineCard({ h, dark = false, as = 'article', size = 'md', tight = false }: { h: Headline; dark?: boolean; as?: 'article' | 'div'; /** `sm`: a small card, no summary, for four to a row. */ size?: 'md' | 'feature' | 'sm'; /** Set as a small card while its (`@container`) column is narrow: two to a row on a phone. */ tight?: boolean }) {
  const Tag = as
  const [failed, setFailed] = useState(false)
  const feature = size === 'feature'
  const sm = size === 'sm'
  if (!h.image || failed) {
    return (
      <Tag className="flex min-w-0 flex-col">
        <Link
          to={newsPath(h.id)}
          data-track="headline:open"
          lang={h.lang ?? undefined}
          className={twMerge(
            'group flex flex-col justify-between gap-6 rounded-[var(--radius-media)] p-5 transition-[background-color] duration-200',
            feature ? 'min-h-[300px] p-6 sm:p-8 lg:min-h-[460px]' : sm ? 'aspect-[16/10] gap-3 p-3.5' : 'aspect-[3/2] min-h-[190px]',
            tight && '@max-lg:min-h-0 @max-lg:gap-3 @max-lg:p-3.5',
            dark ? 'plate-dark text-white' : 'plate text-ink'
          )}
        >
          <span className="flex items-center gap-2">
            <OutletIcon h={h} size={20} dark={dark} />
            <span className={twMerge('kicker min-w-0 truncate', dark ? 'text-mirror-light' : 'text-muted')} translate="no">{h.source.name ?? 'Another outlet'}</span>
          </span>
          <h3 className={twMerge('font-bold tracking-[-0.025em]', feature ? 'text-[clamp(28px,3.2vw,46px)] leading-[1.02]' : sm ? 'text-[16px] leading-[1.18]' : 'text-[21px] leading-[1.12]', tight && '@max-lg:text-[16px] @max-lg:leading-[1.18]')}>
            <Hl>{h.title}</Hl>
            <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
          </h3>
        </Link>
        <div className={twMerge('flex items-start justify-between gap-2', sm ? 'mt-2.5' : 'mt-3')}>
          <SourceLine h={h} dark={dark} noName />
          <span className="-my-1 flex flex-none items-center gap-0.5"><OutLink h={h} dark={dark} /><HeadlineMenu h={h} dark={dark} /></span>
        </div>
        {h.description && !sm && <p className={twMerge('mt-1.5 line-clamp-3 font-serif text-[16px] leading-[1.45]', tight && '@max-lg:hidden', dark ? 'text-mirror' : 'text-muted')} lang={h.lang ?? undefined}>{h.description}</p>}
      </Tag>
    )
  }
  return (
    <Tag className="flex min-w-0 flex-col">
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block">
        <HeadlineImage h={h} ratio={feature ? 'aspect-[4/3] lg:aspect-[5/4]' : sm ? 'aspect-[16/10]' : 'aspect-[3/2]'} dark={dark} eager={feature} credit={!sm} className={tight ? '@max-lg:[&>span:last-child]:hidden' : undefined} onFail={() => setFailed(true)} />
      </Link>
      <div className={twMerge('flex items-start justify-between gap-2', sm ? 'mt-2.5' : 'mt-3.5', tight && '@max-lg:mt-2.5')}>
        <SourceLine h={h} dark={dark} icon />
        <span className="-my-1 flex flex-none items-center gap-0.5"><OutLink h={h} dark={dark} /><HeadlineMenu h={h} dark={dark} /></span>
      </div>
      <h3 className={twMerge('font-bold tracking-[-0.022em]', sm ? 'mt-1.5' : 'mt-2', feature ? 'text-[clamp(26px,2.6vw,38px)] leading-[1.04]' : sm ? 'text-[15.5px] leading-[1.22]' : 'text-[19px] leading-[1.18]', tight && '@max-lg:mt-1.5 @max-lg:text-[15.5px] @max-lg:leading-[1.22]', dark ? 'text-white' : 'text-ink')}><Title h={h} dark={dark} /></h3>
      {h.description && !sm && <p className={twMerge('mt-2 font-serif leading-[1.45]', feature ? 'line-clamp-4 text-[18px]' : 'line-clamp-3 text-[16px]', tight && '@max-lg:hidden', dark ? 'text-mirror' : 'text-muted')} lang={h.lang ?? undefined}>{h.description}</p>}
    </Tag>
  )
}

/** A dense row: headline, outlet and time; a small picture with `thumb` (when there is one). */
export function HeadlineRow({ h, thumb = false, dark = false, dense = false }: { h: Headline; thumb?: boolean; dark?: boolean; dense?: boolean }) {
  const pic = thumb && !!h.image
  return (
    <li className={twMerge('break-inside-avoid border-b', dense ? 'py-3' : 'py-4', dark ? 'border-rule-dark' : 'border-rule', pic && (dense ? 'grid grid-cols-[minmax(0,1fr)_72px] gap-x-3.5' : 'grid grid-cols-[minmax(0,1fr)_88px] gap-x-4'))}>
      <div className="min-w-0">
        <h3 className={twMerge('font-semibold tracking-[-0.008em]', dense ? 'text-pretty text-[15.5px] leading-[1.28]' : 'text-[16.5px] leading-[1.3]', dark ? 'text-white' : 'text-ink')}>
          <Title h={h} dark={dark} />
        </h3>
        <div className={twMerge('flex items-center gap-2', dense ? 'mt-1' : 'mt-1.5')}><SourceLine h={h} dark={dark} small icon /><OutLink h={h} dark={dark} /></div>
      </div>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="block self-start">
          <HeadlineImage h={h} ratio="aspect-square" small dark={dark} />
        </Link>
      )}
    </li>
  )
}

/** A row on a timeline: how long ago on the left, the headline and outlet on the right. */
export function TimelineRow({ h, dark = false }: { h: Headline; dark?: boolean }) {
  const fresh = isNew(h.publishedAt)
  return (
    <li className={twMerge('grid grid-cols-[44px_minmax(0,1fr)] gap-x-3 border-b py-3.5 last:border-b-0', dark ? 'border-rule-dark' : 'border-rule')}>
      <time dateTime={h.publishedAt ?? undefined} className={twMerge('pt-[3px] text-[12.5px] font-semibold tabular-nums', fresh ? (dark ? 'text-signal' : 'text-signal-deep') : dark ? 'text-mirror' : 'text-muted')}>
        {h.publishedAt ? shortAgo(h.publishedAt) : ''}
      </time>
      <div className="min-w-0">
        <h3 className={twMerge('text-[16px] font-semibold leading-[1.28] tracking-[-0.008em]', dark ? 'text-white' : 'text-ink')}>
          <Title h={h} dark={dark} />
        </h3>
        <p className={twMerge('mt-1 flex items-center gap-1.5 text-[12.5px]', dark ? 'text-mirror' : 'text-muted')}>
          <OutletIcon h={h} size={14} dark={dark} />
          <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
        </p>
      </div>
    </li>
  )
}

/* ---------- Pieces ---------- */

const HOUR = 3600000
/** Published within the last hour: shown in signal. */
export const isNew = (iso: string | null) => !!iso && Date.now() - new Date(iso).getTime() < HOUR
/** "4m", "3h", "2d": for timelines, where the column is narrow. */
export function shortAgo(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const hrs = Math.round(m / 60)
  return hrs < 24 ? `${hrs}h` : `${Math.round(hrs / 24)}d`
}

/** Outlet, place and time: "The Standard   Kenya   12 minutes ago", each set apart by weight and colour. */
export function SourceLine({ h, dark = false, small = false, icon = false, noName = false }: { h: Headline; dark?: boolean; small?: boolean; icon?: boolean; noName?: boolean }) {
  const place = h.country ? getCountry(h.country) : null
  const fresh = isNew(h.publishedAt)
  return (
    <p className={twMerge('flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] leading-snug', dark ? 'text-mirror' : 'text-muted')}>
      {!noName && h.source.name && (
        <span className={twMerge('flex min-w-0 items-center gap-1.5', small ? '' : 'font-semibold', !small && (dark ? 'text-white' : 'text-ink'))}>
          {icon && <OutletIcon h={h} size={small ? 14 : 16} dark={dark} />}
          <span className="truncate" translate="no">{h.source.name}</span>
        </span>
      )}
      {place && place.code !== 'INT' && <span>{place.name}</span>}
      {h.publishedAt && (
        <time dateTime={h.publishedAt} className={twMerge('flex items-center gap-1.5 tabular-nums', fresh && (dark ? 'font-semibold text-signal' : 'font-semibold text-signal-deep'))}>
          {fresh && <LiveDot live={false} className="[&>span]:bg-signal" />}
          {ago(h.publishedAt)}
        </time>
      )}
    </p>
  )
}

/** A card's own small menu: save, share, hide the outlet. The full set is on the headline's page. */
export function HeadlineMenu({ h, dark = false }: { h: Headline; dark?: boolean }) {
  const save = useSaveHeadline(h)
  const hide = useHideOutlet()
  const share = useShare()
  const name = h.source.name
  return (
    <ActionMenu
      compact
      dark={dark}
      label={`Actions for “${h.title.slice(0, 60)}”`}
      items={[
        { label: save.isSaved ? 'Remove from Saved' : 'Save for later', icon: <Bookmark className="size-4" fill={save.isSaved ? 'currentColor' : 'none'} />, onSelect: save.toggle },
        { label: 'Share', icon: <Share2 className="size-4" />, onSelect: () => share(h.title, newsPath(h.id)) },
        ...(name ? [{ label: `Hide ${name}`, hint: 'Leave this outlet out of your headlines', icon: <EyeOff className="size-4" />, onSelect: () => hide(name) }] : []),
      ]}
    />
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
      className={twMerge('inline-flex flex-none items-center gap-1 rounded-full transition-colors', label ? 'font-semibold' : '-m-1 p-1', dark ? 'text-mirror hover:text-white' : 'text-muted hover:text-ink')}
    >
      {label && <span>Go to<span translate="no">{` ${name}`}</span></span>}
      <ArrowUpRight className="size-4" aria-hidden="true" />
    </a>
  )
}

const hashOf = (name: string) => [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)
// Monogram grounds: ink and its neighbours, the outlet's own letters in white. Calm on a page of many.
const MONO_TONES = ['bg-ink', 'bg-[#2f3d5c]', 'bg-[#4a5166]', 'bg-[#6b2f22]', 'bg-[#1f4d57]', 'bg-[#3d3a5c]']
export const initials = (name: string | null) =>
  (name ?? '?')
    .replace(/^(the|la|le|les|el|www)[\s.]+/i, '')
    .split(/[\s.\-–]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

/** The outlet's initials on a small dark tile: stands in for its icon. */
export function OutletMark({ name, className, big = false, style }: { name: string | null; className?: string; big?: boolean; style?: React.CSSProperties }) {
  return (
    <span
      aria-hidden="true"
      style={style}
      translate="no"
      className={twMerge('flex flex-none items-center justify-center rounded-[3px] font-bold tracking-[-0.02em] text-white', MONO_TONES[hashOf(name ?? '?') % MONO_TONES.length], big ? 'text-[clamp(28px,4vw,44px)]' : 'text-[10px]', className)}
    >
      {initials(name)}
    </span>
  )
}

const originOf = (url: string | null) => {
  try {
    return url ? new URL(url).origin : null
  } catch {
    return null
  }
}

/** The outlet's own icon, from its site (/favicon.ico, no referrer sent); its initials if there is none. */
export function OutletIcon({ h, size = 16, dark = false, className }: { h: Pick<Headline, 'source' | 'url'>; size?: number; dark?: boolean; className?: string }) {
  const [failed, setFailed] = useState(false)
  const origin = originOf(h.source.url ?? h.url)
  const box = { width: size, height: size }
  if (!origin || failed) return <OutletMark name={h.source.name} style={box} className={twMerge(size < 20 ? 'text-[7.5px]' : size < 30 ? 'text-[10px]' : 'text-[12px]', className)} />
  return (
    <img
      src={`${origin}/favicon.ico`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      onLoad={(e) => (e.currentTarget.naturalWidth < 8 ? setFailed(true) : undefined)}
      style={box}
      className={twMerge('flex-none rounded-[3px] object-contain', dark ? 'bg-white/90' : 'bg-white ring-1 ring-rule', className)}
    />
  )
}

/**
 * The outlet's picture, from the outlet's own address: lazy, a fixed shape so nothing jumps, no
 * referrer sent. Missing or broken: the scan-line ground with the outlet's icon and name.
 */
export function HeadlineImage({ h, ratio, className, small = false, dark = false, eager = false, credit = true, onFail }: { h: Headline; ratio: string; className?: string; small?: boolean; dark?: boolean; eager?: boolean; credit?: boolean; onFail?: () => void }) {
  const [failed, setFailed] = useState(false)
  const show = h.image && !failed
  return (
    <div className={twMerge('media', ratio, show ? (dark ? 'bg-ink-2' : 'bg-paper') : dark ? 'plate-dark' : 'plate', className)}>
      {show ? (
        <img
          src={h.image!}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          // The first picture on the page is usually the largest thing on it: fetched ahead of the rest.
          // Lower case, which React 18 passes through as it is (it does not know fetchPriority yet).
          {...(eager ? { fetchpriority: 'high' } : {})}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            setFailed(true)
            onFail?.()
          }}
          className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-[var(--ease-out-strong)] motion-safe:group-hover:scale-[1.025]"
        />
      ) : small ? (
        <span className="absolute inset-0 flex items-center justify-center"><OutletMark name={h.source.name} className="size-9 text-[13px]" /></span>
      ) : (
        <span className="absolute inset-0 flex flex-col justify-end p-4">
          <span className="flex items-center gap-2.5">
            <OutletIcon h={h} size={28} dark={dark} />
            <span className={twMerge('text-[14px] font-semibold', dark ? 'text-white' : 'text-ink')} translate="no">{h.source.name ?? 'Another outlet'}</span>
          </span>
        </span>
      )}
      {show && !small && credit && (
        <span className="absolute bottom-2 left-2 z-[1] max-w-[calc(100%-16px)] truncate rounded-[3px] bg-ink/70 px-1.5 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm" translate="no">Image: {h.source.name ?? 'the outlet'}</span>
      )}
    </div>
  )
}

/** "Updated 3 minutes ago", with the live dot, for a list of headlines. */
function Updated({ list }: { list: Pick<HeadlineList, 'fetchedAt' | 'stale'> }) {
  if (!list.fetchedAt) return null
  return (
    <p className="flex items-center gap-2 text-[12.5px] text-muted">
      <LiveDot live={!list.stale} />
      <span>Updated <time dateTime={list.fetchedAt}>{ago(list.fetchedAt)}</time>{list.stale && <b className="ml-1 text-ink">May be out of date</b>}</span>
    </p>
  )
}

/** The mark for other outlets' reporting: the logo's scan-line half, small. */
export function OtherMark({ dark = false, className }: { dark?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={twMerge('inline-block size-[11px] flex-none rounded-[2px] ring-1 ring-inset', dark ? 'text-mirror ring-mirror/60' : 'text-muted ring-muted/60', className)}>
      <span className="hatch block size-full rounded-[2px] opacity-70" />
    </span>
  )
}

/** The disclosure on every block of other outlets' headlines. Short, always present, never shouting. */
export function NotOurs({ small = false, dark = false, className }: { small?: boolean; dark?: boolean; className?: string }) {
  return (
    <p className={twMerge('flex items-start gap-2.5', small ? 'text-[12.5px]' : 'text-[13px]', dark ? 'text-mirror' : 'text-muted', className)}>
      <OtherMark dark={dark} className="mt-[3px]" />
      <span>
        <b className={twMerge('font-semibold', dark ? 'text-white' : 'text-ink')}>Not MirrorActu reporting.</b> Headlines from other outlets, as they published them. We have not checked them.
        {small ? '' : ' Each opens a page here with the outlet’s summary; the arrow goes straight to the outlet.'}
      </span>
    </p>
  )
}

export function Credit({ list, className }: { list: Pick<HeadlineList, 'credit' | 'fetchedAt' | 'stale'>; className?: string }) {
  return (
    <p className={twMerge('mt-5 flex flex-wrap gap-x-3 text-[12px] text-muted', className)}>
      <span>Headlines via <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">{list.credit.name}</a></span>
      {list.fetchedAt && <span>Updated <time dateTime={list.fetchedAt}>{ago(list.fetchedAt)}</time></span>}
      {list.stale && <b className="text-ink">May be out of date</b>}
    </p>
  )
}

/** "Updated 4 minutes ago", for live blocks. */
export function Freshness({ at, className }: { at: string | null; className?: string }) {
  if (!at) return null
  return <MonoDate className={twMerge('text-muted', className)}>Updated <time dateTime={at}>{ago(at)}</time></MonoDate>
}
