import React, { useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, NotOurs, OtherMark, OutLink, OutletIcon, isNew } from '@/components/feed/Headlines'
import { SectionHead } from '@/components/news/NewsSections'
import { Hl, TextLink } from '@/components/ui'
import { CATEGORIES } from '@/data'
import { Headline, newsPath, useHeadlines } from '@/live/headlines'
import { ago } from '@/live/webTrends'
import { rankPage, useAffinity } from '@/lib/affinity'

/*
 * "You may also be interested in", on a headline's page (/news/:id): what to read next, chosen
 * for this article and this reader rather than by age alone. In this order, each headline once:
 *
 *   1. the same event, as other outlets report it (the item answer's `coverage`);
 *   2. the same desk (`related`);
 *   3. the same country (`country`);
 *   4. the desk this reader opens, likes and discusses most (src/lib/affinity.ts, kept in their
 *      browser), when that is not this article's own desk: its newest headlines.
 *
 * Within the desk and country groups, outlets the reader has liked move up a little (rankPage:
 * freshness stays first). Every group says in plain words why it is there. A group with nothing
 * is not there, and with no group the section is not there. The page is told which headlines are
 * on show (`onShown`) so the endless feed below leaves them out.
 */

type Desk = { id: string; name: string }
const DESK = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))
/** A desk counts as one the reader reads once it scores this much: about one open or two likes, not yet faded. */
const READS = 2

export function Suggestions({ current, desk, place, coverage, related, country, onShown, className }: {
  current: Headline
  desk: Desk | null
  place: { code: string; name: string } | null
  coverage: Headline[]
  related: Headline[]
  country: Headline[]
  /** The ids of every headline shown here, each time they change. */
  onShown?: (ids: string[]) => void
  className?: string
}) {
  const { scores } = useAffinity()
  const deskKey = JSON.stringify(scores.desk) + JSON.stringify(scores.outlet)

  const groups = useMemo(() => {
    const taken = new Set([current.id])
    // The same report often reaches two lists, and the same wire story two outlets' pages: once each.
    const titles = new Set([current.title.trim().toLowerCase()])
    const take = (items: Headline[], max: number) => {
      const out: Headline[] = []
      for (const h of items) {
        const t = h.title.trim().toLowerCase()
        if (out.length >= max || taken.has(h.id) || titles.has(t)) continue
        taken.add(h.id)
        titles.add(t)
        out.push(h)
      }
      return out
    }
    const forReader = (items: Headline[]) => rankPage(items, scores, () => [], (h) => h.source.name)
    const same = take(coverage, 6)
    const onDesk = take(forReader(related), same.length ? 3 : 6)
    const about = place ? take(forReader(country), 3) : []
    return { same, onDesk, about }
  }, [current.id, coverage, related, country, place?.code, deskKey])

  // The desk the reader reads most, when it is not the one this article is on.
  const liked = Object.entries(scores.desk).filter(([d, v]) => v >= READS && DESK.has(d)).sort((a, b) => b[1] - a[1])
  const readerDesk = liked.find(([d]) => d !== desk?.id)?.[0] ?? null
  const readsThisDesk = !!desk && (scores.desk[desk.id] ?? 0) >= READS

  const own = [...groups.same, ...groups.onDesk, ...groups.about]
  const [mine, setMine] = React.useState<string[]>([])
  const shown = [...own.map((h) => h.id), ...mine].join(',')
  useEffect(() => {
    onShown?.(shown ? shown.split(',') : [])
  }, [shown])

  if (!own.length && !readerDesk) return null
  const reasons = [groups.same.length ? 'the same story at other outlets first' : null, groups.onDesk.length && desk ? `then the ${desk.name} desk` : groups.onDesk.length ? 'then the same list' : null, groups.about.length && place ? `then ${place.name}` : null, mine.length ? 'then what you tend to read' : null].filter(Boolean).join(', ')

  return (
    <section aria-labelledby="suggested" data-reveal className={twMerge(!own.length && !mine.length && 'hidden', className)}>
      <SectionHead id="suggested" title="You may also be interested in" note={`Chosen from this article: ${reasons.replace(/^then /, '')}.`} />
      <NotOurs small className="mt-2" />

      {groups.same.length > 0 && (
        <Group id="suggest-same" title="The same story, from other outlets" why={`${groups.same.length === 1 ? 'Another outlet is' : `${groups.same.length} other outlets are`} reporting what looks like the same event. Compare how each one tells it.`} items={groups.same} track="suggest:same" />
      )}
      {groups.onDesk.length > 0 && (
        <Group
          id="suggest-desk"
          title={desk ? `Also on the ${desk.name} desk` : 'From the same list'}
          why={desk ? (readsThisDesk ? `This article is on ${desk.name}, a desk you often read.` : `Because this article is on the ${desk.name} desk.`) : 'Headlines listed with this one.'}
          action={desk && <TextLink to={`/${desk.id}`} className="text-[13px]">All {desk.name}</TextLink>}
          items={groups.onDesk}
          track="suggest:desk"
        />
      )}
      {groups.about.length > 0 && place && (
        <Group id="suggest-country" title={`Also about ${place.name}`} why={`Because this article is filed under ${place.name}.`} items={groups.about} track="suggest:country" />
      )}
      {readerDesk && <ForReader key={readerDesk} desk={{ id: readerDesk, name: DESK.get(readerDesk)! }} taken={[current.id, ...own.map((h) => h.id)]} titles={[current, ...own].map((h) => h.title)} onShown={setMine} />}
    </section>
  )
}

/** The newest headlines of the desk this reader reads most. Asked for only for a reader who has one. */
function ForReader({ desk, taken, titles, onShown }: { desk: Desk; taken: string[]; titles: string[]; onShown: (ids: string[]) => void }) {
  const list = useHeadlines(desk.id, 10)
  const { scores } = useAffinity()
  const seen = new Set(taken)
  const told = new Set(titles.map((t) => t.trim().toLowerCase()))
  const fresh = (list?.items ?? []).filter((h) => !seen.has(h.id) && !told.has(h.title.trim().toLowerCase()))
  const items = rankPage(fresh, scores, () => [], (h) => h.source.name).slice(0, 3)
  const ids = items.map((h) => h.id).join(',')
  useEffect(() => {
    onShown(ids ? ids.split(',') : [])
  }, [ids])
  if (!items.length) return null
  return (
    <Group
      id="suggest-reader"
      title={`Because you often read ${desk.name}`}
      why={<>From what you open, like and discuss, kept in this browser. <Link to="/for-you" className="underline underline-offset-2">Change it in For you</Link></>}
      action={<TextLink to={`/${desk.id}`} className="text-[13px]">All {desk.name}</TextLink>}
      items={items}
      track="suggest:reader"
    />
  )
}

function Group({ id, title, why, action, items, track }: { id: string; title: string; why: React.ReactNode; action?: React.ReactNode; items: Headline[]; track: string }) {
  return (
    <section aria-labelledby={id} className="mt-5 border-t border-rule pt-3.5 first-of-type:mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <h3 id={id} className="flex items-center gap-2 text-[16.5px] font-bold leading-snug tracking-[-0.015em]">
          <span aria-hidden="true" className="block h-[3px] w-3 flex-none bg-signal" />
          {title}
        </h3>
        {action}
      </div>
      <p className="mt-0.5 max-w-[70ch] text-[13px] leading-snug text-muted">{why}</p>
      <ul className="mt-1 grid gap-x-6 sm:mt-3 sm:grid-cols-3 sm:gap-y-5">
        {items.map((h) => <Card key={h.id} h={h} track={track} />)}
      </ul>
    </section>
  )
}

/**
 * One suggestion. On phones a row: the headline with a small picture beside it. From tablets a
 * picture card, three to a row: the outlet's picture, the outlet and the age, the headline.
 */
function Card({ h, track }: { h: Headline; track: string }) {
  const fresh = isNew(h.publishedAt)
  return (
    <li className="flex min-w-0 flex-row-reverse gap-3.5 border-b border-rule py-3 last:border-b-0 sm:flex-col sm:gap-0 sm:border-b-0 sm:py-0">
      <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" data-track={`${track}:picture`} className={twMerge('group block w-[104px] flex-none self-start sm:mb-2.5 sm:w-full', !h.image && 'max-sm:hidden')}>
        <HeadlineImage h={h} ratio="aspect-square" small className="sm:hidden" />
        <HeadlineImage h={h} ratio="aspect-[16/10]" className="max-sm:hidden" />
      </Link>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 text-[12.5px] leading-none">
          <OtherMark />
          <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
            <OutletIcon h={h} size={14} />
            <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
          </span>
          {h.publishedAt && <time dateTime={h.publishedAt} className={twMerge('flex-none tabular-nums', fresh ? 'font-semibold text-signal-deep' : 'text-muted')}>{ago(h.publishedAt)}</time>}
          <span className="-my-2 ml-auto flex-none"><OutLink h={h} /></span>
        </p>
        <h4 className="mt-1.5 text-pretty text-[16px] font-bold leading-[1.24] tracking-[-0.015em] text-ink">
          <Link to={newsPath(h.id)} className="group" data-track={`${track}:open`} lang={h.lang ?? undefined}>
            <Hl>{h.title}</Hl>
            <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'})`}</span>
          </Link>
        </h4>
        {h.description && !h.image && <p className="mt-1 line-clamp-3 font-serif text-[14.5px] leading-[1.45] text-muted sm:hidden" lang={h.lang ?? undefined}>{h.description}</p>}
      </div>
    </li>
  )
}
