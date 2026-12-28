/**
 * "What the table says": the Scoreboard's findings, as a ledger on ink beside the table. Each line
 * is one finding (the lead at the top, runs, attack and defence, home and away, who moved), worked
 * out from the provider's table and MirrorActu's analytics of the stored results; the foot names
 * both and their age. The lead is drawn as a race rail: the teams nearest the top, placed by how
 * far each is behind.
 */
import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { insightsFor, raceFor } from './insights'
import { FormChips } from './live'
import { TeamBadge, crestOf } from './TeamBadge'
import { Competition } from '@/live/sport'
import type { Analytics } from '@/live/sportStats'
import { ago } from '@/live/webTrends'

/** The teams nearest the top on one line, the leader at the right, each placed by its gap. */
function RaceRail({ comp, group }: { comp: Competition; group: string }) {
  const race = raceFor(comp, group)
  if (!race) return null
  const seen = new Map<number, number>()
  const words = race.runners.map((r, i) => (i === 0 ? `${r.team} lead on ${race.leaderFigure}` : `${r.team} ${r.behind === 0 ? 'level' : `${r.behind} ${race.rate ? 'games' : 'points'} behind`}`)).join(', ')
  return (
    <div className="mt-2">
      <div role="img" aria-label={`The race at the top: ${words}.`} className="relative mx-[11px] h-[26px]">
        <span aria-hidden="true" className="absolute inset-x-[-11px] top-1/2 h-px bg-rule-dark" />
        {[...race.runners].reverse().map((r) => {
          const stack = seen.get(r.behind) ?? 0
          seen.set(r.behind, stack + 1)
          return (
            <span key={r.team} aria-hidden="true" title={`${r.team}: ${r.figure}`} className="absolute top-1/2" style={{ left: `${(1 - r.behind / race.span) * 100}%`, transform: `translate(calc(-50% - ${stack * 11}px), -50%)` }}>
              <TeamBadge team={r.team} logo={crestOf(comp, r.team)} size={22} plate />
            </span>
          )
        })}
      </div>
      <p aria-hidden="true" className="mt-0.5 flex justify-between text-[11.5px] tabular-nums text-mirror">
        <span>{race.lastFigure}</span>
        <span>{race.leaderFigure}</span>
      </p>
    </div>
  )
}

export function ScoreInsights({ comp, analytics, onTeam, teamHref, all, shown = 6, className }: { comp: Competition; analytics: Analytics | null; onTeam?: (team: string) => void; /** The club's own page: with it each name is a link. */ teamHref?: (team: string) => string; /** Show every finding (the table beside it is open in full). */ all?: boolean; shown?: number; className?: string }) {
  const list = useMemo(() => insightsFor(comp, analytics), [comp, analytics])
  const [more, setMore] = useState(false)
  if (!list.length) return null
  const every = all || more
  // A plain click goes through onTeam, so the desk can note the reader's place first; a new-tab click is the browser's.
  const open = (e: React.MouseEvent, team: string) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    onTeam?.(team)
  }
  const items = every ? list : list.slice(0, shown)
  const a = analytics
  const source = a?.results.count
    ? `Worked out by MirrorActu from the ${comp.source} table${comp.table.fetchedAt ? `, updated ${ago(comp.table.fetchedAt)}` : ''}, and ${a.results.count} stored results${a.results.updatedAt ? `, the newest ${ago(a.results.updatedAt)}` : ''}.`
    : `Worked out by MirrorActu from the ${comp.source} table${comp.table.fetchedAt ? `, updated ${ago(comp.table.fetchedAt)}` : ''}.`
  return (
    <section data-reveal aria-label={`What the ${comp.name} table says`} className={twMerge('flex min-w-0 flex-col bg-ink p-3.5 text-white sm:p-4', className)}>
      <h3 className="border-b border-rule-dark pb-2 text-[15px] tracking-normal">What the table says</h3>
      <ul className="grid flex-1 grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3 xl:flex xl:flex-col">
        {items.map((it) => (
          <li key={it.key} className={'flex min-w-0 flex-col border-b border-rule-dark py-1.5 xl:flex-1 xl:justify-center'}>
            <p className="text-[12px] leading-tight text-mirror">{it.label}</p>
            <p className="mt-0.5 flex items-center justify-between gap-3">
              {onTeam && teamHref ? (
                <Link to={teamHref(it.team)} state={{ fromSport: true }} onClick={(e) => open(e, it.team)} title={`${it.team}: results, squad and season statistics`} className="flex min-w-0 items-center gap-2 text-left text-[15px] font-semibold decoration-signal decoration-2 underline-offset-4 hover:underline">
                  <TeamBadge team={it.team} logo={crestOf(comp, it.team)} size={20} plate />
                  <span className="min-w-0">{it.team}</span>
                </Link>
              ) : onTeam ? (
                <button type="button" onClick={() => onTeam(it.team)} className="flex min-w-0 items-center gap-2 text-left text-[15px] font-semibold decoration-signal decoration-2 underline-offset-4 hover:underline">
                  <TeamBadge team={it.team} logo={crestOf(comp, it.team)} size={20} plate />
                  <span className="min-w-0">{it.team}</span>
                </button>
              ) : (
                <span className="flex min-w-0 items-center gap-2 text-[15px] font-semibold"><TeamBadge team={it.team} logo={crestOf(comp, it.team)} size={20} plate /><span className="min-w-0">{it.team}</span></span>
              )}
              <span className="flex flex-none items-center gap-2">
                {it.form && <FormChips form={it.form} small dark />}
                <b className="whitespace-nowrap text-[16px] font-extrabold tabular-nums tracking-[-0.01em]">{it.value}</b>
              </span>
            </p>
            {it.detail && <p className="mt-0.5 text-[12.5px] leading-snug text-mirror">{it.detail}</p>}
            {it.race !== undefined && <RaceRail comp={comp} group={it.race} />}
          </li>
        ))}
      </ul>
      {!every && list.length > items.length && (
        <button type="button" onClick={() => setMore(true)} className="mt-2.5 self-start text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
          {`Show all ${list.length} findings`}
        </button>
      )}
      <p className="mt-2.5 text-[12px] leading-snug text-mirror">{source}</p>
    </section>
  )
}
