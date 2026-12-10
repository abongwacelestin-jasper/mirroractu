/**
 * Comments: the moderation queue, readers, per-story settings and the filter's word list.
 * Talks to /api/v1/admin/comments, /readers, /comments/stories and /moderation-terms
 * (server/src/routes/moderation.ts). Every decision is in the audit log; rejecting or
 * removing needs a reason, which is emailed to the author with a way to appeal.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Search } from 'lucide-react'

import { ApiError, api } from '@/lib/api'
import { SITE_URL } from '@/lib/target'
import { useAdmin } from './AdminApp'
import { useLive } from './live'
import { Btn, BulkBar, Check, Empty, Field, Notice, Panel, Pill, Segmented, ago, inputClass, useSelection, when } from './ui'

type Queue = 'pending' | 'reported' | 'appealed' | 'published' | 'rejected' | 'removed'
type Row = {
  id: number
  story_id: string | null
  headline_id: string | null
  story_slug: string | null
  story_headline: string | null
  story_tier: string | null
  /** Which page the comment is on: one of our stories, or a headline from another outlet */
  page_kind: 'story' | 'headline'
  page_title: string | null
  page_path: string
  page_outlet: string | null
  page_original: string | null
  reply_count: number
  like_count: number
  parent_id: number | null
  parent_body: string | null
  body: string
  status: 'pending' | 'published' | 'rejected' | 'removed' | 'deleted'
  hold_reasons: string[]
  report_count: number
  reports: { reason: string; note: string | null; at: string }[]
  created_at: string
  edited_at: string | null
  moderated_at: string | null
  moderated_by_name: string | null
  moderation_note: string | null
  appeal: string | null
  appealed_at: string | null
  reader_id: number | null
  reader_name: string | null
  reader_email: string | null
  reader_status: string | null
  reader_trust: string | null
  reader_subscriber: boolean
  approved_count: number
  rejected_count: number
}
type Action = 'approve' | 'reject' | 'remove' | 'restore'

const HOLD: Record<string, string> = { new_reader: 'New reader', high_tier: 'High-risk story', link: 'Link', email: 'Email address', phone: 'Phone number', caps: 'Capitals', words: 'Flagged words', newsroom_terms: 'Newsroom word list', spam: 'Adult or betting', reported: 'Reported' }
const REPORT: Record<string, string> = { spam: 'Spam', abuse: 'Abuse', hate: 'Hate', harassment: 'Harassment', misinformation: 'Misinformation', illegal: 'Illegal', other: 'Other' }
const ACTION_LABEL: Record<Action, string> = { approve: 'Approve', reject: 'Reject', remove: 'Remove', restore: 'Restore' }

/** Ready-made statements of reasons. Each can be edited before sending. */
const PRESETS = [
  'Breaks our rule on hate: it attacks people for who they are.',
  'Breaks our rule on harassment: it targets a person rather than their ideas or actions.',
  'Breaks our rule on threats and incitement: it calls for or praises violence.',
  'Breaks our rule on personal information: it shares someone’s private details.',
  'Breaks our rule on spam and advertising.',
  'Breaks our rule on election misinformation: it presents a false claim about voting as fact.',
  'States a damaging claim about a real person as fact without support (possible defamation).',
  'Not about this story or headline.',
]

const ACTIONS: Record<Queue, Action[]> = {
  pending: ['approve', 'reject'],
  reported: ['approve', 'reject', 'remove'],
  appealed: ['restore'],
  published: ['remove'],
  rejected: ['restore'],
  removed: ['restore'],
}

const siteLink = (path: string, comment?: number) => `${SITE_URL || ''}${path}${comment ? `?c=${comment}#c${comment}` : ''}`

export function Moderation() {
  const [view, setView] = useState<'queue' | 'readers' | 'stories' | 'terms'>('queue')
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Segmented label="Comments" value={view} onChange={setView} options={[['queue', 'Queue'], ['readers', 'Readers'], ['stories', 'Stories and headlines'], ['terms', 'Filter words']]} />
      {view === 'queue' && <QueueView />}
      {view === 'readers' && <Readers />}
      {view === 'stories' && <><StoryModes /><HeadlineModes /></>}
      {view === 'terms' && <Terms />}
    </div>
  )
}

/* ---------- The queue ---------- */

function QueueView() {
  const [queue, setQueue] = useState<Queue>('pending')
  const [data, setData] = useState<{ comments: Row[]; counts: { pending: number; reported: number; appealed: number } } | null>(null)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState<{ ids: number[]; action: Action } | null>(null)
  const [done, setDone] = useState('')

  const load = useCallback(() => {
    api<{ comments: Row[]; counts: { pending: number; reported: number; appealed: number } }>(`/admin/comments?status=${queue}`)
      .then((d) => {
        setData(d)
        setError('')
      })
      .catch((e: ApiError) => setError(e.message))
  }, [queue])
  useEffect(load, [load])
  useLive(['moderation', 'comments'], load, 1500)
  const rows = data?.comments ?? []
  const sel = useSelection(rows.map((r) => r.id))

  const act = async (ids: number[], action: Action, note?: string) => {
    const r = await api<{ changed: number }>('/admin/comments/bulk', { body: { ids, action, note } })
    setDone(`${ACTION_LABEL[action]}: ${r.changed} ${r.changed === 1 ? 'comment' : 'comments'}.${action === 'reject' || action === 'remove' ? ' The authors were emailed the reason.' : ''}`)
    setAsking(null)
    sel.clear()
    load()
  }
  const start = (ids: number[], action: Action) => (action === 'reject' || action === 'remove' ? setAsking({ ids, action }) : act(ids, action).catch((e: ApiError) => setError(e.message)))

  const c = data?.counts
  return (
    <>
      <Segmented
        label="Queue"
        value={queue}
        onChange={(q) => {
          setQueue(q)
          setDone('')
          setAsking(null)
        }}
        options={[['pending', 'Waiting', c?.pending], ['reported', 'Reported', c?.reported], ['appealed', 'Appeals', c?.appealed], ['published', 'Published'], ['rejected', 'Rejected'], ['removed', 'Removed']]}
      />
      {error && <Notice kind="error">{error}</Notice>}
      {done && <Notice kind="ok">{done}</Notice>}
      {asking && <ReasonForm count={asking.ids.length} action={asking.action} onCancel={() => setAsking(null)} onSend={(note) => act(asking.ids, asking.action, note)} />}
      <Panel flush>
        {!data ? (
          <div className="shimmer h-[260px] bg-paper-2" />
        ) : rows.length === 0 ? (
          <Empty title={queue === 'pending' ? 'Nothing is waiting.' : 'Nothing here.'}>{queue === 'pending' ? 'Comments that need a look appear here: new readers, high-risk stories, and anything the filter held.' : 'Comments move here as they are moderated.'}</Empty>
        ) : (
          <ul>
            <li>
              <BulkBar selection={sel} total={rows.length} noun={['comment', 'comments']} note="Reject and Remove ask for the reason, which is emailed to each author.">
                {ACTIONS[queue].map((a) => <Btn key={a} size="sm" tone="line" onClick={() => start(sel.ids, a)}>{ACTION_LABEL[a]}</Btn>)}
              </BulkBar>
            </li>
            {rows.map((r) => (
              <li key={r.id} className={`flex items-start border-t border-rule ${sel.has(r.id) ? 'bg-paper' : ''}`}>
                <Check checked={sel.has(r.id)} onChange={() => sel.toggle(r.id)} label="Tick this comment" className="ml-1 mt-2 sm:ml-2" />
                <div className="min-w-0 flex-1 py-4 pr-4 sm:pr-5">
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                    <span className="font-semibold text-ink">{r.reader_name ?? (r.reader_id ? 'No name yet' : 'Deleted account')}</span>
                    {r.reader_email && <span>{r.reader_email}</span>}
                    {r.reader_subscriber && <Pill tone="good">Subscriber</Pill>}
                    {r.reader_trust && <Pill tone={r.reader_trust === 'trusted' ? 'ink' : 'neutral'}>{r.reader_trust === 'trusted' ? 'Trusted' : 'New'} · {r.approved_count} ok · {r.rejected_count} rejected</Pill>}
                    {r.reader_status && r.reader_status !== 'active' && <Pill tone="signal">{r.reader_status}</Pill>}
                    <span title={when(r.created_at)}>{ago(r.created_at)}</span>
                    {r.edited_at && <span>edited</span>}
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px]">
                    <Pill tone={r.page_kind === 'story' ? 'ink' : 'neutral'}>{r.page_kind === 'story' ? 'Our story' : `Headline${r.page_outlet ? ` from ${r.page_outlet}` : ' from another outlet'}`}</Pill>
                    <a href={siteLink(r.page_path, r.status === 'published' ? r.id : undefined)} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 font-semibold text-muted hover:text-ink">
                      <span className="min-w-0">{r.page_title ?? 'Untitled page'}</span><ExternalLink className="size-3.5 flex-none" />
                    </a>
                    {r.story_tier === 'high' && <Pill tone="warn">High risk</Pill>}
                    {r.page_original && <a href={r.page_original} target="_blank" rel="noopener noreferrer nofollow" className="text-[12.5px] text-muted underline underline-offset-2 hover:text-ink">Outlet's article</a>}
                    {r.reply_count > 0 && <span className="text-[12.5px] text-muted">{r.reply_count} {r.reply_count === 1 ? 'reply' : 'replies'} under it</span>}
                  </p>
                  {r.parent_body && <p className="mt-2 border-l-[3px] border-rule pl-3 text-[13px] text-muted">In reply to: {r.parent_body.length > 160 ? `${r.parent_body.slice(0, 157)}…` : r.parent_body}</p>}
                  {/* Plain text: what readers type is never read as HTML here either. */}
                  <p className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-relaxed">{r.body}</p>
                  {(r.hold_reasons.length > 0 || r.report_count > 0) && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {r.hold_reasons.map((h) => <Pill key={h} tone="warn">{HOLD[h] ?? h}</Pill>)}
                      {r.reports.map((x, i) => <Pill key={i} tone="signal">{REPORT[x.reason] ?? x.reason}{x.note ? `: ${x.note.slice(0, 60)}` : ''}</Pill>)}
                    </div>
                  )}
                  {r.moderation_note && <p className="mt-2 text-[13.5px] text-muted"><b className="text-ink">Reason given:</b> {r.moderation_note}{r.moderated_by_name ? ` (${r.moderated_by_name}${r.moderated_at ? `, ${when(r.moderated_at)}` : ''})` : ''}</p>}
                  {r.appeal && <p className="mt-2 border-l-[3px] border-signal bg-paper px-3 py-2 text-[14px]"><b>Appeal{r.appealed_at ? `, ${when(r.appealed_at)}` : ''}:</b> {r.appeal}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {ACTIONS[queue].filter((a) => !(a === 'remove' && r.status !== 'published') && !((a === 'approve' || a === 'reject') && r.status !== 'pending')).map((a) => (
                      <Btn key={a} size="sm" tone={a === 'approve' || a === 'restore' ? 'solid' : 'line'} onClick={() => start([r.id], a)}>{ACTION_LABEL[a]}</Btn>
                    ))}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}

/** The statement of reasons for a rejection or removal. Required. */
function ReasonForm({ count, action, onSend, onCancel }: { count: number; action: Action; onSend: (note: string) => Promise<void>; onCancel: () => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Panel title={`${ACTION_LABEL[action]} ${count} ${count === 1 ? 'comment' : 'comments'}`} kicker="Statement of reasons">
      <p className="text-[13.5px] text-muted">This is emailed to each author with a link to appeal. Say which guideline it breaks, in plain words.</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {PRESETS.map((p) => <button key={p} type="button" onClick={() => setNote(p)} className="rounded-full border border-ink/20 bg-white px-2.5 py-1 text-left text-[12.5px] hover:border-ink">{p}</button>)}
      </div>
      <Field label="Reason" className="mt-3" error={error}>
        <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </Field>
      <div className="mt-3 flex gap-2">
        <Btn
          tone="solid"
          disabled={busy || note.trim().length < 10}
          onClick={async () => {
            setBusy(true)
            try {
              await onSend(note.trim())
            } catch (e) {
              setError(e instanceof ApiError ? e.message : 'Something went wrong.')
            } finally {
              setBusy(false)
            }
          }}
        >
          {ACTION_LABEL[action]} and email the reason
        </Btn>
        <Btn tone="ghost" onClick={onCancel}>Cancel</Btn>
      </div>
    </Panel>
  )
}

/* ---------- Readers ---------- */

type ReaderRow = { id: number; email: string; display_name: string | null; status: string; muted_until: string | null; trust: string; approved_count: number; rejected_count: number; created_at: string; last_seen_at: string | null; subscriber: boolean; published: string; pending: string }

function Readers() {
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<ReaderRow[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    api<{ readers: ReaderRow[] }>(`/admin/readers${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`).then((d) => setRows(d.readers)).catch((e: ApiError) => setError(e.message))
  }, [search])
  useEffect(() => {
    const t = window.setTimeout(load, 250)
    return () => window.clearTimeout(t)
  }, [load])

  const change = (id: number, body: Record<string, unknown>) => api(`/admin/readers/${id}`, { method: 'PATCH', body }).then(load).catch((e: ApiError) => setError(e.message))
  const mute = (id: number, days: number) => change(id, { status: 'muted', mutedUntil: new Date(Date.now() + days * 86400000).toISOString() })

  return (
    <Panel flush title="Readers" action={
      <label className="relative block w-full sm:w-[280px]">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Email or display name" aria-label="Find a reader" className={`${inputClass} pl-9`} />
      </label>
    }>
      {error && <Notice kind="error" className="mx-4 mb-3">{error}</Notice>}
      {!rows ? <div className="shimmer h-[200px] bg-paper-2" /> : rows.length === 0 ? <Empty title="No readers found." /> : (
        <ul>
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-4 py-3 sm:px-5">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{r.display_name ?? <i className="font-normal text-muted">No name yet</i>}</span>
                <span className="block truncate text-[13px] text-muted">{r.email} · joined {when(r.created_at)}{r.last_seen_at ? ` · seen ${ago(r.last_seen_at)}` : ''}</span>
                <span className="mt-1 flex flex-wrap gap-1.5">
                  {r.subscriber && <Pill tone="good">Subscriber</Pill>}
                  <Pill tone={r.trust === 'trusted' ? 'ink' : 'neutral'}>{r.trust === 'trusted' ? 'Trusted' : 'New'}</Pill>
                  {r.status !== 'active' && <Pill tone="signal">{r.status === 'muted' && r.muted_until ? `Muted until ${when(r.muted_until)}` : r.status}</Pill>}
                  <Pill>{r.published} published · {r.pending} waiting · {r.rejected_count} rejected</Pill>
                </span>
              </span>
              <span className="flex flex-wrap gap-1.5">
                <Btn size="sm" tone="line" onClick={() => change(r.id, { trust: r.trust === 'trusted' ? 'new' : 'trusted' })}>{r.trust === 'trusted' ? 'Back to queue' : 'Trust'}</Btn>
                {r.status === 'active' ? (
                  <>
                    <Btn size="sm" tone="line" onClick={() => mute(r.id, 1)}>Mute 24 h</Btn>
                    <Btn size="sm" tone="line" onClick={() => mute(r.id, 7)}>Mute 7 days</Btn>
                    <Btn size="sm" tone="danger" onClick={() => window.confirm(`Stop ${r.display_name ?? r.email} posting for good? They are signed out everywhere.`) && change(r.id, { status: 'banned' })}>Ban</Btn>
                  </>
                ) : (
                  <Btn size="sm" tone="line" onClick={() => change(r.id, { status: 'active' })}>Allow posting again</Btn>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/* ---------- Per story ---------- */

type StoryRow = { id: string; slug: string; headline: string; tier: string; mode: 'open' | 'closed' | 'off'; published: boolean; d: string; published_count: string; pending_count: string }

function StoryModes() {
  const [rows, setRows] = useState<StoryRow[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    api<{ stories: StoryRow[] }>('/admin/comments/stories').then((d) => setRows(d.stories)).catch((e: ApiError) => setError(e.message))
  }, [])
  useEffect(load, [load])
  return (
    <Panel flush title="Comments per story" kicker="Open · Closed (shown, no new ones) · Off (hidden)">
      {error && <Notice kind="error" className="mx-4 mb-3">{error}</Notice>}
      {!rows ? <div className="shimmer h-[200px] bg-paper-2" /> : rows.length === 0 ? <Empty title="No stories yet." /> : (
        <ul>
          {rows.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-4 py-3 sm:px-5">
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-semibold">{s.headline}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
                  {s.d}
                  {s.tier === 'high' && <Pill tone="warn">High risk: every comment is held</Pill>}
                  {!s.published && <Pill>Draft</Pill>}
                  <span>{s.published_count} published · {s.pending_count} waiting</span>
                </span>
              </span>
              <select
                aria-label={`Comments on “${s.headline}”`}
                value={s.mode}
                onChange={(e) => api(`/admin/stories/${encodeURIComponent(s.id)}/comments`, { method: 'PUT', body: { mode: e.target.value } }).then(load).catch((er: ApiError) => setError(er.message))}
                className="border border-ink/25 bg-white px-2.5 py-1.5 text-[13px] font-semibold"
              >
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="off">Off</option>
              </select>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/* ---------- Per headline thread ---------- */

type HeadlineRow = { id: string; title: string; url: string; source_name: string | null; mode: 'open' | 'closed' | 'off'; last_at: string | null; published_count: string; pending_count: string }

/** Other outlets' headlines that readers have discussed (a thread starts with the first comment). */
function HeadlineModes() {
  const [rows, setRows] = useState<HeadlineRow[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    api<{ headlines: HeadlineRow[] }>('/admin/comments/headlines').then((d) => setRows(d.headlines)).catch((e: ApiError) => setError(e.message))
  }, [])
  useEffect(load, [load])
  return (
    <Panel flush title="Discussions of other outlets' headlines" kicker="Open · Closed (shown, no new ones) · Off (hidden)">
      {error && <Notice kind="error" className="mx-4 mb-3">{error}</Notice>}
      {!rows ? <div className="shimmer h-[160px] bg-paper-2" /> : rows.length === 0 ? <Empty title="No headline has been discussed yet." /> : (
        <ul>
          {rows.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-4 py-3 sm:px-5">
              <span className="min-w-0 flex-1">
                <a href={siteLink(`/news/${h.id}`)} target="_blank" rel="noopener noreferrer" className="block text-[14.5px] font-semibold hover:underline">{h.title}</a>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
                  {h.source_name && <span>{h.source_name}</span>}
                  <span>{h.published_count} published · {h.pending_count} waiting</span>
                  {h.last_at && <span title={when(h.last_at)}>last comment {ago(h.last_at)}</span>}
                </span>
              </span>
              <select
                aria-label={`Discussion of “${h.title}”`}
                value={h.mode}
                onChange={(e) => api(`/admin/headline-threads/${h.id}/comments`, { method: 'PUT', body: { mode: e.target.value } }).then(load).catch((er: ApiError) => setError(er.message))}
                className="border border-ink/25 bg-white px-2.5 py-1.5 text-[13px] font-semibold"
              >
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="off">Off</option>
              </select>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/* ---------- The newsroom's word list ---------- */

function Terms() {
  const { user } = useAdmin()
  const admin = user.role === 'admin'
  const [text, setText] = useState<{ hold: string; reject: string } | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  useEffect(() => {
    api<{ terms: { term: string; action: 'hold' | 'reject' }[] }>('/admin/moderation-terms')
      .then((d) => setText({ hold: d.terms.filter((t) => t.action === 'hold').map((t) => t.term).join('\n'), reject: d.terms.filter((t) => t.action === 'reject').map((t) => t.term).join('\n') }))
      .catch((e: ApiError) => setMessage({ kind: 'error', text: e.message }))
  }, [])
  if (!text) return <div className="shimmer h-[220px] bg-paper-2" />
  const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter((l) => l.length >= 2)
  return (
    <Panel title="Filter words" kicker="Added to the built-in English and French lists">
      <p className="text-[13.5px] text-muted">One word or phrase per line. Matching ignores capitals, accents and look-alike characters (0 for o, 3 for e…), and whole words only. “Hold” sends a comment to the queue; “Refuse” stops it being posted at all, so keep that list short.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Hold for a moderator"><textarea rows={10} value={text.hold} disabled={!admin} onChange={(e) => setText({ ...text, hold: e.target.value })} className={inputClass} /></Field>
        <Field label="Refuse"><textarea rows={10} value={text.reject} disabled={!admin} onChange={(e) => setText({ ...text, reject: e.target.value })} className={inputClass} /></Field>
      </div>
      {message && <Notice kind={message.kind} className="mt-3">{message.text}</Notice>}
      {admin ? (
        <Btn
          className="mt-4"
          onClick={() =>
            api<{ count: number }>('/admin/moderation-terms', { method: 'PUT', body: { terms: [...lines(text.hold).map((term) => ({ term, action: 'hold' })), ...lines(text.reject).map((term) => ({ term, action: 'reject' }))] } })
              .then((r) => setMessage({ kind: 'ok', text: `Saved ${r.count} words. They apply to new comments within a minute.` }))
              .catch((e: ApiError) => setMessage({ kind: 'error', text: e.message }))
          }
        >
          Save the lists
        </Btn>
      ) : (
        <p className="mt-3 text-[13px] text-muted">Only an administrator can change these lists.</p>
      )}
    </Panel>
  )
}
