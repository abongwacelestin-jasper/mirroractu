import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { NotOurs, OutLink, OutletIcon, shortAgo } from '@/components/feed/Headlines'
import { markShown } from '@/components/home/shown'
import { Container, DeskHeading, Hl } from '@/components/ui'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { newsPath, useVisibleHeadlines } from '@/live/headlines'
import type { TimelineHeadline, TimelinePage } from '@/live/timelineApi'

/*
 * From the outlets: who is filing most right now. The newest forty headlines across the edition
 * and every desk (one request to the timeline), grouped by outlet; the outlets with the most
 * among them, each with its newest two. Type only, in ruled columns: the sections either side of
 * it carry the pictures. Left out when fewer than two outlets have two headlines.
 */

const POOL = 40
const OUTLETS = 4

export function FromOutlets() {
  const [country] = useEdition()
  const [pool, setPool] = useState<TimelineHeadline[]>([])
  useEffect(() => {
    if (!apiOnline) return
    let alive = true
    api<TimelinePage>(`/timeline?${new URLSearchParams({ country: country.code, limit: String(POOL) })}`)
      .then((d) => alive && setPool(d.configured ? d.items ?? [] : []))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [country.code])
  const items = useVisibleHeadlines(pool)

  const outlets = useMemo(() => {
    const by = new Map<string, TimelineHeadline[]>()
    for (const h of items) if (h.source.name) by.set(h.source.name, [...(by.get(h.source.name) ?? []), h])
    return [...by.entries()]
      .filter(([, list]) => list.length >= 2)
      .sort((a, b) => b[1].length - a[1].length || (b[1][0].publishedAt ?? '').localeCompare(a[1][0].publishedAt ?? ''))
      .slice(0, OUTLETS)
      .map(([name, list]) => ({ name, count: list.length, top: list.slice(0, 2) }))
  }, [items])

  const ids = outlets.flatMap((o) => o.top.map((h) => h.id)).join(',')
  useEffect(() => markShown(ids.split(',')), [ids])
  if (outlets.length < 2) return null

  return (
    <section aria-labelledby="from-outlets" className="border-t border-rule py-7 lg:py-9">
      <Container>
        <DeskHeading id="from-outlets" title="From the outlets" to="/for-you" linkLabel="See the whole timeline" note={`The outlets with the most among the newest ${items.length} headlines here, and the newest two from each.`} />
        <ul className="grid border-t-2 border-ink sm:grid-cols-2 lg:grid-cols-4">
          {outlets.map((o, i) => (
            <li key={o.name} className={`min-w-0 border-rule py-5 max-sm:border-b sm:px-6 sm:[&:nth-child(2n+1)]:pl-0 sm:[&:nth-child(2n)]:border-l lg:border-b-0 lg:px-7 lg:[&:not(:first-child)]:border-l lg:[&:nth-child(2n+1):not(:first-child)]:pl-7 ${i < 2 && outlets.length > 2 ? 'sm:max-lg:border-b' : ''}`}>
              <div className="flex items-center gap-3">
                <OutletIcon h={o.top[0]} size={32} />
                <div className="min-w-0">
                  <h3 className="truncate text-[17px] font-bold leading-tight tracking-[-0.015em]" translate="no">{o.name}</h3>
                  <p className="text-[12.5px] tabular-nums text-muted">{`${o.count} of the newest ${items.length}`}</p>
                </div>
              </div>
              <ol className="mt-3.5">
                {o.top.map((h) => (
                  <li key={h.id} className="grid grid-cols-[34px_minmax(0,1fr)] gap-x-2 border-t border-rule py-3 last:pb-0">
                    <time dateTime={h.publishedAt ?? undefined} className="pt-[2px] text-[12.5px] font-semibold tabular-nums text-signal-deep">{h.publishedAt ? shortAgo(h.publishedAt) : ''}</time>
                    <div className="min-w-0">
                      <p className="text-[15.5px] font-semibold leading-[1.28] tracking-[-0.008em]" lang={h.lang ?? undefined}>
                        <Link to={newsPath(h.id)} className="group" data-track="outlets:open"><Hl>{h.title}</Hl></Link>
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-[12.5px] text-muted">
                        <span>Summary here</span>
                        <OutLink h={h} />
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
        <NotOurs small className="mt-5 max-w-[70ch]" />
      </Container>
    </section>
  )
}
