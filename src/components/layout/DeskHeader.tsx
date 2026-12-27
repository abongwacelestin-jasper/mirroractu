/**
 * The head of a desk page (World, Africa, Business, …): compact, and working. One line with the
 * desk's name, what it covers, how fresh it is and the follow button; under it the desk's newest
 * headline with its picture, beside the live figures that belong to the desk (rates, weather,
 * what people are searching for, how busy the desk is). Every figure names its source and age, and
 * other outlets' headlines carry the "not our reporting" mark. The sport desk passes its own hero.
 */
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, OtherMark, OutLink, SourceLine } from '@/components/feed/Headlines'
import { useRates } from '@/components/live/LiveHub'
import { Container, LiveDot } from '@/components/ui'
import { CountUp } from '@/components/ui/CountUp'
import { Category, CategoryId } from '@/data'
import { currencyOf } from '@/data/currency'
import { apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { Headline, HeadlineList, newsPath } from '@/live/headlines'
import { degrees, useWeather, weatherIcon } from '@/live/weather'
import { ago, useWebTrends } from '@/live/webTrends'
import { numberFormat } from '@/lib/intl'

export type DeskStat = [label: string, value: number | string]

export function DeskHeader({
  cat,
  web,
  following,
  onFollow,
  lastStory,
  stats,
  hero,
  strip,
}: {
  cat: Category
  /** The desk's headlines from other outlets; its newest leads the header. */
  web: HeadlineList | null
  following: boolean
  onFollow: () => void
  /** "Our last Sport story: 15 Nov 2026", when our own reporting is not current. */
  lastStory?: string
  /** Our own counts, while the desk's stories are current. */
  stats?: DeskStat[]
  /** Replaces the headline and signals (the sport desk's match hero). */
  hero?: React.ReactNode
  /** A full-width strip at the foot of the header (the sport desk's matches today). */
  strip?: React.ReactNode
}) {
  const top = web?.items[0]
  return (
    <section aria-labelledby="desk-title" className="relative bg-ink text-white">
      <Container className="pb-6 pt-5 lg:pb-8 lg:pt-7">
        {/* The desk line */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-rule-dark pb-4 lg:flex-nowrap lg:pb-5">
          <div className="flex min-w-0 flex-1 items-baseline gap-x-5 gap-y-1 max-sm:flex-col">
            <h1 id="desk-title" className="rise flex-none text-[clamp(40px,4.6vw,64px)] font-bold leading-[0.9] tracking-[-0.045em]">{cat.name}</h1>
            <p className="min-w-0 font-serif text-[16px] font-light leading-snug text-mirror-light sm:text-[19px]">{cat.blurb}</p>
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:w-auto sm:flex-none sm:justify-end sm:gap-x-5">
            {stats && stats.length > 0 && (
              <dl className="flex gap-x-5">
                {stats.map(([t, v]) => (
                  <div key={t} className="leading-tight">
                    <dt className="text-[11.5px] text-mirror">{t}</dt>
                    <dd className="whitespace-nowrap text-[17px] font-semibold tabular-nums">{typeof v === 'number' ? <CountUp value={v} /> : v}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex min-w-0 flex-col gap-0.5 text-[12px] text-mirror sm:items-end sm:text-[12.5px]">
              {web?.fetchedAt && (
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <LiveDot live={!web.stale} />
                  Updated <time dateTime={web.fetchedAt}>{ago(web.fetchedAt)}</time>
                  {web.stale && <b className="font-semibold text-white">, may be out of date</b>}
                </span>
              )}
              {lastStory && <span className="whitespace-nowrap">Our last {cat.name} story: <b className="font-semibold text-white">{lastStory}</b></span>}
            </div>
            <button
              type="button"
              aria-pressed={following}
              onClick={onFollow}
              className={twMerge(
                'inline-flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors duration-150 sm:gap-2 sm:px-4 sm:py-[7px] sm:text-[14px]',
                following ? 'border-signal bg-signal text-ink hover:bg-signal-hover' : 'border-white/35 text-white hover:border-white hover:bg-white/10'
              )}
            >
              {following ? <Check /> : <Plus />}
              {following ? `Following ${cat.name}` : `Follow ${cat.name}`}
            </button>
          </div>
        </div>

        {hero ?? <DeskHero desk={cat.id} top={top} web={web} />}
      </Container>
      {strip}
      <div aria-hidden="true" className="axis-x draw-x h-0.5" />
    </section>
  )
}

function Plus() {
  return <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
}
function Check() {
  return <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 8.5 3.2 3L13 4.5" /></svg>
}

/** The desk's newest headline beside its live figures. */
function DeskHero({ desk, top, web }: { desk: CategoryId; top?: Headline; web: HeadlineList | null }) {
  const cells = useDeskSignals(desk, web)
  if (!top && !cells.length) return null
  // The figures arrive one after another (rates, weather, trends). Below the wide layout they sit
  // two to a row under the headline, so the rows they will fill are kept from the start and the
  // page below does not jump down as each one lands.
  const rows = Math.ceil(Math.max(cells.length, apiOnline ? EXPECTED_CELLS(desk) : 0) / 2)
  return (
    <div className={twMerge('mt-5 grid gap-6 lg:mt-6 lg:gap-8', top && cells.length ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]' : '')}>
      {top && <TopHeadline h={top} />}
      {cells.length > 0 && (
        <ul aria-label={`Live on this desk`} style={{ '--cells-min': `${rows * 140}px` } as React.CSSProperties} className={twMerge('grid grid-cols-1 gap-px overflow-hidden min-[360px]:grid-cols-2 min-[360px]:max-lg:min-h-[var(--cells-min)] rounded-[var(--radius-media)] min-[360px]:max-lg:[&>li:last-child:nth-child(odd)]:col-span-2 lg:overflow-visible lg:rounded-none', !top && ['lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4'][cells.length - 1])}>
          {cells}
        </ul>
      )}
    </div>
  )
}

/** How many figures a desk normally ends up with (see the order in useDeskSignals): four on the news desks, two elsewhere. */
const EXPECTED_CELLS = (desk: CategoryId) => (['business', 'africa', 'climate', 'world', 'tech', 'health', 'culture'].includes(desk) ? 4 : 2)

/** The newest headline, dark: picture, outlet, headline, a line of its summary. */
export function TopHeadline({ h, compact = false }: { h: Headline; compact?: boolean }) {
  // No picture (or a broken one): the headline alone, set larger, rather than an empty frame.
  const [failed, setFailed] = useState(false)
  const pic = !!h.image && !failed
  return (
    <article className={twMerge('grid min-w-0 gap-x-6 gap-y-3.5', !compact && pic && 'sm:grid-cols-[minmax(0,46%)_minmax(0,1fr)]')}>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block">
          <HeadlineImage h={h} ratio={compact ? 'aspect-[2/1]' : 'aspect-[16/10]'} dark eager onFail={() => setFailed(true)} />
        </Link>
      )}
      <div className="flex min-w-0 flex-col">
        <p className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-mirror">
          <OtherMark dark /> Top story on the web, not MirrorActu reporting
        </p>
        <SourceLine h={h} dark icon />
        <h2 className={twMerge('mt-2 font-bold tracking-[-0.03em] text-white', compact ? 'text-[clamp(21px,1.9vw,26px)] leading-[1.08]' : pic ? 'text-[clamp(23px,2.3vw,34px)] leading-[1.04]' : 'max-w-[24ch] text-[clamp(28px,3.4vw,48px)] leading-[1]')} lang={h.lang ?? undefined}>
          <Link to={newsPath(h.id)} className="group" data-track="headline:open">
            <span className="decoration-signal decoration-2 underline-offset-[0.16em] group-hover:underline group-focus-visible:underline">{h.title}</span>
            <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
          </Link>
        </h2>
        {h.description && (
          <p className="mt-2.5 line-clamp-2 max-lg:hidden font-serif text-[16.5px] leading-[1.42] text-mirror-light" lang={h.lang ?? undefined}>{h.description}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13.5px] lg:mt-auto lg:pt-3">
          <Link to={newsPath(h.id)} className="font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current">Read the summary</Link>
          <OutLink h={h} dark label />
        </div>
      </div>
    </article>
  )
}

/* ---------- The desk's live figures ---------- */

/** One live figure, dark: what it is, the value, where it comes from and how old it is. */
export function SignalCell({ to, label, note, live = false, wide = false, children }: { to: string; label: string; note?: string; live?: boolean; wide?: boolean; children: React.ReactNode }) {
  return (
    <li className={twMerge('min-w-0 bg-white/[0.045]', wide && 'col-span-2')}>
      <Link to={to} className="flex h-full flex-col px-4 py-3 transition-colors duration-150 hover:bg-white/[0.05]">
        <span className="flex items-center gap-2 text-[12px] font-semibold text-mirror">
          {live && <LiveDot />}
          <span className="max-lg:truncate lg:min-w-0">{label}</span>
        </span>
        <span className="mt-1.5 block text-[15.5px] text-white">{children}</span>
        {note && <span className="mt-auto block pt-1.5 text-[11.5px] leading-snug text-mirror/80 text-pretty">{note}</span>}
      </Link>
    </li>
  )
}

const fmtRate = (v: number) => numberFormat('en', { maximumFractionDigits: v < 10 ? 4 : v < 100 ? 2 : 0, minimumFractionDigits: v < 10 ? 4 : 0 }).format(v)

function Pairs({ pairs, per }: { pairs: [string, string][]; per: (a: string, b: string) => number }) {
  return (
    <span className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-0.5">
      {pairs.map(([a, b]) => (
        <React.Fragment key={a + b}>
          <span className="text-[12.5px] font-medium text-mirror-light">{a}/{b}</span>
          <b className="text-right font-semibold tabular-nums">{fmtRate(per(a, b))}</b>
        </React.Fragment>
      ))}
    </span>
  )
}

/** The cells for a desk, in order of use. Any without data is left out. */
function useDeskSignals(desk: CategoryId, web: HeadlineList | null): React.ReactNode[] {
  const [edition] = useEdition()
  const { rates, asOf, source } = useRates()
  const weather = useWeather(edition.code)
  const trends = useWebTrends()
  const cells: { key: string; node: React.ReactNode }[] = []
  const per = (from: string, to: string) => (rates[to] ?? 0) / (rates[from] || 1)
  const cur = currencyOf(edition.code)
  const fxNote = asOf ? `Daily reference rates, ${new Date(asOf).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'Daily reference rates'

  const fxLocal = source === 'live' && cur !== 'USD' && rates[cur] ? (
    <SignalCell key="fx-local" to="/live" label={`The ${cur} today`} note={fxNote}>
      <Pairs pairs={[['USD', cur], ['EUR', cur], ['GBP', cur]]} per={per} />
    </SignalCell>
  ) : null
  const fxMajors = source === 'live' ? (
    <SignalCell key="fx-majors" to="/live" label="Major currencies" note={fxNote}>
      <Pairs pairs={[['EUR', 'USD'], ['GBP', 'USD'], ['USD', 'JPY']]} per={per} />
    </SignalCell>
  ) : null
  const fxAfrica = source === 'live' ? (
    <SignalCell key="fx-africa" to="/live" label="The dollar across Africa" note={fxNote}>
      <Pairs pairs={(['NGN', 'KES', 'ZAR', 'EGP'] as string[]).filter((c) => c !== cur && rates[c]).slice(0, 3).map((c) => ['USD', c] as [string, string])} per={per} />
    </SignalCell>
  ) : null

  const w = weather.status === 'ready' ? weather.weather : null
  const wx = w?.now && w.location ? (() => {
    const { Icon, label } = weatherIcon(w.now!.symbol)
    return (
      <SignalCell key="weather" to="/live" label={`Weather in ${w.location!.city}`} note={w.sample ? 'Sample data' : w.stale ? `Stale, ${ago(w.fetchedAt)}` : `MET Norway, ${ago(w.fetchedAt)}`}>
        <span className="flex items-center gap-2.5">
          <Icon aria-hidden="true" className="size-6 flex-none text-mirror-light" strokeWidth={1.7} />
          <b className="text-[22px] font-semibold leading-none tabular-nums">{degrees(w.now!.temp)}</b>
          <span className="truncate text-[13px] text-mirror-light">{label}</span>
        </span>
        {w.days.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-x-3 text-[12.5px] tabular-nums text-mirror-light">
            {w.days.slice(0, 2).map((d) => (
              <span key={d.date} className="whitespace-nowrap">
                {new Date(`${d.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })} <b className="font-semibold text-white">{degrees(d.max)}</b> {degrees(d.min)}
              </span>
            ))}
          </span>
        )}
      </SignalCell>
    )
  })() : null

  const level = trends.find((l) => l.lists.some((x) => x.source === 'google' && x.items.length))
  const google = level?.lists.find((x) => x.source === 'google')
  const trend = google ? (
    <SignalCell key="trend" to="/trends" label={`Searched on Google, ${level!.level === 'global' ? 'worldwide' : level!.name}`} note={`Google Trends${google.fetchedAt ? `, ${ago(google.fetchedAt)}` : ''}`}>
      <ol className="space-y-0.5">
        {google.items.slice(0, 3).map((t, i) => (
          <li key={t.title} className="flex gap-2 truncate text-[14px]">
            <span className="w-3 flex-none text-right text-[12px] tabular-nums text-mirror">{i + 1}</span>
            <span className="truncate first-letter:uppercase">{t.title}</span>
          </li>
        ))}
      </ol>
    </SignalCell>
  ) : null

  // How busy the desk is, from the headlines on this page.
  const items = web?.items ?? []
  const outlets = new Map<string, number>()
  for (const h of items) if (h.source.name) outlets.set(h.source.name, (outlets.get(h.source.name) ?? 0) + 1)
  const busiest = [...outlets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const newest = items[0]?.publishedAt ?? null
  const pace = items.length > 1 ? (
    <SignalCell key="pace" to="#desk-feed" label="On this desk now" note={`Headlines via ${web!.credit.name}`}>
      <span className="block"><b className="text-[22px] font-semibold leading-none tabular-nums">{items.length}</b> <span className="text-[13.5px] text-mirror-light">headlines from {outlets.size} outlets</span></span>
      <span className="mt-1 block truncate text-[12.5px] text-mirror-light">
        {newest ? `Newest ${ago(newest)}` : busiest.length ? `Most from ${busiest[0][0]}` : ''}
      </span>
    </SignalCell>
  ) : null

  const order: Record<string, (React.ReactNode | null)[]> = {
    business: [fxLocal, fxMajors, trend, pace, wx],
    africa: [fxLocal ?? fxMajors, fxAfrica, wx, trend ?? pace],
    climate: [wx, trend, pace, fxLocal],
    world: [wx, fxMajors, trend, pace],
    tech: [trend, pace, fxMajors, wx],
    health: [trend, pace, wx, fxLocal ?? fxMajors],
    culture: [trend, pace, wx, fxLocal ?? fxMajors],
  }
  for (const n of order[desk] ?? [trend, pace]) if (n) cells.push({ key: (n as React.ReactElement).key as string, node: n })
  return cells.slice(0, 4).map((c) => c.node)
}
