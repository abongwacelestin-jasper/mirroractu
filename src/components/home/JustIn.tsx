import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { HeadlineImage, NotOurs, OutLink, OutletIcon, isNew, shortAgo } from '@/components/feed/Headlines'
import { useMinute } from '@/components/feed/PostCard'
import { markShown } from '@/components/home/shown'
import { Container, Hl, LiveDot, TextLink } from '@/components/ui'
import { CATEGORIES } from '@/data'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { newsPath, useVisibleHeadlines } from '@/live/headlines'
import type { TimelineHeadline, TimelinePage } from '@/live/timelineApi'
import { ago } from '@/live/webTrends'

/*
 * Just in: the front page's wire, for an edition whose own list is short. The newest headlines
 * across the edition and every desk (one request to the timeline), newest first, without the ones
 * the page already shows above it: the hour on the left, the headline, the outlet and the desk it
 * was listed under, a small picture where there is one. It reads down each column, like a wire.
 *
 * It tops the page up, so the fuller the edition's own list, the fewer rows it shows; with a full
 * list (or nothing left to add) it is not on the page at all.
 */

/** Headlines the top of the page aims to carry between the edition's band and this wire. */
const AIM = 26
/** The most rows shown: on phones, and from tablets up (three columns of six where the page is wide). */
const MOST = { phone: 10, wide: 18 }
/** Fewer than this left to add is not worth a section. */
const LEAST = 4
const ASK = 40

const DESK = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))

export function JustIn({ above }: { /** The headlines already on the page above this block, which it does not repeat. */ above: string[] }) {
  const [country] = useEdition()
  const [page, setPage] = useState<{ country: string; items: TimelineHeadline[]; credit: TimelinePage['credit'] | null } | null>(null)
  useMinute()
  useEffect(() => {
    if (!apiOnline) return
    let alive = true
    let again = 0
    const load = (retry: boolean) =>
      api<TimelinePage>(`/timeline?${new URLSearchParams({ country: country.code, limit: String(ASK) })}`)
        .then((d) => alive && setPage({ country: country.code, items: d.configured ? d.items ?? [] : [], credit: d.credit ?? null }))
        // One slow or dropped answer is asked for once more; after that the block stays off the page.
        .catch(() => alive && retry && (again = window.setTimeout(() => load(false), 8000)))
    load(true)
    return () => {
      alive = false
      window.clearTimeout(again)
    }
  }, [country.code])

  const wide = useWide()
  const visible = useVisibleHeadlines(page?.country === country.code ? page.items : [])
  const key = above.join(',')
  const rows = useMemo(() => {
    const skip = new Set(above)
    const room = Math.min(wide ? MOST.wide : MOST.phone, AIM - above.length)
    return room < LEAST ? [] : visible.filter((h) => !skip.has(h.id)).slice(0, room)
  }, [visible, key, wide])

  // The feed at the foot of the page leaves out what is shown here.
  const ids = rows.map((h) => h.id).join(',')
  useEffect(() => markShown(ids.split(',')), [ids])
  if (rows.length < LEAST) return null
  const newest = rows[0].publishedAt

  return (
    <section aria-labelledby="just-in" className="border-t border-rule">
      <Container className="py-6 lg:py-8">
        <div data-reveal="left" className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id="just-in" className="text-[clamp(24px,2.3vw,32px)] font-bold leading-[1.08] tracking-[-0.03em]">Just in, from every desk</h2>
            {newest && (
              <p className="mt-1.5 flex items-center gap-2 text-[12.5px] text-muted">
                <LiveDot />
                <span>{`Newest ${ago(newest)}, newest first`}</span>
              </p>
            )}
          </div>
          <NotOurs small className="max-w-[52ch]" />
        </div>

        <ol className="mt-4 border-t-2 border-ink sm:columns-2 sm:gap-x-8 xl:columns-3 xl:gap-x-10">
          {rows.map((h) => <Row key={h.id} h={h} />)}
        </ol>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <TextLink to="/for-you" className="text-[14.5px]" data-track="justin:timeline">See the whole timeline</TextLink>
          {page?.credit && (
            <p className="text-[12px] text-muted">
              Headlines via <a href={page.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">{page.credit.name}</a>
            </p>
          )}
        </div>
      </Container>
    </section>
  )
}

function Row({ h }: { h: TimelineHeadline }) {
  const [noPic, setNoPic] = useState(false)
  const fresh = isNew(h.publishedAt)
  const desk = h.desks[0] && DESK.has(h.desks[0]) ? { id: h.desks[0], name: DESK.get(h.desks[0])! } : null
  const pic = !!h.image && !noPic
  return (
    <li className={`grid break-inside-avoid gap-x-3 border-b border-rule py-2.5 ${pic ? 'grid-cols-[34px_minmax(0,1fr)_60px]' : 'grid-cols-[34px_minmax(0,1fr)]'}`}>
      <time dateTime={h.publishedAt ?? undefined} className={`pt-[2px] text-[12.5px] font-semibold tabular-nums ${fresh ? 'text-signal-deep' : 'text-muted'}`}>
        {h.publishedAt ? shortAgo(h.publishedAt) : ''}
      </time>
      <div className="min-w-0">
        <h3 className="text-pretty text-[15.5px] font-semibold leading-[1.28] tracking-[-0.008em] text-ink" lang={h.lang ?? undefined}>
          <Link to={newsPath(h.id)} className="group" data-track="justin:open">
            <Hl>{h.title}</Hl>
            <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'})`}</span>
          </Link>
        </h3>
        <p className="mt-1 flex min-w-0 items-center gap-2 text-[12.5px] leading-snug text-muted">
          <span className="flex min-w-0 items-center gap-1.5">
            <OutletIcon h={h} size={14} />
            <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
          </span>
          {desk && <Link to={`/${desk.id}`} className="flex-none border-l border-rule-strong pl-2 hover:text-ink hover:underline">{desk.name}</Link>}
          <OutLink h={h} />
        </p>
      </div>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="block self-start">
          <HeadlineImage h={h} ratio="aspect-square" small credit={false} onFail={() => setNoPic(true)} />
        </Link>
      )}
    </li>
  )
}

/** From tablets up there is room for the longer list. */
function useWide() {
  const [wide, setWide] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 640px)').matches)
  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia('(min-width: 640px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}
