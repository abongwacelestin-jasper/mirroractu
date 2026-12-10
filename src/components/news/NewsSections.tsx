import React from 'react'
import { ArrowUpRight, ThumbsUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OutletIcon, shortAgo } from '@/components/feed/Headlines'
import { useRates } from '@/components/live/LiveHub'
import { Hl, LiveDot } from '@/components/ui'
import { currencyOf } from '@/data/currency'
import { getCountry } from '@/data/geo'
import { Background, Headline, newsPath, Signal, useMostLiked } from '@/live/headlines'
import { degrees, useWeather, weatherIcon } from '@/live/weather'
import { ago } from '@/live/webTrends'
import { numberFormat } from '@/lib/intl'

/** A section's heading on a headline's page: the short ink bar, the title, a line under it. */
export function SectionHead({ id, title, note, action }: { id: string; title: string; note?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div>
      <span aria-hidden="true" className="mb-2 block h-[3px] w-8 bg-ink" />
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-[21px] font-bold leading-tight tracking-[-0.025em]">{title}</h2>
        {action}
      </div>
      {note && <p className="mt-1 max-w-[64ch] text-[13px] leading-snug text-muted">{note}</p>}
    </div>
  )
}

/* ---------- At a glance ---------- */

export type Fact = { term: string; value: React.ReactNode; tone?: 'signal' }

/**
 * The facts about the article as a compact card: what it is before you open it. Sits at the top of
 * the right-hand column on wide screens, and after the outlet's summary on phones.
 */
export function AtAGlance({ id = 'glance', facts, note, footer, className }: { id?: string; facts: Fact[]; note?: React.ReactNode; footer?: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={twMerge('overflow-hidden rounded-[var(--radius-media)] border border-rule bg-white', className)}>
      <div className="flex items-baseline justify-between gap-3 border-b-2 border-ink px-3.5 pb-2 pt-2.5">
        <h2 id={id} className="flex-none whitespace-nowrap text-[16px] font-bold tracking-[-0.015em]">At a glance</h2>
        {note && <span className="min-w-0 truncate text-[12px] text-muted">{note}</span>}
      </div>
      <dl className="px-3.5">
        {facts.map((f) => (
          <div key={f.term} className="grid grid-cols-[6.25rem_minmax(0,1fr)] gap-x-3 border-b border-rule py-[7px] text-[13px] leading-[1.38] last:border-b-0">
            <dt className="text-muted">{f.term}</dt>
            <dd className={twMerge('min-w-0 break-words font-semibold', f.tone === 'signal' && 'text-signal-deep')}>{f.value}</dd>
          </div>
        ))}
      </dl>
      {footer && <div className="border-t border-rule bg-paper px-3.5 py-2 text-[12.5px] text-muted">{footer}</div>}
    </section>
  )
}

/* ---------- Coverage ---------- */

/**
 * The same story across outlets, newest first, on the logo's dashed axis. This page's own headline
 * is one stop on the line, marked; every other stop opens its own page, and its arrow the outlet.
 */
export function CoverageTimeline({ current, others }: { current: Headline; others: Headline[] }) {
  const all = [current, ...others].sort((a, b) => new Date(b.publishedAt ?? 0).getTime() - new Date(a.publishedAt ?? 0).getTime())
  const outlets = new Set(all.map((h) => h.source.name ?? h.url)).size
  return (
    <section aria-labelledby="coverage">
      <SectionHead id="coverage" title="Coverage" note={`${outlets} outlets reporting what looks like the same event, newest first. Compare how each one tells it.`} />
      <ol className="relative mt-4">
        <span aria-hidden="true" className="axis-y absolute bottom-2 left-[57px] top-2 w-[2px] sm:left-[65px]" />
        {all.map((h) => {
          const here = h.id === current.id
          const when = h.publishedAt ? new Date(h.publishedAt) : null
          return (
            <li key={h.id} className="relative grid grid-cols-[48px_20px_minmax(0,1fr)] items-start pb-3 last:pb-0 sm:grid-cols-[56px_20px_minmax(0,1fr)]">
              <time dateTime={h.publishedAt ?? undefined} className="pt-[5px] text-right text-[12px] leading-[1.2] tabular-nums text-muted">
                {when ? (
                  <>
                    <b className={twMerge('block font-semibold', here ? 'text-ink' : 'text-muted')}>{shortAgo(h.publishedAt!)}</b>
                    <span className="block text-[11px]">{when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                  </>
                ) : '—'}
              </time>
              <span aria-hidden="true" className="flex justify-center pt-[8px]">
                <span className={twMerge('block rounded-full', here ? 'size-[11px] bg-signal ring-[3px] ring-signal-wash' : 'mt-px size-[9px] border-2 border-ink bg-white')} />
              </span>
              <div className={twMerge('min-w-0 pl-2.5', here && 'rounded-[var(--radius-media)] bg-paper px-2.5 py-1.5')}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    {here ? (
                      <p className="text-[16.5px] font-semibold leading-[1.28] tracking-[-0.01em]" lang={h.lang ?? undefined}>{h.title}</p>
                    ) : (
                      <Link to={newsPath(h.id)} data-track="news:coverage" className="group block text-[16.5px] font-semibold leading-[1.28] tracking-[-0.01em]" lang={h.lang ?? undefined}>
                        <Hl>{h.title}</Hl>
                      </Link>
                    )}
                    <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                      <OutletIcon h={h} size={13} />
                      <span className="truncate font-semibold text-ink/80" translate="no">{h.source.name ?? 'Another outlet'}</span>
                      {here && <span className="flex-none font-semibold text-signal-deep">This page</span>}
                    </p>
                  </div>
                  {!here && (
                    <a href={h.url} target="_blank" rel="noopener noreferrer nofollow" data-track="headline:out" aria-label={`Open at ${h.source.name ?? 'the outlet'} (another site)`} className="-m-1 mt-0 flex-none rounded-full p-1 text-muted hover:text-ink">
                      <ArrowUpRight className="size-4" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/* ---------- Why this is in the news ---------- */

const WEATHERY = /\b(flood|floods|flooding|storm|storms|rain|rains|rainfall|heat|heatwave|drought|cyclone|hurricane|typhoon|landslide|weather|climate|temperatures?|wildfire|el ni[nñ]o)\b/i
const MONEY = /\b(currency|currencies|franc|shilling|naira|rand|cedi|kwacha|dollar|euro|exchange rate|forex|inflation|interest rate|central bank|devalu\w*|bond|eurobond|imf|budget|debt|economy|economic)\b/i

/**
 * What else says this is in the news: matching searches and Wikipedia reading, and the country's
 * live figures when the headline is about money or weather. Nothing relevant: nothing shown.
 */
export function WhyNow({ signals, title, country, desk }: { signals: Signal[]; title: string; country: string | null; desk: string | null }) {
  const place = country ? getCountry(country) : null
  const showMoney = !!place && place.code !== 'INT' && (desk === 'business' || MONEY.test(title))
  const showWeather = !!place && place.code !== 'INT' && (desk === 'climate' || WEATHERY.test(title))
  const money = useMoneyLine(showMoney ? place!.code : null)
  const weather = useWeatherLine(showWeather ? place!.code : null)
  if (!signals.length && !money && !weather) return null
  return (
    <section aria-labelledby="why-now">
      <SectionHead id="why-now" title="Why this is in the news" note="Live signals that match this headline. They show interest, not whether it is true." />
      <ul className="mt-3.5 grid gap-px overflow-hidden rounded-[var(--radius-media)] border border-rule bg-rule sm:grid-cols-2 sm:[&>li:last-child:nth-child(odd)]:col-span-2">
        {signals.map((s) => (
          <li key={s.source + s.title} className="bg-white px-3.5 py-3">
            <p className="flex items-center gap-2 text-[12px] font-semibold text-signal-deep"><LiveDot live={false} className="[&>span]:bg-signal" /> {s.label}{s.place !== 'worldwide' ? `, ${getCountry(s.place).name}` : ', worldwide'}</p>
            <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${s.source}`} className="group mt-1 flex items-start gap-1.5 text-[15.5px] font-semibold leading-snug first-letter:uppercase">
              <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline" translate="no">{s.title}</span>
              <ArrowUpRight className="mt-0.5 size-4 flex-none text-muted" aria-hidden="true" />
            </a>
            <p className="mt-0.5 text-[12px] text-muted">{s.note} · Source: <a href={s.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2" translate="no">{s.credit.name}</a></p>
          </li>
        ))}
        {money && <li className="bg-white px-3.5 py-3">{money}</li>}
        {weather && <li className="bg-white px-3.5 py-3">{weather}</li>}
      </ul>
    </section>
  )
}

function useMoneyLine(code: string | null): React.ReactNode {
  const { rates, asOf, source } = useRates()
  if (!code || source !== 'live') return null
  const cur = currencyOf(code)
  if (cur === 'USD' || !rates[cur]) return null
  const per = (from: string) => (rates[cur] ?? 0) / (rates[from] || 1)
  const fmt = (v: number) => numberFormat('en', { maximumFractionDigits: v < 10 ? 4 : v < 100 ? 2 : 0 }).format(v)
  return (
    <>
      <p className="text-[12px] font-semibold text-muted">{getCountry(code).name}’s currency, live</p>
      <p className="mt-1 flex flex-wrap gap-x-5 text-[15.5px]">
        <span><span className="text-[13px] text-muted">USD/{cur}</span> <b className="font-semibold tabular-nums">{fmt(per('USD'))}</b></span>
        {rates.EUR && <span><span className="text-[13px] text-muted">EUR/{cur}</span> <b className="font-semibold tabular-nums">{fmt(per('EUR'))}</b></span>}
      </p>
      <p className="mt-0.5 text-[12px] text-muted">Daily rates{asOf ? `, ${new Date(asOf).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}. <Link to="/live" className="underline underline-offset-2">Live data</Link></p>
    </>
  )
}

function useWeatherLine(code: string | null): React.ReactNode {
  const w = useWeather(code ?? 'INT')
  const data = code && w.status === 'ready' ? w.weather : null
  if (!data?.now || !data.location) return null
  const { Icon, label } = weatherIcon(data.now.symbol)
  return (
    <>
      <p className="text-[12px] font-semibold text-muted">Weather in {data.location.city} now</p>
      <p className="mt-1 flex items-center gap-2.5 text-[15.5px]">
        <Icon className="size-5 text-muted" aria-hidden="true" strokeWidth={1.8} />
        <b className="font-semibold tabular-nums">{degrees(data.now.temp)}</b>
        <span className="text-[14px] text-muted">{label}{data.days[0] ? `, tomorrow ${degrees(data.days[0].max)}` : ''}</span>
      </p>
      <p className="mt-0.5 text-[12px] text-muted">{data.sample ? 'Sample data' : `MET Norway, ${ago(data.fetchedAt)}`}</p>
    </>
  )
}

/* ---------- Background ---------- */

/** Wikipedia's own summaries of the people, places and organisations in the headline, credited and linked. */
export function BackgroundSection({ items }: { items: Background[] }) {
  if (!items.length) return null
  return (
    <section aria-labelledby="background">
      <SectionHead id="background" title="Background" note="Context from Wikipedia, not about this story in particular. Check the date of anything that changes." />
      <div className={twMerge('mt-3.5 grid gap-x-8 gap-y-4 border-t border-rule pt-3.5', items.length > 1 && 'md:grid-cols-2')}>
        {items.map((b) => <BackgroundItem key={b.title} b={b} />)}
      </div>
    </section>
  )
}

/** One Wikipedia summary, four lines until the reader asks for the rest. */
function BackgroundItem({ b }: { b: Background }) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  const long = b.extract.length > 260
  return (
    <article className="min-w-0">
      <h3 className="text-[16px] font-bold leading-snug tracking-[-0.012em]">
        {b.title}
        {b.description && <span className="ml-2 text-[12.5px] font-normal tracking-normal text-muted first-letter:uppercase">{b.description}</span>}
      </h3>
      <p id={id} className={twMerge('mt-1 max-w-[68ch] font-serif text-[16px] leading-[1.55] text-ink', long && !open && 'line-clamp-4')}>{b.extract}</p>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
        {long && (
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">
            {open ? 'Show less' : 'Read more'}
          </button>
        )}
        <span>
          From <a href={b.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-rule-strong underline-offset-[3px] hover:decoration-signal">Wikipedia</a>, <a href={b.licence.url} target="_blank" rel="noopener noreferrer license" className="underline underline-offset-2">{b.licence.name}</a>
        </span>
      </p>
    </article>
  )
}

/* ---------- Most liked ---------- */

/** "Most liked on MirrorActu": the headlines readers liked most this week. Hidden until there are some. */
export function MostLiked({ exclude, max = 5, className }: { exclude?: string; max?: number; className?: string }) {
  const items = useMostLiked(6).filter((h) => h.id !== exclude).slice(0, max)
  if (!items.length) return null
  return (
    <section aria-labelledby="most-liked" data-reveal className={twMerge('mb-10', className)}>
      <span aria-hidden="true" className="mb-2.5 block h-[3px] w-8 bg-ink" />
      <h2 id="most-liked" className="text-[17px] tracking-[-0.01em]">Most liked on MirrorActu</h2>
      <p className="mt-0.5 text-[12.5px] text-muted">Headlines from other outlets that readers liked this week.</p>
      <ol className="mt-2">
        {items.map((h, i) => (
          <li key={h.id} className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-2 border-b border-rule py-2.5 last:border-b-0">
            <span aria-hidden="true" className="text-[13px] font-bold leading-6 tabular-nums text-signal-deep">{i + 1}</span>
            <div className="min-w-0">
              <Link to={newsPath(h.id)} className="group block text-[15.5px] font-semibold leading-snug" lang={h.lang ?? undefined}><Hl>{h.title}</Hl></Link>
              <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-muted">
                <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
                <span aria-hidden="true">·</span>
                <span className="flex flex-none items-center gap-1 tabular-nums"><ThumbsUp className="size-3" aria-hidden="true" /> {h.likes}<span className="sr-only"> likes</span></span>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
