import React, { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, NotOurs, OutLink, SourceLine } from '@/components/feed/Headlines'
import { markShown } from '@/components/home/shown'
import { Container, Hl, LiveDot } from '@/components/ui'
import { useEdition } from '@/lib/edition'
import { Headline, newsPath } from '@/live/headlines'
import { TrendDetail, WebLevel, WebList, WebTrend, ago, useTrendDetail, useWebTrends, webTrendsKnown } from '@/live/webTrends'

/*
 * The front page opens with what is trending now: the subjects rising fastest in the reader's
 * country (or region, or the world) as their source lists them, each with a headline about it
 * that MirrorActu keeps a page for, picture first. Nothing here is ranked by us: the order and
 * the figures are the source's, named on the block. Where no kept headline is about a trend, the
 * picture's place is taken by a drawing of the list's own figures and the headline the source
 * gave for it (which opens the outlet).
 */

/** How many trends the stage shows: the first large, the rest down the right. */
const SHOWN = 5

const SMALL = new Set(['vs', 'v', 'and', 'or', 'of', 'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'de', 'la', 'le', 'du', 'des', 'et', 'fc'])
const titleCase = (t: string) => (t === t.toLowerCase() ? t.replace(/\S+/g, (w, i: number) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))) : t)
const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const tokens = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !SMALL.has(w))
const within = (a: string[], b: string[]) => a.length > 0 && a.every((w) => b.includes(w))

/** One subject once: "al nassr" and "al-ahli vs al-nassr" are the same match. The source's order is kept. */
function distinct(items: WebTrend[]) {
  const kept: { item: WebTrend; words: string[] }[] = []
  for (const item of items) {
    const words = tokens(item.title)
    if (kept.some((k) => within(words, k.words) || within(k.words, words))) continue
    kept.push({ item, words })
  }
  return kept.map((k) => k.item)
}

/** The source's own measure, in words: "50K+ searches", "723,906 views yesterday". */
const measure = (list: WebList, item: WebTrend) => (list.source === 'google' ? (item.weight ? `${compact(item.weight)}+ searches` : '') : item.note)
const whereOf = (l: WebLevel) => (l.level === 'global' ? 'around the world' : l.level === 'region' ? `across ${l.name}` : `in ${l.name}`)
const BASIS: Record<WebList['source'], string> = { google: 'Rising fastest on Google today', wikimedia: 'Most read on Wikipedia', gdelt: 'Carried by the most outlets' }

type Kept = TrendDetail['onSite'][number]
/** The kept headline to show for a trend: the newest with a picture, else the newest. */
const pick = (d: TrendDetail | null | undefined): Kept | null => d?.onSite.find((h) => !!h.image) ?? d?.onSite[0] ?? null
const asHeadline = (k: Kept): Headline => ({ id: k.id, title: k.title, url: k.url ?? '', source: k.source, publishedAt: k.publishedAt, lang: k.lang, description: k.description, image: k.image ?? null, country: k.country ?? null })

export type TrendingNow = { level: WebLevel; list: WebList }

/**
 * What leads the stage: the list for the reader's country, else the widest one. 'wait' while the
 * API has not answered yet (briefly: an API that does not answer is not waited for); null when no
 * source has a list, and the page leads with the newest headlines instead.
 */
export function useTrendingNow(): TrendingNow | 'wait' | null {
  const levels = useWebTrends()
  const [country] = useEdition()
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setWaited(true), 2500)
    return () => window.clearTimeout(t)
  }, [])
  const has = (l: WebLevel) => l.lists.some((x) => x.items.length)
  // The same rung of the ladder as the lists under the stage.
  const level = levels.find((l) => l.level === 'country' && has(l)) ?? [...levels].reverse().find(has)
  const list = level?.lists.find((x) => x.source === 'google' && x.items.length) ?? level?.lists.find((x) => x.items.length)
  if (level && list) return { level, list }
  return waited || webTrendsKnown(country.code) ? null : 'wait'
}

/** The stage's ground while it is not yet known what leads: the same height, nothing on it. */
export function StageWait() {
  return <Container className="pb-10 pt-6 lg:pb-14 lg:pt-9"><div aria-hidden="true" className="shimmer-dark min-h-[520px] rounded-[var(--radius-media)] bg-ink-2/60 lg:min-h-[560px]" /></Container>
}

export function TrendingStage({ now: { level, list } }: { now: TrendingNow }) {
  const trends = distinct(list.items).slice(0, SHOWN)
  const [top, ...rest] = trends
  const peak = Math.max(...trends.map((t) => t.weight ?? 0))
  return (
    <Container className="pb-9 pt-6 lg:pb-12 lg:pt-8">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <p className="flex items-center gap-2.5 text-[15px] font-semibold text-white">
          <TrendMark className="size-[22px] text-signal" />
          {`Trending now ${whereOf(level)}`}
        </p>
        <p className="flex items-center gap-2 text-[12.5px] text-mirror">
          <LiveDot />
          <span>
            {`${BASIS[list.source]}. Source: `}
            <a href={list.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-[3px] hover:text-white" translate="no">{list.credit.name}</a>
            {list.fetchedAt ? `, updated ${ago(list.fetchedAt)}` : ''}
          </span>
        </p>
      </div>

      <div className="mt-5 grid gap-y-8 border-t border-rule-dark pt-6 lg:mt-6 lg:grid-cols-[minmax(0,1fr)_1px_minmax(0,380px)] lg:gap-x-10 lg:pt-7 xl:grid-cols-[minmax(0,1fr)_1px_430px] xl:gap-x-12">
        <TopTrend list={list} item={top} trends={trends} peak={peak} />
        <div aria-hidden="true" className="axis-y-wide hidden lg:block" />
        {rest.length > 0 && (
          <section aria-labelledby="stage-also" className="min-w-0">
            <h2 id="stage-also" className="border-b border-rule-dark pb-3 text-[17px] tracking-[-0.01em] text-white">Also trending</h2>
            <ol>{rest.map((item, i) => <TrendRow key={item.url + i} list={list} item={item} rank={i + 2} />)}</ol>
            <p className="pt-4 text-[14px]">
              <Link to="/trends" data-track="stage:trends" className="font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current">Every trend, by place</Link>
            </p>
          </section>
        )}
      </div>

      <div className="mt-8 border-t border-rule-dark pt-4">
        <NotOurs dark />
      </div>
    </Container>
  )
}

/** The first trend: its name as the page's headline, then the picture and the story about it. */
function TopTrend({ list, item, trends, peak }: { list: WebList; item: WebTrend; trends: WebTrend[]; peak: number }) {
  const detail = useTrendDetail(list.source, item.title, true)
  const kept = pick(detail)
  const [noPic, setNoPic] = useState(false)
  // Up to two more kept headlines on the same trend, under the first.
  const also = (detail?.onSite ?? []).filter((x) => x.id !== kept?.id).slice(0, 2)
  const ids = [kept?.id, ...also.map((x) => x.id)].join(',')
  useEffect(() => markShown(ids.split(',')), [ids])
  const h = kept ? asHeadline(kept) : null
  const figure = measure(list, item)
  return (
    <article className="min-w-0">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13.5px] font-semibold text-signal">
        <span>{figure ? `Number 1, ${figure}` : 'Number 1'}</span>
        {list.source === 'google' && !!item.places?.length && <span className="font-normal text-mirror">{item.note}</span>}
      </p>
      <h1 className="mt-2 max-w-[18ch] text-[clamp(38px,5.4vw,84px)] font-extrabold leading-[0.94] tracking-[-0.045em] text-white" translate="no">
        <span className="sr-only">Trending now: </span>
        {titleCase(item.title)}
      </h1>

      {/* Picture beside the story where the column is wide enough; between 1024 and 1280px, where the list takes its share, above it. */}
      <div className="mt-6 grid gap-x-7 gap-y-4 md:max-lg:grid-cols-12 xl:grid-cols-12">
        <div className="md:max-lg:col-span-7 xl:col-span-7">
          {detail === undefined ? (
            <div aria-hidden="true" className="shimmer-dark aspect-[16/10] rounded-[var(--radius-media)] bg-ink-2 md:aspect-[4/3] lg:aspect-[16/9] xl:aspect-[4/3]" />
          ) : h?.image && !noPic ? (
            <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block">
              <HeadlineImage h={h} ratio="aspect-[16/10] md:aspect-[4/3] lg:aspect-[16/9] xl:aspect-[4/3]" dark eager onFail={() => setNoPic(true)} />
            </Link>
          ) : (
            <TrendBars trends={trends} list={list} peak={peak} />
          )}
        </div>
        <div className="min-w-0 max-md:min-h-[150px] md:max-lg:col-span-5 xl:col-span-5">
          {h ? (
            <>
              <p className="text-[12.5px] font-semibold text-mirror">A headline on this</p>
              <h2 className="mt-1.5 text-[22px] font-bold leading-[1.14] tracking-[-0.02em] text-white sm:text-[24px]" lang={h.lang ?? undefined}>
                <Link to={newsPath(h.id)} className="group" data-track="stage:open">
                  <Hl>{h.title}</Hl>
                  <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'})`}</span>
                </Link>
              </h2>
              <div className="mt-2"><SourceLine h={h} dark icon /></div>
              {h.description && <p className="mt-3 line-clamp-4 font-serif text-[17px] leading-[1.45] text-mirror-light" lang={h.lang ?? undefined}>{h.description}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]">
                <Link to={newsPath(h.id)} className="font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current">Read the summary</Link>
                {h.url && <OutLink h={h} dark label />}
              </div>
            </>
          ) : item.headline ? (
            <Why item={item} large />
          ) : null}
          {also.length > 0 && (
            <ul className="mt-5 border-t border-rule-dark">
              {also.map((x) => (
                <li key={x.id} className="border-b border-rule-dark py-2.5 text-[14.5px] leading-[1.3] text-mirror-light" lang={x.lang ?? undefined}>
                  <Link to={newsPath(x.id)} className="group" data-track="stage:open"><Hl>{x.title}</Hl></Link>
                  <span className="ml-2 whitespace-nowrap text-[12.5px] text-mirror" translate="no">{x.source.name ?? 'Another outlet'}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-[14px]">
            <Link to={`/search?q=${encodeURIComponent(item.title)}`} data-track="stage:search" className="font-semibold text-mirror-light underline decoration-rule-dark decoration-2 underline-offset-[5px] hover:text-white hover:decoration-signal">Find more on this here</Link>
          </p>
        </div>
      </div>
    </article>
  )
}

/** A further trend: its place, its name and figure, and a headline about it with its picture. */
function TrendRow({ list, item, rank }: { list: WebList; item: WebTrend; rank: number }) {
  const detail = useTrendDetail(list.source, item.title, true)
  const kept = pick(detail)
  const [noPic, setNoPic] = useState(false)
  useEffect(() => markShown([kept?.id]), [kept?.id])
  const h = kept ? asHeadline(kept) : null
  const figure = measure(list, item)
  return (
    <li className="grid grid-cols-[30px_minmax(0,1fr)_76px] gap-x-3 border-b border-rule-dark py-4 last:border-b-0 sm:grid-cols-[34px_minmax(0,1fr)_84px]">
      <span aria-hidden="true" className="text-[26px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-signal">{rank}</span>
      <div className="min-w-0">
        <h3 className="text-[18px] font-bold leading-[1.15] tracking-[-0.02em] text-white" translate="no">{titleCase(item.title)}</h3>
        {figure && (list.source !== 'google' || (!!h?.image && !noPic)) && <p className="mt-1 text-[12.5px] font-semibold tabular-nums text-mirror">{figure}</p>}
        {h ? (
          <p className="mt-2 text-[14.5px] leading-[1.32] text-mirror-light" lang={h.lang ?? undefined}>
            <Link to={newsPath(h.id)} className="group" data-track="stage:open">
              <Hl>{h.title}</Hl>
            </Link>
            <span className="mt-1 block truncate text-[12.5px] text-mirror" translate="no">{h.source.name ?? 'Another outlet'}</span>
          </p>
        ) : (
          item.headline && <Why item={item} />
        )}
      </div>
      <div className="self-start">
        {detail === undefined ? (
          <div aria-hidden="true" className="shimmer-dark aspect-square rounded-[var(--radius-media)] bg-ink-2" />
        ) : h?.image && !noPic ? (
          <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group block">
            <HeadlineImage h={h} ratio="aspect-square" small dark onFail={() => setNoPic(true)} />
          </Link>
        ) : (
          <FigureTile rank={rank} figure={list.source === 'google' && item.weight ? `${compact(item.weight)}+` : null} />
        )}
      </div>
    </li>
  )
}

/** The headline the source itself gave for the trend. It opens the outlet: MirrorActu keeps no page for it. */
function Why({ item, large = false }: { item: WebTrend; large?: boolean }) {
  const w = item.headline!
  return (
    <a href={w.url} target="_blank" rel="noopener noreferrer nofollow" data-track="stage:why" className={twMerge('group block', large ? 'border-l-[3px] border-signal pl-4' : 'mt-2')}>
      {large && <span className="block text-[12.5px] font-semibold text-mirror">Why it is trending</span>}
      <span className={twMerge('block text-mirror-light group-hover:underline group-hover:decoration-signal group-hover:underline-offset-4', large ? 'mt-1 font-serif text-[20px] leading-[1.35] text-white' : 'text-[14.5px] leading-[1.32]')} translate="no">{w.title}</span>
      <span className="mt-1 flex items-center gap-1 text-[12.5px] text-mirror" translate="no">
        {w.publisher}
        <ArrowUpRight className="size-3.5 flex-none" aria-label="(opens another site)" />
      </span>
    </a>
  )
}

/* ---------- Drawings (vector, never a picture file) ---------- */

/** The mark beside "Trending now": a line that rises to the signal dot. */
export function TrendMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M2.5 18.5 8.5 12l4 3.5 7-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="19.5" cy="6.5" r="2.6" fill="currentColor" />
      <path d="M2.5 22h19" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeDasharray="1.5 3" opacity=".55" />
    </svg>
  )
}

/** Where a row has no picture: the source's figure for it (or its place in the list), drawn on the brand's scan lines. */
function FigureTile({ rank, figure }: { rank: number; figure: string | null }) {
  return (
    <svg viewBox="0 0 84 84" role="img" aria-label={figure ? `${figure} searches` : `Number ${rank}`} className="block aspect-square w-full rounded-[var(--radius-media)] bg-ink-2">
      {Array.from({ length: 10 }, (_, i) => <path key={i} d={`M0 ${6 + i * 8}h84`} stroke="#aeb8c6" strokeOpacity=".12" strokeWidth="2" />)}
      {figure ? (
        <>
          <text x="42" y="44" textAnchor="middle" fontSize={figure.length > 4 ? 21 : 25} fontWeight="800" letterSpacing="-0.8" fill="#ffffff">{figure}</text>
          <text x="42" y="60" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#aeb8c6">searches</text>
          <path d="M29 22.5l7-6 5 3.5 9-8" fill="none" stroke="#ff5a36" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="50" cy="12" r="3" fill="#ff5a36" />
        </>
      ) : (
        <>
          <path d="M12 62 30 44l12 9 30-33" fill="none" stroke="#ff5a36" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="72" cy="20" r="5" fill="#ff5a36" />
        </>
      )}
    </svg>
  )
}

/**
 * In the picture's place when no kept headline has one: the list's own figures as bars, the
 * first in signal. Drawn from what the source returned; a list without figures shows its order.
 */
function TrendBars({ trends, list, peak }: { trends: WebTrend[]; list: WebList; peak: number }) {
  const rows = trends.slice(0, SHOWN)
  const H = 300
  const step = (H - 56) / rows.length
  const label = list.source === 'google' ? 'Searches today' : list.source === 'wikimedia' ? 'Views yesterday' : 'Reports'
  return (
    <figure className="overflow-hidden rounded-[var(--radius-media)] bg-ink-2">
      <svg viewBox={`0 0 480 ${H}`} role="img" aria-label={`${label}, the first ${rows.length} on the list`} className="block aspect-[16/10] w-full md:aspect-[4/3] lg:aspect-[16/9] xl:aspect-[4/3]" preserveAspectRatio="xMidYMid meet">
        {Array.from({ length: 30 }, (_, i) => <path key={i} d={`M0 ${5 + i * 10}h480`} stroke="#aeb8c6" strokeOpacity=".07" strokeWidth="3" />)}
        <text x="24" y="34" fill="#aeb8c6" fontSize="14" fontWeight="600">{`${label}, ${list.credit.name}`}</text>
        {rows.map((t, i) => {
          const w = peak > 0 ? Math.max(10, ((t.weight ?? 0) / peak) * 300) : 300 - i * 46
          const y = 52 + i * step
          return (
            <g key={t.url + i}>
              <text x="24" y={y + step / 2 + 5} fill={i === 0 ? '#ffffff' : '#c9d1dc'} fontSize="15" fontWeight="700">{i + 1}</text>
              <rect x="46" y={y + step * 0.2} width={w} height={step * 0.6} rx="3" fill={i === 0 ? '#ff5a36' : '#aeb8c6'} fillOpacity={i === 0 ? 1 : 0.42} />
              {t.weight ? <text x={46 + w + 10} y={y + step / 2 + 5} fill={i === 0 ? '#ffffff' : '#c9d1dc'} fontSize="14" fontWeight="600">{`${compact(t.weight)}${list.source === 'google' ? '+' : ''}`}</text> : null}
            </g>
          )
        })}
      </svg>
    </figure>
  )
}
