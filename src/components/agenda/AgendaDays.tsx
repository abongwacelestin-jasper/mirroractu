import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { FormContext, ItemCard, MatchCard, WeatherStrip } from './cards'
import { Day, Entry, KINDS, KIND_LABEL, Kind, ORDER, dayDate, dayName, dayStart, groupDays, timeOf } from './model'
import { SourceLine } from './parts'
import { Tally, agendaCounts, daySummary } from './stats'
import type { Outcome } from '@/live/sportStats'
import { useSportAnalytics } from '@/live/sportStats'

/** A group longer than this opens with its first cards and a button for the rest. */
const GROUP_OPEN = 15
const GROUP_SHOWN = 12

/** The filter in the address (?show=sport&comp=…), so a filtered agenda can be shared and Back undoes it. */
export function useAgendaFilter(entries: Entry[]) {
  const [params, setParams] = useSearchParams()
  const kinds = KINDS.filter((k) => entries.some((e) => e.kind === k))
  const asked = params.get('show') as Kind | null
  const kind = asked && kinds.includes(asked) ? asked : null
  const groups = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; n: number }>()
    for (const e of entries) {
      if (e.kind !== kind || !e.group) continue
      const g = seen.get(e.group.id)
      if (g) g.n++
      else seen.set(e.group.id, { ...e.group, n: 1 })
    }
    return [...seen.values()]
  }, [entries, kind])
  const askedGroup = params.get('comp')
  const group = groups.length > 1 && groups.some((g) => g.id === askedGroup) ? askedGroup : null
  const set = (next: { kind: Kind | null; group?: string | null }) =>
    setParams(
      (p) => {
        const q = new URLSearchParams(p)
        q.delete('show')
        q.delete('comp')
        if (next.kind) q.set('show', next.kind)
        if (next.kind && next.group) q.set('comp', next.group)
        return q
      },
      { replace: true, preventScrollReset: true }
    )
  const shown = entries.filter((e) => (!kind || e.kind === kind) && (!group || e.group?.id === group))
  return { kinds, kind, groups: groups.length > 1 ? groups : [], group, set, shown }
}

const chip = 'inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-full border border-rule-strong px-3.5 py-1.5 text-[14.5px] font-semibold text-ink transition-colors duration-150 hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white sm:min-h-9'
const count = 'text-[12.5px] font-medium tabular-nums opacity-70'

/** Only the kinds that have entries are offered; with one kind there is nothing to choose and no bar. */
export function AgendaFilter({ entries, filter, zone }: { entries: Entry[]; filter: ReturnType<typeof useAgendaFilter>; zone: string }) {
  const { kinds, kind, groups, group, set } = filter
  const n = (k: Kind) => entries.filter((e) => e.kind === k).length
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-rule pb-4">
      <div className="grid min-w-0 gap-2.5">
        {kinds.length > 1 && (
          <div role="group" aria-label="Show by kind" className="-mx-[18px] flex gap-2 overflow-x-auto px-[18px] no-scrollbar sm:mx-0 sm:flex-wrap sm:px-0">
            <button type="button" aria-pressed={!kind} onClick={() => set({ kind: null })} className={chip}>
              Everything <span className={count}>{entries.length}</span>
            </button>
            {kinds.map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => set({ kind: k })} data-track={`agenda:show:${k}`} className={chip}>
                {KIND_LABEL[k]} <span className={count}>{n(k)}</span>
              </button>
            ))}
          </div>
        )}
        {groups.length > 0 && kind && (
          <div role="group" aria-label={`${KIND_LABEL[kind]}: show by competition`} className="-mx-[18px] flex gap-x-5 gap-y-1 overflow-x-auto px-[18px] no-scrollbar sm:mx-0 sm:flex-wrap sm:px-0">
            {[{ id: null as string | null, name: 'All competitions', n: n(kind) }, ...groups].map((g) => (
              <button
                key={g.id ?? 'all'}
                type="button"
                aria-pressed={group === g.id}
                onClick={() => set({ kind, group: g.id })}
                className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent text-[14.5px] font-semibold text-muted transition-colors duration-150 hover:text-ink aria-pressed:border-signal aria-pressed:text-ink sm:min-h-8"
              >
                {g.name} <span className={count}>{g.n}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="text-[13px] text-muted">{zone ? `Times are in ${zone} time, as your device sets it.` : 'Times are in your device’s time zone.'}</p>
    </div>
  )
}

/* ---------- The page's counts ---------- */

const kindsLine = (t: Tally) => t.kinds.map(([k, n]) => `${KIND_LABEL[k]} ${n}`).join(' · ')

/**
 * How much is ahead, counted from the entries on the page: today, tomorrow, the next seven days
 * and the fullest day, each split by kind. A figure of nothing is left out.
 */
export function AgendaCounts({ entries, now }: { entries: Entry[]; now: number }) {
  const c = useMemo(() => agendaCounts(entries, now), [entries, now])
  const cells: { label: string; n: number; sub: string }[] = []
  if (c.today.total) cells.push({ label: 'Today', n: c.today.total, sub: kindsLine(c.today) })
  if (c.tomorrow.total) cells.push({ label: 'Tomorrow', n: c.tomorrow.total, sub: kindsLine(c.tomorrow) })
  if (c.week.total) cells.push({ label: 'Next 7 days', n: c.week.total, sub: kindsLine(c.week) })
  if (c.busiest) {
    const name = dayName(c.busiest.day, now)
    cells.push({ label: 'Fullest day', n: c.busiest.n, sub: name === 'Today' || name === 'Tomorrow' ? name : `${name} ${dayDate(c.busiest.day, now)}` })
  }
  if (c.on) cells.push({ label: 'On now', n: c.on, sub: 'Started, as the source says or by the clock' })
  if (cells.length < 2) return null
  return (
    <section aria-labelledby="agenda-counts" className="mb-5">
      <h2 id="agenda-counts" className="sr-only">The agenda in figures</h2>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[6px] border border-rule-strong bg-rule-strong sm:grid-flow-col sm:auto-cols-fr sm:grid-cols-none">
        {cells.map((cell, i) => (
          <div key={cell.label} className={twMerge('flex min-w-0 items-center gap-3 bg-white px-3 py-2.5 sm:px-4', i === cells.length - 1 && cells.length % 2 === 1 && 'max-sm:col-span-2')}>
            <dd className="order-first text-[clamp(24px,2.4vw,32px)] font-bold leading-none tabular-nums tracking-[-0.03em]">{cell.n}</dd>
            <div className="min-w-0">
              <dt className="text-[13.5px] font-semibold leading-tight text-ink">{cell.label}</dt>
              <dd className="mt-0.5 text-[12.5px] leading-snug text-muted">{cell.sub}</dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  )
}

/* ---------- A day: its entries grouped by what they are ---------- */

type Group = { key: string; kind: Kind; name: string; entries: Entry[] }

/** The forecast first, then listings, polls and newsroom dates, then each competition by its first start. */
function groupsOf(entries: Entry[]): Group[] {
  const map = new Map<string, Group>()
  for (const e of entries) {
    const key = e.kind === 'sport' ? `sport:${e.group?.id ?? ''}` : e.kind
    const g = map.get(key)
    if (g) g.entries.push(e)
    else map.set(key, { key, kind: e.kind, name: e.kind === 'sport' ? e.group?.name ?? KIND_LABEL.sport : KIND_LABEL[e.kind], entries: [e] })
  }
  const first = (g: Group) => Math.min(...g.entries.map((e) => e.at))
  return [...map.values()].sort((a, b) => (a.kind === 'sport' && b.kind === 'sport' ? first(a) - first(b) || a.name.localeCompare(b.name) : (a.kind === 'weather' ? -1 : ORDER[a.kind]) - (b.kind === 'weather' ? -1 : ORDER[b.kind])))
}

const NOUN: Record<Exclude<Kind, 'sport' | 'weather'>, [string, string]> = { tv: ['listing', 'listings'], poll: ['poll closes', 'polls close'], newsroom: ['date', 'dates'] }
const cardGrid = 'grid gap-x-3 gap-y-3.5 md:grid-cols-2 xl:grid-cols-3'

function GroupBlock({ group, dayWord }: { group: Group; dayWord: string }) {
  const [all, setAll] = useState(false)
  const { entries } = group
  const comp = group.kind === 'sport' ? entries[0].match?.comp : undefined
  const summary = useMemo(() => (comp ? daySummary(comp, entries) : null), [comp, entries])
  const n = entries.length
  const shown = !all && n > GROUP_OPEN ? entries.slice(0, GROUP_SHOWN) : entries
  // "Premier League · Matchday 18" where every fixture shares it, else the competition's name.
  const title = entries.every((e) => e.label === entries[0].label) && group.kind === 'sport' ? entries[0].label : group.name
  const noun = group.kind === 'sport' ? (comp?.sport === 'football' || comp?.sport === 'rugby' || comp?.sport === 'cricket' ? ['match', 'matches'] : ['game', 'games']) : NOUN[group.kind as keyof typeof NOUN]
  const sources = entries.filter((e, i) => entries.findIndex((x) => x.source.name === e.source.name) === i)

  return (
    <section aria-label={`${title}, ${dayWord}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 className="text-[16px] font-bold leading-tight tracking-[-0.01em]">{title}</h3>
        <p className="text-[13px] tabular-nums text-muted">{`${n} ${noun[n === 1 ? 0 : 1]}`}</p>
        <p className="ml-auto flex flex-wrap gap-x-3">{sources.map((e) => <SourceLine key={e.source.name} e={e} />)}</p>
      </div>
      {summary && (summary.pick || summary.gap) && (
        <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-0.5 text-[13px] leading-snug text-muted">
          {summary.pick && (
            <div>
              <dt className="inline font-semibold text-ink">Pick of the day: </dt>
              <dd className="inline">{`${summary.pick.text}, ${summary.pickRule}.`}</dd>
            </div>
          )}
          {summary.gap && (
            <div>
              <dt className="inline font-semibold text-ink">Widest gap in the table: </dt>
              <dd className="inline">{`${summary.gap.text}.`}</dd>
            </div>
          )}
        </dl>
      )}
      <ul className={twMerge(cardGrid, 'mt-3.5')}>
        {shown.map((e) => (e.match ? <MatchCard key={e.id} e={e} pick={summary?.pick?.id === e.id} /> : <ItemCard key={e.id} e={e} wide={n === 1} />))}
      </ul>
      {shown.length < n && (
        <p className="mt-3">
          <button type="button" onClick={() => setAll(true)} data-track="agenda:day-more" className="inline-flex min-h-10 items-center rounded-full border border-rule-strong px-4 text-[14.5px] font-semibold transition-colors duration-150 hover:border-ink hover:bg-ink hover:text-white sm:min-h-9">
            {`Show ${n - shown.length} more: ${group.name}, ${dayWord}`}
          </button>
        </p>
      )}
    </section>
  )
}

function DaySection({ day, now, forecast }: { day: Day; now: number; forecast: Entry[] }) {
  const name = dayName(day.key, now)
  const date = dayDate(day.key, now)
  const weekday = name === 'Today' || name === 'Tomorrow' ? new Date(dayStart(day.key)).toLocaleDateString(undefined, { weekday: 'long' }) : ''
  const id = `day-${day.key}`
  const entries = useMemo(() => day.slots.flatMap((s) => s.entries), [day])
  const groups = useMemo(() => groupsOf(entries), [entries])
  const kinds = KINDS.map((k) => [k, entries.filter((e) => e.kind === k).length] as const).filter(([, n]) => n > 0)
  const timed = entries.filter((e) => !e.allDay && e.state !== 'postponed')
  const dayWord = name === 'Today' || name === 'Tomorrow' ? name.toLowerCase() : name

  return (
    <section aria-labelledby={id}>
      <div className="sticky top-[calc(90px+var(--safe-top))] z-[5] -mx-[18px] flex flex-wrap items-baseline gap-x-3.5 gap-y-0.5 border-b-2 border-ink bg-white px-[18px] pb-2 pt-2.5 sm:-mx-6 sm:px-6 lg:top-[82px] lg:mx-0 lg:px-0 xl:top-[calc(82px+var(--head-x))]">
        <h2 id={id} className="text-[clamp(24px,2.3vw,31px)] font-bold leading-none tracking-[-0.03em]">{name}</h2>
        <p className="text-[14px] text-muted">{weekday ? `${weekday} ${date}` : date}</p>
        <p className="ml-auto text-[13px] text-muted">
          {kinds.map(([k, n], i) => (
            <span key={k} className="whitespace-nowrap">
              {i > 0 && <span aria-hidden="true"> · </span>}
              {KIND_LABEL[k]} <span className="tabular-nums">{n}</span>
            </span>
          ))}
          {timed.length > 1 && <span className="whitespace-nowrap tabular-nums max-sm:hidden">{`, first start ${timeOf(timed[0].at)}, last ${timeOf(timed[timed.length - 1].at)}`}</span>}
        </p>
      </div>
      <div className="grid gap-y-5 pt-3.5">
        {groups.map((g) =>
          g.kind === 'weather' ? (
            <div key={g.key} className="grid gap-y-2">
              {g.entries.map((e) => <WeatherStrip key={e.id} e={e} forecast={forecast} />)}
            </div>
          ) : (
            <GroupBlock key={g.key} group={g} dayWord={dayWord} />
          )
        )}
      </div>
    </section>
  )
}

/** Asks for one competition's analytics (shared and cached by the sport module) and hands on each team's form. */
function FormSource({ compId, report }: { compId: string; report: (compId: string, forms: Map<string, Outcome[]>) => void }) {
  const { data } = useSportAnalytics(compId)
  useEffect(() => {
    if (data) report(compId, new Map(data.teams.map((t) => [t.team, t.form])))
  }, [compId, data, report])
  return null
}

/**
 * Each competition's recent form, asked for once for the whole page (the lead and every card read
 * it). Until the analytics answer, cards simply have no form chips.
 */
export function AgendaForms({ entries, children }: { entries: Entry[]; children: React.ReactNode }) {
  const key = [...new Set(entries.flatMap((e) => (e.match ? [e.match.comp.id] : [])))].join('|')
  const compIds = useMemo(() => (key ? key.split('|') : []), [key])
  const [forms, setForms] = useState<Map<string, Map<string, Outcome[]>>>(() => new Map())
  const report = useCallback((compId: string, f: Map<string, Outcome[]>) => setForms((prev) => new Map(prev).set(compId, f)), [])
  return (
    <FormContext.Provider value={forms}>
      {compIds.map((id) => <FormSource key={id} compId={id} report={report} />)}
      {children}
    </FormContext.Provider>
  )
}

/** The agenda itself: a section per day, each day's entries grouped by competition or kind and laid out as cards. */
export function AgendaDays({ entries, now, between }: { entries: Entry[]; now: number; /** Shown once in the flow, after the first day (after the second when the first is short). */ between?: React.ReactNode }) {
  const days = useMemo(() => groupDays(entries), [entries])
  const forecast = useMemo(() => entries.filter((e) => e.weather), [entries])
  const after = days.length > 1 && days[0].count < 4 ? 1 : 0
  return (
    <div className="grid gap-y-7 lg:gap-y-9">
      {days.map((d, i) => (
        <React.Fragment key={d.key}>
          <DaySection day={d} now={now} forecast={forecast} />
          {/* Centred in the page's own column; takes no room at all when the slot renders nothing. */}
          {between && i === after && <div className="flex justify-center empty:hidden">{between}</div>}
        </React.Fragment>
      ))}
    </div>
  )
}

/** While the first answers are on their way: the shape of a day, not a spinner. */
export function AgendaSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="border-b-2 border-ink pb-2 pt-2.5">
        <div className="shimmer h-7 w-32 rounded bg-paper" />
      </div>
      <div className="shimmer mt-4 h-4 w-48 rounded bg-paper" />
      <div className={twMerge(cardGrid, 'mt-3.5')}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={twMerge('flex h-[88px] items-start justify-between gap-3 rounded-[6px] border border-rule px-3 py-3.5', i > 2 && 'max-sm:hidden')}>
            <div className="shimmer size-9 rounded-full bg-paper" />
            <div className="grid flex-1 gap-2">
              <div className="shimmer h-4 w-9/12 rounded bg-paper" />
              <div className="shimmer h-3 w-5/12 rounded bg-paper" />
            </div>
            <div className="shimmer size-9 rounded-full bg-paper" />
          </div>
        ))}
      </div>
    </div>
  )
}
