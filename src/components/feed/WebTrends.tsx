import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Globe2, Newspaper, Search } from 'lucide-react'

import { Container, LiveDot } from '@/components/ui'
import { OtherMark } from '@/components/feed/Headlines'
import { TrendMore } from '@/components/feed/TrendMore'
import { WebLevel, WebList, ago, useWebTrends } from '@/live/webTrends'

const ICON = { google: Search, gdelt: Newspaper, wikimedia: Globe2 } as const

/**
 * "Trending on the web": what people are searching for, what the most outlets are reporting and
 * what is being read on Wikipedia, for the level the reader has picked on the Trends page (or the
 * desk's own level). These lists come from outside sources and are not MirrorActu reporting, and
 * the section says so: every list names its source, every outside link leaves the site, and
 * nothing here is verified.
 *
 * The top search leads, with the headline that explains it and where it is trending. Searches keep
 * Google's own order (rising fastest), so their volumes are shown as figures, not bars; Wikipedia
 * is ordered by views, so its bars are true to its order. Each entry can also be searched for on
 * MirrorActu, which is how a reader goes from "what is this?" to our reporting and the outlets'.
 * And each opens "More on this trend" (TrendMore): everything its source returned about it.
 */
export function WebTrends({ level }: { level: 'country' | 'region' | 'global' }) {
  const levels = useWebTrends()
  const current: WebLevel | undefined = levels.find((l) => l.level === level) ?? levels.at(-1)
  const lists = (current?.lists ?? []).filter((l) => l.items.length)
  if (!current || !lists.length) return null
  const where = current.level === 'global' ? 'around the world' : current.level === 'region' ? `across ${current.name}` : `in ${current.name}`
  const searches = lists.find((l) => l.source === 'google')
  const reading = lists.find((l) => l.source === 'wikimedia')
  const others = lists.filter((l) => l !== searches && l !== reading)
  const newest = lists.map((l) => l.fetchedAt).filter(Boolean).sort().at(-1) ?? null

  return (
    <section aria-labelledby="web-trends" className="border-y border-rule bg-paper">
      <Container className="py-9 lg:py-12">
        <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[13.5px] font-semibold text-muted">
              <LiveDot />
              {newest ? `Updated ${ago(newest)}` : 'Live'}
            </p>
            <h2 id="web-trends" className="mt-2 max-w-[22ch] text-[clamp(30px,3.6vw,52px)] font-extrabold leading-[0.98] tracking-[-0.04em] text-ink">
              {`What the web is talking about ${where}`}
            </h2>
          </div>
          <p className="flex max-w-[44ch] items-start gap-2.5 text-[13.5px] leading-snug text-muted">
            <OtherMark className="mt-[3px] flex-none" />
            <span><b className="font-semibold text-ink">Not MirrorActu reporting.</b> Lists made by the sources named on each. We have not checked them; outside links open another site.</span>
          </p>
        </header>

        <div className={`mt-8 grid gap-x-10 gap-y-10 ${searches && (reading || others.length) ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]' : ''}`}>
          {searches && <Searches list={searches} wide={!reading && !others.length} />}
          {(reading || others.length > 0) && (
            <div className="min-w-0 space-y-10 lg:self-stretch">
              {reading && <Reading list={reading} />}
              {others.map((l) => <Plain key={l.source} list={l} />)}
            </div>
          )}
        </div>
      </Container>
    </section>
  )
}

/* Google lists come in lower case; give them the case a headline would have. */
const SMALL = new Set(['vs', 'v', 'and', 'or', 'of', 'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'de', 'la', 'le', 'du', 'des', 'et'])
const titleCase = (t: string) =>
  t === t.toLowerCase() ? t.replace(/\S+/g, (w, i: number) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))) : t
const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const searchHere = (t: string) => `/search?q=${encodeURIComponent(t)}`

function Places({ places, max = 3, dark = false }: { places?: string[]; max?: number; dark?: boolean }) {
  if (!places?.length) return null
  const more = places.length - max
  return (
    <span className="flex flex-wrap gap-1.5">
      {places.slice(0, max).map((p) => (
        <span key={p} className={`rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold ${dark ? 'bg-white/10 text-mirror-light' : 'bg-paper-2 text-ink'}`}>{p}</span>
      ))}
      {more > 0 && <span className={`rounded-full px-2 py-0.5 text-[12.5px] font-semibold ${dark ? 'text-mirror' : 'text-muted'}`}>{`+${more} more`}</span>}
    </span>
  )
}

function Credit({ list, dark = false }: { list: WebList; dark?: boolean }) {
  return (
    <p className={`mt-3 text-[12.5px] ${dark ? 'text-mirror' : 'text-muted'}`}>
      Source: <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className={`font-semibold underline decoration-signal decoration-2 underline-offset-[3px] ${dark ? 'text-white' : 'text-ink'}`}>{list.credit.name}</a>
      {list.fetchedAt ? ` (updated ${ago(list.fetchedAt)})` : ''}
    </p>
  )
}

function ListHead({ list, dark = false }: { list: WebList; dark?: boolean }) {
  const Icon = ICON[list.source]
  return (
    <div className="flex items-center gap-3">
      <span className={`flex size-9 flex-none items-center justify-center rounded-full ${dark ? 'bg-white text-ink' : 'bg-ink text-white'}`}><Icon className="size-[17px]" aria-hidden="true" /></span>
      <div className="min-w-0 leading-tight">
        <h3 className={`text-[19px] font-bold tracking-[-0.015em] ${dark ? 'text-white' : 'text-ink'}`}>{list.label}</h3>
        <p className={`text-[13px] ${dark ? 'text-mirror' : 'text-muted'}`}>{list.about}</p>
      </div>
    </div>
  )
}

/** Google searches: the top one as a lead with its reason, the rest as a ranked grid. */
function Searches({ list, wide = false }: { list: WebList; wide?: boolean }) {
  const [lead, ...rest] = list.items
  // Alone on the row (no Wikipedia list): three runners-up beside the lead, the rest in two columns below.
  const beside = wide ? rest.slice(0, 3) : []
  const below = wide ? rest.slice(3, 9) : rest.slice(0, 8)
  return (
    <div className="min-w-0">
      <ListHead list={list} />
      <div className={wide ? 'lg:grid lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:items-start lg:gap-x-10' : ''}>
        <Lead item={lead} list={list} />
        {beside.length > 0 && <Ranked list={list} items={beside} from={2} className="mt-2 lg:mt-3" />}
      </div>
      {below.length > 0 && <Ranked list={list} items={below} from={beside.length + 2} className={`mt-2 sm:grid-cols-2 sm:gap-x-8 ${beside.length ? 'lg:mt-0' : ''}`} />}
      <Credit list={list} />
    </div>
  )
}

function Lead({ item, list }: { item: WebList['items'][number]; list: WebList }) {
  return (
    <article className="relative mt-5 overflow-hidden rounded-[6px] bg-white p-6 ring-1 ring-rule sm:p-8">
      <span aria-hidden="true" className="pointer-events-none absolute right-5 top-1 select-none font-display text-[150px] font-extrabold leading-[0.8] tracking-[-0.06em] text-signal/12 sm:right-7 sm:text-[190px]">1</span>
      <p className="relative text-[13.5px] font-semibold text-signal-deep">{`Rising fastest${item.weight ? `, ${compact(item.weight)}+ searches` : ''}`}</p>
      <h4 className="relative mt-2 text-[clamp(30px,4vw,48px)] font-extrabold leading-[1] tracking-[-0.035em] text-ink" translate="no">{titleCase(item.title)}</h4>
      {item.places?.length ? <div className="relative mt-4"><Places places={item.places} max={4} /></div> : null}
      {item.headline && (
        <a href={item.headline.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:google:why" className="group relative mt-5 block border-l-[3px] border-signal pl-4">
          <span className="block text-[12.5px] font-semibold text-muted">Why it’s trending</span>
          <span className="mt-1 block font-serif text-[19px] leading-[1.35] text-ink group-hover:underline group-hover:decoration-signal group-hover:underline-offset-4" translate="no">{item.headline.title}</span>
          {item.headline.publisher && <span className="mt-1 flex items-center gap-1 text-[13px] text-muted" translate="no">{item.headline.publisher}<ArrowUpRight className="size-3.5" aria-label="(opens another site)" /></span>}
        </a>
      )}
      <div className="relative mt-6 flex flex-wrap gap-2">
        <Link to={searchHere(item.title)} data-track="webtrend:google:search" className="rounded-full bg-ink px-4 py-2.5 text-[14px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">Find it on MirrorActu</Link>
        <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:google" className="inline-flex items-center gap-1 rounded-full px-4 py-2.5 text-[14px] font-semibold text-ink ring-1 ring-rule-strong transition-colors duration-150 hover:ring-ink">
          See it on Google Trends <ArrowUpRight className="size-4" aria-label="(opens another site)" />
        </a>
      </div>
      <TrendMore list={list} item={item} lead className="relative mt-4" />
    </article>
  )
}

function Ranked({ list, items, from, className = '' }: { list: WebList; items: WebList['items']; from: number; className?: string }) {
  return (
    <ol start={from} className={`grid items-start ${className}`}>
      {items.map((item, i) => (
        <li key={item.url + i} className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-2 border-b border-rule py-3.5">
          <span aria-hidden="true" className="font-display text-[22px] font-extrabold leading-none tabular-nums text-signal-deep">{from + i}</span>
          <div className="min-w-0">
            <Link to={searchHere(item.title)} data-track="webtrend:google:search" className="text-[17px] font-bold leading-snug text-ink decoration-signal decoration-2 underline-offset-4 hover:underline" translate="no">{titleCase(item.title)}</Link>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted">
              {item.weight ? <span className="font-semibold tabular-nums text-ink">{`${compact(item.weight)}+ searches`}</span> : null}
              {item.places?.length ? <span>{item.places.length === 1 ? item.places[0] : `${item.places.length} countries`}</span> : null}
            </p>
            {item.headline && (
              <a href={item.headline.url} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 line-clamp-2 text-[13.5px] leading-snug text-muted hover:text-ink" translate="no">
                {item.headline.title}
                {item.headline.publisher ? ` (${item.headline.publisher})` : ''}
              </a>
            )}
            <TrendMore list={list} item={item} className="mt-1" />
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Wikipedia reading: ordered by views, so each row carries a bar for its share of the top one. */
function Reading({ list }: { list: WebList }) {
  const items = list.items.slice(0, 10)
  const top = Math.max(1, ...items.map((x) => x.weight ?? 0))
  // Pinned beside the searches while it is short; with a trend opened it can outgrow the window, so it scrolls with the page.
  const [opened, setOpened] = React.useState(0)
  return (
    <div className={`min-w-0 rounded-[6px] bg-ink p-6 text-white sm:p-7 ${opened > 0 ? '' : 'lg:sticky lg:top-[82px] xl:top-[calc(82px+var(--head-x))]'}`}>
      <ListHead list={list} dark />
      <ol className="mt-4">
        {items.map((item, i) => (
          <li key={item.url + i} className="border-b border-rule-dark py-3 last:border-b-0">
            <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:wikimedia" className="group grid grid-cols-[24px_minmax(0,1fr)_auto] items-baseline gap-x-2">
              <span aria-hidden="true" className="text-[14px] font-bold tabular-nums text-signal">{i + 1}</span>
              <span className="min-w-0 text-[16px] font-semibold leading-snug decoration-signal decoration-2 underline-offset-4 group-hover:underline" translate="no">
                {item.title}
                <ArrowUpRight className="ml-0.5 inline size-3.5 -translate-y-px text-mirror" aria-label="(opens another site)" />
              </span>
              {item.weight ? <span className="text-[14px] font-bold tabular-nums text-white">{compact(item.weight)}</span> : <span />}
            </a>
            {item.weight ? (
              <span aria-hidden="true" className="ml-[32px] mt-2 block h-[5px] rounded-full bg-white/10">
                <span className="block h-full rounded-full bg-signal" style={{ width: `${Math.max(3, Math.round(((item.weight ?? 0) / top) * 100))}%` }} />
              </span>
            ) : (
              <span className="ml-[32px] block text-[12.5px] text-mirror">{item.note}</span>
            )}
            <TrendMore list={list} item={item} dark className="ml-[32px] mt-1.5" onOpenChange={(o) => setOpened((n) => Math.max(0, n + (o ? 1 : -1)))} />
          </li>
        ))}
      </ol>
      <Credit list={list} dark />
    </div>
  )
}

/** Any other list (the stories most outlets carry): ranked rows. */
function Plain({ list }: { list: WebList }) {
  return (
    <div className="min-w-0">
      <ListHead list={list} />
      <ol className="mt-3">
        {list.items.slice(0, 6).map((item, i) => (
          <li key={item.url + i} className="grid grid-cols-[26px_minmax(0,1fr)] gap-x-2 border-b border-rule py-3">
            <span aria-hidden="true" className="text-[14px] font-bold tabular-nums text-signal-deep">{i + 1}</span>
            <div className="min-w-0">
              <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${list.source}`} className="text-[16px] font-semibold leading-snug text-ink decoration-signal decoration-2 underline-offset-4 hover:underline" translate="no">
                {item.title}
                <ArrowUpRight className="ml-0.5 inline size-3.5 -translate-y-px text-muted" aria-label="(opens another site)" />
              </a>
              <p className="text-[12.5px] text-muted">{item.note}</p>
              <TrendMore list={list} item={item} className="mt-1" />
            </div>
          </li>
        ))}
      </ol>
      <Credit list={list} />
    </div>
  )
}

/**
 * A short list of what is being searched for, for a side column: Google Trends for the reader's
 * country (or region), each linking out. Nothing when there is no list.
 */
export function TrendingList({ max = 6 }: { max?: number }) {
  const levels = useWebTrends()
  const level = levels.find((l) => l.lists.some((x) => x.source === 'google' && x.items.length))
  const list = level?.lists.find((x) => x.source === 'google')
  if (!level || !list) return null
  return (
    <section aria-labelledby="side-trending" data-reveal className="mb-10">
      <span aria-hidden="true" className="mb-2.5 block h-[3px] w-8 bg-ink" />
      <h2 id="side-trending" className="flex items-center gap-2 text-[17px] tracking-[-0.01em]"><LiveDot /> Searched now {level.level === 'global' ? 'worldwide' : level.level === 'region' ? `across ${level.name}` : `in ${level.name}`}</h2>
      <ol className="mt-2">
        {list.items.slice(0, max).map((item, i) => (
          <li key={item.url + i} className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-2 border-b border-rule py-2.5 last:border-b-0">
            <span aria-hidden="true" className="text-[13px] font-bold leading-6 text-signal-deep tabular-nums">{i + 1}</span>
            <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:google" className="group min-w-0 text-[15.5px] font-semibold leading-snug first-letter:uppercase" translate="no">
              <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{item.title}</span>
              <span className="block truncate text-[12.5px] font-normal text-muted">{item.note}</span>
            </a>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[12px] text-muted">
        Source: <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">{list.credit.name}</a>
        {`${list.fetchedAt ? ` (updated ${ago(list.fetchedAt)})` : ''}. Not MirrorActu reporting.`}
      </p>
    </section>
  )
}

/**
 * Trends for a side column, compact: one list at a time (Google searches, Wikipedia reading, the
 * stories most outlets carry), switched by tabs, for the reader's country or else its region.
 * Each list names its source and age; none of it is MirrorActu reporting.
 */
export function TrendsRail({ max = 8, className }: { max?: number; className?: string }) {
  const levels = useWebTrends()
  const level = levels.find((l) => l.lists.some((x) => x.items.length))
  const lists = (level?.lists ?? []).filter((x) => x.items.length)
  const [pick, setPick] = React.useState<WebList['source'] | null>(null)
  if (!level || !lists.length) return null
  const list = lists.find((x) => x.source === pick) ?? lists[0]
  const where = level.level === 'global' ? 'worldwide' : level.level === 'region' ? `across ${level.name}` : `in ${level.name}`
  const TAB = { google: 'Searches', wikimedia: 'Wikipedia', gdelt: 'Most reported' } as const
  return (
    <section aria-labelledby="rail-trends" className={className}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="rail-trends" className="text-[15px] font-bold tracking-[-0.01em]">Trending {where}</h2>
        <OtherMark />
      </div>
      {lists.length > 1 && (
        <div role="tablist" aria-label="Trend source" className="mt-2 grid grid-flow-col gap-0.5 rounded-full bg-paper p-0.5">
          {lists.map((x) => {
            const Icon = ICON[x.source]
            const on = x === list
            return (
              <button key={x.source} type="button" role="tab" aria-selected={on} onClick={() => setPick(x.source)} className={`flex items-center justify-center gap-1.5 rounded-full px-2 py-1 text-[12.5px] font-semibold transition-colors ${on ? 'bg-white text-ink shadow-[0_0_0_1px_var(--color-rule)]' : 'text-muted hover:text-ink'}`}>
                <Icon className="size-3.5" aria-hidden="true" />
                {TAB[x.source]}
              </button>
            )
          })}
        </div>
      )}
      <ol role="tabpanel" className="mt-1.5">
        {list.items.slice(0, max).map((item, i) => (
          <li key={item.url + i} className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-2 border-b border-rule py-[7px] last:border-b-0">
            <span aria-hidden="true" className="text-[12px] font-bold leading-5 text-signal-deep tabular-nums">{i + 1}</span>
            <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${list.source}`} className="group min-w-0 text-[14px] font-semibold leading-snug first-letter:uppercase" translate="no">
              <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{item.title}</span>
              <ArrowUpRight className="ml-0.5 inline size-3 -translate-y-px text-muted" aria-label="(opens another site)" />
              <span className="block truncate text-[12px] font-normal text-muted">{item.headline?.title ?? item.note}</span>
            </a>
          </li>
        ))}
      </ol>
      <p className="mt-1.5 text-[11.5px] text-muted">
        Source: <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal underline-offset-[3px]">{list.credit.name}</a>
        {`${list.fetchedAt ? ` (updated ${ago(list.fetchedAt)})` : ''}. Not MirrorActu reporting.`}
      </p>
    </section>
  )
}
