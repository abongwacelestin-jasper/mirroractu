/**
 * Dashboard > Polls: the questions readers answer in the For you timeline. The daily poll opens by
 * itself each day on the most-discussed headline, with fixed words; editors write the others here.
 * Every poll can be closed early or deleted (with its votes).
 */
import React, { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Plus, X } from 'lucide-react'

import { COUNTRIES } from '@/data/geo'
import { ApiError, api } from '@/lib/api'
import { HAS_SITE_LINK, SITE_URL } from '@/lib/target'
import type { Poll } from '@/live/timelineApi'
import { useLive } from './live'
import { Btn, ConfirmBtn, Empty, Field, Notice, Panel, Pill, Segmented, inputClass, when } from './ui'

type AdminPoll = Poll & { country: string | null; createdAt: string; createdBy: string | null }

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const blank = () => ({ question: '', options: ['', ''], about: '', country: '', opensAt: localInput(new Date()), closesAt: localInput(new Date(Date.now() + 24 * 3600_000)) })

export function Polls() {
  const [show, setShow] = useState<'open' | 'closed'>('open')
  const [polls, setPolls] = useState<AdminPoll[] | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<ReturnType<typeof blank> | null>(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState('')

  const load = useCallback(() => {
    api<{ polls: AdminPoll[] }>('/admin/polls')
      .then((d) => {
        setPolls(d.polls)
        setError('')
      })
      .catch((e: ApiError) => setError(e.message))
  }, [])
  useEffect(load, [load])
  useLive(['polls', 'poll'], load, 1000)

  const act = (id: number, method: 'PATCH' | 'DELETE') =>
    api(`/admin/polls/${id}`, method === 'PATCH' ? { method, body: { close: true } } : { method })
      .then(load)
      .catch((e: ApiError) => setError(e.message))

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    setError('')
    try {
      await api('/admin/polls', {
        method: 'POST',
        body: {
          question: form.question,
          options: form.options,
          about: form.about.trim() || null,
          country: form.country || null,
          opensAt: form.opensAt ? new Date(form.opensAt).toISOString() : null,
          closesAt: form.closesAt ? new Date(form.closesAt).toISOString() : null,
        },
      })
      setForm(null)
      setDone('Poll created.')
      load()
    } catch (err) {
      setError((err as ApiError).message)
    } finally {
      setSaving(false)
    }
  }

  const open = (polls ?? []).filter((p) => !p.closed || new Date(p.opensAt) > new Date())
  const closed = (polls ?? []).filter((p) => p.closed && new Date(p.opensAt) <= new Date())
  const list = show === 'open' ? open : closed

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Polls" value={show} onChange={setShow} options={[['open', 'Open and upcoming', open.length], ['closed', 'Closed', closed.length]]} />
        {!form && (
          <Btn tone="signal" onClick={() => { setForm(blank()); setDone('') }}>
            <Plus className="size-4" /> New poll
          </Btn>
        )}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {done && !form && <Notice kind="ok">{done}</Notice>}

      {form && (
        <Panel title="New poll" kicker="Written by the newsroom" action={<Btn tone="ghost" size="sm" onClick={() => setForm(null)}><X className="size-4" /> Cancel</Btn>}>
          <form onSubmit={create} className="grid gap-4">
            <Field label="Question" hint={`${form.question.length}/200`}>
              <input className={inputClass} required minLength={3} maxLength={200} value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} />
            </Field>
            <div className="grid gap-2">
              <span className="text-[13px] font-semibold">Answers (2 to 4)</span>
              {form.options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input aria-label={`Answer ${i + 1}`} className={inputClass} required maxLength={60} value={o} onChange={(e) => setForm({ ...form, options: form.options.map((x, j) => (j === i ? e.target.value : x)) })} />
                  {form.options.length > 2 && (
                    <Btn tone="ghost" size="sm" aria-label={`Remove answer ${i + 1}`} onClick={() => setForm({ ...form, options: form.options.filter((_, j) => j !== i) })}>
                      <X className="size-4" />
                    </Btn>
                  )}
                </div>
              ))}
              {form.options.length < 4 && (
                <Btn tone="line" size="sm" className="justify-self-start" onClick={() => setForm({ ...form, options: [...form.options, ''] })}>
                  <Plus className="size-4" /> Add an answer
                </Btn>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="About (optional)" hint="A headline’s id or /news/ address, or one of our stories’ slug or /story/ address.">
                <input className={inputClass} maxLength={160} value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })} />
              </Field>
              <Field label="Readers" hint="Everyone, or one edition’s readers only.">
                <select className={inputClass} value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
                  <option value="">Everyone</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Opens">
                <input type="datetime-local" className={inputClass} value={form.opensAt} onChange={(e) => setForm({ ...form, opensAt: e.target.value })} />
              </Field>
              <Field label="Closes">
                <input type="datetime-local" className={inputClass} required value={form.closesAt} onChange={(e) => setForm({ ...form, closesAt: e.target.value })} />
              </Field>
            </div>
            <div>
              <Btn type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create poll'}</Btn>
            </div>
          </form>
        </Panel>
      )}

      <Panel flush>
        {!polls ? (
          <div className="shimmer h-40 bg-paper-2" />
        ) : list.length === 0 ? (
          <Empty title={show === 'open' ? 'No poll is open.' : 'No closed polls yet.'}>The daily poll opens by itself on the day’s most-discussed headline. Write your own with New poll.</Empty>
        ) : (
          <ul>
            {list.map((p) => {
              const upcoming = new Date(p.opensAt) > new Date()
              return (
                <li key={p.id} className="border-t border-rule px-4 py-4 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                      <Pill tone={p.kind === 'pulse' ? 'ink' : 'neutral'}>{p.kind === 'pulse' ? 'Daily poll' : 'Editor’s poll'}</Pill>
                      {upcoming ? <Pill tone="warn">Opens {when(p.opensAt)}</Pill> : p.closed ? <Pill>Closed {when(p.closesAt)}</Pill> : <Pill tone="good">Open until {when(p.closesAt)}</Pill>}
                      <span>{p.country ? (COUNTRIES.find((c) => c.code === p.country)?.name ?? p.country) : 'Everyone'}</span>
                      {p.createdBy && <span>by {p.createdBy}</span>}
                    </span>
                    <span className="flex gap-2">
                      {!p.closed && <ConfirmBtn tone="line" label="Close now" question="Close this poll?" onConfirm={() => act(p.id, 'PATCH')} />}
                      <ConfirmBtn label="Delete" question="Delete it and its votes?" onConfirm={() => act(p.id, 'DELETE')} />
                    </span>
                  </div>
                  <p className="mt-2 text-[15px] font-semibold leading-snug">{p.question}</p>
                  {p.about && (
                    <p className="mt-1 text-[13px] text-muted">
                      About: {HAS_SITE_LINK ? <a href={`${SITE_URL}${p.about.path}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-ink">{p.about.title} <ExternalLink className="size-3" /></a> : p.about.title}
                    </p>
                  )}
                  <ul className="mt-3 grid gap-1.5">
                    {p.options.map((o, i) => {
                      const share = p.total ? Math.round((p.counts[i] / p.total) * 100) : 0
                      return (
                        <li key={i} className="relative overflow-hidden border border-rule px-3 py-1.5 text-[13.5px]">
                          <span aria-hidden className="absolute inset-y-0 left-0 bg-signal/20" style={{ width: `${share}%` }} />
                          <span className="relative flex justify-between gap-3">
                            <span>{o}</span>
                            <span className="tabular-nums text-muted">{p.counts[i]} · {share}%</span>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <p className="mt-2 text-[12px] tabular-nums text-muted">{p.total} {p.total === 1 ? 'vote' : 'votes'}</p>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      <p className="text-[12.5px] text-muted">Readers vote once per poll and can change their vote while it is open. Answers cannot change once someone has voted.</p>
    </div>
  )
}
