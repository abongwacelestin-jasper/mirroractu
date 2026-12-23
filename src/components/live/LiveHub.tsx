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
import { LiveDot, MatchState, Score, kickoffLabel, stateShort } from '@/components/sport/live'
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

/* ---------- The hub: one scoreboard ---------- */

type Surface = 'white' | 'paper'

/** A plain tile, kept for the desk pages' "Live on this desk". */
function Tile({ title, children, className, surface }: { title: string; children: React.ReactNode; className?: string; surface: Surface }) {
  return (
    <section data-reveal className={twMerge('flex h-full flex-col gap-4 rounded-[var(--radius-media)] px-6 py-6 sm:px-7', surface === 'white' ? 'bg-white shadow-[0_1px_0_rgba(14,20,36,.06)]' : 'bg-paper', className)}>
      <h3 className="text-[20px] font-bold tracking-[-0.02em]">{title}</h3>
      {children}
    </section>
  )
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="mt-auto text-sm text-muted">{children}</p>

const LINK = 'underline decoration-rule underline-offset-2 hover:decoration-current'
const GUTTER = 'px-4 sm:px-5'

/**
 * One block of the board: its title with its age on the same line, its figures, and its provider
 * on the last line. Blocks side by side stretch to one height, so the providers share a baseline.
 */
function Block({ title, fresh, note, children, surface, className }: { title: string; fresh: React.ReactNode; note: React.ReactNode; children: React.ReactNode; surface: Surface; className?: string }) {
  return (
    <section className={twMerge('flex min-w-0 flex-col', surface === 'white' ? 'bg-white' : 'bg-paper', className)}>
      <header className={twMerge('flex flex-wrap items-center justify-between gap-x-4 pb-1 pt-3', GUTTER)}>
        <h3 className="text-[17px] font-bold leading-6 tracking-[-0.02em]">{title}</h3>
        {fresh}
      </header>
      <div className={GUTTER}>
        <div className="@container">{children}</div>
      </div>
      <p className={twMerge('mt-auto pb-3 pt-2.5 text-[12.5px] leading-[18px] text-muted', GUTTER)}>{note}</p>
    </section>
  )
}

/* Every line of the board (a table row, a match, a group's label) is 34px tall, so a table and a list
   of matches side by side line up row for row and end level. */

const localDay = (d: Date) => d.toLocaleDateString('en-CA')
/** "today", "tomorrow", "yesterday", or "Sat 26 Dec", in the reader's own time zone. */
function dayWord(iso: string) {
  const d = new Date(iso)
  const now = Date.now()
  if (localDay(d) === localDay(new Date(now))) return 'today'
  if (localDay(d) === localDay(new Date(now + 86400000))) return 'tomorrow'
  if (localDay(d) === localDay(new Date(now - 86400000))) return 'yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

type MatchGroup = { key: string; label: string; live?: boolean; rows: Match[] }

/**
 * A competition's matches in `slots` lines: what is in play, then the latest results, then what is
 * next, day by day. Each group's label takes a line. The state is said once, in the label.
 */
function planMatches(c: Competition, slots: number): { groups: MatchGroup[]; used: number } {
  const live = c.matches.rows.filter(inPlay)
  const done = c.matches.rows.filter((m) => m.status === 'ft' && hasScore(m)).reverse()
  const next = c.matches.rows.filter((m) => m.status === 'scheduled' && new Date(m.kickoff).getTime() > Date.now() - 3 * 3600000)
  const build = (results: number) => {
    const groups: MatchGroup[] = []
    let left = slots
    if (live.length && left >= 2) {
      const rows = live.slice(0, left - 1)
      groups.push({ key: 'live', label: 'In play', live: true, rows })
      left -= rows.length + 1
    }
    const rows = done.slice(0, Math.max(0, Math.min(results, left - 1)))
    if (rows.length) {
      const days = new Set(rows.map((m) => dayWord(m.kickoff)))
      groups.push({ key: 'done', label: days.size === 1 ? `Full time, ${[...days][0]}` : 'Full time', rows })
      left -= rows.length + 1
    }
    let day = ''
    let first = true
    for (const m of next) {
      const k = localDay(new Date(m.kickoff))
      if (k !== day) {
        if (left < 2) break
        groups.push({ key: `next-${k}`, label: first ? `Next, ${dayWord(m.kickoff)}` : capital(dayWord(m.kickoff)), rows: [] })
        first = false
        day = k
        left--
      } else if (left < 1) break
      groups[groups.length - 1].rows.push(m)
      left--
    }
    return { groups, used: slots - left }
  }
  // Five results and then what is next; more or fewer results when that fills the lines exactly.
  let best = build(5)
  for (const n of [6, 4, 7, 3, 8, 2, 9, 1, 0]) {
    if (best.used === slots) break
    const b = build(n)
    if (b.used > best.used) best = b
  }
  return best
}

type TableLine = { caption: string } | { row: Standing; leader: boolean }

/** A competition's table in `slots` lines: matches in play first (they matter most), the header, then the top of the table. */
function planTable(c: Competition, slots: number): { live: Match[]; lines: TableLine[]; used: number } {
  const live = c.matches.rows.filter(inPlay).slice(0, 2)
  const left = slots - (live.length ? live.length + 1 : 0) - 1
  const names = [...new Set(c.table.rows.map((r) => r.group ?? ''))]
  const lines: TableLine[] = []
  if (names.length <= 1) c.table.rows.slice(0, Math.max(0, left)).forEach((row, i) => lines.push({ row, leader: i === 0 }))
  else {
    const per = Math.max(1, Math.floor(left / names.length) - 1)
    for (const g of names) {
      lines.push({ caption: g })
      c.table.rows.filter((r) => (r.group ?? '') === g).slice(0, per).forEach((row, i) => lines.push({ row, leader: i === 0 }))
    }
  }
  return { live, lines, used: slots - left + lines.length }
}

/** A team's name: in full when its block is wide enough, its short form (an NBA nickname) below that. Never cut. */
function Club({ team, from }: { team: string; from: 'table' | 'match' | 'live' }) {
  const { full, short } = teamNames(team)
  if (full === short) return <span className="min-w-0 leading-tight" translate="no">{full}</span>
  const [hide, show] = from === 'table' ? ['@min-[24rem]:hidden', '@min-[24rem]:inline'] : from === 'match' ? ['@min-[30rem]:hidden', '@min-[30rem]:inline'] : ['@min-[34rem]:hidden', '@min-[34rem]:inline']
  return (
    <>
      <span className={twMerge('min-w-0 leading-tight', hide)} translate="no">{short}</span>
      <span className={twMerge('hidden min-w-0 leading-tight', show)} translate="no">{full}</span>
    </>
  )
}

/** The match in one sentence, for screen readers. */
function matchWords(m: Match) {
  const home = teamNames(m.home).full
  const away = teamNames(m.away).full
  if (!hasScore(m)) return `${home} v ${away}, ${inPlay(m) ? 'in play' : kickoffLabel(m.kickoff)}.`
  if (inPlay(m)) return `In play${m.status === 'ht' ? ', half time' : m.minute ? `, ${m.minute}` : ''}: ${home} ${m.hs}, ${away} ${m.as}.`
  if (m.hs! > m.as!) return `${home} beat ${away}, ${m.hs} to ${m.as}. Full time.`
  if (m.as! > m.hs!) return `${away} won at ${home}, ${m.as} to ${m.hs}. Full time.`
  return `${home} and ${away} drew, ${m.hs} all. Full time.`
}

/**
 * One match on one line, about the score: home name, badge, score, badge, away name. The winner is in
 * bold (weight, not colour, says who won). In play, the minute leads the line in signal colour.
 * `axis` is the width of the score column in em, the same down the whole list.
 */
function MatchLine({ m, compId, axis }: { m: Match; compId: string; axis: number }) {
  const scored = hasScore(m)
  const live = inPlay(m)
  const homeWon = m.status === 'ft' && scored && m.hs! > m.as!
  const awayWon = m.status === 'ft' && scored && m.as! > m.hs!
  const side = (lost: boolean) => (live ? 'font-bold text-signal-deep' : lost ? 'font-normal text-muted' : 'font-bold')
  return (
    <li className="grid min-h-[34px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 border-t border-rule py-1 text-[14.5px] @max-[22rem]:gap-x-1.5 @max-[22rem]:text-[14px] @max-[18rem]:text-[13px]">
      <span className="sr-only">{matchWords(m)}</span>
      <span aria-hidden="true" className={twMerge('flex min-w-0 items-center justify-end gap-2 text-right @max-[22rem]:gap-1.5', homeWon && 'font-semibold')}>
        {live && <MatchState m={m} className="mr-auto hidden @min-[30rem]:inline-flex" />}
        <Club team={m.home} from={live ? 'live' : 'match'} />
        <TeamBadge team={m.home} logo={m.homeLogo} size={18} className="@max-[17rem]:hidden" />
      </span>
      <span aria-hidden="true" style={{ width: `${axis}em` }} className="grid grid-cols-[1fr_auto_1fr] items-baseline leading-4 tabular-nums">
        {/* In a narrow block the minute sits under the score, so the names keep their room. */}
        {live && <span className="order-last col-span-3 -mt-0.5 text-center text-[10px] font-semibold leading-[11px] text-signal-deep @min-[30rem]:hidden">{stateShort(m)}</span>}
        {scored ? (
          <>
            <Score compId={compId} m={m} side="home" className={twMerge('justify-self-end leading-4', side(awayWon))} />
            <span className="text-muted">–</span>
            <Score compId={compId} m={m} side="away" className={twMerge('justify-self-start leading-4', side(homeWon))} />
          </>
        ) : (
          <span className="col-span-3 text-center text-[0.93em] font-medium">{live ? 'v' : clock(m.kickoff)}</span>
        )}
      </span>
      <span aria-hidden="true" className={twMerge('flex min-w-0 items-center gap-2 @max-[22rem]:gap-1.5', awayWon && 'font-semibold')}>
        <TeamBadge team={m.away} logo={m.awayLogo} size={18} className="@max-[17rem]:hidden" />
        <Club team={m.away} from={live ? 'live' : 'match'} />
      </span>
    </li>
  )
}

/** The width of the score column for these matches, in em: wide enough for the longest score or kick-off time. */
function axisOf(rows: Match[]) {
  const digits = Math.max(1, ...rows.filter(hasScore).flatMap((m) => [String(m.hs).length, String(m.as).length]))
  const time = Math.max(0, ...rows.filter((m) => !hasScore(m)).map((m) => clock(m.kickoff).length))
  return Math.max(digits * 1.3 + 1.1, time * 0.56 + 0.4)
}

function GroupLabel({ g, first }: { g: MatchGroup; first: boolean }) {
  return (
    <h4 className={twMerge('flex h-[34px] items-center gap-2 font-sans text-[12px] font-medium tracking-normal', !first && 'border-t border-rule', g.live ? 'font-semibold text-signal-deep' : 'text-muted')}>
      {g.live && <LiveDot />}
      {g.label}
    </h4>
  )
}

function MatchGroups({ groups, compId }: { groups: MatchGroup[]; compId: string }) {
  const axis = axisOf(groups.flatMap((g) => g.rows))
  return (
    <>
      {groups.map((g, i) => (
        <React.Fragment key={g.key}>
          <GroupLabel g={g} first={i === 0} />
          <ul>{g.rows.map((m) => <MatchLine key={m.id} m={m} compId={compId} axis={axis} />)}</ul>
        </React.Fragment>
      ))}
    </>
  )
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

/** A column heading: the letter to the eye, the word to a screen reader. */
function Col({ short, full, className }: { short: string; full: string; className?: string }) {
  return (
    <th scope="col" className={twMerge('p-0 text-right font-medium', className)}>
      <span aria-hidden="true" title={full}>{short}</span>
      <span className="sr-only">{full}</span>
    </th>
  )
}

/**
 * The top of a table, one line a row. Points sports: played, won, drawn, lost, goal difference,
 * points. Win-rate sports: played, won, lost, win rate. Narrow blocks keep position, club, played
 * and points, so nothing is cut. The leader's position is on an ink plate.
 */
function BoardTable({ c, lines }: { c: Competition; lines: TableLine[] }) {
  const rate = byWinRate(c.sport)
  const rows = c.table.rows
  const draws = !rate && (c.sport === 'football' || rows.some((r) => r.d > 0))
  const diff = !rate && rows.some((r) => r.gf > 0 || r.ga > 0)
  const NUM = 'w-8 p-0 text-right @max-[23rem]:w-[1.85rem]'
  const END = 'w-10 @max-[23rem]:w-[2.3rem]'
  const WIDE = '@max-[19rem]:hidden'
  const WIDER = '@max-[21.5rem]:hidden'
  return (
    <table className="w-full table-fixed border-collapse text-[14.5px] tabular-nums">
      <caption className="sr-only">{`${c.name} table`}</caption>
      <thead>
        <tr className="h-[34px] text-[12px] text-muted">
          <th scope="col" className="w-7 p-0 text-left font-medium"><span className="sr-only">Position</span></th>
          <th scope="col" className="p-0 text-left font-medium">{c.sport === 'football' ? 'Club' : 'Team'}</th>
          <Col short="P" full="Played" className={NUM} />
          <Col short="W" full="Won" className={twMerge(NUM, WIDE)} />
          {draws && <Col short="D" full="Drawn" className={twMerge(NUM, WIDE)} />}
          <Col short="L" full="Lost" className={twMerge(NUM, WIDE)} />
          {diff && <Col short="GD" full="Goal difference" className={twMerge(NUM, WIDER, END)} />}
          <Col short={rate ? 'Pct' : 'Pts'} full={rate ? 'Win rate' : 'Points'} className={twMerge(NUM, END, 'text-ink')} />
        </tr>
      </thead>
      <tbody>
        {lines.map((line) =>
          'caption' in line ? (
            <tr key={`g-${line.caption}`} className="h-[34px] border-t border-rule">
              <th scope="colgroup" colSpan={8} className="p-0 text-left text-[12px] font-medium text-muted">{line.caption}</th>
            </tr>
          ) : (
            <tr key={`${line.row.group ?? ''}-${line.row.pos}-${line.row.team}`} className="h-[34px] border-t border-rule">
              <td className="p-0">
                <span className={twMerge('inline-flex h-[18px] w-[18px] items-center justify-center rounded-[3px] text-[12.5px]', line.leader ? 'bg-ink font-bold text-white' : 'text-muted')}>{line.row.pos}</span>
              </td>
              <th scope="row" className={twMerge('p-0 text-left', line.leader ? 'font-semibold' : 'font-normal')}>
                <span className="flex items-center gap-2"><TeamBadge team={line.row.team} logo={line.row.logo} size={18} /><Club team={line.row.team} from="table" /></span>
              </th>
              <td className={twMerge(NUM, 'text-muted')}>{line.row.p}</td>
              <td className={twMerge(NUM, WIDE)}>{line.row.w}</td>
              {draws && <td className={twMerge(NUM, WIDE)}>{line.row.d}</td>}
              <td className={twMerge(NUM, WIDE)}>{line.row.l}</td>
              {diff && <td className={twMerge(NUM, WIDER, 'text-muted')}>{signed(line.row.gf - line.row.ga)}</td>}
              <td className={twMerge(NUM, 'font-bold')}>{rate ? (line.row.pct ?? (line.row.p ? line.row.w / line.row.p : 0)).toFixed(3).replace(/^0/, '') : <CountUp value={line.row.pts} />}</td>
            </tr>
          )
        )}
      </tbody>
    </table>
  )
}

type SportPanel = { key: string; comp: Competition; kind: 'table' | 'matches' }

const linesUsed = (p: SportPanel, slots: number) => (p.kind === 'table' ? planTable(p.comp, slots).used : planMatches(p.comp, slots).used)

/** The most lines (up to `max`) that every panel in a row can fill, so they end level. */
function levelLines(row: SportPanel[], max: number) {
  let slots = max
  for (let i = 0; i < 4; i++) {
    const least = Math.min(...row.map((p) => linesUsed(p, slots)))
    if (least >= slots) break
    slots = least
  }
  return slots
}

function SportBlock({ panel, slots, sample, surface, className }: { panel: SportPanel; slots: number; sample: boolean; surface: Surface; className?: string }) {
  const c = panel.comp
  const live = c.matches.rows.some(inPlay)
  const table = panel.kind === 'table' ? planTable(c, slots) : null
  const matches = panel.kind === 'matches' ? planMatches(c, slots) : null
  const at = (panel.kind === 'table' && !live ? c.table.fetchedAt : c.matches.fetchedAt) ?? c.fetchedAt
  const kinds = matches ? matches.groups.map((g) => g.key) : []
  const title = !matches ? c.name : `${c.name} ${kinds.includes('live') ? 'scores' : kinds.includes('done') ? 'results' : 'fixtures'}`
  return (
    <Block
      surface={surface}
      className={className}
      title={title}
      fresh={sample ? <Freshness state="stale">Sample data, not live</Freshness> : c.stale ? <Freshness state="stale">{`Stale: last updated ${ago(at)}`}</Freshness> : <Freshness>{`${live ? 'Live. ' : ''}Updated ${ago(at)}`}</Freshness>}
      note={<SportCredit comp={c} sample={sample} />}
    >
      {table && table.live.length > 0 && <MatchGroups compId={c.id} groups={[{ key: 'live', label: 'In play', live: true, rows: table.live }]} />}
      {table && <BoardTable c={c} lines={table.lines} />}
      {matches && <MatchGroups compId={c.id} groups={matches.groups} />}
    </Block>
  )
}

/** A figure under its label: the grid's cells share two baselines, labels on one and figures on the other. */
function Figure({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] leading-[18px] text-muted">{label}</dt>
      <dd className="flex items-center gap-1.5 whitespace-nowrap text-[19px] font-semibold leading-7 tracking-[-0.02em] tabular-nums">{children}</dd>
    </div>
  )
}

/** The reader's town now and for three days, on one line. */
function WeatherBlock({ w, surface, className }: { w: Weather; surface: Surface; className?: string }) {
  const now = w.now!
  const { Icon, label } = weatherIcon(now.symbol)
  const words = `${label}${now.wind !== null ? `, wind ${Math.round(now.wind)} m/s` : ''}${now.precipNextHour !== null && now.precipNextHour > 0 ? `, ${now.precipNextHour} mm rain next hour` : ''}. `
  return (
    <Block
      surface={surface}
      className={className}
      title={`Weather in ${w.location!.city}`}
      fresh={w.sample ? <Freshness state="stale">Sample data, not live</Freshness> : w.stale ? <Freshness state="stale">{`Stale: last updated ${ago(w.fetchedAt)}`}</Freshness> : <Freshness>{`Updated ${ago(w.fetchedAt)}`}</Freshness>}
      note={
        w.sample ? (
          'Sample data for development. Not a forecast.'
        ) : (
          <>
            {words}
            Weather data: <a href={w.credit.url} target="_blank" rel="noopener noreferrer" className={LINK}>{w.credit.name}</a>,{' '}
            <a href={w.credit.licenceUrl} target="_blank" rel="noopener noreferrer license" className={LINK}>{w.credit.licence}</a>
          </>
        )
      }
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1.5 @min-[23rem]:grid-cols-4">
        <Figure label="Now">
          <Icon aria-hidden="true" className="size-[18px] flex-none" strokeWidth={1.8} />
          {degrees(now.temp)}
        </Figure>
        {w.days.slice(0, 3).map((d) => {
          const day = weatherIcon(d.symbol)
          return (
            <Figure key={d.date} label={weekday(d.date)}>
              <day.Icon aria-label={day.label} className="size-[18px] flex-none" strokeWidth={1.8} />
              {degrees(d.max)}
              <span className="text-[15px] font-normal tracking-normal text-muted">{degrees(d.min)}</span>
            </Figure>
          )
        })}
      </dl>
    </Block>
  )
}

/** The day's reference rates on one line. */
function RatesBlock({ rates, asOf, live, surface, className }: Pick<Rates, 'rates' | 'asOf'> & { live: boolean; surface: Surface; className?: string }) {
  const { currency } = useMoney()
  const per = (from: string, to: string) => (rates[to] ?? 0) / (rates[from] || 1)
  const pairs: [string, string][] = [['USD', 'RWF'], ['EUR', 'RWF'], ['EUR', 'USD']]
  if (!['USD', 'RWF', 'EUR'].includes(currency) && rates[currency]) pairs.push(['USD', currency])
  return (
    <Block
      surface={surface}
      className={className}
      title="Exchange rates"
      fresh={live ? <Freshness>{`Daily rates of ${asOf ? new Date(asOf).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : 'today'}`}</Freshness> : <Freshness state="stale">Built-in table, not today's rates</Freshness>}
      note={live ? 'Reference rates, not for trading. Source: public daily feed.' : 'Reference rates, not for trading. The live feed could not be reached.'}
    >
      <dl className={twMerge('grid gap-x-4 gap-y-2 pt-1.5', pairs.length === 3 ? 'grid-cols-3' : 'grid-cols-2 @min-[21rem]:grid-cols-4')}>
        {pairs.map(([from, to]) => (
          <Figure key={from + to} label={<span translate="no">{`${from}/${to}`}</span>}>{fmtRate(per(from, to))}</Figure>
        ))}
      </dl>
    </Block>
  )
}

const TEMPLATE = {
  even: 'md:grid-cols-2',
  table: 'md:grid-cols-2 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]',
  matches: 'md:grid-cols-2 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]',
}

/**
 * The live data, composed as one board rather than separate tiles. Sport sits in rows of two blocks
 * that line up row for row and end level: a table beside a list of matches, each match on one line
 * with its state said once. An odd competition out shows its table and its matches side by side.
 * Weather and exchange rates run along the foot, figures on one line. Every block names its
 * provider and its age; a block with no data is left out. Sample figures appear in demo mode only.
 */
export function LiveHub({ surface = 'white' }: { surface?: Surface }) {
  const sport = useSport()
  const [edition] = useEdition()
  const weather = useWeather(edition.code)
  const money = useRates()
  const sample = !!sport.board?.sample

  // Points sports lead with their table; win-rate sports (basketball, NFL, MLB) with their scores.
  const panels: SportPanel[] = []
  const spare: SportPanel[] = []
  for (const c of sport.status === 'ready' ? sport.board!.competitions : []) {
    if (!c.fetchedAt && !sample) continue
    const table: SportPanel | null = c.table.rows.length ? { key: c.id, comp: c, kind: 'table' } : null
    const matches: SportPanel | null = planMatches(c, 4).used >= 2 ? { key: `${c.id}:matches`, comp: c, kind: 'matches' } : null
    const [lead, other] = byWinRate(c.sport) ? [matches, table] : [table, matches]
    if (lead ?? other) panels.push((lead ?? other)!)
    if (lead && other) spare.push(other)
  }
  // An odd one out: the last competition that has both shows both, side by side.
  if (panels.length % 2 === 1 && spare.length) {
    const extra = spare[spare.length - 1]
    const at = panels.findIndex((p) => p.comp === extra.comp)
    panels.splice(extra.kind === 'matches' ? at + 1 : at, 0, extra)
  }

  const template = panels.length < 2 ? 'even' : panels[0].kind === panels[1].kind ? 'even' : panels[0].kind
  const cell = { surface }
  const foot: React.ReactNode[] = []
  const showWeather = weather.status === 'ready' && !!weather.weather?.now && !!weather.weather.location
  const showRates = money.source === 'live' || DEMO
  // The weather needs the wider column.
  const weatherFirst = template !== 'table'
  const weatherAt = (className?: string) => <WeatherBlock key="weather" w={weather.weather!} className={className} {...cell} />
  const ratesAt = (className?: string) => <RatesBlock key="rates" rates={money.rates} asOf={money.asOf} live={money.source === 'live'} className={className} {...cell} />
  const two = showWeather && showRates
  if (two) foot.push(...(weatherFirst ? [weatherAt(), ratesAt()] : [ratesAt(), weatherAt()]))
  else if (showWeather) foot.push(weatherAt('md:col-span-2'))
  else if (showRates) foot.push(ratesAt('md:col-span-2'))

  if (DEMO) {
    foot.push(
      <Block key="commodities" title="Commodities" fresh={<Freshness state="stale">Sample data, not live</Freshness>} note="No commodities provider is connected. Shown in demo mode only." {...cell}>
        <dl className="grid grid-cols-3 gap-x-4 pt-1.5">
          {([['Brent', '$97.83', '−17%'], ['WTI', '$90.20', '−13%'], ['Gold, oz', '$4,074', '+4.5%']] as const).map(([label, value, change]) => (
            <Figure key={label} label={label}><CountUp value={value} /><span className="text-[13px] font-normal tracking-normal text-muted @max-[22rem]:hidden">{change}</span></Figure>
          ))}
        </dl>
      </Block>,
      <Block key="temperature" title="Global temperature" fresh={<Freshness state="stale">Sample data, not live</Freshness>} note="No climate data provider is connected. Shown in demo mode only." {...cell}>
        <dl className="grid pt-1.5">
          <Figure label="October 2026 against the pre-industrial estimate"><CountUp value="+1.75°C" /></Figure>
        </dl>
      </Block>
    )
  }

  if (!panels.length && !foot.length) return null
  const rows: SportPanel[][] = []
  for (let i = 0; i < panels.length; i += 2) rows.push(panels.slice(i, i + 2))
  return (
    <div data-reveal className={twMerge('grid gap-px overflow-hidden rounded-[var(--radius-media)] bg-rule shadow-[0_1px_0_rgba(14,20,36,.06)]', TEMPLATE[template])}>
      {rows.map((row) => {
        const slots = levelLines(row, 9)
        return row.map((p) => <SportBlock key={p.key} panel={p} slots={slots} sample={sample} className={row.length === 1 ? 'md:col-span-2' : undefined} {...cell} />)
      })}
      {foot}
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
