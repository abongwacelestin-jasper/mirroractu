import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Container, TextLink } from '@/components/ui'
import { Freshness, SportCredit, StandingsTable, useRates } from '@/components/live/LiveHub'
import { MatchState, Score } from '@/components/sport/live'
import { TeamBadge } from '@/components/sport/TeamBadge'
import { currencyOf } from '@/data/currency'
import { useLiveStatus, useWireSource } from '@/live/feed'
import { Competition, Match, Sport, hasScore, inPlay, useSport, useTick } from '@/live/sport'
import { Weather, degrees, useWeather, weatherIcon } from '@/live/weather'
import { ago } from '@/live/webTrends'
import { useEdition } from '@/lib/edition'
import { numberFormat } from '@/lib/intl'

/* ---------- The header: what this page is, and how live each source is ---------- */

export type SourceState = { name: string; at: string | null; stale?: boolean; note?: string }

/** "12s ago", "4 min ago": ticks every second, by itself, so the page does not re-render. */
function Since({ at }: { at: number }) {
  const [, setN] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setN((n) => n + 1), 1000)
    return () => window.clearInterval(t)
  }, [])
  const s = Math.max(0, Math.round((Date.now() - at) / 1000))
  return <time dateTime={new Date(at).toISOString()}>{s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : ago(new Date(at).toISOString())}</time>
}

const shortAge = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (m < 1) return 'now'
  if (m < 60) return `${m} min`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/**
 * The page's header, compact: the title, one line, and a status board of every source on the
 * page: its name and how old its figures are, a diamond where they are stale. "Updated" is when
 * this page last received anything.
 */
export function LiveHeader({ sources, arrived }: { sources: SourceState[]; arrived: number }) {
  const wire = useLiveStatus()
  const simulated = useWireSource() === 'simulated'
  useTick(30000)
  const live = sources.filter((s) => s.at && !s.stale).length
  return (
    <section className="relative bg-ink text-white">
      <Container className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:py-5">
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <h1 className="text-[34px] font-bold leading-none tracking-[-0.04em] lg:text-[40px]">Live</h1>
            <p className="flex items-center gap-2 text-[13px] text-mirror-light">
              <span className="relative flex size-2">
                {wire !== 'offline' && <span className="absolute inset-0 rounded-full bg-signal opacity-60 motion-safe:animate-ping" />}
                <span className={twMerge('relative size-2 rounded-full', wire === 'offline' ? 'bg-faint' : 'bg-signal')} />
              </span>
              <span>
                Updated <Since at={arrived} />
                <span className="text-mirror">, {live} of {sources.length} sources current</span>
              </span>
            </p>
          </div>
          <p className="mt-1.5 font-serif text-[14.5px] font-light leading-snug text-mirror-light sm:text-[15.5px]">
            {simulated ? 'Sample data: the wire and figures are simulated in development. ' : ''}Everything happening now, newest first. Every figure names its provider and says how old it is.
          </p>
        </div>
        <ul aria-label="Sources on this page" className="no-scrollbar -mx-[18px] flex gap-x-5 overflow-x-auto px-[18px] text-[12.5px] sm:mx-0 sm:flex-wrap sm:px-0 lg:max-w-[560px] lg:justify-end lg:gap-y-1">
          {sources.map((s) => (
            <li key={s.name} className="flex flex-none items-center gap-1.5 whitespace-nowrap">
              <span aria-hidden="true" className={twMerge('size-[7px] flex-none rounded-full', !s.at ? 'bg-transparent ring-1 ring-inset ring-mirror' : s.stale ? 'rotate-45 rounded-none bg-dew' : 'bg-signal')} />
              <span className="font-semibold text-white">{s.name}</span>
              <span className="tabular-nums text-mirror">{s.at ? (s.stale ? `stale, ${shortAge(s.at)}` : s.note ?? shortAge(s.at)) : 'waiting'}</span>
            </li>
          ))}
        </ul>
      </Container>
      <div aria-hidden="true" className="axis-x h-0.5" />
    </section>
  )
}

/* ---------- Compact panels for the side column ---------- */

/** A panel: a title with its freshness on the right, the figures, then the source in small type. */
export function Panel({ title, fresh, credit, children, className, id }: { title: React.ReactNode; fresh?: React.ReactNode; credit?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section aria-labelledby={id} className={twMerge('rounded-[var(--radius-media)] border border-rule bg-white px-4 py-3.5', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 id={id} className="text-[15px] font-bold tracking-[-0.01em]">{title}</h2>
        {fresh && <div className="[&>span]:text-[12px]">{fresh}</div>}
      </div>
      {children}
      {credit && <p className="mt-2 text-[11.5px] leading-snug text-muted">{credit}</p>}
    </section>
  )
}

const linkCls = 'underline decoration-rule underline-offset-2 hover:decoration-current'
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })

/** The edition city's weather now, and the next three days in a row. */
export function WeatherPanel({ w }: { w: Weather }) {
  const now = w.now!
  const { Icon, label } = weatherIcon(now.symbol)
  return (
    <Panel
      id="live-weather"
      title={`Weather, ${w.location!.city}`}
      fresh={w.sample ? <Freshness state="stale">Sample data</Freshness> : w.stale ? <Freshness state="stale">Stale, {ago(w.fetchedAt)}</Freshness> : <Freshness>{ago(w.fetchedAt)}</Freshness>}
      credit={w.sample ? 'Sample data for development. Not a forecast.' : <>Data: <a href={w.credit.url} target="_blank" rel="noopener noreferrer" className={linkCls}>{w.credit.name}</a>, <a href={w.credit.licenceUrl} target="_blank" rel="noopener noreferrer license" className={linkCls}>{w.credit.licence}</a></>}
    >
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Icon aria-hidden="true" className="size-9 flex-none" strokeWidth={1.6} />
          <div className="min-w-0">
            <div className="text-[34px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">{degrees(now.temp)}</div>
            <p className="mt-1 truncate text-[12.5px] text-muted">
              {label}
              {now.wind !== null && `, ${Math.round(now.wind)} m/s`}
            </p>
          </div>
        </div>
        {w.days.length > 0 && (
          <ul className="grid grid-flow-col gap-3 text-center tabular-nums">
            {w.days.slice(0, 3).map((d) => {
              const day = weatherIcon(d.symbol)
              return (
                <li key={d.date} className="w-[42px]">
                  <span className="block text-[11.5px] text-muted">{weekday(d.date)}</span>
                  <day.Icon aria-label={day.label} className="mx-auto my-1 size-4" strokeWidth={1.8} />
                  <span className="block text-[12.5px] font-semibold">{degrees(d.max)}<span className="font-normal text-muted"> {degrees(d.min)}</span></span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {now.precipNextHour !== null && now.precipNextHour > 0 && <p className="mt-2 text-[12.5px] text-ink">{now.precipNextHour} mm of rain in the next hour</p>}
    </Panel>
  )
}

const fmtRate = (v: number) => numberFormat('en', { maximumFractionDigits: v < 10 ? 4 : v < 100 ? 2 : 0, minimumFractionDigits: v < 10 ? 4 : 0 }).format(v)

/** Exchange rates in the edition's currency (against the dollar and euro), then euro and pound against the dollar. */
export function RatesPanel() {
  const [edition] = useEdition()
  const { rates, asOf, source } = useRates()
  const cur = currencyOf(edition.code)
  const per = (from: string, to: string) => (rates[to] ?? 0) / (rates[from] || 1)
  const pairs: [string, string][] = cur !== 'USD' && rates[cur] ? [['USD', cur], ['EUR', cur], ['EUR', 'USD']] : [['EUR', 'USD'], ['GBP', 'USD'], ['USD', 'JPY']]
  const live = source === 'live'
  return (
    <Panel
      id="live-rates"
      title="Exchange rates"
      fresh={live ? <Freshness>Daily, {asOf ? new Date(asOf).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'today'}</Freshness> : <Freshness state="stale">Reference table</Freshness>}
      credit={live ? 'Reference rates for reading prices, not for trading. Source: public daily exchange-rate feed.' : "The live rates feed could not be reached: a built-in reference table, not today's rates."}
    >
      <dl className="mt-2 grid grid-cols-3 divide-x divide-rule tabular-nums">
        {pairs.filter(([a, b]) => rates[a] && rates[b]).map(([from, to]) => (
          <div key={from + to} className="min-w-0 px-3 first:pl-0 last:pr-0">
            <dt className="text-[12px] font-medium text-muted">{from}/{to}</dt>
            <dd className="mt-0.5 truncate text-[19px] font-semibold tracking-[-0.02em]">{fmtRate(per(from, to))}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

/* ---------- Sport ---------- */

const DAY = 86400000
/** What a competition has to say now: matches in play, the next ones within a day and a half, then the latest results. */
function slate(c: Competition) {
  const now = Date.now()
  const rows = c.matches.rows
  const live = rows.filter(inPlay)
  const next = rows.filter((m) => m.status === 'scheduled' && new Date(m.kickoff).getTime() > now - 3 * 3600000).sort((a, b) => +new Date(a.kickoff) - +new Date(b.kickoff))
  const soon = next.filter((m) => new Date(m.kickoff).getTime() - now < 1.5 * DAY)
  const results = rows.filter((m) => m.status === 'ft' && hasScore(m)).sort((a, b) => +new Date(b.kickoff) - +new Date(a.kickoff))
  return { live, soon, next, results }
}

/** "Pelicans" for "New Orleans Pelicans": American teams go by their nickname; clubs keep their name. */
const shortName = (team: string, sport: Sport) => (sport === 'football' || sport === 'rugby' || sport === 'cricket' ? team : team.split(' ').slice(-1)[0])

/** One match on one line: crest, short name, score or kick-off, short name, crest. */
function MatchLine({ m, compId, sport }: { m: Match; compId: string; sport: Sport }) {
  const scored = hasScore(m)
  const homeWon = m.status === 'ft' && scored && m.hs! > m.as!
  const awayWon = m.status === 'ft' && scored && m.as! > m.hs!
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_92px] items-center gap-2 border-t border-rule py-[7px] text-[13.5px] first:border-t-0">
      <span className={twMerge('flex min-w-0 items-center gap-1.5', homeWon && 'font-semibold')}>
        <TeamBadge team={m.home} logo={m.homeLogo} size={18} />
        <span className="truncate" translate="no">{shortName(m.home, sport)}</span>
      </span>
      {scored ? (
        <span className="flex items-baseline gap-1 tabular-nums">
          <Score compId={compId} m={m} side="home" className={twMerge('text-[15px]', awayWon ? 'font-normal text-muted' : 'font-extrabold')} />
          <span className="text-muted">–</span>
          <Score compId={compId} m={m} side="away" className={twMerge('text-[15px]', homeWon ? 'font-normal text-muted' : 'font-extrabold')} />
        </span>
      ) : (
        <span className="text-[12px] text-faint">v</span>
      )}
      <span className={twMerge('flex min-w-0 items-center justify-end gap-1.5 text-right', awayWon && 'font-semibold')}>
        <span className="truncate" translate="no">{shortName(m.away, sport)}</span>
        <TeamBadge team={m.away} logo={m.awayLogo} size={18} />
      </span>
      <span className="text-right">
        {inPlay(m) ? <MatchState m={m} /> : <span className="whitespace-nowrap text-[11.5px] text-muted tabular-nums">{m.status === 'ft' ? `FT ${dayLabel(m.kickoff)}` : kickShort(m.kickoff)}</span>}
      </span>
    </li>
  )
}

/** "Today 17:00", "Tomorrow 02:00", "Sat 17:00" (within the week), else "Sat 20 Dec": on one line. */
function kickShort(iso: string) {
  const d = new Date(iso)
  const key = (x: Date) => x.toLocaleDateString('en-CA')
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  if (key(d) === key(new Date())) return `Today ${time}`
  if (key(d) === key(new Date(Date.now() + DAY))) return `Tomorrow ${time}`
  if (d.getTime() - Date.now() < 6 * DAY) return `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

/** "today", "yesterday", "Mon 8 Dec": a result always says which day it was. */
function dayLabel(iso: string) {
  const d = new Date(iso)
  const key = (x: Date) => x.toLocaleDateString('en-CA')
  if (key(d) === key(new Date())) return 'today'
  if (key(d) === key(new Date(Date.now() - DAY))) return 'yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

/** How fresh one competition's figures are, short. */
function CompFresh({ c, sample }: { c: Competition; sample: boolean }) {
  if (sample) return <Freshness state="stale">Sample data</Freshness>
  if (!c.fetchedAt) return <Freshness state="off">Waiting</Freshness>
  if (c.stale) return <Freshness state="stale">Stale, {ago(c.fetchedAt)}</Freshness>
  const live = c.matches.rows.some(inPlay)
  return <Freshness>{live ? 'Live, ' : ''}{ago(live ? c.matches.fetchedAt ?? c.fetchedAt : c.fetchedAt)}</Freshness>
}

/** Is any match in play right now? The page moves sport up when so. */
export function useSportLive() {
  const sport = useSport()
  return sport.status === 'ready' && !!sport.board?.competitions.some((c) => c.matches.rows.some(inPlay))
}

/**
 * Sport now: for each competition, the matches in play, what kicks off next and the latest
 * results, each dated; beside them the top of each table, a tab per competition.
 */
export function SportNow({ className }: { className?: string }) {
  const sport = useSport()
  useTick(30000)
  const comps = sport.status === 'ready' ? sport.board!.competitions.filter((c) => c.fetchedAt || c.matches.rows.length || c.table.rows.length) : []
  const sample = !!sport.board?.sample
  const tables = comps.filter((c) => c.table.rows.length)
  const [tab, setTab] = useState<string | null>(null)
  if (!comps.length) return null
  const table = tables.find((c) => c.id === tab) ?? tables[0]
  const anyLive = comps.some((c) => c.matches.rows.some(inPlay))

  return (
    <section aria-labelledby="live-sport" className={className}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="live-sport" className="text-[22px] font-bold tracking-[-0.025em]">{anyLive ? 'Sport, in play' : 'Sport now'}</h2>
        <TextLink to="/sport" className="text-[13.5px]">Scores and tables</TextLink>
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          {comps.map((c) => {
            const { live, soon, next, results } = slate(c)
            // In play first, then what is coming soon (or the next fixture), then the latest results.
            const upcoming = soon.length ? soon.slice(0, Math.max(2, 5 - live.length - 1)) : next.slice(0, 2)
            const done = results.slice(0, Math.max(1, 6 - live.length - upcoming.length))
            if (!live.length && !upcoming.length && !done.length) return null
            return (
              <Panel key={c.id} id={`live-sport-${c.id}`} title={c.name} fresh={<CompFresh c={c} sample={sample} />} credit={<SportCredit comp={c} sample={sample} />}>
                {live.length > 0 && <Group label="In play"><ul>{live.map((m) => <MatchLine key={m.id} m={m} compId={c.id} sport={c.sport} />)}</ul></Group>}
                {upcoming.length > 0 && <Group label={soon.length ? 'Coming up' : 'Next'}><ul>{upcoming.map((m) => <MatchLine key={m.id} m={m} compId={c.id} sport={c.sport} />)}</ul></Group>}
                {done.length > 0 && <Group label="Latest results"><ul>{done.map((m) => <MatchLine key={m.id} m={m} compId={c.id} sport={c.sport} />)}</ul></Group>}
              </Panel>
            )
          })}
        </div>
        {table && (
          <Panel
            id="live-tables"
            title="Tables"
            fresh={<CompFresh c={table} sample={sample} />}
            credit={<><SportCredit comp={table} sample={sample} />{table.table.computed ? '. Worked out by MirrorActu from the results.' : ''}</>}
            className="self-start"
          >
            {tables.length > 1 && (
              <div role="tablist" aria-label="Competition" className="mt-2 flex gap-1">
                {tables.map((c) => (
                  <button key={c.id} type="button" role="tab" aria-selected={c === table} onClick={() => setTab(c.id)} className={twMerge('rounded-full border px-2.5 py-[3px] text-[12.5px] font-semibold', c === table ? 'border-ink bg-ink text-white' : 'border-rule-strong text-ink hover:border-ink')}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}
            <div role="tabpanel" className="mt-2 [&_caption]:pb-1 [&_table]:text-[13.5px] [&_td]:py-[5px] [&_th]:pb-1">
              <StandingsTable rows={table.table.rows} sport={table.sport} limit={6} bars={false} />
            </div>
            <Link to="/sport" className="mt-1 inline-block text-[12.5px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px]">Full table</Link>
          </Panel>
        )}
      </div>
    </section>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-2">
      <h3 className="text-[11.5px] font-semibold text-muted">{label}</h3>
      {children}
    </div>
  )
}

/** The edition city's weather, for the side column; nothing when the edition has none. */
export function WeatherNow() {
  const [edition] = useEdition()
  const weather = useWeather(edition.code)
  if (weather.status !== 'ready' || !weather.weather?.now || !weather.weather.location) return null
  return <WeatherPanel w={weather.weather} />
}
