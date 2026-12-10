/**
 * Dashboard > Inbox > Headline reports: what readers reported about pages of headlines from other
 * outlets (/news/<id>): wrong country or desk, offensive, broken link, duplicate. No reader is
 * named. A headline that should not be shown at all can be blocked with a word in Web trends >
 * Blocked words, which also applies to headlines.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'

import { ApiError, api } from '@/lib/api'
import { HAS_SITE_LINK, SITE_URL } from '@/lib/target'
import { Empty, Notice, Panel, Pill, Segmented, when } from './ui'

type Report = { id: number; item_id: string; title: string; url: string; outlet: string | null; reason: string; note: string | null; status: 'open' | 'done' | 'dismissed'; created_at: string; handled_at: string | null; handled_by_name: string | null; open_for_item: number }
const REASON: Record<string, string> = { wrong_country: 'Wrong country', wrong_desk: 'Wrong desk', offensive: 'Offensive', broken_link: 'Broken link', duplicate: 'Duplicate', other: 'Something else' }

export function HeadlineReports() {
  const [status, setStatus] = useState<'open' | 'done' | 'dismissed'>('open')
  const [data, setData] = useState<{ reports: Report[]; counts: Record<string, number> } | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    api<{ reports: Report[]; counts: Record<string, number> }>(`/admin/headlines/reports?status=${status}`)
      .then((d) => {
        setData(d)
        setError('')
      })
      .catch((e: ApiError) => setError(e.message))
  }, [status])
  useEffect(load, [load])
  const set = (id: number, s: Report['status']) => api(`/admin/headlines/reports/${id}`, { method: 'PATCH', body: { status: s } }).then(load).catch((e: ApiError) => setError(e.message))
  const c = data?.counts ?? {}
  return (
    <div className="grid gap-4">
      <Segmented label="Headline reports" value={status} onChange={setStatus} options={[['open', 'Open', c.open ?? 0], ['done', 'Fixed', c.done ?? 0], ['dismissed', 'Dismissed', c.dismissed ?? 0]]} />
      {error && <Notice kind="error">{error}</Notice>}
      <Panel flush>
        {!data ? (
          <div className="shimmer h-40 bg-paper-2" />
        ) : data.reports.length === 0 ? (
          <Empty title={status === 'open' ? 'No open reports.' : 'Nothing here yet.'}>Readers report problems with a headline’s page from its More menu: wrong country or desk, offensive, broken link or duplicate.</Empty>
        ) : (
          <ul>
            {data.reports.map((r) => (
              <li key={r.id} className="border-t border-rule px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                    <Pill tone={r.reason === 'offensive' ? 'signal' : 'neutral'}>{REASON[r.reason] ?? r.reason}</Pill>
                    <span>{when(r.created_at)}</span>
                    {r.open_for_item > 1 && <Pill tone="warn">{r.open_for_item} open reports on this headline</Pill>}
                  </span>
                  <span className="flex gap-2">
                    {r.status !== 'done' && <button type="button" onClick={() => set(r.id, 'done')} className="rounded-full border border-ink/25 px-3 py-1 text-[13px] font-semibold hover:border-ink">Mark fixed</button>}
                    {r.status !== 'dismissed' && <button type="button" onClick={() => set(r.id, 'dismissed')} className="rounded-full border border-ink/25 px-3 py-1 text-[13px] font-semibold hover:border-ink">Dismiss</button>}
                    {r.status !== 'open' && <button type="button" onClick={() => set(r.id, 'open')} className="rounded-full border border-ink/25 px-3 py-1 text-[13px] font-semibold hover:border-ink">Reopen</button>}
                  </span>
                </div>
                <p className="mt-2 text-[15px] font-semibold leading-snug">{r.title}</p>
                <p className="mt-1 flex flex-wrap gap-x-4 text-[13px] text-muted">
                  {r.outlet && <span>{r.outlet}</span>}
                  <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-ink">Outlet’s page <ExternalLink className="size-3" /></a>
                  {HAS_SITE_LINK && <a href={`${SITE_URL}/news/${r.item_id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-ink">Our page <ExternalLink className="size-3" /></a>}
                </p>
                {r.note && <p className="mt-2 whitespace-pre-wrap border-l-[3px] border-rule pl-3 text-[14px]">{r.note}</p>}
                {r.handled_by_name && r.status !== 'open' && <p className="mt-2 text-[12px] text-muted">{r.status === 'done' ? 'Fixed' : 'Dismissed'} by {r.handled_by_name}{r.handled_at ? `, ${when(r.handled_at)}` : ''}</p>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="text-[12.5px] text-muted">To stop a headline from showing anywhere, add a word from it under Web trends &gt; Blocked words: they apply to headlines from other outlets too.</p>
    </div>
  )
}
