/**
 * Dashboard > Reviews: what readers wrote about MirrorActu itself. Reviews with words from readers
 * who are not yet trusted, or that the filter or other readers flagged, wait here; a moderator
 * publishes or hides each one, and may reply under it. Nothing here writes a review: every row
 * came from a reader's account. Talks to /api/v1/admin/reviews.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { Star } from 'lucide-react'

import { ApiError, api } from '@/lib/api'
import { useLive } from './live'
import { Btn, ConfirmBtn, Empty, Notice, Panel, Pill, Segmented, inputClass, when } from './ui'

type Queue = 'pending' | 'reported' | 'published' | 'hidden'
type Row = {
  id: number
  rating: number
  aspects: Record<string, number>
  text: string
  country: string | null
  status: 'published' | 'pending' | 'hidden'
  hold_reasons: string[]
  helpful_count: number
  report_count: number
  created_at: string
  edited_at: string | null
  staff_reply: string | null
  staff_reply_at: string | null
  moderated_by_name: string | null
  reader_name: string | null
  reader_email: string
  reader_trust: string
  reports: { reason: string; at: string }[]
}
type Data = { reviews: Row[]; counts: Record<Queue, number> }

const REASONS: Record<string, string> = { new_reader: 'New reader', link: 'Link', email: 'Email address', phone: 'Phone number', caps: 'Shouting', words: 'Flagged words', spam: 'Spam words', newsroom_terms: 'Newsroom term', reported: 'Reported by readers', was_hidden: 'Hidden before' }
const EMPTY: Record<Queue, string> = { pending: 'No review is waiting.', reported: 'No review has been reported.', published: 'No review is published yet.', hidden: 'No review is hidden.' }

function Stars({ value }: { value: number }) {
  return (
    <span role="img" aria-label={`${value} out of 5 stars`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden className={`size-4 ${n <= value ? 'fill-signal text-signal' : 'text-rule'}`} />
      ))}
    </span>
  )
}

export function Reviews() {
  const [queue, setQueue] = useState<Queue>('pending')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [replying, setReplying] = useState<{ id: number; text: string } | null>(null)

  const load = useCallback(() => {
    api<Data>(`/admin/reviews?status=${queue}`)
      .then((d) => {
        setData(d)
        setError('')
      })
      .catch((e: ApiError) => setError(e.message))
  }, [queue])
  useEffect(load, [load])
  useLive(['moderation', 'reviews'], load, 1500)

  const fail = (e: ApiError) => setError(e.message)
  const setStatus = (id: number, status: 'published' | 'hidden') => api(`/admin/reviews/${id}/status`, { body: { status } }).then(load).catch(fail)
  const saveReply = (id: number, text: string) =>
    api(`/admin/reviews/${id}/reply`, { method: 'PUT', body: { text } })
      .then(() => {
        setReplying(null)
        load()
      })
      .catch(fail)

  const c = data?.counts
  const rows = data?.reviews ?? []
  return (
    <div className="grid gap-4">
      <Segmented
        label="Reviews"
        value={queue}
        onChange={(q) => {
          setQueue(q)
          setData(null)
        }}
        options={[['pending', 'Waiting', c?.pending], ['reported', 'Reported', c?.reported], ['published', 'Published', c?.published], ['hidden', 'Hidden', c?.hidden]]}
      />
      {error && <Notice kind="error">{error}</Notice>}
      <Panel flush>
        {!data ? (
          <div className="shimmer h-40 bg-paper-2" />
        ) : rows.length === 0 ? (
          <Empty title={EMPTY[queue]}>Reviews are written by signed-in readers on the site’s Reviews page. A rating without words is published at once; words from a reader who is not yet trusted wait here.</Empty>
        ) : (
          <ul>
            {rows.map((r) => (
              <li key={r.id} className="border-t border-rule px-4 py-4 first:border-t-0 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                    <Stars value={r.rating} />
                    <Pill tone={r.status === 'published' ? 'good' : r.status === 'pending' ? 'warn' : 'neutral'}>{r.status === 'published' ? 'Published' : r.status === 'pending' ? 'Waiting' : 'Hidden'}</Pill>
                    {r.hold_reasons.map((h) => (
                      <Pill key={h}>{REASONS[h] ?? h}</Pill>
                    ))}
                    <span>{when(r.created_at)}{r.edited_at ? `, edited ${when(r.edited_at)}` : ''}</span>
                    {r.country && <span>{r.country}</span>}
                  </span>
                  <span className="flex gap-2">
                    {r.status !== 'published' && <Btn size="sm" tone="signal" onClick={() => setStatus(r.id, 'published')}>Publish</Btn>}
                    {r.status !== 'hidden' && <ConfirmBtn tone="line" label="Hide" question="Hide this review from the site?" onConfirm={() => setStatus(r.id, 'hidden')} />}
                    {replying?.id !== r.id && <Btn size="sm" tone="line" onClick={() => setReplying({ id: r.id, text: r.staff_reply ?? '' })}>{r.staff_reply ? 'Edit reply' : 'Reply'}</Btn>}
                  </span>
                </div>
                {r.text ? <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">{r.text}</p> : <p className="mt-2 text-[13.5px] text-muted">A rating without words.</p>}
                <p className="mt-2 text-[12.5px] text-muted">
                  {r.reader_name ?? 'No display name'} · {r.reader_email} · {r.reader_trust === 'trusted' ? 'trusted reader' : 'new reader'}
                  {Object.keys(r.aspects ?? {}).length > 0 && <> · {Object.entries(r.aspects).map(([k, v]) => `${k} ${v}/5`).join(', ')}</>}
                  {r.helpful_count > 0 && <> · {r.helpful_count} found it helpful</>}
                  {r.moderated_by_name && <> · last decided by {r.moderated_by_name}</>}
                </p>
                {r.reports.length > 0 && (
                  <ul className="mt-2 grid gap-1 border-l-2 border-signal pl-3 text-[13px]">
                    {r.reports.map((x, i) => (
                      <li key={i}><span className="text-muted">Reported {when(x.at)}:</span> {x.reason}</li>
                    ))}
                  </ul>
                )}
                {r.staff_reply && replying?.id !== r.id && (
                  <p className="mt-3 border-l-2 border-ink pl-3 text-[13.5px]"><span className="font-semibold">MirrorActu replied{r.staff_reply_at ? ` (${when(r.staff_reply_at)})` : ''}:</span> {r.staff_reply}</p>
                )}
                {replying?.id === r.id && (
                  <form
                    className="mt-3 grid gap-2"
                    onSubmit={(e: React.FormEvent) => {
                      e.preventDefault()
                      void saveReply(r.id, replying.text)
                    }}
                  >
                    <textarea aria-label="Reply from MirrorActu" className={inputClass} rows={3} maxLength={1000} value={replying.text} onChange={(e) => setReplying({ id: r.id, text: e.target.value })} />
                    <span className="flex flex-wrap items-center gap-2">
                      <Btn type="submit" size="sm">{replying.text.trim() ? 'Save reply' : 'Remove reply'}</Btn>
                      <Btn size="sm" tone="ghost" onClick={() => setReplying(null)}>Cancel</Btn>
                      <span className="text-[12px] tabular-nums text-muted">{replying.text.length}/1000 · shown under the review, signed MirrorActu</span>
                    </span>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="text-[12.5px] text-muted">Only published reviews count towards the rating readers see. Hiding a review takes its rating out of the average; the reader can still see their own review and its status.</p>
    </div>
  )
}
