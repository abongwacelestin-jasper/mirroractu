import React from 'react'
import { ThumbsUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { useRates } from '@/components/live/LiveHub'
import { Hl } from '@/components/ui'
import { currencyOf } from '@/data/currency'
import { getCountry } from '@/data/geo'
import { Background, newsPath, useMostLiked } from '@/live/headlines'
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

/* ---------- The country's live figures, for Insights ---------- */

export const WEATHERY = /\b(flood|floods|flooding|storm|storms|rain|rains|rainfall|heat|heatwave|drought|cyclone|hurricane|typhoon|landslide|weather|climate|temperatures?|wildfire|el ni[nñ]o)\b/i
export const MONEY = /\b(currency|currencies|franc|shilling|naira|rand|cedi|kwacha|dollar|euro|exchange rate|forex|inflation|interest rate|central bank|devalu\w*|bond|eurobond|imf|budget|debt|economy|economic)\b/i

/** The country's currency against the dollar and euro, when rates are live; null otherwise. For a headline about money. */
export function useMoneyLine(code: string | null): React.ReactNode {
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

/** The weather in the country's main city now; null when unknown. For a headline about weather. */
export function useWeatherLine(code: string | null): React.ReactNode {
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

/** One Wikipedia summary, four lines until the reader asks for the rest. */
export function BackgroundItem({ b, heading: Heading = 'h3' }: { b: Background; heading?: 'h3' | 'h4' }) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  const long = b.extract.length > 260
  return (
    <article className="min-w-0">
      <Heading className="text-[16px] font-bold leading-snug tracking-[-0.012em]">
        {b.title}
        {b.description && <span className="ml-2 text-[12.5px] font-normal tracking-normal text-muted first-letter:uppercase">{b.description}</span>}
      </Heading>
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
