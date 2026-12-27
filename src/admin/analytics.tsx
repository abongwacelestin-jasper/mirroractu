/**
 * The dashboard's Analytics area: who came, from where, what they read and did, and whether they
 * came back. One set of filters (dates, country, device, source, desk, kind of page) applies to
 * every view and lives in the address, so a view can be sent to a colleague as a link.
 *
 * Views: Overview, Audience, Acquisition, Content, Engagement, Retention, Right now, and the two
 * screens that were here before: Visits (one visit at a time) and Explore (every click and
 * search, with its detail). /engagement and /visits open here as they always did.
 *
 * Every figure is counted by our own API from readers who allowed "Readership measurement"
 * (server/src/analytics). Nothing here is a sample: a period with nothing measured says so, and
 * a measurement that began recently says since when.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, X } from 'lucide-react'
import { useParams, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { CATEGORIES } from '@/data'
import { COUNTRIES } from '@/data/geo'
import { ApiError, api } from '@/lib/api'
import { HAS_SITE_LINK, SITE_URL } from '@/lib/target'
import { CohortTable, Funnel, PartsBar, Rank, Ranking, Refreshing, Settle, Skeleton, StackedColumns, Tile, TimeChart, TimePoint, compact, duration, num, percent } from './charts'
import { Engagement, HeatMap } from './engagement'
import { useLive, usePresence } from './live'
import { Empty, Notice, Panel, Segmented, inputClass } from './ui'
import { mondayOf } from '@/lib/trackCore'
import { Visits } from './visits'

/* ---------- What the API sends (server/src/analytics/routes.ts) ---------- */

type Row = { day?: string; key: string; visits: number; uniques: number; newVisitors: number; pageviews: number; engagedVisits: number; seconds: number; n: number }
type Totals = Omit<Row, 'key' | 'day'> & { uniquesEstimated: number }
type Summary = { range: { from: string; to: string }; previous: { from: string; to: string } | null; unit: 'day' | 'hour'; from: 'events' | 'totals'; includesToday: boolean; totals: Totals; previousTotals: Totals | null; change: Record<'visits' | 'uniques' | 'pageviews' | 'newVisitors' | 'engagedVisits' | 'seconds', number | null>; series: Row[]; previousSeries: Row[] | null }
type Breakdowns = { rows: Record<string, Row[]>; from: 'events' | 'totals' }
type Meta = { today: string; eventsFrom: string; retentionDays: number; firstDay: string | null; since: Record<string, string>; actions: { id: string; name: string; sent: boolean }[] }
type Cohorts = { cohorts: { cohort: string; size: number; weeks: (number | null)[] }[] }
type Realtime = { at: string; minutes: { at: string; views: number }[]; activeVisits: number; visits30: number; pages: { key: string; views: number }[]; countries: { key: string; visits: number }[]; sources: { key: string; visits: number }[] }

/* ---------- Words ---------- */

const VIEWS = [['overview', 'Overview'], ['audience', 'Audience'], ['acquisition', 'Acquisition'], ['content', 'Content'], ['engagement', 'Engagement'], ['retention', 'Retention'], ['now', 'Right now'], ['visits', 'Visits'], ['explore', 'Explore']] as const
type View = (typeof VIEWS)[number][0]
const RANGES = [['today', 'Today'], ['7d', '7 days'], ['28d', '28 days'], ['90d', '90 days'], ['custom', 'Custom']] as const
const SOURCE: Record<string, string> = { direct: 'Direct (typed, bookmarked or an app)', search: 'Search engines', social: 'Social networks', email: 'Email', referral: 'Other sites' }
const SOURCE_SHORT: Record<string, string> = { direct: 'Direct', search: 'Search', social: 'Social', email: 'Email', referral: 'Other sites' }
const DEVICE: Record<string, string> = { phone: 'Phones', tablet: 'Tablets', desktop: 'Computers', unknown: 'Not reported' }
const PTYPE: Record<string, string> = { front: 'Front page', story: 'Our stories', headline: 'Headline pages', desk: 'Desk pages', search: 'Search', 'for-you': 'For you', live: 'Live', brief: 'The Brief', trends: 'Trends', flights: 'Flights', offers: 'Offers', account: 'Account, saved and newsletter', community: 'Community and reviews', about: 'About and legal', other: 'Other pages' }
const NEWRET: Record<string, string> = { new: 'New visitors', returning: 'Returning visitors', unknown: 'Not reported (older copy of the site)' }
const FILTERS = ['country', 'device', 'source', 'desk', 'ptype'] as const
type FilterId = (typeof FILTERS)[number]
const FILTER_NAME: Record<FilterId, string> = { country: 'Country', device: 'Device', source: 'Source', desk: 'Desk', ptype: 'Kind of page' }

let regionNames: Intl.DisplayNames | null = null
try {
  regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
} catch {
  /* an old browser: the code is shown instead */
}
const country = (code: string) => (code === '??' ? 'Country not known' : regionNames?.of(code) ?? code)
const deskName = (id: string) => CATEGORIES.find((c) => c.id === id)?.name ?? id
const pageName = (path: string) => (path === '/' ? 'Front page' : path)
const filterValue = (id: FilterId, v: string) => (id === 'country' ? country(v) : id === 'device' ? DEVICE[v] ?? v : id === 'source' ? SOURCE_SHORT[v] ?? v : id === 'desk' ? deskName(v) : PTYPE[v] ?? v)
const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1

/* ---------- Fetching: keep what is on screen while the next answer is on its way ---------- */

function useData<T>(url: string | null, refreshMs = 0) {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: string }>({ url: null, data: null, error: '' })
  const [busy, setBusy] = useState(false)
  const wanted = useRef(url)
  wanted.current = url
  const load = useCallback(() => {
    if (!url) return
    setBusy(true)
    api<T>(url)
      .then((data) => wanted.current === url && setState({ url, data, error: '' }))
      .catch((e: ApiError) => wanted.current === url && setState((s) => ({ ...s, url, error: e.message })))
      .finally(() => wanted.current === url && setBusy(false))
  }, [url])
  useEffect(load, [load])
  useEffect(() => {
    if (!refreshMs) return
    const t = window.setInterval(load, refreshMs)
    return () => window.clearInterval(t)
  }, [load, refreshMs])
  return { data: state.data, error: state.error, busy: busy || (state.url !== url && !!url), stale: state.url !== url, reload: load }
}

/* ---------- The filters, kept in the address ---------- */

function useScope() {
  const [params, setParams] = useSearchParams()
  const { tab } = useParams()
  const view = (VIEWS.find(([id]) => id === params.get('view'))?.[0] ?? (tab === 'visits' ? 'visits' : 'overview')) as View
  const custom = !!params.get('from') && !!params.get('to')
  const range = custom ? 'custom' : RANGES.find(([id]) => id === params.get('range'))?.[0] ?? '28d'
  const filters = Object.fromEntries(FILTERS.map((f) => [f, params.get(f) ?? ''])) as Record<FilterId, string>
  const compare = params.get('compare') !== '0'
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k)
    setParams(next, { replace: true })
  }
  /** The part of an API address that says which days and which filters. */
  const query = useMemo(() => {
    const q = new URLSearchParams()
    if (custom) {
      q.set('from', params.get('from')!)
      q.set('to', params.get('to')!)
    } else q.set('range', range)
    for (const f of FILTERS) if (filters[f]) q.set(f, filters[f])
    return q.toString()
  }, [params])
  return { view, range, custom, from: params.get('from') ?? '', to: params.get('to') ?? '', filters, compare, set, query, filtered: FILTERS.some((f) => filters[f]) }
}
type Scope = ReturnType<typeof useScope>

function FilterBar({ scope, meta }: { scope: Scope; meta: Meta | null }) {
  const today = meta?.today ?? new Date().toISOString().slice(0, 10)
  const select = twMerge(inputClass, 'inline-block w-auto min-w-0 max-w-full py-2 pr-8 text-[13.5px]')
  const active = FILTERS.filter((f) => scope.filters[f])
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Segmented
          label="Period"
          value={scope.range}
          onChange={(r) => (r === 'custom' ? scope.set({ range: null, from: scope.from || new Date(Date.parse(`${today}T00:00:00Z`) - 13 * 86400000).toISOString().slice(0, 10), to: scope.to || today }) : scope.set({ range: r, from: null, to: null }))}
          options={RANGES.map(([id, text]) => [id, text])}
        />
        {scope.custom && (
          <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
            <input type="date" aria-label="From" value={scope.from} max={scope.to || today} onChange={(e) => e.target.value && scope.set({ from: e.target.value })} className={select} />
            <span className="text-muted">to</span>
            <input type="date" aria-label="To" value={scope.to} min={scope.from} max={today} onChange={(e) => e.target.value && scope.set({ to: e.target.value })} className={select} />
          </span>
        )}
        <label className="flex cursor-pointer items-center gap-2 rounded-full border border-ink/20 bg-white px-3.5 py-[7px] text-[13px] font-semibold">
          <input type="checkbox" checked={scope.compare} onChange={(e) => scope.set({ compare: e.target.checked ? null : '0' })} className="size-4 accent-ink" />
          Compare with the period before
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Country" value={scope.filters.country} onChange={(e) => scope.set({ country: e.target.value || null })} className={select}>
          <option value="">All countries</option>
          {COUNTRIES.filter((c) => c.code !== 'INT').map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        <select aria-label="Device" value={scope.filters.device} onChange={(e) => scope.set({ device: e.target.value || null })} className={select}>
          <option value="">All devices</option><option value="phone">Phones</option><option value="tablet">Tablets</option><option value="desktop">Computers</option>
        </select>
        <select aria-label="Source" value={scope.filters.source} onChange={(e) => scope.set({ source: e.target.value || null })} className={select}>
          <option value="">All sources</option>
          {Object.entries(SOURCE_SHORT).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="Kind of page" value={scope.filters.ptype} onChange={(e) => scope.set({ ptype: e.target.value || null })} className={select}>
          <option value="">All kinds of page</option>
          {Object.entries(PTYPE).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="Desk" value={scope.filters.desk} onChange={(e) => scope.set({ desk: e.target.value || null })} className={select}>
          <option value="">All desks</option>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-l-[3px] border-signal bg-white px-3 py-2 text-[13px]" role="status">
          <span className="font-semibold">Filtered by</span>
          {active.map((f) => (
            <button key={f} type="button" onClick={() => scope.set({ [f]: null })} aria-label={`Remove the filter ${FILTER_NAME[f]}: ${filterValue(f, scope.filters[f])}`} className="inline-flex items-center gap-1.5 rounded-full bg-ink py-1 pl-3 pr-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-ink-2">
              <span className="font-normal text-mirror-light">{FILTER_NAME[f]}</span>{filterValue(f, scope.filters[f])}<X className="size-3.5" aria-hidden="true" />
            </button>
          ))}
          {active.length > 1 && <button type="button" onClick={() => scope.set(Object.fromEntries(FILTERS.map((f) => [f, null])))} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Remove all</button>}
          <span className="text-muted">Visits that match every filter. Desk and kind of page mean “visits that included such a page”.</span>
        </div>
      )}
    </div>
  )
}

/** A link that downloads the table on screen, with the same days and filters. */
function Csv({ scope, dim, daily }: { scope: Scope; dim: string; daily?: boolean }) {
  return (
    <a href={`/api/v1/admin/analytics/export.csv?${scope.query}&dim=${dim}${daily ? '&daily=1' : ''}`} download className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ink/30 bg-white px-3 py-1.5 text-[12.5px] font-semibold transition-colors hover:border-ink">
      <Download className="size-3.5" aria-hidden="true" /> CSV
    </a>
  )
}

function Failed({ error }: { error: string }) {
  return <Notice kind="error">{error}</Notice>
}

/** "Collecting since 3 Dec" when a measurement began inside (or after) the period on screen. */
const sinceNote = (meta: Meta | null, metric: string, from: string) => {
  const day = meta?.since[metric]
  if (!meta) return undefined
  if (!day) return 'Not collected yet: it starts with the first reader on the new version of the site.'
  return day > from ? `Collecting since ${dayLabel(day)}. Earlier days have none.` : undefined
}

function useBreakdowns(scope: Scope, dims: string, opts = '') {
  return useData<Breakdowns>(`/admin/analytics/breakdowns?${scope.query}&dims=${dims}${opts}`)
}

/* ---------- Overview ---------- */

type Metric = 'uniques' | 'visits' | 'pageviews' | 'time' | 'rate' | 'new'
const METRIC: Record<Metric, { name: string; get: (r: Row | Totals) => number; format: (n: number) => string }> = {
  uniques: { name: 'Unique visitors', get: (r) => r.uniques, format: num },
  visits: { name: 'Visits', get: (r) => r.visits, format: num },
  pageviews: { name: 'Page views', get: (r) => r.pageviews, format: num },
  time: { name: 'Engaged time per visit', get: (r) => (r.visits ? r.seconds / r.visits : 0), format: duration },
  rate: { name: 'Engagement rate', get: (r) => (r.visits ? r.engagedVisits / r.visits : 0), format: percent },
  new: { name: 'New visitors', get: (r) => r.newVisitors, format: num },
}

function Overview({ scope, meta }: { scope: Scope; meta: Meta | null }) {
  const { data, error, busy } = useData<Summary>(`/admin/analytics/summary?${scope.query}`)
  const extra = useBreakdowns(scope, 'source,page', '&limit=8')
  const [metric, setMetric] = useState<Metric>('uniques')
  if (error && !data) return <Failed error={error} />
  if (!data) return <Skeleton rows={4} />

  const t = data.totals
  const p = scope.compare ? data.previousTotals : null
  const days = daysBetween(data.range.from, data.range.to)
  const against = p ? (days === 1 ? 'vs the day before' : `vs the ${days} days before`) : undefined
  const rel = (m: Metric) => (p && METRIC[m].get(p) > 0 ? (METRIC[m].get(t) - METRIC[m].get(p)) / METRIC[m].get(p) : null)
  const hourNow = new Date().getUTCHours()
  const firstDay = meta?.firstDay
  const def = METRIC[metric]
  const gapSince = meta?.since.gap
  const points: TimePoint[] = data.series.map((r, i) => {
    if (data.unit === 'hour') {
      const future = data.includesToday && i > hourNow
      return { key: r.key, label: `${r.key}:00`, value: future ? null : def.get(r), partial: data.includesToday && i === hourNow }
    }
    const before = !!firstDay && r.day! < firstDay
    const notYet = metric === 'new' && (!gapSince || r.day! < gapSince)
    return { key: r.day!, label: dayLabel(r.day!), value: before || notYet ? null : def.get(r), partial: data.includesToday && i === data.series.length - 1 }
  })
  const previous = scope.compare && data.previousSeries ? data.previousSeries.map((r) => ({ label: data.unit === 'hour' ? `${r.key}:00 the day before` : dayLabel(r.day!), value: firstDay && r.day && r.day < firstDay ? null : def.get(r) })) : null
  const trend = (m: Metric) => data.series.map((r) => METRIC[m].get(r))
  const nothing = t.visits === 0
  const bounce = t.visits ? 1 - t.engagedVisits / t.visits : 0

  return (
    <Refreshing busy={busy}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {error && <Failed error={error} />}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {([
            ['uniques', t.uniquesEstimated > 0 ? `${num(t.uniquesEstimated)} of these could only be counted day by day, so the figure is an estimate (a little high).` : days > 1 ? 'Each reader counted once over the whole period.' : undefined],
            ['visits', undefined],
            ['pageviews', undefined],
            ['time', sinceNote(meta, 'engaged', data.range.from) ?? 'On screen and active. A tab left open does not count.'],
            ['rate', `Bounce rate ${percent(bounce)}: one page, under 10 seconds, nothing pressed.`],
            ['new', sinceNote(meta, 'gap', data.range.from)],
          ] as [Metric, string | undefined][]).map(([m, note], i) => (
            <Settle key={m} index={i} className="h-full">
              <Tile label={METRIC[m].name} value={m === 'new' && !gapSince ? null : METRIC[m].get(t)} format={m === 'time' ? duration : m === 'rate' ? percent : compact} change={rel(m)} against={against} trend={data.unit === 'day' && days > 1 ? trend(m) : undefined} note={note} selected={metric === m} onSelect={() => setMetric(m)} />
            </Settle>
          ))}
        </div>
        <Settle index={6}>
          <Panel title={def.name} kicker={data.unit === 'hour' ? `Hour by hour, UTC · ${longDay(data.range.from)}` : `Day by day · ${dayLabel(data.range.from)} to ${dayLabel(data.range.to)}`}>
            {nothing && !p?.visits ? (
              <Empty title="Nothing measured in this period">No reader who allowed measurement visited{scope.filtered ? ' and matched these filters' : ''}. {firstDay ? `Measurement has figures from ${longDay(firstDay)}.` : 'Figures appear with the first such visit.'}</Empty>
            ) : (
              <TimeChart points={points} previous={previous} name={def.name} previousName={days === 1 ? 'The day before' : `The ${days} days before`} format={def.format} />
            )}
            <p className="mt-3 text-[12.5px] text-muted">
              {metric === 'uniques' && data.unit === 'day' && days > 1 && 'Each point is that day’s visitors. They do not add up to the total above: a reader who came on three days is three points and one visitor. '}
              {data.includesToday && 'The open point is today so far. '}
              Press a figure above to chart it.
            </p>
          </Panel>
        </Settle>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 2xl:grid-cols-2">
          <Settle index={7}>
            <Panel title="Where visits came from" action={<button type="button" onClick={() => scope.set({ view: 'acquisition' })} className="text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-4">Acquisition</button>}>
              {extra.data ? <PartsBar unit="visits" parts={Object.keys(SOURCE_SHORT).map((id) => ({ id, name: SOURCE_SHORT[id], value: extra.data!.rows.source.find((r) => r.key === id)?.visits ?? 0 }))} onPick={(id) => scope.set({ source: id })} /> : <Skeleton rows={1} />}
            </Panel>
          </Settle>
          <Settle index={8}>
            <Panel title="Most opened pages" action={<button type="button" onClick={() => scope.set({ view: 'content' })} className="text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-4">Content</button>}>
              {extra.data ? <Ranking unit="page views" rows={extra.data.rows.page.map((r) => ({ key: r.key, label: pageName(r.key), value: r.pageviews }))} /> : <Skeleton rows={2} />}
            </Panel>
          </Settle>
        </div>
      </div>
    </Refreshing>
  )
}

/* ---------- Audience ---------- */

function Audience({ scope, meta }: { scope: Scope; meta: Meta | null }) {
  const { data, error, busy } = useBreakdowns(scope, 'country,device,browser,os,newret', '&limit=200')
  const [metric, setMetric] = useState<'requests' | 'readers'>('requests')
  if (error && !data) return <Failed error={error} />
  if (!data) return <Skeleton rows={4} />
  const r = data.rows
  const known = r.country.filter((c) => c.key !== '??')
  const unknown = r.country.find((c) => c.key === '??')?.visits ?? 0
  const rank = (rows: Row[], name: (k: string) => string): Rank[] => rows.slice(0, 8).map((x) => ({ key: x.key, label: name(x.key), value: x.visits }))
  const gapNote = sinceNote(meta, 'gap', scope.custom ? scope.from : '')
  return (
    <Refreshing busy={busy}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {error && <Failed error={error} />}
        <Settle>
          <Panel title="Where readers are" kicker="By country" action={<span className="flex flex-wrap items-center gap-2"><Segmented label="Colour the map by" value={metric} onChange={setMetric} options={[['requests', 'Visits'], ['readers', 'Visitors']]} /><Csv scope={scope} dim="country" /></span>}>
            {known.length ? <HeatMap rows={known.map((c) => ({ code: c.key, requests: c.visits, pages: c.pageviews, readers: c.uniques }))} metric={metric} words={['visits', 'page views', 'visitors']} onPick={(pick) => scope.set({ country: pick.value })} /> : <Empty title="No countries yet">Nothing measured in this period{scope.filtered ? ' with these filters' : ''}.</Empty>}
            <p className="mt-3 text-[12.5px] text-muted">Press a country to see only its visits.{unknown > 0 && ` ${num(unknown)} visits had no country (the network did not say).`}{data.from === 'totals' && ' Over this long a period, visitors per country are each day’s added up: an estimate.'}</p>
          </Panel>
        </Settle>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 2xl:grid-cols-2">
          <Settle index={1}>
            <Panel title="New and returning" kicker="Visits">
              <PartsBar unit="visits" parts={['new', 'returning', 'unknown'].map((id) => ({ id, name: NEWRET[id], value: r.newret.find((x) => x.key === id)?.visits ?? 0 })).filter((x) => x.id !== 'unknown' || x.value > 0)} />
              <p className="mt-3 text-[12.5px] text-muted">{gapNote ?? 'A browser reports only how long ago its last visit was. A reader who clears their browser, or uses a second device, counts as new again.'}</p>
            </Panel>
          </Settle>
          <Settle index={2}>
            <Panel title="Devices" kicker="Visits" action={<Csv scope={scope} dim="device" />}>
              <PartsBar unit="visits" parts={['phone', 'tablet', 'desktop', 'unknown'].map((id) => ({ id, name: DEVICE[id], value: r.device.find((x) => x.key === id)?.visits ?? 0 })).filter((x) => x.id !== 'unknown' || x.value > 0)} onPick={(id) => id !== 'unknown' && scope.set({ device: id })} />
            </Panel>
          </Settle>
          <Settle index={3}><Panel title="Browsers" kicker="Visits" action={<Csv scope={scope} dim="browser" />}><Ranking unit="visits" rows={rank(r.browser, (k) => (k === 'unknown' ? 'Not reported' : k))} /></Panel></Settle>
          <Settle index={4}><Panel title="Systems" kicker="Visits" action={<Csv scope={scope} dim="os" />}><Ranking unit="visits" rows={rank(r.os, (k) => (k === 'unknown' ? 'Not reported' : k))} /></Panel></Settle>
        </div>
      </div>
    </Refreshing>
  )
}

/* ---------- Acquisition ---------- */

function Acquisition({ scope, meta }: { scope: Scope; meta: Meta | null }) {
  const { data, error, busy } = useBreakdowns(scope, 'source,ref,campaign,entry', '&limit=15')
  const daily = useBreakdowns(scope, 'source', '&daily=1&limit=10')
  const summary = useData<Summary>(`/admin/analytics/summary?${scope.query}`)
  if (error && !data) return <Failed error={error} />
  if (!data) return <Skeleton rows={4} />
  const r = data.rows
  const ids = Object.keys(SOURCE_SHORT)
  const dayKeys = summary.data?.unit === 'day' ? summary.data.series.map((s) => s.day!) : []
  const stacks = daily.data && dayKeys.length > 1 ? ids.map((id) => ({ id, name: SOURCE_SHORT[id], values: dayKeys.map((d) => daily.data!.rows.source.find((x) => x.day === d && x.key === id)?.visits ?? 0) })).filter((s) => s.values.some((v) => v > 0)) : []
  const referrers = r.ref.filter((x) => x.key !== '(direct)')
  return (
    <Refreshing busy={busy}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {error && <Failed error={error} />}
        <Settle>
          <Panel title="Sources" kicker="How visits arrived" action={<Csv scope={scope} dim="source" />}>
            <PartsBar unit="visits" parts={ids.map((id) => ({ id, name: SOURCE[id], value: r.source.find((x) => x.key === id)?.visits ?? 0 }))} onPick={(id) => scope.set({ source: id })} />
            <p className="mt-3 text-[12.5px] text-muted">Read from the name of the site a reader came from, or from a tagged link (utm_source, utm_medium). Many apps hide where a tap came from: those visits are “Direct”.</p>
          </Panel>
        </Settle>
        {stacks.length > 0 && (
          <Settle index={1}>
            <Panel title="Sources, day by day" kicker="Visits" action={<Csv scope={scope} dim="source" daily />}>
              <StackedColumns labels={dayKeys.map(dayLabel)} stacks={stacks} unit="visits" partialLast={summary.data?.includesToday} />
            </Panel>
          </Settle>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 2xl:grid-cols-2">
          <Settle index={2}>
            <Panel title="Sites readers came from" kicker="Visits" action={<Csv scope={scope} dim="ref" />}>
              <Ranking unit="visits" rows={referrers.map((x) => ({ key: x.key, label: x.key, value: x.visits, note: x.visits ? `${percent(x.engagedVisits / x.visits)} engaged` : undefined }))} empty="No visit in this period came from another site that said so." />
            </Panel>
          </Settle>
          <Settle index={3}>
            <Panel title="Campaigns" kicker="Tagged links (utm_campaign)" action={<Csv scope={scope} dim="campaign" />}>
              <Ranking unit="visits" rows={r.campaign.map((x) => ({ key: x.key, label: x.key, value: x.visits, note: x.visits ? `${percent(x.engagedVisits / x.visits)} engaged` : undefined }))} empty={sinceNote(meta, 'campaign', '') ?? 'No visit in this period came from a link tagged with a campaign.'} />
            </Panel>
          </Settle>
          <Settle index={4}>
            <Panel title="Pages visits began on" kicker="Entry pages" action={<Csv scope={scope} dim="entry" />}>
              <Ranking unit="visits" rows={r.entry.map((x) => ({ key: x.key, label: pageName(x.key), value: x.visits, note: x.visits ? `${percent(x.engagedVisits / x.visits)} engaged` : undefined }))} />
            </Panel>
          </Settle>
        </div>
      </div>
    </Refreshing>
  )
}

/* ---------- Content ---------- */

function Content({ scope }: { scope: Scope }) {
  const { data, error, busy } = useBreakdowns(scope, 'page,entry,exit,ptype,desk', '&limit=60')
  if (error && !data) return <Failed error={error} />
  if (!data) return <Skeleton rows={4} />
  const r = data.rows
  const entries = new Map(r.entry.map((x) => [x.key, x.visits]))
  const exits = new Map(r.exit.map((x) => [x.key, x.visits]))
  return (
    <Refreshing busy={busy}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {error && <Failed error={error} />}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 2xl:grid-cols-2">
          <Settle>
            <Panel title="Kinds of page" kicker="Page views" action={<Csv scope={scope} dim="ptype" />}>
              <Ranking unit="page views" rows={r.ptype.map((x) => ({ key: x.key, label: PTYPE[x.key] ?? x.key, value: x.pageviews, note: x.n ? `${duration(x.seconds / x.n)} each` : undefined }))} onPick={(k) => scope.set({ ptype: k })} />
            </Panel>
          </Settle>
          <Settle index={1}>
            <Panel title="Desks" kicker="Page views of each desk’s page" action={<Csv scope={scope} dim="desk" />}>
              <Ranking unit="page views" rows={r.desk.map((x) => ({ key: x.key, label: deskName(x.key), value: x.pageviews, note: x.n ? `${duration(x.seconds / x.n)} each` : undefined }))} onPick={(k) => scope.set({ desk: k })} empty="No desk page was opened in this period." />
            </Panel>
          </Settle>
        </div>
        <Settle index={2}>
          <Panel
            title="Pages"
            kicker={scope.filters.ptype ? PTYPE[scope.filters.ptype] : 'Every kind'}
            flush
            action={
              <span className="flex flex-wrap items-center gap-2">
                <Segmented label="Show" value={scope.filters.ptype === 'story' || scope.filters.ptype === 'headline' ? scope.filters.ptype : ''} onChange={(v) => scope.set({ ptype: v || null })} options={[['', 'All pages'], ['story', 'Stories'], ['headline', 'Headlines']]} />
                <Csv scope={scope} dim="page" />
              </span>
            }
          >
            {r.page.length === 0 ? (
              <Empty title="No pages in this period">Nothing measured{scope.filtered ? ' with these filters' : ''}.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-[13.5px] tabular-nums">
                  <thead>
                    <tr className="border-b border-ink text-left text-[11.5px] uppercase tracking-[0.08em] text-muted">
                      <th scope="col" className="px-4 py-2 font-medium sm:px-5">Page</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">Views</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">Visits</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium" title="Seconds on screen and active, per time measured">Engaged time</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium" title="Visits that began on this page">Entries</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium sm:px-5" title="Visits that ended on this page">Exits</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.page.map((x) => (
                      <tr key={x.key} className="border-t border-rule transition-colors hover:bg-paper/60">
                        <th scope="row" className="max-w-[320px] truncate px-4 py-2 text-left font-semibold sm:px-5" title={x.key}>{pageName(x.key)}</th>
                        <td className="px-2 py-2 text-right">{num(x.pageviews)}</td>
                        <td className="px-2 py-2 text-right">{num(x.visits)}</td>
                        <td className="px-2 py-2 text-right">{x.n ? duration(x.seconds / x.n) : <span className="text-faint">not timed</span>}</td>
                        <td className="px-2 py-2 text-right">{num(entries.get(x.key) ?? 0)}</td>
                        <td className="px-4 py-2 text-right sm:px-5">{num(exits.get(x.key) ?? 0)}{x.visits > 0 && <span className="ml-1.5 text-[12px] text-muted">{percent(Math.min(1, (exits.get(x.key) ?? 0) / x.visits))}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="px-4 pb-4 pt-3 text-[12.5px] text-muted sm:px-5">The {r.page.length} most opened. Engaged time is the average over the times a page reported it (a page reports once, as the reader leaves it). The exit share is exits out of the visits that saw the page.</p>
          </Panel>
        </Settle>
      </div>
    </Refreshing>
  )
}

/* ---------- Engagement: what readers did ---------- */

const FUNNEL: Record<string, [string, string]> = {
  '1-visit': ['Visited', 'any visit'],
  '2-read': ['Read', 'opened a story or a headline page'],
  '3-act': ['Took part', 'and listened, saved, shared, reacted, commented, reviewed or voted'],
  '4-signup': ['Signed up', 'and joined the newsletter or signed in'],
}
const DEPTH_PAGES = ['story', 'headline', 'desk', 'front']

function Actions({ scope, meta }: { scope: Scope; meta: Meta | null }) {
  const { data, error, busy } = useBreakdowns(scope, 'action,funnel,depth', '&limit=60')
  const daily = useBreakdowns(scope, 'action', '&daily=1&limit=30')
  const summary = useData<Summary>(`/admin/analytics/summary?${scope.query}`)
  if (error && !data) return <Failed error={error} />
  if (!data || !meta) return <Skeleton rows={4} />
  const r = data.rows
  const dayKeys = summary.data?.unit === 'day' ? summary.data.series.map((s) => s.day!) : []
  const visits = summary.data?.totals.visits ?? 0
  const depthOf = (kind: string) => {
    const rows = r.depth.filter((x) => x.key.startsWith(`${kind}:`))
    const total = rows.reduce((t, x) => t + x.n, 0)
    const reached = (step: number) => rows.filter((x) => Number(x.key.split(':')[1]) >= step).reduce((t, x) => t + x.n, 0)
    return { total, steps: [25, 50, 75, 100].map((s) => ({ step: s, share: total ? reached(s) / total : 0 })) }
  }
  const depthNote = sinceNote(meta, 'depth', summary.data?.range.from ?? '')
  return (
    <Refreshing busy={busy}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {error && <Failed error={error} />}
        <Settle>
          <Panel title="From a visit to a sign-up" kicker="Each step is part of the one before" action={<Csv scope={scope} dim="funnel" />}>
            <Funnel unit="visits" steps={Object.keys(FUNNEL).map((id) => ({ id, label: FUNNEL[id][0], about: FUNNEL[id][1], value: r.funnel.find((x) => x.key === id)?.visits ?? 0 }))} />
            <p className="mt-3 text-[12.5px] text-muted">Within one visit. A reader who reads today and signs up next week is not joined up: nothing links their visits.{!meta.since['action:newsletter'] && !meta.since['action:signin'] && ' Sign-ups are not collected yet, so the last step is empty for now.'}</p>
          </Panel>
        </Settle>
        <Settle index={1}>
          <Panel title="What readers did" kicker="Each action, over the period" flush action={<Csv scope={scope} dim="action" daily />}>
            <ul>
              {meta.actions.map((a) => {
                const row = r.action.find((x) => x.key === a.id)
                const since = a.sent ? meta.since[`action:${a.id}`] : meta.since.events
                const values = dayKeys.map((d) => daily.data?.rows.action.find((x) => x.day === d && x.key === a.id)?.n ?? 0)
                const max = Math.max(1, ...values)
                return (
                  <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-rule px-4 py-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] sm:px-5">
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] font-semibold">{a.name}</p>
                      <p className="text-[12px] text-muted">
                        {!since ? 'Not collected yet: counting starts the first time it happens on the new version of the site.' : row ? `In ${num(row.visits)} visits${visits ? ` (${percent(row.visits / visits)} of all)` : ''}` : 'None in this period.'}
                        {since && summary.data && since > summary.data.range.from && ` Collecting since ${dayLabel(since)}.`}
                      </p>
                    </div>
                    <div className="order-3 col-span-2 flex h-8 items-end gap-px sm:order-none sm:col-span-1" role="img" aria-label={values.some((v) => v > 0) ? `${a.name}, day by day: highest ${num(max)} in a day` : `${a.name}: none in this period`}>
                      {values.length > 1 && values.map((v, i) => <span key={i} title={`${dayLabel(dayKeys[i])}: ${num(v)}`} className="min-w-0 flex-1 rounded-t-[2px] bg-ink" style={{ height: v ? `${Math.max(8, (v / max) * 100)}%` : '1px', opacity: v ? 1 : 0.18 }} />)}
                    </div>
                    <p className="text-right text-[22px] font-extrabold leading-none tracking-[-0.02em] tabular-nums">{since ? num(row?.n ?? 0) : <span className="text-[13px] font-semibold tracking-normal text-muted">no data yet</span>}</p>
                  </li>
                )
              })}
            </ul>
            <p className="border-t border-rule px-4 pb-4 pt-3 text-[12.5px] text-muted sm:px-5">Only the name of the action is recorded, never what was typed, chosen or heard. “Saves” and “Share pressed” are presses of those buttons on story and headline pages.</p>
          </Panel>
        </Settle>
        <Settle index={2}>
          <Panel title="How far down pages are read" kicker="Share of readings that reached each point">
            {depthNote && !meta.since.depth ? (
              <p className="text-[14px] text-muted">{depthNote}</p>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2">
                {DEPTH_PAGES.map((kind) => {
                  const d = depthOf(kind)
                  return (
                    <div key={kind}>
                      <p className="text-[13.5px] font-semibold">{PTYPE[kind]} <span className="font-normal text-muted">{d.total ? `· ${num(d.total)} readings` : '· none measured'}</span></p>
                      {d.total > 0 && (
                        <ul className="mt-2 grid gap-1.5">
                          {d.steps.map((s) => (
                            <li key={s.step} className="grid grid-cols-[74px_minmax(0,1fr)_44px] items-center gap-2 text-[12.5px] tabular-nums">
                              <span className="text-muted">{s.step === 100 ? 'The end' : `${s.step}% down`}</span>
                              <span className="h-2 bg-paper-2"><span className="block h-full rounded-r-[3px] bg-ink" style={{ width: `${s.share * 100}%` }} /></span>
                              <b className="text-right font-semibold">{percent(s.share)}</b>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {depthNote && meta.since.depth && <p className="mt-3 text-[12.5px] text-muted">{depthNote}</p>}
          </Panel>
        </Settle>
      </div>
    </Refreshing>
  )
}

/* ---------- Retention ---------- */

function Retention({ meta }: { meta: Meta | null }) {
  const { data, error } = useData<Cohorts>('/admin/analytics/retention')
  if (error && !data) return <Failed error={error} />
  if (!data || !meta) return <Skeleton rows={3} />
  const any = data.cohorts.some((c) => c.size > 0)
  return (
    <Settle>
      <Panel title="Did new readers come back?" kicker="By the week of a reader’s first visit · last 8 weeks">
        {!any ? (
          <Empty title="No first visits counted yet">{meta.since.gap ? `Collecting since ${longDay(meta.since.gap)}. The first row fills in as new readers arrive; the columns fill in over the following weeks.` : 'This starts with the first reader on the new version of the site, and needs a few weeks before it says anything.'}</Empty>
        ) : (
          <CohortTable cohorts={data.cohorts} weekLabel={dayLabel} since={meta.since.gap ? mondayOf(meta.since.gap) : undefined} />
        )}
        <div className="mt-4 grid gap-1.5 text-[12.5px] text-muted">
          <p>How it is counted: a reader’s browser remembers the week of its first visit and says so when it visits. Nothing identifies the reader. A browser that is cleared, a second device or a private window starts again as a new reader, so real return rates are somewhat higher than shown.</p>
          <p>Weeks run Monday to Sunday (UTC). The filters on the other views do not apply to this table.{meta.since.gap && ` Collecting since ${longDay(meta.since.gap)}: readers who first came before then appear as new on their first visit after it.`}</p>
        </div>
      </Panel>
    </Settle>
  )
}

/* ---------- Right now ---------- */

function RightNow() {
  const { data, error, reload } = useData<Realtime>('/admin/analytics/realtime', 30000)
  const presence = usePresence()
  // A reader did something: look again, but not more than every few seconds.
  useLive(['events'], reload, 5000)
  if (error && !data) return <Failed error={error} />
  if (!data) return <Skeleton rows={3} />
  const points: TimePoint[] = data.minutes.map((m, i) => ({ key: m.at, label: new Date(m.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), value: m.views, partial: i === data.minutes.length - 1 }))
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Settle><Tile label="On the site now" value={presence ? presence.total : null} note="Every open page with a live connection, whatever the reader chose about measurement. Exact." /></Settle>
        <Settle index={1}><Tile label="Visits active, last 5 minutes" value={data.activeVisits} note="Readers who allowed measurement only." /></Settle>
        <Settle index={2}><Tile label="Visits, last 30 minutes" value={data.visits30} note="Readers who allowed measurement only." /></Settle>
      </div>
      <Settle index={3}>
        <Panel title="Page views, minute by minute" kicker="The last 30 minutes · your local time">
          {data.minutes.some((m) => m.views > 0) ? <TimeChart points={points} name="Page views" height={200} /> : <Empty title="Quiet for the last half hour">No page has been opened by a reader who allowed measurement.</Empty>}
        </Panel>
      </Settle>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 2xl:grid-cols-3">
        <Settle index={4}><Panel title="Being read" kicker="Page views, last 30 minutes"><Ranking unit="page views" rows={data.pages.map((p) => ({ key: p.key, label: pageName(p.key), value: p.views }))} empty="Nothing in the last half hour." /></Panel></Settle>
        <Settle index={5}><Panel title="From" kicker="Visits, last 30 minutes"><Ranking unit="visits" rows={data.countries.map((c) => ({ key: c.key, label: country(c.key), value: c.visits }))} empty="Nothing in the last half hour." /></Panel></Settle>
        <Settle index={6}><Panel title="Arrived by" kicker="Visits begun in the last 30 minutes"><Ranking unit="visits" rows={data.sources.map((s) => ({ key: s.key, label: SOURCE_SHORT[s.key] ?? s.key, value: s.visits }))} empty="No visit began in the last half hour." /></Panel></Settle>
      </div>
    </div>
  )
}

/* ---------- The area ---------- */

export function Analytics() {
  const scope = useScope()
  const { data: meta } = useData<Meta>('/admin/analytics/meta', 300000)
  const scoped = !['retention', 'now', 'visits', 'explore'].includes(scope.view)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabs.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [scope.view])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div ref={tabs} role="tablist" aria-label="Analytics views" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto border-b border-rule px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        {VIEWS.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={scope.view === id} onClick={() => scope.set({ view: id === 'overview' ? null : id, id: null })} className="relative flex-none whitespace-nowrap px-3 pb-2.5 pt-1.5 text-[14px] font-semibold text-muted transition-colors duration-150 hover:text-ink aria-selected:text-ink">
            {name}
            <span aria-hidden="true" className={`absolute inset-x-2 bottom-0 h-[3px] origin-left bg-signal transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${scope.view === id ? 'scale-x-100' : 'scale-x-0'}`} />
          </button>
        ))}
      </div>

      {scoped && <FilterBar scope={scope} meta={meta} />}

      {/* Keyed by view, so each one settles in when it is opened. */}
      <div key={scope.view}>
        {scope.view === 'overview' && <Overview scope={scope} meta={meta} />}
        {scope.view === 'audience' && <Audience scope={scope} meta={meta} />}
        {scope.view === 'acquisition' && <Acquisition scope={scope} meta={meta} />}
        {scope.view === 'content' && <Content scope={scope} />}
        {scope.view === 'engagement' && <Actions scope={scope} meta={meta} />}
        {scope.view === 'retention' && <Retention meta={meta} />}
        {scope.view === 'now' && <RightNow />}
        {scope.view === 'visits' && <Visits />}
        {scope.view === 'explore' && <Engagement />}
      </div>

      {scoped && (
        <details className="border-t border-rule pt-3 text-[13px] text-muted">
          <summary className="cursor-pointer font-semibold text-ink">What these figures count, and which are estimates</summary>
          <div className="mt-2 grid max-w-[78ch] gap-2">
            <p><b className="text-ink">Who is counted.</b> Readers who allowed “Readership measurement”, and nobody else: no figure here covers readers who refused or have not answered, browsers that send Global Privacy Control, crawlers, monitoring, or staff. Real readership is therefore higher than every number on this page.</p>
            <p><b className="text-ink">Exact, among those readers:</b> visits, page views, engaged time, actions, sources, devices, countries. A visit is one tab’s time on the site and ends after 30 minutes without activity.</p>
            <p><b className="text-ink">Unique visitors</b> are counted from what each browser says about itself (“my last visit was N days ago”), not from an id or an IP address. Over the period it is exact per browser: a reader on a phone and a laptop is two; one who clears their browser is new again. Visits from a copy of the site older than this measurement are counted with a code that changes every day, so someone who came on two days counts twice there: when any are included the tile says the figure is an estimate.</p>
            <p><b className="text-ink">How long it is kept.</b> Each event is deleted after {meta?.retentionDays ?? 90} days. Daily totals (counts only) are kept about two years, so long periods still chart; filters need the events, so they work from {meta ? longDay(meta.eventsFrom) : 'the last 90 days'} onwards. Days are UTC days.</p>
            {HAS_SITE_LINK && <p><b className="text-ink">Your own visits.</b> To leave this device out of the figures, <a className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4" href={`${SITE_URL || ''}/?ma-staff=on`} target="_blank" rel="noopener">open the site once with this link</a>. (<a className="underline" href={`${SITE_URL || ''}/?ma-staff=off`} target="_blank" rel="noopener">Count it again</a>.)</p>}
          </div>
        </details>
      )}
    </div>
  )
}
