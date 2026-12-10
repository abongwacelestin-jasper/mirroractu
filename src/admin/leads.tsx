/**
 * Leads: what other outlets are reporting in our countries, for editors to check and report
 * themselves. Staff only. Leads are never shown to readers, never published, and never copied
 * into a story: "Start a story" opens the new-story form with only the lead's link as a source
 * (and the suggested desk and countries), never its title or text.
 *
 * Talks to /api/v1/admin/leads (server/src/leads/routes.ts) and updates by itself on the
 * staff-only live topic "leads".
 */
import React, { useCallback, useEffect, useState } from 'react'
import { ExternalLink, FilePlus, RefreshCw, Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { CATEGORIES, getCategory } from '@/data'
import { COUNTRIES, getCountry } from '@/data/geo'
import { ApiError, api } from '@/lib/api'
import { adminPath } from '@/lib/target'
import { useLive } from './live'
import { leadStoryQuery } from './leadPrefill'
import { Btn, Empty, Notice, Panel, Pill, Segmented, ago, inputClass, when } from './ui'

type Status = 'new' | 'following' | 'dismissed'
export type LeadRow = {
  id: number
  provider: string
  title: string
  description: string | null
  source_name: string | null
  source_url: string | null
  link: string
  published_at: string | null
  countries: string[]
  categories: string[]
  language: string | null
  desk: string
  status: Status
  claimed_by: number | null
  claimed_by_name: string | null
  notes: string | null
  found_at: string
  updated_at: string
  status_at: string | null
}
type List = { connected: boolean; leads: LeadRow[]; counts: Record<Status, number> }
type ProviderStatus = {
  id: string; name: string; keyVar: string; connected: boolean; budget: number; usedToday: number; budgetLeft: number; errorsToday: number; foundToday: number
  lastFetchAt: string | null; lastOkAt: string | null; lastError: string | null; lastErrorAt: string | null
  pausedUntil: string | null; nextRoundAt: string | null; queries: number
}
type EngineStatus = { connected: boolean; providers: ProviderStatus[]; intervalMin: number; countries: string[]; languages: string[] }

/** Provider ids as stored with each lead, as the page names them. */
const PROVIDER_NAMES: Record<string, string> = { newsdata: 'NewsData.io', gnews: 'GNews' }

export const LEADS_DISCLAIMER = 'Leads from other outlets. Check and report them yourself; do not copy their text.'

const until = (iso: string) => {
  const m = Math.round((new Date(iso).getTime() - Date.now()) / 60000)
  return m <= 0 ? 'due now' : m < 60 ? `in ${m} min` : `in ${Math.round(m / 60)} h`
}

export function Leads() {
  const navigate = useNavigate()
  const [status, setStatus] = useState<Status | 'all'>('new')
  const [desk, setDesk] = useState('')
  const [country, setCountry] = useState('')
  const [words, setWords] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState<List | null>(null)
  const [engine, setEngine] = useState<EngineStatus | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  // Searching waits for a pause in typing.
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(words.trim()), 300)
    return () => window.clearTimeout(t)
  }, [words])

  const load = useCallback(() => {
    const p = new URLSearchParams({ status })
    if (desk) p.set('desk', desk)
    if (country) p.set('country', country)
    if (search) p.set('q', search)
    api<List>(`/admin/leads?${p}`).then((d) => (setData(d), setError(''))).catch((e: ApiError) => setError(e.message))
    api<EngineStatus>('/admin/leads/status').then(setEngine).catch(() => {})
  }, [status, desk, country, search])
  useEffect(() => {
    load()
    // The engine says when it has found something; this timer only keeps "5 min ago" honest.
    const t = window.setInterval(load, 120000)
    return () => window.clearInterval(t)
  }, [load])
  useLive(['leads'], load, 1000)

  const change = async (lead: LeadRow, patch: { status?: Status; notes?: string | null }) => {
    setNote(null)
    try {
      await api(`/admin/leads/${lead.id}`, { method: 'PATCH', body: patch })
      load()
      return true
    } catch (e) {
      setNote({ kind: 'error', text: (e as ApiError).message })
      return false
    }
  }
  const startStory = async (lead: LeadRow) => {
    if (lead.status !== 'following' && !(await change(lead, { status: 'following' }))) return
    navigate(adminPath(`stories?${leadStoryQuery(lead)}`))
  }
  const refresh = () =>
    api<{ queued: boolean; budgetLeft: number; providers: { name: string; queued: boolean; budgetLeft: number }[] }>('/admin/leads/refresh', { body: {} })
      .then((r) =>
        setNote({
          kind: 'ok',
          // One sentence per provider: each has its own budget and its own pauses.
          text: r.providers
            .map((p) => `${p.name}: ${p.queued ? (p.budgetLeft > 0 ? `a round now, ${p.budgetLeft} requests left today.` : 'today’s budget is spent, more after 00:00 UTC.') : 'asked us to wait, fetching resumes by itself.'}`)
            .join(' '),
        })
      )
      .catch((e: ApiError) => setNote({ kind: 'error', text: e.message }))

  const connected = engine?.connected ?? data?.connected ?? false
  const leads = data?.leads ?? []
  const c = data?.counts

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div role="note" className="border-l-[3px] border-signal bg-white px-4 py-3 shadow-[0_1px_0_rgba(14,20,36,.08)]">
        <p className="text-[15px] font-semibold">{LEADS_DISCLAIMER}</p>
        <p className="mt-1 text-[13px] text-muted">Staff only: leads are never shown to readers and never published. Every story that starts from a lead is reported again, from primary sources, in our own words. A provider’s free plan can be hours late (GNews Free: 12 hours); treat what any provider gives as a tip, not a source.</p>
      </div>

      <StatusStrip engine={engine} onRefresh={refresh} />
      {note && <Notice kind={note.kind}>{note.text}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative min-w-[200px] flex-1">
          <span className="sr-only">Search leads</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input type="search" placeholder="Search titles, sources, notes" value={words} onChange={(e) => setWords(e.target.value)} className={`${inputClass} pl-10`} />
        </label>
        <select aria-label="Desk" value={desk} onChange={(e) => setDesk(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">All desks</option>
          {CATEGORIES.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">All countries</option>
          {COUNTRIES.filter((x) => x.code !== 'INT').map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select>
      </div>
      <Segmented label="Status" value={status} onChange={setStatus} options={[['new', 'New', c?.new], ['following', 'Following', c?.following], ['dismissed', 'Dismissed', c?.dismissed], ['all', 'All']]} />

      <Panel flush>
        {!data ? (
          <div className="shimmer h-[320px] bg-paper-2" role="status" aria-label="Loading leads" />
        ) : !connected && leads.length === 0 ? (
          <Empty title="Not connected">No news provider key is set on the API (NEWSDATA_API_KEY for NewsData.io, GNEWS_API_KEY for GNews), so nothing is fetched. Leads appear here once one is.</Empty>
        ) : leads.length === 0 ? (
          <Empty title={status === 'new' ? 'No new leads.' : 'Nothing here.'}>{search || desk || country ? 'Nothing matches these filters.' : status === 'new' ? 'New leads appear here as they are found, a round every half hour or so.' : 'Leads move here as editors follow them up or dismiss them.'}</Empty>
        ) : (
          <ul>
            {leads.map((l, i) => <LeadItem key={l.id} lead={l} first={i === 0} onChange={(p) => change(l, p)} onStart={() => startStory(l)} />)}
          </ul>
        )}
      </Panel>
      <p className="text-[12.5px] text-muted">{leads.length} {leads.length === 1 ? 'lead' : 'leads'} shown. Dismissed leads and leads nobody touched are removed after 14 days; leads being followed, 30 days after their last change.</p>
    </div>
  )
}

function StatusStrip({ engine, onRefresh }: { engine: EngineStatus | null; onRefresh: () => void }) {
  if (!engine) return <div className="shimmer h-[64px] bg-paper-2" />
  const on = engine.providers.filter((p) => p.connected)
  const canFetch = on.some((p) => !p.pausedUntil && p.budgetLeft > 0)
  return (
    <section aria-label="Leads engine" className="border-t-2 border-ink bg-white px-4 py-3 text-[13.5px] shadow-[0_1px_0_rgba(14,20,36,.08)] sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-muted">
          {on.length
            ? `${on.map((p) => p.name).join(' and ')}: queries over ${engine.countries.length} countries (${engine.languages.join(', ')}), a round every ${engine.intervalMin} minutes, each inside its daily budget.`
            : 'No provider is connected, so nothing is fetched.'}
        </p>
        {on.length > 0 && <Btn tone="line" size="sm" onClick={onRefresh} disabled={!canFetch}><RefreshCw className="size-3.5" /> Fetch now</Btn>}
      </div>
      {engine.providers.map((p) => <ProviderRow key={p.id} p={p} />)}
    </section>
  )
}

function ProviderRow({ p }: { p: ProviderStatus }) {
  const used = p.budget ? Math.min(100, Math.round((p.usedToday / p.budget) * 100)) : 0
  const state: [string, 'good' | 'warn' | 'neutral'] = !p.connected ? ['Not connected', 'neutral'] : p.pausedUntil ? [`Paused, resumes ${until(p.pausedUntil)}`, 'warn'] : p.budgetLeft <= 0 ? ['Budget spent, resumes 00:00 UTC', 'warn'] : ['Connected', 'good']
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-rule pt-3">
      <div className="flex min-w-[170px] items-center gap-2">
        <span className="font-semibold">{p.name}</span>
        <Pill tone={state[1]}>{state[0]}</Pill>
      </div>
      {p.connected ? (
        <>
          <div className="min-w-[180px] flex-1">
            <div className="flex items-baseline justify-between gap-2"><span className="text-muted">Requests today</span><span className="tabular-nums"><b>{p.usedToday}</b> of {p.budget}</span></div>
            <div className="mt-1 h-1.5 bg-paper-2" role="img" aria-label={`${used}% of ${p.name}'s budget used today`}><div className={`h-full ${used >= 90 ? 'bg-signal' : 'bg-ink'}`} style={{ width: `${Math.max(used, p.usedToday ? 2 : 0)}%` }} /></div>
          </div>
          <dl className="flex flex-wrap gap-x-5 gap-y-1">
            <div><dt className="text-[11.5px] text-muted">Last fetch</dt><dd className="font-semibold" title={p.lastFetchAt ? when(p.lastFetchAt) : undefined}>{p.lastFetchAt ? ago(p.lastFetchAt) : 'not yet'}</dd></div>
            <div><dt className="text-[11.5px] text-muted">Next round</dt><dd className="font-semibold">{p.nextRoundAt ? until(p.nextRoundAt) : 'n/a'}</dd></div>
            <div><dt className="text-[11.5px] text-muted">Found today</dt><dd className="font-semibold tabular-nums">{p.foundToday}</dd></div>
            <div><dt className="text-[11.5px] text-muted">Errors today</dt><dd className="font-semibold tabular-nums">{p.errorsToday}</dd></div>
            <div><dt className="text-[11.5px] text-muted">Queries</dt><dd className="font-semibold tabular-nums">{p.queries}</dd></div>
          </dl>
          {p.lastError && <p className="basis-full text-[12.5px] text-[#b3261e]"><b>Last problem{p.lastErrorAt ? `, ${ago(p.lastErrorAt)}` : ''}:</b> {p.lastError}</p>}
        </>
      ) : (
        <p className="text-muted">{p.keyVar} is not set on the API, so nothing is fetched from {p.name}.</p>
      )}
    </div>
  )
}

function LeadItem({ lead, first, onChange, onStart }: { lead: LeadRow; first: boolean; onChange: (patch: { status?: Status; notes?: string | null }) => Promise<boolean>; onStart: () => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(lead.notes ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!editing) setText(lead.notes ?? '')
  }, [lead.notes, editing])
  const at = lead.published_at ?? lead.found_at
  const desk = getCategory(lead.desk)
  const run = async (patch: { status?: Status; notes?: string | null }) => {
    setBusy(true)
    const ok = await onChange(patch)
    setBusy(false)
    return ok
  }

  return (
    <li className={`px-4 py-4 sm:px-5 ${first ? '' : 'border-t border-rule'} ${lead.status === 'dismissed' ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
        <span className="font-semibold text-ink">{lead.source_name ?? 'Unknown source'}</span>
        <span title={when(at)}>{ago(at)}{lead.published_at ? '' : ' (found)'}</span>
        {lead.countries.length > 0 && <span>{lead.countries.map((c) => getCountry(c).code === c ? getCountry(c).name : c).join(', ')}</span>}
        {lead.language && <span className="font-mono uppercase">{lead.language}</span>}
        {desk && <Pill>{desk.name}</Pill>}
        <span title="Where this lead came from">via {PROVIDER_NAMES[lead.provider] ?? lead.provider}</span>
        {lead.status === 'following' && <Pill tone="ink">Following{lead.claimed_by_name ? `: ${lead.claimed_by_name}` : ''}</Pill>}
        {lead.status === 'dismissed' && <Pill>Dismissed</Pill>}
      </div>
      {/* Plain text: what another outlet wrote is never read as HTML here. */}
      <p className="mt-1.5 text-[16px] font-semibold leading-snug">{lead.title}</p>
      {lead.description && <p className="mt-1 text-[14px] leading-relaxed text-muted">{lead.description}</p>}
      <a href={lead.link} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
        Read it at {lead.source_name ?? 'the source'} <ExternalLink className="size-3.5" />
      </a>

      {editing ? (
        <div className="mt-3 grid gap-2">
          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold">Notes <span className="font-normal text-muted">(for the newsroom: who to call, what to check)</span></span>
            <textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
          </label>
          <div className="flex gap-2">
            <Btn size="sm" disabled={busy} onClick={async () => (await run({ notes: text.trim() || null })) && setEditing(false)}>Save notes</Btn>
            <Btn size="sm" tone="ghost" onClick={() => setEditing(false)}>Cancel</Btn>
          </div>
        </div>
      ) : (
        lead.notes && <p className="mt-2 whitespace-pre-wrap border-l-[3px] border-rule pl-3 text-[13.5px]"><b>Notes:</b> {lead.notes}</p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {lead.status !== 'following' && <Btn size="sm" disabled={busy} onClick={() => run({ status: 'following' })}>Follow up</Btn>}
        {lead.status !== 'dismissed' && <Btn size="sm" tone="line" disabled={busy} onClick={() => run({ status: 'dismissed' })}>Dismiss</Btn>}
        {lead.status !== 'new' && <Btn size="sm" tone="ghost" disabled={busy} onClick={() => run({ status: 'new' })}>Put back</Btn>}
        <Btn size="sm" tone="signal" disabled={busy} onClick={onStart} title="Opens a new story with only this lead’s link as a source. Report it yourself."><FilePlus className="size-3.5" /> Start a story</Btn>
        {!editing && <Btn size="sm" tone="ghost" onClick={() => setEditing(true)}>{lead.notes ? 'Edit notes' : 'Add notes'}</Btn>}
      </div>
    </li>
  )
}
