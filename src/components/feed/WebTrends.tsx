import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Globe2, Newspaper, Search } from 'lucide-react'

import { Container, LiveDot } from '@/components/ui'
import { HeadlineImage, OtherMark } from '@/components/feed/Headlines'
import { markShown } from '@/components/home/shown'
import { distinctTrends } from '@/components/home/TrendingStage'
import { usePhone } from '@/components/home/usePhone'
import { Headline, newsPath } from '@/live/headlines'
import { TrendMore } from '@/components/feed/TrendMore'
import { TrendDetail, WebLevel, WebList, ago, useTrendDetail, useWebTrends } from '@/live/webTrends'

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
 *
 * `onStage` (the front page): the titles of the trends the stage above already shows. The searches
 * then start after them, as picture cards counted on from the stage's last place (no second lead
 * for the same trend; with nothing left, no searches list), and the block is kept short on a
 * phone: a few cards, the top of the reading list, and a link to every trend.
 */
export function WebTrends({ level, onStage }: { level: 'country' | 'region' | 'global'; onStage?: string[] }) {
  const levels = useWebTrends()
  const phone = usePhone()
  const current: WebLevel | undefined = levels.find((l) => l.level === level) ?? levels.at(-1)
  const all = (current?.lists ?? []).filter((l) => l.items.length)
  // After the stage: one entry per subject (as the stage counts them), each keeping its place, without the ones shown there.
  const google = all.find((l) => l.source === 'google')
  const stageKey = onStage?.join('|')
  const after = useMemo(() => {
    if (!onStage || !google) return null
    const taken = new Set(onStage)
    return distinctTrends(google.items).map((item, i) => ({ item, rank: i + 1 })).filter((x) => !taken.has(x.item.title))
  }, [google, stageKey])
  const lists = after && !after.length ? all.filter((l) => l !== google) : all
  if (!current || !lists.length) return null
  const brief = !!onStage
  const where = current.level === 'global' ? 'around the world' : current.level === 'region' ? `across ${current.name}` : `in ${current.name}`
  const searches = lists.find((l) => l.source === 'google')
  const reading = lists.find((l) => l.source === 'wikimedia')
  const others = lists.filter((l) => l !== searches && l !== reading)
  const newest = lists.map((l) => l.fetchedAt).filter(Boolean).sort().at(-1) ?? null
  // Further afield: the wider levels' own top entries, minus what this level already lists.
  const here = new Set(lists.flatMap((l) => l.items.map((i) => i.title.toLowerCase())))
  // Nearest first (the region, then the world); each leaves out what the one before it shows.
  const elsewhere = levels
    .filter((l) => l.level !== current.level && (current.level === 'country' || l.level === 'global'))
    .sort((a, b) => (a.level === 'global' ? 1 : 0) - (b.level === 'global' ? 1 : 0))
    .map((l) => {
      const items = afield(l.lists, here)
      for (const i of items) here.add(i.item.title.toLowerCase())
      return { level: l.level, name: l.name, items }
    })
    .filter((e) => e.items.length >= 2)
  // The front page with searches alone: the wider levels stand beside the cards (where the reading list would be), not in the header.
  const beside = brief && !!searches && !reading && !others.length && elsewhere.length > 0
  const further = elsewhere.length > 0 && (
    // On the front page a phone leaves the wider levels to the Trends page (linked under the lists).
    <div className={`min-w-0 gap-x-8 gap-y-4 ${brief ? 'hidden sm:grid' : 'grid'} ${elsewhere.length > 1 ? 'sm:grid-cols-2' : ''} ${beside ? 'content-start' : ''}`}>
      {elsewhere.map((e) => <Elsewhere key={e.level} place={e} />)}
    </div>
  )
  const disclosure = (className: string) => (
    <p className={`flex items-start gap-2.5 text-[13.5px] leading-snug text-muted ${className}`}>
      <OtherMark className="mt-[3px] flex-none" />
      <span><b className="font-semibold text-ink">Not MirrorActu reporting.</b> Lists made by the sources named on each. We have not checked them; outside links open another site.</span>
    </p>
  )

  return (
    <section aria-labelledby="web-trends" className="border-y border-rule bg-paper">
      <Container className="py-7 lg:py-9">
        {/* The title on the left; beside it, what is trending further afield (the other levels' lists), so the row is never an empty band. */}
        <header className={`grid gap-x-10 gap-y-5 ${elsewhere.length && !beside ? 'lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end' : 'lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end'}`}>
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[13.5px] font-semibold text-muted">
              <LiveDot />
              {newest ? `Updated ${ago(newest)}` : 'Live'}
            </p>
            <h2 id="web-trends" className={`mt-1.5 max-w-[22ch] font-extrabold leading-[0.98] tracking-[-0.04em] text-ink ${brief ? 'text-[clamp(24px,3.3vw,46px)]' : 'text-[clamp(28px,3.3vw,46px)]'}`}>
              {`What the web is talking about ${where}`}
            </h2>
            {elsewhere.length > 0 && !beside && disclosure('mt-3 max-w-[52ch]')}
          </div>
          {elsewhere.length > 0 && !beside ? further : disclosure('max-w-[44ch]')}
        </header>

        <div className={`mt-5 grid gap-x-10 gap-y-8 lg:mt-6 ${searches && (reading || others.length || beside) ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]' : ''}`}>
          {searches && <Searches list={searches} wide={!reading && !others.length && !beside} after={after ?? undefined} max={after ? (phone ? 4 : !reading && !others.length && !beside ? 12 : 8) : undefined} />}
          {beside && further}
          {(reading || others.length > 0) && (
            <div className="min-w-0 space-y-8 lg:self-stretch">
              {reading && <Reading list={reading} max={brief && phone ? 5 : 10} />}
              {others.map((l) => <Plain key={l.source} list={l} max={brief && phone ? 3 : 6} />)}
            </div>
          )}
        </div>
        {brief && (
          <p className="mt-5 text-[14.5px] sm:hidden">
            <Link to="/trends" data-track="webtrend:all" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[5px]">Every trend, by place</Link>
          </p>
        )}
      </Container>
    </section>
  )
}

type Afield = { source: WebList['source']; label: string; item: WebList['items'][number] }
/** A level's top entries in turn from each of its lists (searches, then what is being read), each once, leaving out `seen`. */
function afield(lists: WebList[], seen: Set<string>, max = 4): Afield[] {
  const out: Afield[] = []
  const taken = new Set<string>()
  // A wiki's housekeeping pages ("Category:…", in any language) are not something people are reading about.
  const housekeeping = (t: string) => /^[\p{L}_]+:\S/u.test(t)
  const queues = lists.map((l) => ({ l, items: l.items.filter((i) => !seen.has(i.title.toLowerCase()) && !(l.source === 'wikimedia' && housekeeping(i.title))) }))
  for (let i = 0; out.length < max && queues.some((q) => q.items[i]); i++)
    for (const q of queues) {
      const item = q.items[i]
      if (!item || out.length >= max || taken.has(item.title.toLowerCase())) continue
      taken.add(item.title.toLowerCase())
      out.push({ source: q.l.source, label: q.l.label, item })
    }
  return out
}

/** Beside the title: what is trending across the region or around the world, each entry with its source's mark. */
function Elsewhere({ place }: { place: { level: WebLevel['level']; name: string; items: Afield[] } }) {
  return (
    <section aria-label={place.level === 'global' ? 'Trending around the world' : `Trending across ${place.name}`} className="min-w-0 border-t-2 border-ink pt-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-bold tracking-[-0.01em] text-ink">{place.level === 'global' ? 'Around the world' : `Across ${place.name}`}</h3>
        <Link to="/trends" data-track="webtrend:afield:all" className="flex-none text-[12.5px] font-semibold text-muted underline decoration-signal decoration-2 underline-offset-[3px] hover:text-ink">Every trend</Link>
      </div>
      <ol className="mt-1">
        {place.items.map(({ source, label, item }) => {
          const Icon = ICON[source]
          return (
            <li key={source + item.title} className="border-b border-rule last:border-b-0">
              <Link to={searchHere(item.title)} data-track="webtrend:afield" className="group grid grid-cols-[18px_minmax(0,1fr)] items-baseline gap-x-2 py-[7px]">
                <Icon className="size-[14px] translate-y-[2px] text-muted" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate text-[14.5px] font-semibold leading-snug text-ink decoration-signal decoration-2 underline-offset-4 group-hover:underline" translate="no">{titleCase(item.title)}</span>
                  <span className="block truncate text-[12.5px] leading-snug text-muted"><span className="sr-only">{`${label}. `}</span>{item.note}</span>
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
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

/**
 * A trend's picture: the newest headline MirrorActu keeps a page for about it that has one (the same
 * choice as the stage at the top of the front page, and the same answer, asked for once), else the
 * picture of the article the source itself lists for the trend. The picture is the outlet's own,
 * credited on it; it opens that headline's page here, or a search for the trend when there is none. `undefined`
 * while it is being looked up; null when no kept headline has a picture.
 */
function useTrendPicture(list: WebList, item: WebList['items'][number]): Headline | null | undefined {
  const detail = useTrendDetail(list.source, item.title, true)
  const kept: TrendDetail['onSite'][number] | null = detail?.onSite.find((h) => !!h.image) ?? null
  useEffect(() => markShown([kept?.id]), [kept?.id])
  if (detail === undefined) return undefined
  if (kept) return { id: kept.id, title: kept.title, url: kept.url ?? '', source: kept.source, publishedAt: kept.publishedAt, lang: kept.lang, description: kept.description, image: kept.image ?? null, country: kept.country ?? null }
  // No kept headline has one: the picture of the outlet's own article that the source lists for the trend (no page here, so no id).
  const p = detail?.picture
  return p ? { id: '', title: p.title, url: p.url, source: { name: p.publisher || null, url: null }, publishedAt: null, lang: null, description: null, image: p.image, country: null } : null
}

/** The picture's place on a trend: the picture, its outline while it loads, or (none kept) the trend's own figure set large on the scan-line ground. */
function TrendPicture({ list, item, rank, ratio, className = '', onlyPicture = false }: { list: WebList; item: WebList['items'][number]; rank: number; ratio: string; className?: string; /** Nothing at all when no picture is kept (the lead: its name is large enough on its own). */ onlyPicture?: boolean }) {
  const h = useTrendPicture(list, item)
  const [failed, setFailed] = useState(false)
  const badge = <span aria-hidden="true" className="absolute left-2 top-2 z-[1] flex h-7 min-w-7 items-center justify-center rounded-full bg-signal px-2 font-display text-[14px] font-extrabold tabular-nums text-white">{rank}</span>
  if (h === undefined) return onlyPicture ? null : <div aria-hidden="true" className={`shimmer rounded-[var(--radius-media)] bg-paper-2 ${ratio} ${className}`} />
  if (h && !failed)
    return (
      <Link to={h.id ? newsPath(h.id) : searchHere(item.title)} data-track="webtrend:picture" aria-label={`${titleCase(item.title)}: ${h.title} (from ${h.source.name ?? 'another outlet'})`} className={`group relative block ${className}`}>
        {badge}
        <HeadlineImage h={h} ratio={ratio} onFail={() => setFailed(true)} />
      </Link>
    )
  if (onlyPicture) return null
  return (
    <Link to={searchHere(item.title)} tabIndex={-1} aria-hidden="true" className={`plate relative flex flex-col justify-end rounded-[var(--radius-media)] p-3 ${ratio} ${className}`}>
      {badge}
      {item.weight ? <span className="font-display text-[clamp(26px,3vw,38px)] font-extrabold leading-none tracking-[-0.04em] tabular-nums text-ink">{`${compact(item.weight)}+`}</span> : null}
      <span className="mt-1 text-[12.5px] font-semibold text-muted">{item.weight ? 'searches today' : list.label}</span>
    </Link>
  )
}

/** Google searches: the top one as a lead with its picture and its reason, the rest as picture cards. */
function Searches({ list, wide = false, after, max = 8 }: { list: WebList; wide?: boolean; /** The front page: the trends left after the stage's, each with its place. Cards only, no lead. */ after?: { item: WebList['items'][number]; rank: number }[]; max?: number }) {
  if (after) {
    return (
      <div className="min-w-0">
        <ListHead list={list} />
        <Cards list={list} items={after.slice(0, max).map((x) => x.item)} ranks={after.slice(0, max).map((x) => x.rank)} from={after[0]?.rank ?? 1} wide={wide} />
        <Credit list={list} />
      </div>
    )
  }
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
      {below.length > 0 && <Cards list={list} items={below} from={beside.length + 2} wide={wide} />}
      <Credit list={list} />
    </div>
  )
}

function Lead({ item, list }: { item: WebList['items'][number]; list: WebList }) {
  return (
    <article className="relative mt-4 overflow-hidden rounded-[6px] bg-white p-5 ring-1 ring-rule sm:p-6">
      <span aria-hidden="true" className="pointer-events-none absolute right-5 top-1 select-none font-display text-[130px] font-extrabold leading-[0.8] tracking-[-0.06em] text-signal/12 sm:right-7 sm:text-[170px]">1</span>
      <TrendPicture list={list} item={item} rank={1} ratio="aspect-[16/9]" className="mb-4" onlyPicture />
      <p className="relative text-[13.5px] font-semibold text-signal-deep">{`Rising fastest${item.weight ? `, ${compact(item.weight)}+ searches` : ''}`}</p>
      <h4 className="relative mt-1.5 text-[clamp(28px,3.4vw,42px)] font-extrabold leading-[1] tracking-[-0.035em] text-ink" translate="no">{titleCase(item.title)}</h4>
      {item.places?.length ? <div className="relative mt-3"><Places places={item.places} max={4} /></div> : null}
      {item.headline && (
        <a href={item.headline.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:google:why" className="group relative mt-4 block border-l-[3px] border-signal pl-4">
          <span className="block text-[12.5px] font-semibold text-muted">Why it’s trending</span>
          <span className="mt-1 block font-serif text-[18px] leading-[1.32] text-ink group-hover:underline group-hover:decoration-signal group-hover:underline-offset-4" translate="no">{item.headline.title}</span>
          {item.headline.publisher && <span className="mt-1 flex items-center gap-1 text-[13px] text-muted" translate="no">{item.headline.publisher}<ArrowUpRight className="size-3.5" aria-label="(opens another site)" /></span>}
        </a>
      )}
      <div className="relative mt-4 flex flex-wrap gap-2">
        <Link to={searchHere(item.title)} data-track="webtrend:google:search" className="rounded-full bg-ink px-4 py-2.5 text-[14px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">Find it on MirrorActu</Link>
        <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:google" className="inline-flex items-center gap-1 rounded-full px-4 py-2.5 text-[14px] font-semibold text-ink ring-1 ring-rule-strong transition-colors duration-150 hover:ring-ink">
          See it on Google Trends <ArrowUpRight className="size-4" aria-label="(opens another site)" />
        </a>
      </div>
      <TrendMore list={list} item={item} lead className="relative mt-3" />
    </article>
  )
}

function Ranked({ list, items, from, className = '' }: { list: WebList; items: WebList['items']; from: number; className?: string }) {
  return (
    <ol start={from} className={`grid items-start ${className}`}>
      {items.map((item, i) => (
        <li key={item.url + i} className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-3.5 border-b border-rule py-3 sm:grid-cols-[132px_minmax(0,1fr)]">
          <TrendPicture list={list} item={item} rank={from + i} ratio="aspect-[4/3]" className="self-start" />
          <div className="min-w-0">
            {/* The name and the source's figure on one line, so a ranked trend is three short lines, not five. */}
            <div className="flex items-baseline justify-between gap-x-3">
              <Link to={searchHere(item.title)} data-track="webtrend:google:search" className="min-w-0 text-[16.5px] font-bold leading-[1.25] text-ink decoration-signal decoration-2 underline-offset-4 hover:underline sm:text-[17px]" translate="no">{titleCase(item.title)}</Link>
              {item.weight ? (
                <span className="flex-none whitespace-nowrap text-[12.5px] tabular-nums text-muted">
                  <b className="font-semibold text-ink">{`${compact(item.weight)}+`}</b> searches
                </span>
              ) : null}
            </div>
            {item.places?.length ? <p className="mt-0.5 text-[12.5px] text-muted">{item.places.length === 1 ? item.places[0] : `${item.places.length} countries`}</p> : null}
            {item.headline && (
              <a href={item.headline.url} target="_blank" rel="noopener noreferrer nofollow" className="mt-0.5 line-clamp-1 text-[13.5px] leading-snug text-muted hover:text-ink sm:line-clamp-2" translate="no">
                {item.headline.title}
                {item.headline.publisher ? ` (${item.headline.publisher})` : ''}
              </a>
            )}
            <TrendMore list={list} item={item} className="mt-0.5" />
          </div>
        </li>
      ))}
    </ol>
  )
}

/** The further trends as picture cards: the picture with its place on it, the name, the figure, one line of why. */
function Cards({ list, items, from, wide, ranks }: { list: WebList; items: WebList['items']; from: number; wide: boolean; /** Each card's place, where they are not consecutive. */ ranks?: number[] }) {
  return (
    <ol start={from} className={`mt-5 grid grid-cols-2 items-start gap-x-5 gap-y-6 ${wide ? 'md:grid-cols-3 xl:grid-cols-6' : ranks ? 'sm:max-lg:grid-cols-3 xl:grid-cols-4' : 'xl:grid-cols-4'}`}>
      {items.map((item, i) => (
        <li key={item.url + i} value={ranks?.[i]} className="min-w-0">
          <TrendPicture list={list} item={item} rank={ranks?.[i] ?? from + i} ratio="aspect-[4/3]" />
          <Link to={searchHere(item.title)} data-track="webtrend:google:search" className="mt-2 block text-[15.5px] font-bold leading-[1.2] tracking-[-0.01em] text-ink decoration-signal decoration-2 underline-offset-4 hover:underline" translate="no">{titleCase(item.title)}</Link>
          {item.weight ? <p className="mt-0.5 text-[12.5px] tabular-nums text-muted"><b className="font-semibold text-ink">{`${compact(item.weight)}+`}</b> searches</p> : null}
          {item.headline && (
            <a href={item.headline.url} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 line-clamp-2 text-[13px] leading-snug text-muted hover:text-ink" translate="no">
              {item.headline.title}
              {item.headline.publisher ? ` (${item.headline.publisher})` : ''}
            </a>
          )}
          <TrendMore list={list} item={item} className="mt-1" />
        </li>
      ))}
    </ol>
  )
}

/** Wikipedia reading: ordered by views, so each row carries a bar for its share of the top one. */
function Reading({ list, max = 10 }: { list: WebList; max?: number }) {
  const items = list.items.slice(0, max)
  const top = Math.max(1, ...items.map((x) => x.weight ?? 0))
  // Pinned beside the searches while it is short; with a trend opened it can outgrow the window, so it scrolls with the page.
  const [opened, setOpened] = React.useState(0)
  return (
    <div className={`min-w-0 rounded-[6px] bg-ink p-5 text-white sm:p-6 ${opened > 0 ? '' : 'lg:sticky lg:top-[82px] xl:top-[calc(82px+var(--head-x))]'}`}>
      <ListHead list={list} dark />
      <ol className="mt-3">
        {items.map((item, i) => (
          <li key={item.url + i} className="border-b border-rule-dark py-2.5 last:border-b-0">
            <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" data-track="webtrend:wikimedia" className="group grid grid-cols-[24px_minmax(0,1fr)_auto] items-baseline gap-x-2">
              <span aria-hidden="true" className="text-[14px] font-bold tabular-nums text-signal">{i + 1}</span>
              <span className="min-w-0 text-[16px] font-semibold leading-snug decoration-signal decoration-2 underline-offset-4 group-hover:underline" translate="no">
                {item.title}
                <ArrowUpRight className="ml-0.5 inline size-3.5 -translate-y-px text-mirror" aria-label="(opens another site)" />
              </span>
              {item.weight ? <span className="text-[14px] font-bold tabular-nums text-white">{compact(item.weight)}</span> : <span />}
            </a>
            {item.weight ? (
              <span aria-hidden="true" className="ml-[32px] mt-1.5 block h-[4px] rounded-full bg-white/10">
                <span className="block h-full rounded-full bg-signal" style={{ width: `${Math.max(3, Math.round(((item.weight ?? 0) / top) * 100))}%` }} />
              </span>
            ) : (
              <span className="ml-[32px] block text-[12.5px] text-mirror">{item.note}</span>
            )}
            <TrendMore list={list} item={item} dark className="ml-[32px] mt-1" onOpenChange={(o) => setOpened((n) => Math.max(0, n + (o ? 1 : -1)))} />
          </li>
        ))}
      </ol>
      <Credit list={list} dark />
    </div>
  )
}

/** Any other list (the stories most outlets carry): ranked rows. */
function Plain({ list, max = 6 }: { list: WebList; max?: number }) {
  return (
    <div className="min-w-0">
      <ListHead list={list} />
      <ol className="mt-3">
        {list.items.slice(0, max).map((item, i) => (
          <li key={item.url + i} className="grid grid-cols-[26px_minmax(0,1fr)] gap-x-2 border-b border-rule py-2.5">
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
