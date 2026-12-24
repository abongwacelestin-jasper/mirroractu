/**
 * Results and fixtures for one competition: one line a match (home, crest, score or kick-off time,
 * crest, away), grouped under the day they are played, flowing into as many columns as the names
 * allow. A match opens its match centre. Beside each fixture, a control opens the two teams'
 * records so far, side by side (position, points a game, home and away record, goals, last five,
 * their meetings in the results we hold): figures from the table and the stored results, never a
 * prediction.
 */
import { type ReactNode, useMemo, useState } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { groupShort, ordinalOf, pct3, per } from './insights'
import { FormChips, LiveDot, Score, justChanged, matchLabel } from './live'
import { TeamBadge, crestOf, teamBrief } from './TeamBadge'
import { recentMatches, upcomingMatches } from '@/components/live/LiveHub'
import { Competition, Match, byWinRate, hasScore, inPlay } from '@/live/sport'
import type { Analytics, Split, TeamStats } from '@/live/sportStats'

const dayKey = (d: Date) => d.toLocaleDateString('en-CA')
function dayLabel(iso: string) {
  const d = new Date(iso)
  const now = Date.now()
  const k = dayKey(d)
  if (k === dayKey(new Date(now))) return 'Today'
  if (k === dayKey(new Date(now + 86400000))) return 'Tomorrow'
  if (k === dayKey(new Date(now - 86400000))) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

function byDay(list: Match[]) {
  const days: { key: string; label: string; rows: Match[] }[] = []
  for (const m of list) {
    const key = dayKey(new Date(m.kickoff))
    const last = days.at(-1)
    if (last?.key === key) last.rows.push(m)
    else days.push({ key, label: dayLabel(m.kickoff), rows: [m] })
  }
  return days
}

const record = (s: Split, draws: boolean) => (draws ? `W${s.w} D${s.d} L${s.l}` : `${s.w}–${s.l}`)

type Line = { label: string; home: ReactNode; away: ReactNode }
/** The two teams' records so far, measure by measure. Figures only; empty when the analytics lack either team. */
function compareLines(comp: Competition, m: Match, analytics: Analytics): Line[] {
  const rate = byWinRate(comp.sport)
  const football = comp.sport === 'football'
  const stat = (t: string) => analytics.teams.find((x) => x.team === t)
  const row = (t: string) => comp.table.rows.find((x) => x.team === t)
  const [h, a] = [stat(m.home), stat(m.away)]
  const [hr, ar] = [row(m.home), row(m.away)]
  const draws = football || comp.table.rows.some((r) => r.d > 0)
  const place = (r: typeof hr) => (r ? `${ordinalOf(r.pos)}${r.group ? `, ${groupShort(r.group)}` : ''}` : '–')
  const lines: Line[] = []
  if (hr && ar) lines.push({ label: 'Position', home: place(hr), away: place(ar) })
  if (h && a) {
    if (rate) lines.push({ label: 'Win rate', home: pct3(h.winRate), away: pct3(a.winRate) })
    else if (h.ppg !== null && a.ppg !== null) lines.push({ label: 'Points a game', home: h.ppg.toFixed(2), away: a.ppg.toFixed(2) })
    lines.push({ label: 'Home v away record', home: record(h.home, draws), away: record(a.away, draws) })
    lines.push({ label: football ? 'Goals a game' : 'Scored a game', home: football ? h.gfPer.toFixed(2) : per(h.all.gf, h.all.p).toFixed(1), away: football ? a.gfPer.toFixed(2) : per(a.all.gf, a.all.p).toFixed(1) })
    lines.push({ label: football ? 'Conceded a game' : 'Allowed a game', home: football ? h.gaPer.toFixed(2) : per(h.all.ga, h.all.p).toFixed(1), away: football ? a.gaPer.toFixed(2) : per(a.all.ga, a.all.p).toFixed(1) })
    if (h.form.length && a.form.length) lines.push({ label: 'Last five', home: <FormChips form={h.form} small />, away: <FormChips form={a.form} small /> })
  }
  return lines
}
const metText = (m: Match, analytics: Analytics) => {
  const met = analytics.upcoming.find((u) => u.match.id === m.id)?.h2h
  return met && met.meetings > 0
    ? `Their last ${met.meetings === 1 ? 'meeting' : `${met.meetings} meetings`} we hold: ${met.homeWins} to ${m.home}, ${met.draws} drawn, ${met.awayWins} to ${m.away}. Records so far, not a prediction.`
    : 'Records so far this season, not a prediction.'
}

/** The comparison under a fixture's own row. */
function Compare({ comp, m, analytics, id }: { comp: Competition; m: Match; analytics: Analytics; id: string }) {
  const lines = compareLines(comp, m, analytics)
  if (!lines.length) return null
  return (
    <div id={id} className="border-t border-rule bg-paper/70 px-2 pb-2 pt-1.5">
      <table className="w-full border-collapse text-[13px] tabular-nums">
        <caption className="sr-only">{`${m.home} and ${m.away}: records so far this season`}</caption>
        <thead className="sr-only">
          <tr><th scope="col">{m.home}</th><th scope="col">Measure</th><th scope="col">{m.away}</th></tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.label}>
              <td className="w-[32%] py-[3px] text-right font-semibold">{l.home}</td>
              <th scope="row" className="px-2 py-[3px] text-center text-[12px] font-normal text-muted">{l.label}</th>
              <td className="w-[32%] py-[3px] text-left font-semibold">{l.away}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-center text-[12px] leading-snug text-muted">{metText(m, analytics)}</p>
    </div>
  )
}

/**
 * The next fixture, across the top of the card: the pairing and its kick-off, then the two teams'
 * records so far as a tape of measures, home figure to the left of each rule and away to the right.
 */
function NextUp({ comp, m, analytics, onOpen }: { comp: Competition; m: Match; analytics: Analytics; onOpen: () => void }) {
  const lines = compareLines(comp, m, analytics)
  if (lines.length < 3) return null
  return (
    <section aria-label={`Next up: ${m.home} v ${m.away}`} className="mt-2.5 bg-paper/70 px-3 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <button type="button" onClick={onOpen} aria-label={matchLabel(m)} className="group flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-left text-[17px] font-bold leading-tight tracking-[-0.015em]">
          <TeamBadge team={m.home} logo={m.homeLogo ?? crestOf(comp, m.home)} size={24} />
          <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{m.home}</span>
          <span className="text-[13px] font-normal text-muted">v</span>
          <TeamBadge team={m.away} logo={m.awayLogo ?? crestOf(comp, m.away)} size={24} />
          <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{m.away}</span>
        </button>
        <p className="text-[13px] tabular-nums text-muted">{`Next up: ${dayLabel(m.kickoff)}, ${timeOf(m.kickoff)}`}</p>
      </div>
      <dl className="mt-2 flex flex-wrap justify-around gap-x-5 gap-y-2 border-t border-rule pt-2 lg:justify-between">
        {lines.map((l) => (
          <div key={l.label} className="flex-none text-center">
            <dt className="text-[12px] text-muted">{l.label}</dt>
            <dd className="mt-0.5 grid grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)] items-center gap-x-2 whitespace-nowrap text-[13.5px] font-semibold tabular-nums">
              <span className="flex justify-end text-right"><span className="sr-only">{`${m.home}: `}</span>{l.home}</span>
              <span aria-hidden="true" className="h-4 bg-rule-strong" />
              <span className="flex justify-start text-left"><span className="sr-only">{`${m.away}: `}</span>{l.away}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[12px] leading-snug text-muted">{`${m.home} to the left of each rule, ${m.away} to the right. ${metText(m, analytics)}`}</p>
    </section>
  )
}

/** A team's name in a row: whole from 640px up; on phones an NBA team goes by its nickname. */
function Name({ team }: { team: string }) {
  const brief = teamBrief(team)
  if (brief === team) return <span className="min-w-0 [overflow-wrap:anywhere]">{team}</span>
  return (
    <>
      <span className="min-w-0 [overflow-wrap:anywhere] sm:hidden">{brief}</span>
      <span className="min-w-0 max-sm:hidden">{team}</span>
    </>
  )
}

function Row({ comp, m, onOpen, analytics, open, onToggle }: { comp: Competition; m: Match; onOpen: () => void; analytics: Analytics | null; open: boolean; onToggle: () => void }) {
  const scored = hasScore(m)
  const live = inPlay(m)
  const homeWon = m.status === 'ft' && scored && m.hs! > m.as!
  const awayWon = m.status === 'ft' && scored && m.as! > m.hs!
  const has = (t: string): TeamStats | undefined => analytics?.teams.find((x) => x.team === t)
  const comparable = m.status === 'scheduled' && !!analytics && !!has(m.home) && !!has(m.away)
  const panel = `cmp-${comp.id}-${m.id}`.replace(/[^a-zA-Z0-9_-]/g, '-')
  return (
    <li className="break-inside-avoid border-b border-rule">
      <div className={twMerge('grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_28px] items-center sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_34px]', justChanged(comp.id, m) && 'score-flash')}>
        <button type="button" onClick={onOpen} aria-label={matchLabel(m)} className="col-span-3 grid min-h-[38px] grid-cols-subgrid items-center gap-x-1.5 py-1.5 pl-1 text-left text-[13.5px] min-[360px]:gap-x-2 leading-tight sm:text-[14px] transition-colors duration-150 hover:bg-paper/70">
          <span className={twMerge('flex min-w-0 items-center justify-end gap-2 text-right', homeWon && 'font-semibold', awayWon && 'text-muted')}>
            <Name team={m.home} />
            <TeamBadge team={m.home} logo={m.homeLogo ?? crestOf(comp, m.home)} size={20} className="max-[359px]:hidden" />
          </span>
          {scored ? (
            <span className="flex min-w-[40px] items-baseline justify-center gap-0.5 text-[15px] min-[360px]:min-w-[46px] min-[360px]:text-[16px] font-extrabold">
              <Score compId={comp.id} m={m} side="home" className={awayWon ? 'font-medium text-muted' : ''} />
              <span className="font-normal text-muted">–</span>
              <Score compId={comp.id} m={m} side="away" className={homeWon ? 'font-medium text-muted' : ''} />
            </span>
          ) : (
            <span className="min-w-[40px] text-center text-[12.5px] min-[360px]:min-w-[46px] min-[360px]:text-[13px] font-semibold tabular-nums">{m.status === 'scheduled' ? timeOf(m.kickoff) : m.status === 'postponed' ? 'Postponed' : m.status === 'cancelled' ? 'Called off' : 'v'}</span>
          )}
          <span className={twMerge('flex min-w-0 items-center gap-2', awayWon && 'font-semibold', homeWon && 'text-muted')}>
            <TeamBadge team={m.away} logo={m.awayLogo ?? crestOf(comp, m.away)} size={20} className="max-[359px]:hidden" />
            <Name team={m.away} />
          </span>
        </button>
        {comparable ? (
          <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={open ? panel : undefined} aria-label={`${open ? 'Hide' : 'Compare'} the records of ${m.home} and ${m.away}`} title="Compare records so far" className="flex h-full min-h-[38px] items-center justify-center text-muted transition-colors duration-150 hover:bg-paper/70 hover:text-ink">
            <ChevronDown aria-hidden="true" className={twMerge('size-4 transition-transform duration-150', open && 'rotate-180')} />
          </button>
        ) : (
          <span className={twMerge('flex items-center justify-center gap-1 text-center text-[12px] tabular-nums', live ? 'font-semibold text-signal' : 'text-muted')}>
            {live && <LiveDot />}
            {live ? <><span className="sr-only">In play, </span>{m.status === 'ht' ? 'HT' : m.minute ?? 'Live'}</> : m.status === 'ft' ? <abbr title="Full time" className="no-underline">FT</abbr> : null}
          </span>
        )}
      </div>
      {comparable && open && <Compare comp={comp} m={m} analytics={analytics!} id={panel} />}
    </li>
  )
}

export function Fixtures({ comp, analytics, onMatch }: { comp: Competition; analytics: Analytics | null; onMatch: (id: string) => void }) {
  const [more, setMore] = useState(false)
  const results = useMemo(() => recentMatches(comp.matches.rows, more ? 20 : 6), [comp.matches.rows, more])
  const next = useMemo(() => upcomingMatches(comp.matches.rows, more ? 40 : 10), [comp.matches.rows, more])
  const total = comp.matches.rows.filter((m) => inPlay(m) || m.status === 'ft' || m.status === 'scheduled').length
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const isOpen = (id: string) => !!opened[id]
  // The soonest fixture leads the card with its comparison, unless a match is in play (the scores lead then).
  const lead = analytics && !comp.matches.rows.some(inPlay) ? next.find((m) => m.status === 'scheduled') : undefined
  const days = useMemo(() => [...byDay(results), ...byDay(next)], [results, next])
  // Columns as wide as the longest pairing needs, so names are whole from tablets up.
  const longest = Math.max(8, ...[...results, ...next].flatMap((m) => [m.home.length, m.away.length]))
  const columnWidth = Math.round(2 * (longest * 7.3 + 28) + 100)
  const canCompare = !!analytics && next.some((m) => m.status === 'scheduled')
  return (
    <>
      <h3 className="flex items-center gap-2 border-b border-rule pb-2 text-[15px] tracking-normal"><CalendarDays aria-hidden="true" className="size-4" /> Results and fixtures</h3>
      {!days.length && <p className="py-3 text-[14.5px] text-muted">No matches in the next few days.</p>}
      {lead && <NextUp comp={comp} m={lead} analytics={analytics!} onOpen={() => onMatch(lead.id)} />}
      {days.length > 0 && (
        <div className="[column-gap:28px] [column-rule:1px_solid_var(--color-rule)]" style={{ columnWidth }}>
          {days.map((d, i) => (
            <section key={`${d.key}-${i}`} aria-label={d.label}>
              <h4 className="break-after-avoid border-b border-rule-strong pb-1 pt-2.5 text-[12.5px] font-semibold tracking-normal text-muted">{d.label}</h4>
              <ul>
                {d.rows.map((m) => <Row key={m.id} comp={comp} m={m} onOpen={() => onMatch(m.id)} analytics={analytics} open={isOpen(m.id)} onToggle={() => setOpened((o) => ({ ...o, [m.id]: !isOpen(m.id) }))} />)}
              </ul>
            </section>
          ))}
        </div>
      )}
      <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
        {!more && total > results.length + next.length && (
          <button type="button" onClick={() => setMore(true)} className="text-[13px] font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">Show more matches</button>
        )}
        <span>{canCompare ? 'Tap a match for its centre. The arrow beside a fixture compares the two teams’ records so far.' : 'Tap a match for its centre.'}</span>
      </p>
    </>
  )
}
