import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Container } from '@/components/ui'
import { Freshness, SportCredit, StandingsTable, TeamName, useRates } from '@/components/live/LiveHub'
import { MatchState, Score } from '@/components/sport/live'
import { TeamBadge } from '@/components/sport/TeamBadge'
import { currencyOf } from '@/data/currency'
import { useLiveStatus, useWireSource } from '@/live/feed'
import { Competition, Match, hasScore, inPlay, useSport, useTick } from '@/live/sport'
import { Weather, degrees, useWeather, weatherIcon } from '@/live/weather'
import { ago } from '@/live/webTrends'
import { useEdition } from '@/lib/edition'
import { numberFormat } from '@/lib/intl'

/* ---------- The header: what this page is, and how live each source is ---------- */

export type SourceState = { name: string; at: string | null; stale?: boolean; note?: string }

/** "12s ago", "4 min ago": ticks every second, by itself, so the page does not re-render. */
/** "12s ago", "3 min ago": how long since `at`, ticking each second. */
function useSince(at: number) {
  const [, setN] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setN((n) => n + 1), 1000)
    return () => window.clearInterval(t)
  }, [])
  const s = Math.max(0, Math.round((Date.now() - at) / 1000))
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : ago(new Date(at).toISOString())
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
  const since = useSince(arrived)
  const wire = useLiveStatus()
  const simulated = useWireSource() === 'simulated'
  useTick(30000)
  const live = sources.filter((s) => s.at && !s.stale).length
  return (
    <section className="relative bg-ink text-white">
      <Container className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:py-5 xl:flex-col xl:items-stretch xl:justify-start xl:gap-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <h1 className="text-[34px] font-bold leading-none tracking-[-0.04em] lg:text-[40px]">Live</h1>
            <p className="flex items-center gap-2 text-[13px] text-mirror-light">
              <span className="relative flex size-2">
                {wire !== 'offline' && <span className="absolute inset-0 rounded-full bg-signal opacity-60 motion-safe:animate-ping" />}
                <span className={twMerge('relative size-2 rounded-full', wire === 'offline' ? 'bg-faint' : 'bg-signal')} />
              </span>
              {/* One text node, so a translated page keeps its spaces (src/lib/translate.ts). */}
              <span>{`Updated ${since}, ${live} of ${sources.length} sources current`}</span>
            </p>
          </div>
          <p className="mt-1.5 font-serif text-[14.5px] font-light leading-snug text-mirror-light sm:text-[15.5px]">
            {simulated ? 'Sample data: the wire and figures are simulated in development. ' : ''}Everything happening now, newest first. Every figure names its provider and says how old it is.
          </p>
        </div>
        <ul aria-label="Sources on this page" className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] sm:gap-x-5 lg:max-w-[560px] lg:justify-end lg:gap-y-1 xl:max-w-none xl:justify-start">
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
            <p className="mt-1 text-[12.5px] leading-snug text-muted">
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

/**
 * One match as a two-line scoreboard: each team on its own line (crest, name, score), the winner in
 * bold and the loser's score muted; the minute, kick-off or result day on the right. Names are never
 * cut: full names where the panel is wide enough, the nickname (NBA) where it is not.
 */
function MatchLine({ m, compId }: { m: Match; compId: string }) {
  const scored = hasScore(m)
  const homeWon = m.status === 'ft' && scored && m.hs! > m.as!
  const awayWon = m.status === 'ft' && scored && m.as! > m.hs!
  const team = (side: 'home' | 'away', won: boolean, lost: boolean) => (
    <>
      <span className={twMerge('flex min-w-0 items-center gap-2', won && 'font-semibold', lost && 'text-muted')}>
        <TeamBadge team={side === 'home' ? m.home : m.away} logo={side === 'home' ? m.homeLogo : m.awayLogo} size={18} />
        <TeamName team={side === 'home' ? m.home : m.away} />
      </span>
      {scored ? <Score compId={compId} m={m} side={side} className={twMerge('text-right text-[15px] tabular-nums', lost ? 'font-normal text-muted' : 'font-extrabold')} /> : <span />}
    </>
  )
  const live = inPlay(m)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_4.75rem] items-center gap-x-3 gap-y-1 border-t border-rule py-2 text-[13.5px] first:border-t-0">
      {team('home', homeWon, awayWon)}
      <span className={twMerge('row-span-2 flex h-full flex-col items-end justify-center border-l pl-3 text-right text-[11.5px] leading-tight tabular-nums', live ? 'border-signal' : 'border-rule')}>
        {live ? (
          <MatchState m={m} />
        ) : m.status === 'ft' ? (
          <>
            <b className="font-semibold text-ink">FT</b>
            <span className="text-muted">{dayLabel(m.kickoff)}</span>
          </>
        ) : (
          <KickOff iso={m.kickoff} />
        )}
      </span>
      {team('away', awayWon, homeWon)}
    </li>
  )
}

/** Kick-off on two lines: the day ("Today", "Sat 20 Dec"), then the time. */
function KickOff({ iso }: { iso: string }) {
  const [day, time] = kickParts(iso)
  return (
    <>
      <span className="text-muted">{day}</span>
      {time && <b className="font-semibold text-ink">{time}</b>}
    </>
  )
}

/** ["Today", "17:00"], ["Tomorrow", "02:00"], ["Sat", "17:00"] within the week, else ["Sat 20 Dec", ""]. */
function kickParts(iso: string): [string, string] {
  const d = new Date(iso)
  const key = (x: Date) => x.toLocaleDateString('en-CA')
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  if (key(d) === key(new Date())) return ['Today', time]
  if (key(d) === key(new Date(Date.now() + DAY))) return ['Tomorrow', time]
  if (d.getTime() - Date.now() < 6 * DAY) return [d.toLocaleDateString(undefined, { weekday: 'short' }), time]
  return [d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }), '']
}

/** "today", "yesterday", "Mon 8 Dec": a result always says which day it was. */
function dayLabel(iso: string) {
  const d = new Date(iso)
  const key = (x: Date) => x.toLocaleDateString('en-CA')
  if (key(d) === key(new Date())) return 'Today'
  if (key(d) === key(new Date(Date.now() - DAY))) return 'Yesterday'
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

/**
 * Sport now, as separate panels the page lays out with its other figures: for each competition the
 * matches in play, what kicks off next and the latest results, each dated; then the top of each
 * table, a tab per competition. `live`: is any match in play.
 */
export function useSportNow(): { live: boolean; panels: { key: string; node: React.ReactNode }[] } {
  const sport = useSport()
  useTick(30000)
  const [tab, setTab] = useState<string | null>(null)
  const comps = sport.status === 'ready' ? sport.board!.competitions.filter((c) => c.fetchedAt || c.matches.rows.length || c.table.rows.length) : []
  const sample = !!sport.board?.sample
  const tables = comps.filter((c) => c.table.rows.length)
  const table = tables.find((c) => c.id === tab) ?? tables[0]
  const panels: { key: string; node: React.ReactNode }[] = []

  for (const c of comps) {
    const { live, soon, next, results } = slate(c)
    // In play first, then what is coming soon (or the next fixture), then the latest results.
    const upcoming = soon.length ? soon.slice(0, Math.max(2, 5 - live.length - 1)) : next.slice(0, 2)
    const done = results.slice(0, Math.max(1, 6 - live.length - upcoming.length))
    if (!live.length && !upcoming.length && !done.length) continue
    panels.push({
      key: c.id,
      node: (
        <Panel id={`live-sport-${c.id}`} title={c.name} fresh={<CompFresh c={c} sample={sample} />} credit={<SportCredit comp={c} sample={sample} />} className="@container">
          {live.length > 0 && <Group label="In play"><ul>{live.map((m) => <MatchLine key={m.id} m={m} compId={c.id} />)}</ul></Group>}
          {upcoming.length > 0 && <Group label={soon.length ? 'Coming up' : 'Next'}><ul>{upcoming.map((m) => <MatchLine key={m.id} m={m} compId={c.id} />)}</ul></Group>}
          {done.length > 0 && <Group label="Latest results"><ul>{done.map((m) => <MatchLine key={m.id} m={m} compId={c.id} />)}</ul></Group>}
        </Panel>
      ),
    })
  }

  if (table) {
    panels.push({
      key: 'tables',
      node: (
        <Panel
          id="live-tables"
          title={tables.length > 1 ? 'Tables' : `${table.name} table`}
          fresh={<CompFresh c={table} sample={sample} />}
          credit={<><SportCredit comp={table} sample={sample} />{table.table.computed ? '. Worked out by MirrorActu from the results.' : ''}</>}
        >
          {tables.length > 1 && (
            <ChoiceMenu className="mt-2 h-10 text-[14px] sm:hidden" label="Competition" value={table.id} options={tables.map((c) => ({ value: c.id, label: c.name }))} onChange={setTab} />
          )}
          {tables.length > 1 && (
            <div role="tablist" aria-label="Competition" className="mt-2 hidden flex-wrap gap-1 sm:flex">
              {tables.map((c) => (
                <button key={c.id} type="button" role="tab" aria-selected={c === table} onClick={() => setTab(c.id)} className={twMerge('flex-none whitespace-nowrap rounded-full border px-2.5 py-[3px] text-[12.5px] font-semibold pointer-coarse:min-h-10 pointer-coarse:px-3.5', c === table ? 'border-ink bg-ink text-white' : 'border-rule-strong text-ink hover:border-ink')}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
          <div role="tabpanel" className="mt-2 [&_caption]:pb-1 [&_table]:text-[13.5px] [&_td]:py-[5px] [&_th]:pb-1">
            <StandingsTable rows={table.table.rows} sport={table.sport} limit={6} bars={false} />
          </div>
          <Link to="/sport" className="mt-1 inline-flex items-center text-[12.5px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px] pointer-coarse:min-h-10">Full tables and scores</Link>
        </Panel>
      ),
    })
  }
  return { live: comps.some((c) => c.matches.rows.some(inPlay)), panels }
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
