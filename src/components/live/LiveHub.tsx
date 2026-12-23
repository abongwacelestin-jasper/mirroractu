import React, { useEffect, useState } from 'react'
import { CountUp } from '@/components/ui/CountUp'
import { twMerge } from 'tailwind-merge'

import { FALLBACK_RATES } from '@/data/currency'
import { api, apiOnline } from '@/lib/api'
import { DEMO } from '@/lib/demo'
import { useMoney } from '@/lib/money'
import { Competition, Match, Sport, Standing, byWinRate, hasScore, inPlay, useSport } from '@/live/sport'
import { ago } from '@/live/webTrends'
import { Weather, degrees, useWeather, weatherIcon } from '@/live/weather'
import { useEdition } from '@/lib/edition'
import { MatchState, Score, kickoffLabel } from '@/components/sport/live'
import { TeamBadge, nbaFullName } from '@/components/sport/TeamBadge'
import { numberFormat } from '@/lib/intl'

/** Freshness label. `stale` data stays visible with its age; `off` has no provider yet. */
export function Freshness({ state = 'fresh', children }: { state?: 'fresh' | 'stale' | 'off'; children: React.ReactNode }) {
  return (
    <span className={twMerge('flex items-center gap-2 text-[13px] text-muted', state === 'stale' && 'font-semibold text-ink')}>
      <span
        aria-hidden="true"
        className={twMerge(
          'size-2 flex-none rounded-full bg-signal',
          state === 'stale' && 'rotate-45 rounded-none bg-dew ring-1 ring-ink',
          state === 'off' && 'bg-transparent ring-[1.5px] ring-inset ring-ink'
        )}
      />
      {children}
    </span>
  )
}

/** Commodity prices. There is no live provider yet, so this is sample data, shown in demo mode only. */
export function Commodities({ compact = false }: { compact?: boolean }) {
  const rows: [string, string, string][] = [
    [compact ? 'Brent' : 'Brent crude', '$97.83', compact ? '−17%' : '−17% wk'],
    [compact ? 'WTI' : 'WTI crude', '$90.20', compact ? '−13%' : '−13% wk'],
    [compact ? 'Gold' : 'Gold, per oz', '$4,074', compact ? '+4.5%' : '+4.5% wk'],
  ]
  return (
    <div className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-[18px] gap-y-2.5 tabular-nums">
      {rows.map(([label, value, change]) => (
        <React.Fragment key={label}>
          <span>{label}</span>
          <b className="text-right text-[22px] font-semibold tracking-[-0.02em]"><CountUp value={value} /></b>
          <span className="text-right text-sm text-muted">{change}</span>
        </React.Fragment>
      ))}
    </div>
  )
}

/** An older table form, [club, won, drawn, lost, points]. Kept for pages that still pass rows this way. */
export function LeagueTable({ rows = [], full = true }: { rows?: [string, number, number, number, number][]; full?: boolean }) {
  return <StandingsTable rows={rows.map(([team, w, d, l, pts], i) => ({ pos: i + 1, team, p: w + d + l, w, d, l, gf: 0, ga: 0, pts }))} full={full} />
}

/* ---------- Live sport, shared with the sport desk's scoreboard ---------- */

/**
 * A team's name for display. NBA feeds name teams by city ("San Antonio"), nickname or in full;
 * this always gives the full name, and the nickname as the short form. Other teams keep their name.
 */
export function teamNames(team: string) {
  const nba = nbaFullName(team)
  if (!nba) return { full: team, short: team }
  return { full: nba, short: nba.endsWith('Trail Blazers') ? 'Trail Blazers' : nba.split(' ').at(-1)! }
}

/**
 * A team's name that never ends in an ellipsis: the full name when its box (the nearest `@container`)
 * is at least 19rem wide, the short form below that. A name that is still too long wraps.
 */
export function TeamName({ team, className }: { team: string; className?: string }) {
  const { full, short } = teamNames(team)
  const cls = twMerge('min-w-0 break-words leading-tight', className)
  if (full === short) return <span className={cls} translate="no">{full}</span>
  return (
    <>
      <span className={twMerge(cls, '@min-[19rem]:hidden')} translate="no" title={full}>{short}</span>
      <span className={twMerge(cls, 'hidden @min-[19rem]:inline')} translate="no">{full}</span>
    </>
  )
}

/** How fresh one competition's figures are, in words. Sample data always says so. */
export function SportFreshness({ comp, sample }: { comp: Competition; sample?: boolean }) {
  if (sample) return <Freshness state="stale">Sample data, not live</Freshness>
  if (!comp.fetchedAt)
    return <Freshness state="off">{comp.status === 'unsupported' ? 'Not covered by the current data plan' : comp.status === 'error' ? 'Could not be updated yet' : 'Waiting for the first update'}</Freshness>
  const live = comp.matches.rows.some(inPlay)
  if (comp.stale) return <Freshness state="stale">Stale: last updated {ago(comp.fetchedAt)}</Freshness>
  return <Freshness>{live ? 'Live. ' : ''}Updated {ago(live ? comp.matches.fetchedAt ?? comp.fetchedAt : comp.fetchedAt)}</Freshness>
}

/** "Data: API-SPORTS", linked, as each provider asks. */
export function SportCredit({ comp, sample, className }: { comp: Competition; sample?: boolean; className?: string }) {
  if (sample) return <span className={className}>Sample data for development. Not live scores.</span>
  return (
    <span className={className}>
      Data: <a href={comp.credit.url} target="_blank" rel="noopener noreferrer" className="underline decoration-rule underline-offset-2 hover:decoration-current">{comp.credit.name}</a>
    </span>
  )
}

/**
 * A league table. Basketball, American football and baseball show wins, losses and win rate (by
 * conference when there are conferences); other sports show points, with draws where there are any.
 */
export function StandingsTable({ rows, sport = 'football', full = true, limit, bars = true }: { rows: Standing[]; sport?: Sport; full?: boolean; limit?: number; bars?: boolean }) {
  const groups = [...new Set(rows.map((r) => r.group ?? ''))]
  const rate = byWinRate(sport)
  const draws = sport === 'football' || rows.some((r) => r.d > 0)
  const pointsBar = bars && !rate
  return (
    <div className="@container overflow-x-auto">
      {groups.map((g) => {
        const all = rows.filter((r) => (r.group ?? '') === g)
        const shown = limit ? all.slice(0, limit) : all
        const top = Math.max(1, ...all.map((r) => r.pts))
        return (
          <table key={g || 'all'} className="mb-3 w-full border-collapse text-[15px] tabular-nums last:mb-0">
            {g && <caption className="pb-1.5 text-left text-[12.5px] font-semibold text-muted">{g}</caption>}
            {full && (
              <thead>
                <tr className="text-[12.5px] font-medium text-muted">
                  <th className="w-[26px] pb-2 text-left font-medium"><span className="sr-only">Position</span></th>
                  <th className="px-1.5 pb-2 text-left font-medium">{sport === 'football' ? 'Club' : 'Team'}</th>
                  <th className="px-1.5 pb-2 text-right font-medium @max-[19rem]:hidden" title="Played">P</th>
                  <th className="px-1.5 pb-2 text-right font-medium" title="Won">W</th>
                  {draws && <th className="px-1.5 pb-2 text-right font-medium" title={rate ? 'Tied' : 'Drawn'}>{rate ? 'T' : 'D'}</th>}
                  <th className="px-1.5 pb-2 text-right font-medium" title="Lost">L</th>
                  {pointsBar && <th className="hidden pb-2 sm:table-cell"><span className="sr-only">Points bar</span></th>}
                  <th className="px-1.5 pb-2 text-right font-medium" title={rate ? 'Win rate' : 'Points'}>{rate ? 'Pct' : 'Pts'}</th>
                </tr>
              </thead>
            )}
            <tbody>
              {shown.map((r, i) => (
                <tr key={`${r.pos}-${r.team}`} className={twMerge('border-t border-rule', i === 0 && 'font-semibold')}>
                  <td className="w-[26px] py-[9px] text-muted">{r.pos}</td>
                  <td className="px-1.5 py-[9px]"><span className="flex items-center gap-2"><TeamBadge team={r.team} logo={r.logo} size={20} /><TeamName team={r.team} /></span></td>
                  {full && (
                    <>
                      <td className="px-1.5 py-[9px] text-right text-muted @max-[19rem]:hidden">{r.p}</td>
                      <td className="px-1.5 py-[9px] text-right">{r.w}</td>
                      {draws && <td className="px-1.5 py-[9px] text-right">{r.d}</td>}
                      <td className="px-1.5 py-[9px] text-right">{r.l}</td>
                      {pointsBar && (
                        <td className="hidden w-[30%] px-1.5 py-[9px] sm:table-cell"><i className={twMerge('block h-2', i === 0 ? 'bg-signal' : 'bg-ink')} style={{ width: `${(r.pts / top) * 100}%` }} /></td>
                      )}
                    </>
                  )}
                  <td className="px-1.5 py-[9px] text-right font-semibold">{rate ? (r.pct ?? (r.p ? r.w / r.p : 0)).toFixed(3).replace(/^0/, '') : <CountUp value={r.pts} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      })}
    </div>
  )
}

export { kickoffLabel }

/** What to say where the score goes: the minute in play, "FT", or why there is no match. */
export function matchState(m: Match) {
  if (m.status === 'live') return m.minute ?? 'Live'
  if (m.status === 'ht') return 'Half time'
  if (m.status === 'ft') return 'Full time'
  if (m.status === 'postponed') return 'Postponed'
  if (m.status === 'cancelled') return 'Called off'
  return kickoffLabel(m.kickoff)
}

/**
 * One match: teams and score (or kickoff time), the winner in bold, the minute in signal red while in
 * play. With `compId` the score flashes when it changes live.
 */
export function MatchRow({ m, dark = false, compId }: { m: Match; dark?: boolean; compId?: string }) {
  const scored = hasScore(m)
  const homeWon = m.status === 'ft' && scored && m.hs! > m.as!
  const awayWon = m.status === 'ft' && scored && m.as! > m.hs!
  return (
    <li className={twMerge('@container grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-t py-2.5 text-[15px] first:border-t-0', dark ? 'border-rule-dark' : 'border-rule')}>
      <span className={twMerge('flex min-w-0 items-center gap-2', homeWon && 'font-semibold')}><TeamBadge team={m.home} logo={m.homeLogo} size={20} /><TeamName team={m.home} /></span>
      {scored ? (
        <span className="flex items-baseline gap-1.5 tabular-nums">
          {compId ? <Score compId={compId} m={m} side="home" className={twMerge('text-[20px]', awayWon ? 'font-normal text-muted' : 'font-extrabold')} /> : <b className={twMerge('text-[20px]', awayWon ? 'font-normal text-muted' : 'font-extrabold')}>{m.hs}</b>}
          <span className="text-muted">–</span>
          {compId ? <Score compId={compId} m={m} side="away" className={twMerge('text-[20px]', homeWon ? 'font-normal text-muted' : 'font-extrabold')} /> : <b className={twMerge('text-[20px]', homeWon ? 'font-normal text-muted' : 'font-extrabold')}>{m.as}</b>}
        </span>
      ) : (
        <span className="text-muted">v</span>
      )}
      <span className={twMerge('flex min-w-0 items-center justify-end gap-2 text-right', awayWon && 'font-semibold')}><TeamName team={m.away} /><TeamBadge team={m.away} logo={m.awayLogo} size={20} /></span>
      <span className="col-span-3 -mt-1 flex justify-center">{inPlay(m) ? <MatchState m={m} /> : <span className="text-[12px] text-muted">{matchState(m)}</span>}</span>
    </li>
  )
}

/** Matches in play first, then the latest results, newest first. */
export const recentMatches = (rows: Match[], max: number) =>
  [...rows.filter(inPlay), ...rows.filter((m) => m.status === 'ft').reverse()].slice(0, max)
/** What is still to come, soonest first. */
export const upcomingMatches = (rows: Match[], max: number) => rows.filter((m) => m.status === 'scheduled' || (m.status === 'postponed' && new Date(m.kickoff).getTime() > Date.now())).slice(0, max)

/* ---------- Exchange rates ---------- */

type Rates = { asOf: string | null; source: 'live' | 'built-in'; rates: Record<string, number> }

export function useRates() {
  const [rates, setRates] = useState<Rates>({ asOf: null, source: 'built-in', rates: FALLBACK_RATES })
  useEffect(() => {
    if (!apiOnline) return
    let alive = true
    api<Rates>('/rates')
      .then((r) => alive && r?.rates && setRates({ ...r, rates: { ...FALLBACK_RATES, ...r.rates } }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return rates
}

const fmtRate = (v: number) => numberFormat('en', { maximumFractionDigits: v < 10 ? 4 : v < 100 ? 2 : 0, minimumFractionDigits: v < 10 ? 4 : 0 }).format(v)

function RatesTile() {
  const { rates, asOf, source } = useRates()
  const { currency } = useMoney()
  const per = (from: string, to: string) => (rates[to] ?? 0) / (rates[from] || 1)
  const pairs: [string, string][] = [['USD', 'RWF'], ['EUR', 'RWF'], ['EUR', 'USD']]
  if (!['USD', 'RWF', 'EUR'].includes(currency) && rates[currency]) pairs.push(['USD', currency])
  return (
    <>
      {source === 'live' ? <Freshness>Daily rates, updated {asOf ? new Date(asOf).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : 'today'}</Freshness> : <Freshness state="stale">Built-in reference table, not today's rates</Freshness>}
      <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-[18px] gap-y-2.5 tabular-nums">
        {pairs.map(([from, to]) => (
          <React.Fragment key={from + to}>
            <span>{from}/{to}</span>
            <b className="text-right text-[22px] font-semibold tracking-[-0.02em]">{fmtRate(per(from, to))}</b>
          </React.Fragment>
        ))}
      </div>
      <Note>Reference rates for reading prices, not for trading. {source === 'live' ? 'Source: public daily exchange-rate feed.' : 'The live rates feed could not be reached.'}</Note>
    </>
  )
}

/* ---------- Weather ---------- */

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })

/** The edition city's weather now and for three days, with MET Norway's credit. */
function WeatherTile({ w }: { w: Weather }) {
  const now = w.now!
  const { Icon, label } = weatherIcon(now.symbol)
  return (
    <>
      {w.sample ? <Freshness state="stale">Sample data, not live</Freshness> : w.stale ? <Freshness state="stale">Stale: last updated {ago(w.fetchedAt)}</Freshness> : <Freshness>Forecast updated {ago(w.fetchedAt)}</Freshness>}
      <div className="flex items-center gap-4">
        <Icon aria-hidden="true" className="size-12 flex-none" strokeWidth={1.6} />
        <div>
          <div className="text-[48px] font-extrabold leading-[0.95] tracking-[-0.045em] tabular-nums">{degrees(now.temp)}</div>
          <p className="mt-1 text-[15px] text-muted">
            {label}
            {now.wind !== null && `, wind ${Math.round(now.wind)} m/s`}
            {now.precipNextHour !== null && now.precipNextHour > 0 && `, ${now.precipNextHour} mm rain next hour`}
          </p>
        </div>
      </div>
      {w.days.length > 0 && (
        <ul className="grid grid-cols-3 gap-3 tabular-nums">
          {w.days.map((d) => {
            const day = weatherIcon(d.symbol)
            return (
              <li key={d.date} className="border-t border-rule pt-2.5">
                <span className="block text-[13px] text-muted">{weekday(d.date)}</span>
                <day.Icon aria-label={day.label} className="my-1.5 size-5" strokeWidth={1.8} />
                <span className="text-[15px]"><b className="font-semibold">{degrees(d.max)}</b> <span className="text-muted">{degrees(d.min)}</span></span>
              </li>
            )
          })}
        </ul>
      )}
      <Note>
        {w.sample ? (
          'Sample data for development. Not a forecast.'
        ) : (
          <>
            Weather data: <a href={w.credit.url} target="_blank" rel="noopener noreferrer" className="underline decoration-rule underline-offset-2 hover:decoration-current">{w.credit.name}</a>,{' '}
            <a href={w.credit.licenceUrl} target="_blank" rel="noopener noreferrer license" className="underline decoration-rule underline-offset-2 hover:decoration-current">{w.credit.licence}</a>
          </>
        )}
      </Note>
    </>
  )
}

/* ---------- The hub ---------- */

function Tile({ title, children, className, surface }: { title: string; children: React.ReactNode; className?: string; surface: 'white' | 'paper' }) {
  return (
    <section data-reveal className={twMerge('flex h-full flex-col gap-4 rounded-[var(--radius-media)] px-6 py-6 sm:px-7', surface === 'white' ? 'bg-white shadow-[0_1px_0_rgba(14,20,36,.06)]' : 'bg-paper', className)}>
      <h3 className="text-[20px] font-bold tracking-[-0.02em]">{title}</h3>
      {children}
    </section>
  )
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="mt-auto text-sm text-muted">{children}</p>

/** Column spans on large screens for 1, 2, 3… tiles, so any number of tiles fills its rows. */
const SPANS: Record<number, number[]> = { 1: [12], 2: [7, 5], 3: [5, 4, 3], 4: [7, 5, 7, 5], 5: [5, 4, 3, 7, 5], 6: [5, 4, 3, 5, 4, 3] }
const SPAN_CLASS: Record<number, string> = { 3: 'lg:col-span-3', 4: 'lg:col-span-4', 5: 'lg:col-span-5', 6: 'lg:col-span-6', 7: 'lg:col-span-7', 12: 'lg:col-span-12' }

/**
 * The live data modules. Each names its provider and its age. Sport appears only when a data
 * provider is connected; commodities and temperature have no live provider yet, so they appear
 * only in demo mode, marked as sample data.
 */
export function LiveHub({ surface = 'white' }: { surface?: 'white' | 'paper' }) {
  const sport = useSport()
  const [edition] = useEdition()
  const weather = useWeather(edition.code)
  const sample = !!sport.board?.sample
  const tiles: { key: string; title: string; body: React.ReactNode }[] = []

  for (const c of sport.status === 'ready' ? sport.board!.competitions : []) {
    const recent = recentMatches(c.matches.rows, 5)
    // Points sports show their table; win-rate sports (basketball, NFL, MLB) their scores once there are any.
    if (!byWinRate(c.sport) || !recent.length) {
      tiles.push({
        key: c.id,
        title: c.name,
        body: (
          <>
            <SportFreshness comp={c} sample={sample} />
            {c.table.rows.length ? <StandingsTable rows={c.table.rows} sport={c.sport} limit={6} /> : <p className="text-muted">The table appears here after the first update.</p>}
            <Note><SportCredit comp={c} sample={sample} /></Note>
          </>
        ),
      })
    }
    if (byWinRate(c.sport) && recent.length) {
      tiles.push({
        key: `${c.id}:scores`,
        title: `${c.name} ${recent.some(inPlay) ? 'scores' : 'results'}`,
        body: (
          <>
            <SportFreshness comp={c} sample={sample} />
            <ul>{recent.map((m) => <MatchRow key={m.id} m={m} compId={c.id} />)}</ul>
            <Note><SportCredit comp={c} sample={sample} /></Note>
          </>
        ),
      })
    }
  }

  // Weather for the reader's edition city. Nothing when there is none (international edition, not connected).
  if (weather.status === 'ready' && weather.weather?.now && weather.weather.location) {
    tiles.push({ key: 'weather', title: `Weather in ${weather.weather.location.city}`, body: <WeatherTile w={weather.weather} /> })
  }

  if (DEMO) {
    tiles.push({
      key: 'commodities',
      title: 'Commodities',
      body: (
        <>
          <Freshness state="stale">Sample data, not live</Freshness>
          <Commodities />
          <Note>No commodities provider is connected. Shown in demo mode only.</Note>
        </>
      ),
    })
    tiles.push({
      key: 'temperature',
      title: 'Global temperature',
      body: (
        <>
          <Freshness state="stale">Sample data, not live</Freshness>
          <div>
            <div className="text-[60px] font-extrabold leading-[0.95] tracking-[-0.045em]"><CountUp value={'+1.75°C'} /></div>
            <p className="mt-3 text-[15px] text-muted">October 2026 against the pre-industrial estimate, from the snapshot edition.</p>
          </div>
          <Note>No climate data provider is connected. Shown in demo mode only.</Note>
        </>
      ),
    })
  }

  tiles.push({ key: 'rates', title: 'Exchange rates', body: <RatesTile /> })

  const spans = SPANS[tiles.length] ?? tiles.map(() => 6)
  // From 1280px, two tiles a row. A tile of scores needs the whole row (two team names either side of the score),
  // and so does a tile left alone on its row.
  const full = tiles.map((t) => t.key.endsWith(':scores'))
  for (let i = 0, col = 0; i < tiles.length; i++) {
    if (full[i]) col = 0
    else if (col === 0 && (i === tiles.length - 1 || full[i + 1])) full[i] = true
    else col = 1 - col
  }
  return (
    // From 1280px the page sits between the shell's two rails: two tiles a row there.
    <div className="grid gap-8 lg:grid-cols-12 lg:gap-y-10 xl:grid-cols-2 xl:gap-6">
      {tiles.map((t, i) => (
        <Tile key={t.key} surface={surface} title={t.title} className={twMerge(SPAN_CLASS[spans[i]] ?? 'lg:col-span-6', full[i] ? 'xl:col-span-2' : 'xl:col-span-1')}>
          {t.body}
        </Tile>
      ))}
    </div>
  )
}

/**
 * Live data that belongs to one desk, for a desk page with no stories yet: exchange rates on
 * Business, the edition city's weather on Climate and Africa. Every figure keeps its source and
 * age. Renders nothing for desks with no matching live data (or when the data is missing).
 */
export function DeskLive({ desk }: { desk: string }) {
  const [edition] = useEdition()
  const weather = useWeather(edition.code)
  const tiles: { key: string; title: string; body: React.ReactNode }[] = []
  if (desk === 'business') tiles.push({ key: 'rates', title: 'Exchange rates', body: <RatesTile /> })
  if ((desk === 'climate' || desk === 'africa') && weather.status === 'ready' && weather.weather?.now && weather.weather.location) {
    tiles.push({ key: 'weather', title: `Weather in ${weather.weather.location.city}`, body: <WeatherTile w={weather.weather} /> })
  }
  if (!tiles.length) return null
  return (
    <div className="mt-8">
      <h2 className="mb-4 border-b-2 border-ink pb-3 text-[22px]">Live on this desk</h2>
      <div className="grid gap-6 sm:grid-cols-2">
        {tiles.map((t) => <Tile key={t.key} surface="paper" title={t.title}>{t.body}</Tile>)}
      </div>
    </div>
  )
}
