/**
 * The dashboard's Security page, for administrators: how things stand right now, what the API
 * turned away and where it came from, staff and reader sign-in, scanners, what the paid services
 * have used today, the networks that are blocked, the alerts that went out and the latest of the
 * audit log.
 *
 * Every number is counted by the API itself (server/src/security). Networks are shown as ranges
 * (203.0.113.0/24), never as one person's address: that is all the server keeps.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Ban, BellRing, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react'
import { Link } from 'react-router-dom'

import { ApiError, api } from '@/lib/api'
import { adminPath } from '@/lib/target'
import { useLive } from './live'
import { Btn, ConfirmBtn, Drawer, Field, Kpi, Notice, Panel, Pill, RankBars, Segmented, ago, inputClass, when } from './ui'
import { ACTION } from './views'

/* ---------- What the API sends (server/src/security/queries.ts, routes.ts) ---------- */

type Range = '24h' | '7d'
type Net = { network: string; country: string | null; count: number; last_at: string; blocked: boolean; kinds?: Record<string, number> }
type AuditEntry = { id: number; at: string; action: string; target: string | null; detail: any; user_name: string | null }
type Block = { id: number; network: string; scope: 'writes' | 'all'; note: string; country: string | null; created_at: string; expires_at: string | null; by: string | null }
type Staff = { failed: number; paused: number; signedIn: number; newDevice: number; newCountry: number; codeSent: number; codeOk: number; codeFailed: number }
type Readers = { requests: number; wrongCodes: number; wrongLinks: number }
type Overview = {
  generatedAt: string
  status: { level: 'quiet' | 'elevated' | 'attack'; reasons: string[] }
  lastHour: { refused: number; ordinary: number }
  totals: { '24h': number; '7d': number; networks24h: number }
  byKind: Record<Range, Record<string, number>>
  hours: { hour: string; value: number }[]
  days: { day: string; value: number }[]
  routes: Record<Range, { route: string; kind: string; count: number }[]>
  networks: Record<Range, Net[]>
  staff: Record<Range, Staff> & { networks: Net[]; recent: AuditEntry[] }
  readers: Record<Range, Readers> & { bursts: { hour: string; network: string; country: string | null; count: number; blocked: boolean }[] }
  probes: Record<Range, { family: string; count: number }[]> & { networks: Net[] }
  budgets: { id: string; label: string; unit: string; note: string; used: number; limit: number; percent: number }[]
  blocks: { live: Block[]; ended: { id: number; network: string; scope: string; note: string; created_at: string; ended_at: string; removed: boolean; by: string | null }[] }
  alerts: { id: number; at: string; kind: string; title: string; detail: { summary?: string } | null; mailed: boolean; recipients: number }[]
  audit: AuditEntry[]
  you: { network: string | null; country: string | null }
  alerting: { on: boolean; why: string; to: string; digest: string }
}

/* ---------- Words ---------- */

const KIND: Record<string, [label: string, what: string]> = {
  ratelimit: ['Rate limit reached', 'Too many requests from one network in a short time'],
  blocked: ['Blocked network', 'From a network an administrator blocked'],
  probe: ['Scanner path', 'An address that does not exist here and that scanners try everywhere'],
  'gateway.refused': ['Dashboard API from outside', 'Sign-in or dashboard addresses asked for without coming through the dashboard'],
  'origin.refused': ['Not from our pages', 'A change sent from somewhere other than our own site'],
  'body.too_large': ['Too large', 'More data than the API accepts'],
}
const LEVEL = {
  quiet: { word: 'Quiet', line: 'Nothing unusual. The limits are holding and nobody is pushing against them.', Icon: ShieldCheck, dot: 'bg-[#6fcf8a]', tone: 'good' },
  elevated: { word: 'Elevated', line: 'Something stands out. Worth a look; the site is still protected.', Icon: ShieldQuestion, dot: 'bg-dew', tone: 'warn' },
  attack: { word: 'Under attack', line: 'Someone is pushing hard against the site right now.', Icon: ShieldAlert, dot: 'bg-signal', tone: 'signal' },
} as const

const num = (n: number) => n.toLocaleString('en-GB')
const RANGE_WORDS: Record<Range, string> = { '24h': 'the last 24 hours', '7d': 'the last 7 days' }
let regionNames: Intl.DisplayNames | null = null
try {
  regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
} catch {
  /* an old browser: the code is shown instead */
}
const country = (code: string | null) => (code ? regionNames?.of(code) ?? code : 'Country not known')
const hourLabel = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const until = (iso: string | null) => {
  if (!iso) return 'Until removed'
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000))
  return mins < 60 ? `${mins} min left` : mins < 2880 ? `${Math.round(mins / 60)} h left` : `${Math.round(mins / 1440)} d left`
}

/* ---------- Small pieces ---------- */

/**
 * Bars for one series over hours or days, in the dashboard's chart style (see DayBars in ui.tsx):
 * one hue, bars on a baseline, the peak labelled, each bar reachable by keyboard with its value,
 * and the same numbers as a table underneath.
 */
function Bars({ data, label }: { data: { key: string; label: string; value: number }[]; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  const peak = data.reduce((a, b) => (b.value > a.value ? b : a), data[0])
  return (
    <figure>
      <div className="flex h-[170px] items-end gap-[2px] border-b border-ink/30 pt-6 sm:gap-[3px]" role="img" aria-label={`${label}. Peak ${num(peak.value)} at ${peak.label}.`}>
        {data.map((d) => (
          <div key={d.key} className="group relative flex h-full min-w-0 flex-1 items-end outline-none" tabIndex={0} aria-label={`${d.label}: ${num(d.value)}`}>
            <div className="bar-up w-full rounded-t-[3px] bg-ink transition-colors duration-100 group-hover:bg-signal group-focus-visible:bg-signal" style={{ height: `${Math.max(d.value ? 2 : 0, (d.value / max) * 100)}%` }} />
            {d === peak && d.value > 0 && <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11.5px] font-semibold tabular-nums" style={{ bottom: `calc(${(d.value / max) * 100}% + 4px)` }}>{num(d.value)}</span>}
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap bg-ink px-2 py-1 text-[12px] text-white group-hover:block group-focus-visible:block">
              {d.label}: <b className="tabular-nums">{num(d.value)}</b>
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11.5px] text-muted">
        <span>{data[0].label}</span>
        <span>{data[Math.floor(data.length / 2)].label}</span>
        <span>{data[data.length - 1].label}</span>
      </div>
      <details className="mt-2 text-[13px]">
        <summary className="cursor-pointer text-muted hover:text-ink">Show as a table</summary>
        <table className="mt-2 w-full max-w-[320px] border-collapse tabular-nums">
          <tbody>{data.map((d) => <tr key={d.key} className="border-t border-rule"><td className="py-1">{d.label}</td><td className="py-1 text-right">{num(d.value)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}

/** A small labelled figure inside a panel. */
function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warn' }) {
  return (
    <div className="min-w-0 border-l-2 border-ink/15 pl-3">
      <p className={`text-[24px] font-extrabold leading-none tracking-[-0.03em] tabular-nums ${tone === 'warn' && value > 0 ? 'text-[#a8300f]' : ''}`}>{num(value)}</p>
      <p className="mt-1 text-[12.5px] leading-snug text-muted">{label}</p>
    </div>
  )
}

const Quiet = ({ children }: { children: React.ReactNode }) => <p className="text-[14px] text-muted">{children}</p>

/** Networks, most refused first, each with a way to block it. */
function Networks({ rows, empty, unit, onBlock }: { rows: Net[]; empty: string; unit: string; onBlock: (network: string) => void }) {
  if (!rows.length) return <Quiet>{empty}</Quiet>
  return (
    <ol>
      {rows.map((n) => (
        <li key={n.network} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-rule py-2.5 first:border-t-0 first:pt-0">
          <span className="min-w-0 flex-1 basis-[190px]">
            <span className="block break-all font-mono text-[13.5px] font-semibold">{n.network}</span>
            <span className="block text-[12.5px] text-muted">
              {country(n.country)} · last {ago(n.last_at)}
              {n.kinds && Object.keys(n.kinds).length > 0 && <> · {Object.entries(n.kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${(KIND[k]?.[0] ?? k).toLowerCase()} ${num(v)}`).join(', ')}</>}
            </span>
          </span>
          <span className="flex flex-none items-center gap-3">
            <span className="text-right text-[13.5px] tabular-nums"><b className="font-semibold">{num(n.count)}</b> <span className="text-muted">{unit}</span></span>
            {n.blocked ? <Pill tone="ink"><Ban className="size-3" aria-hidden="true" /> Blocked</Pill> : <Btn size="sm" tone="line" onClick={() => onBlock(n.network)} aria-label={`Block ${n.network}`}>Block</Btn>}
          </span>
        </li>
      ))}
    </ol>
  )
}

function AuditList({ entries, empty }: { entries: AuditEntry[]; empty: string }) {
  if (!entries.length) return <div className="px-4 pb-5 sm:px-5"><Quiet>{empty}</Quiet></div>
  return (
    <ol>
      {entries.map((e) => (
        <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 border-t border-rule px-4 py-2.5 sm:px-5">
          <span className="min-w-0">
            <span className="block text-[14px]"><b className="font-semibold">{e.user_name ?? 'System'}</b> · {ACTION[e.action] ?? e.action}{(e.action === 'login.failed' || e.action.startsWith('login.new')) && <Pill tone="warn" className="ml-2">Check</Pill>}</span>
            <span className="block truncate text-[12.5px] text-muted">{e.detail?.headline ?? e.detail?.text ?? e.detail?.email ?? ([e.detail?.device, e.detail?.country && country(e.detail.country), e.detail?.network].filter(Boolean).join(' · ') || (e.target ?? ''))}</span>
          </span>
          <span className="whitespace-nowrap text-right text-[12px] tabular-nums text-muted">{when(e.at)}</span>
        </li>
      ))}
    </ol>
  )
}

/** One paid service: used against today's budget, with the 80% mark. The words carry the state. */
function Meter({ b }: { b: Overview['budgets'][number] }) {
  const pct = Math.min(100, b.percent)
  const state = b.percent >= 100 ? 'Used up' : b.percent >= 80 ? 'Over 80%' : 'Within budget'
  return (
    <li className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[14.5px] font-semibold">{b.label}</span>
        <Pill tone={b.percent >= 100 ? 'signal' : b.percent >= 80 ? 'warn' : 'good'}>{state}</Pill>
      </div>
      <div className="relative mt-2 h-2 bg-paper-2" role="meter" aria-valuemin={0} aria-valuemax={b.limit} aria-valuenow={Math.min(b.used, b.limit)} aria-label={`${b.label}: ${num(b.used)} of ${num(b.limit)} ${b.unit} used today`}>
        <div className={`h-full rounded-r-[3px] ${b.percent >= 100 ? 'bg-signal' : 'bg-ink'}`} style={{ width: `${pct}%` }} />
        <span aria-hidden="true" className="absolute -top-1 bottom-[-4px] left-[80%] w-px bg-ink/40" />
      </div>
      <p className="mt-1.5 text-[12.5px] text-muted"><b className="font-semibold tabular-nums text-ink">{num(b.used)}</b> of {num(b.limit)} {b.unit} today ({Math.round(b.percent)}%){b.note && <> · {b.note}</>}</p>
    </li>
  )
}

/* ---------- Blocking a network ---------- */

const DURATIONS: [string, string][] = [['1', '1 hour'], ['24', '24 hours'], ['168', '7 days'], ['0', 'Until removed']]

function BlockForm({ start, you, onDone, onClose }: { start: string; you: string | null; onDone: (network: string) => void; onClose: () => void }) {
  const [target, setTarget] = useState(start)
  const [hours, setHours] = useState('24')
  const [scope, setScope] = useState<'writes' | 'all'>('writes')
  const [note, setNote] = useState('')
  const [own, setOwn] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!start) input.current?.focus()
  }, [start])
  // The same network as this administrator's own: say so before the server has to.
  const mine = !!you && (target.trim() === you || (you.endsWith('.0/24') && target.trim().startsWith(you.slice(0, -4)) && /^\d+\.\d+\.\d+\.\d+(\/(24|32))?$/.test(target.trim())))
  const needsConfirm = own || mine

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await api<{ network: string }>('/admin/security/blocks', { body: { target: target.trim(), hours: hours === '0' ? null : Number(hours), scope, note: note.trim(), confirm: needsConfirm ? confirm : undefined } })
      onDone(r.network)
    } catch (err) {
      const e2 = err as ApiError
      if (e2.status === 409) setOwn(true)
      setError(e2.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 pb-2">
      <p className="text-[13.5px] text-muted">The API refuses requests from this network until the time runs out. It stops by itself; nothing to remember.</p>
      <Field label="Address or network" hint="One address (203.0.113.7), a /24 network (203.0.113.0/24) or an IPv6 /64. Nothing wider: that belongs in Cloudflare.">
        <input ref={input} value={target} onChange={(e) => { setTarget(e.target.value); setOwn(false); setConfirm(false) }} required maxLength={60} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="203.0.113.0/24" className={`${inputClass} font-mono`} />
      </Field>
      <div>
        <span className="mb-1.5 block text-[13px] font-semibold">For how long</span>
        <Segmented label="For how long" value={hours} onChange={setHours} options={DURATIONS} />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold">What is refused</legend>
        {([['writes', 'Changes only', 'Signing in, commenting, forms and votes are refused. Reading still works, slowly. Right for most cases: a network can hold innocent readers too.'], ['all', 'Everything', 'Every request to the API is refused. For a network that is hammering the site.']] as const).map(([id, label, hint]) => (
          <label key={id} className={`mb-2 flex cursor-pointer gap-3 border px-3.5 py-3 ${scope === id ? 'border-ink bg-white' : 'border-ink/20 bg-white/60'}`}>
            <input type="radio" name="scope" checked={scope === id} onChange={() => setScope(id)} className="mt-1 size-4 flex-none accent-ink" />
            <span><span className="block text-[14.5px] font-semibold">{label}</span><span className="block text-[12.5px] text-muted">{hint}</span></span>
          </label>
        ))}
      </fieldset>
      <Field label="Note" hint="Why, for whoever looks later. Kept in the audit log.">
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Guessing staff passwords" className={inputClass} />
      </Field>
      {needsConfirm && (
        <label className="flex cursor-pointer gap-3 border-l-[3px] border-[#b3261e] bg-[#fdecea] px-3.5 py-3 text-[13.5px]">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 size-[18px] flex-none accent-ink" />
          <span><b>This is the network you are on right now.</b> Blocking it also refuses you, and anyone sharing it, on the public site. The dashboard keeps working while you are signed in, so you can undo it. Tick to block it anyway.</span>
        </label>
      )}
      {error && !(own && !confirm) && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Btn type="submit" tone="solid" disabled={busy || !target.trim() || (needsConfirm && !confirm)}><Ban className="size-4" aria-hidden="true" /> {busy ? 'Blocking…' : 'Block'}</Btn>
        <Btn tone="ghost" onClick={onClose}>Cancel</Btn>
      </div>
    </form>
  )
}

/* ---------- The page ---------- */

export function Security() {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const [range, setRange] = useState<Range>('24h')
  const [blocking, setBlocking] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [testing, setTesting] = useState(false)

  const load = useCallback(() => {
    api<Overview>('/admin/security').then((d) => (setData(d), setError(''))).catch((e: ApiError) => setError(e.message))
  }, [])
  useEffect(load, [load])
  // Loaded again when the API records something new (at most every five seconds), and every minute regardless.
  useLive(['security', 'audit'], load, 5000)
  useEffect(() => {
    const t = window.setInterval(load, 60000)
    return () => window.clearInterval(t)
  }, [load])

  const chart = useMemo(() => {
    if (!data) return []
    return range === '24h' ? data.hours.map((h) => ({ key: h.hour, label: hourLabel(h.hour), value: h.value })) : data.days.map((d) => ({ key: d.day, label: dayLabel(d.day), value: d.value }))
  }, [data, range])

  if (error && !data) return <Notice kind="error">{error}</Notice>
  if (!data) return <div className="grid gap-4"><div className="shimmer h-[150px] bg-paper-2" /><div className="shimmer h-[320px] bg-paper-2" /></div>

  const level = LEVEL[data.status.level]
  const words = RANGE_WORDS[range]
  const total = data.totals[range]
  const staff = data.staff[range]
  const readers = data.readers[range]
  const kinds = Object.entries(data.byKind[range]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
  const hasCode = data.staff['7d'].codeSent + data.staff['7d'].codeOk + data.staff['7d'].codeFailed > 0

  const unblock = async (b: Block) => {
    try {
      await api(`/admin/security/blocks/${b.id}`, { method: 'DELETE' })
      setNotice({ kind: 'ok', text: `${b.network} is no longer blocked.` })
      load()
    } catch (e) {
      setNotice({ kind: 'error', text: (e as ApiError).message })
    }
  }
  const testAlert = async () => {
    setTesting(true)
    try {
      const r = await api<{ mailed: boolean; recipients: number }>('/admin/security/alerts/test', { method: 'POST', body: {} })
      setNotice({ kind: 'ok', text: r.mailed ? `Test alert sent to ${r.recipients} ${r.recipients === 1 ? 'address' : 'addresses'}. It is also listed under Alerts.` : 'Test alert listed under Alerts. It was not emailed: alert emails are off.' })
      load()
    } catch (e) {
      setNotice({ kind: 'error', text: (e as ApiError).message })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {/* How things stand */}
      <section aria-labelledby="security-status" className="bg-ink px-5 py-5 text-white sm:px-7 sm:py-6">
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
          <div className="min-w-0 flex-1 basis-[260px]">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-mirror">Right now · checked {ago(data.generatedAt)}</p>
            <h2 id="security-status" className="mt-1.5 flex items-center gap-3 text-[34px] font-extrabold leading-none tracking-[-0.035em] sm:text-[40px]">
              <span aria-hidden="true" className={`size-3.5 flex-none rounded-full ${level.dot} ${data.status.level === 'attack' ? 'motion-safe:animate-pulse' : ''}`} />
              {level.word}
            </h2>
            <div role="status" className="mt-3 max-w-[62ch] text-[14.5px] leading-relaxed text-mirror-light">
              {data.status.reasons.length === 0 ? <p>{level.line}</p> : (
                <ul className="grid gap-1">
                  {data.status.reasons.map((r) => <li key={r} className="flex gap-2"><span aria-hidden="true" className="mt-[9px] size-1 flex-none rounded-full bg-signal" /><span className="first-letter:uppercase">{r}.</span></li>)}
                </ul>
              )}
            </div>
          </div>
          <dl className="grid flex-none grid-cols-2 gap-x-7 gap-y-1 text-[13px] text-mirror">
            <div><dt>Refused, last hour</dt><dd className="text-[26px] font-extrabold leading-tight tracking-[-0.03em] tabular-nums text-white">{num(data.lastHour.refused)}</dd></div>
            <div><dt>An ordinary hour</dt><dd className="text-[26px] font-extrabold leading-tight tracking-[-0.03em] tabular-nums text-white">{num(data.lastHour.ordinary)}</dd></div>
          </dl>
        </div>
      </section>

      {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Requests refused, 24 hours" value={data.totals['24h']} note={`${num(data.totals['7d'])} in 7 days`} trend={data.hours.map((h) => h.value)} dark />
        <Kpi label="Networks refused, 24 hours" value={data.totals.networks24h} note="Distinct /24 and /64 ranges" />
        <Kpi label="Wrong staff passwords, 24 hours" value={data.staff['24h'].failed} note={data.staff['24h'].paused ? `Sign-in paused ${num(data.staff['24h'].paused)} ${data.staff['24h'].paused === 1 ? 'time' : 'times'}` : 'Sign-in never paused'} />
        <Kpi label="Networks blocked now" value={data.blocks.live.length} note={data.blocks.live.length ? 'Listed below' : 'None'} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Period" value={range} onChange={setRange} options={[['24h', 'Last 24 hours'], ['7d', 'Last 7 days']]} />
        <Btn tone="line" size="sm" onClick={() => setBlocking('')}><Ban className="size-4" aria-hidden="true" /> Block a network</Btn>
      </div>

      {/* What was refused */}
      <Panel kicker={`Requests the API turned away, ${range === '24h' ? 'hour by hour' : 'day by day (UTC)'}`} title="Blocked requests">
        {total === 0 ? <Quiet>No blocked requests in {words}.</Quiet> : (
          <div className="grid gap-7 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <Bars data={chart} label={`Requests refused in ${words}`} />
            <div className="grid content-start gap-6">
              <div>
                <h3 className="mb-2.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Why they were refused</h3>
                <ul className="grid gap-2">
                  {kinds.map(([k, v]) => (
                    <li key={k} className="flex items-baseline justify-between gap-3 text-[13.5px]">
                      <span className="min-w-0"><span className="font-semibold">{KIND[k]?.[0] ?? k}</span><span className="block text-[12px] text-muted">{KIND[k]?.[1]}</span></span>
                      <span className="flex-none font-semibold tabular-nums">{num(v)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel kicker={`Where in the API, ${words}`} title="By route">
          <RankBars unit="refused" empty={`No blocked requests in ${words}.`} rows={data.routes[range].map((r) => ({ key: `${r.kind}|${r.route}`, label: `${r.route} · ${(KIND[r.kind]?.[0] ?? r.kind).toLowerCase()}`, value: r.count }))} />
        </Panel>
        <Panel kicker={`Networks refused most, ${words}`} title="Where it comes from">
          <Networks rows={data.networks[range]} unit="refused" empty={`No network was refused in ${words}.`} onBlock={setBlocking} />
        </Panel>
      </div>

      {/* Sign-in */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel kicker={`The dashboard, ${words}`} title="Staff sign-in">
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
            <Stat label="Signed in" value={staff.signedIn} />
            <Stat label="Wrong passwords" value={staff.failed} tone="warn" />
            <Stat label="Sign-in paused" value={staff.paused} tone="warn" />
            <Stat label="New device or country" value={staff.newDevice + staff.newCountry} tone="warn" />
          </div>
          {hasCode && (
            <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-rule pt-4 sm:grid-cols-4">
              <Stat label="Codes emailed" value={staff.codeSent} />
              <Stat label="Codes accepted" value={staff.codeOk} />
              <Stat label="Wrong codes" value={staff.codeFailed} tone="warn" />
            </div>
          )}
          <h3 className="mb-2 mt-6 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Wrong passwords came from · 7 days</h3>
          <Networks rows={data.staff.networks} unit="wrong" empty="No wrong staff passwords in the last 7 days." onBlock={setBlocking} />
          <h3 className="mb-1 mt-6 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Latest · 7 days</h3>
          <div className="-mx-4 sm:-mx-5"><AuditList entries={data.staff.recent} empty="No sign-ins recorded in the last 7 days." /></div>
        </Panel>

        <div className="grid content-start gap-5">
          <Panel kicker={`Reader accounts, ${words}`} title="Reader sign-in">
            <div className="grid grid-cols-3 gap-x-4">
              <Stat label="Sign-in emails asked for" value={readers.requests} />
              <Stat label="Wrong codes" value={readers.wrongCodes} tone="warn" />
              <Stat label="Dead or used links" value={readers.wrongLinks} />
            </div>
            <h3 className="mb-2 mt-6 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Bursts · 7 days</h3>
            {data.readers.bursts.length === 0 ? <Quiet>No network asked for ten or more sign-in emails within an hour in the last 7 days.</Quiet> : (
              <ol>
                {data.readers.bursts.map((b) => (
                  <li key={b.hour + b.network} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-rule py-2.5 first:border-t-0 first:pt-0">
                    <span className="min-w-0 flex-1 basis-[190px]"><span className="block break-all font-mono text-[13.5px] font-semibold">{b.network}</span><span className="block text-[12.5px] text-muted">{country(b.country)} · in the hour from {when(b.hour)}</span></span>
                    <span className="flex flex-none items-center gap-3">
                      <span className="text-[13.5px] tabular-nums"><b className="font-semibold">{num(b.count)}</b> <span className="text-muted">emails</span></span>
                      {b.blocked ? <Pill tone="ink"><Ban className="size-3" aria-hidden="true" /> Blocked</Pill> : <Btn size="sm" tone="line" onClick={() => setBlocking(b.network)} aria-label={`Block ${b.network}`}>Block</Btn>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel kicker={`Looking for software we do not run, ${words}`} title="Scanners">
            <RankBars unit="requests" empty={`No scanner requests reached the API in ${words}.`} rows={data.probes[range].map((p) => ({ key: p.family, label: p.family, value: p.count }))} />
            <h3 className="mb-2 mt-6 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Came from · 7 days</h3>
            <Networks rows={data.probes.networks} unit="requests" empty="No scanner was seen in the last 7 days." onBlock={setBlocking} />
          </Panel>
        </div>
      </div>

      {/* Blocks */}
      <Panel kicker="Refused by the API until the time runs out" title="Blocked networks" action={<Btn tone="solid" size="sm" onClick={() => setBlocking('')}><Ban className="size-4" aria-hidden="true" /> Block a network</Btn>}>
        {data.blocks.live.length === 0 ? <Quiet>No network is blocked.</Quiet> : (
          <ol>
            {data.blocks.live.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule py-3 first:border-t-0 first:pt-0">
                <span className="min-w-0 flex-1 basis-[220px]">
                  <span className="flex flex-wrap items-center gap-2"><span className="break-all font-mono text-[14px] font-semibold">{b.network}</span><Pill tone={b.scope === 'all' ? 'signal' : 'neutral'}>{b.scope === 'all' ? 'Everything' : 'Changes only'}</Pill>{data.you.network === b.network && <Pill tone="warn">Your network</Pill>}</span>
                  <span className="block text-[12.5px] text-muted">{until(b.expires_at)} · blocked {ago(b.created_at)}{b.by && <> by {b.by}</>}{b.country && <> · {country(b.country)}</>}</span>
                  {b.note && <span className="block text-[13px]">{b.note}</span>}
                </span>
                <ConfirmBtn label="Unblock" question={`Unblock ${b.network}?`} tone="line" onConfirm={() => unblock(b)} />
              </li>
            ))}
          </ol>
        )}
        {data.blocks.ended.length > 0 && (
          <details className="mt-4 text-[13px]">
            <summary className="cursor-pointer text-muted hover:text-ink">Ended blocks ({data.blocks.ended.length})</summary>
            <ul className="mt-2">
              {data.blocks.ended.map((b) => <li key={b.id} className="flex flex-wrap justify-between gap-x-4 border-t border-rule py-1.5"><span className="break-all font-mono">{b.network}</span><span className="text-muted">{b.removed ? 'Unblocked' : 'Ran out'} {ago(b.ended_at)}{b.note && ` · ${b.note}`}</span></li>)}
            </ul>
          </details>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Budgets */}
        <Panel kicker="Used today against the day’s budget" title="Paid services">
          {data.budgets.length === 0 ? <Quiet>No paid or metered service is connected.</Quiet> : <ul className="grid gap-5">{data.budgets.map((b) => <Meter key={b.id} b={b} />)}</ul>}
        </Panel>

        {/* Alerts */}
        <Panel kicker={data.alerting.on ? `Emailed to ${data.alerting.to}` : 'Shown here only'} title="Alerts" action={<Btn tone="line" size="sm" disabled={testing} onClick={testAlert}><BellRing className="size-4" aria-hidden="true" /> {testing ? 'Sending…' : 'Send a test'}</Btn>}>
          <p className="mb-3 text-[13px] text-muted">
            {data.alerting.on ? 'An email goes out when staff sign-in is paused, when staff sign in from a new device or country, on a spike of refused requests or scanners, and when a paid service passes 80% and 100% of its budget. At most one an hour of each kind.' : data.alerting.why}
            {data.alerting.digest && ` ${data.alerting.digest}.`}
          </p>
          {data.alerts.length === 0 ? <Quiet>No alert has been raised.</Quiet> : (
            <ol>
              {data.alerts.map((a) => (
                <li key={a.id} className="border-t border-rule py-2.5 first:border-t-0">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="text-[14px] font-semibold">{a.title}</span><span className="whitespace-nowrap text-[12px] tabular-nums text-muted">{when(a.at)}</span></span>
                  {a.detail?.summary && <span className="block text-[12.5px] text-muted">{a.detail.summary}</span>}
                  <span className="mt-1 block"><Pill tone={a.mailed ? 'good' : 'neutral'}>{a.mailed ? `Emailed to ${a.recipients}` : 'Not emailed'}</Pill></span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      {/* Audit log */}
      <Panel kicker="The latest 30 entries" title="Audit log" flush action={<Link to={adminPath('audit')} className="text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-4">The whole log</Link>}>
        <AuditList entries={data.audit} empty="Nothing recorded yet." />
      </Panel>

      <details className="border-l-[3px] border-ink/20 bg-white px-4 py-3 text-[13.5px]">
        <summary className="cursor-pointer font-semibold">What this page can and cannot see</summary>
        <div className="mt-2 grid max-w-[78ch] gap-2 text-muted">
          <p>It counts what the API itself answers: its rate limits, refused origins, sign-in attempts, blocked networks, and scanner paths under <span className="font-mono">/api/</span>.</p>
          <p>It does not see what is stopped before the API: requests the web server in front refuses with its own, wider rate limit, hidden files and file types it never serves, and page addresses such as <span className="font-mono">/wp-admin</span> (those get the app’s own “page not found”). Where the domain goes through Cloudflare, its Security Events list those, and an attack too large for the API to count is stopped there.</p>
          <p>Addresses are kept as networks (an IPv4 /24, an IPv6 /64) for 30 days, with the country when Cloudflare supplies it. No full address and no email is stored with them.</p>
        </div>
      </details>

      <Drawer open={blocking !== null} onClose={() => setBlocking(null)} title="Block a network">
        {blocking !== null && <BlockForm key={blocking} start={blocking} you={data.you.network} onClose={() => setBlocking(null)} onDone={(network) => { setBlocking(null); setNotice({ kind: 'ok', text: `${network} is blocked.` }); load() }} />}
      </Drawer>
    </div>
  )
}
