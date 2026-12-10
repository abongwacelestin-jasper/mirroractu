/**
 * The numbers behind the table, for one competition: the season in figures, the points race, who
 * is in form, top scorers and, for football leagues far enough into the season, where each team
 * would finish on its current points per game (labelled as the plain extrapolation it is).
 * All of it is worked out on the server from stored results and tables, never from a reader's
 * request to a provider. Each block names its source and age.
 */
import React, { useState } from 'react'
import { twMerge } from 'tailwind-merge'

import { LineChart, SERIES, ShareBar, niceTicks } from './charts'
import { FormChips } from './live'
import { TeamBadge, crestOf } from './TeamBadge'
import { ordinal } from './TeamView'
import { Competition } from '@/live/sport'
import type { Analytics, Result } from '@/live/sportStats'
import { ago } from '@/live/webTrends'

const formPoints = (f: string[]) => f.reduce((n, r) => n + (r === 'W' ? 3 : r === 'D' ? 1 : 0), 0)
const resultText = (r: Result) => `${r.home} ${r.hs}–${r.as} ${r.away}`
const dayLabel = (l: number | string) => (typeof l === 'number' ? `MD ${l}` : new Date(`${l}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }))

function Panel({ title, children, className, foot }: { title: string; children: React.ReactNode; className?: string; foot?: React.ReactNode }) {
  return (
    <section data-reveal className={twMerge('flex min-w-0 flex-col bg-white p-5', className)}>
      <h3 className="mb-3 border-b border-rule pb-2.5 text-[15px] tracking-normal">{title}</h3>
      <div className="flex-1">{children}</div>
      {foot && <p className="mt-3 text-[12.5px] text-muted">{foot}</p>}
    </section>
  )
}

function Figure({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="border-t border-rule pt-2">
      <p className="text-[12.5px] text-muted">{label}</p>
      <p className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{value}</p>
      {note && <p className="text-[12.5px] leading-snug text-muted">{note}</p>}
    </div>
  )
}

export function SportAnalytics({ comp, analytics, onTeam }: { comp: Competition; analytics: Analytics; onTeam: (team: string) => void }) {
  const [allProjection, setAllProjection] = useState(false)
  const football = comp.sport === 'football'
  const a = analytics
  const source = `Worked out by MirrorActu from ${a.results.count} ${comp.source} results${a.results.updatedAt ? `, newest stored ${ago(a.results.updatedAt)}` : ''}.`
  if (!a.results.count && !a.scorers) return null

  // The points race: today's top four, their points after each matchday (or day).
  const h = a.history
  const top = comp.table.rows.filter((r) => !r.group || r.group === comp.table.rows[0].group).slice(0, 4).map((r) => r.team)
  const race = football && h && h.labels.length >= 2 ? top.map((t) => h.series.find((x) => x.team === t)).filter((x): x is NonNullable<typeof x> => !!x) : []
  const maxPts = Math.max(0, ...race.flatMap((x) => x.pts.filter((v): v is number => v !== null)))

  // In form: points (or wins) from the last five games.
  const inForm = [...a.teams].filter((t) => t.form.length >= 3).sort((x, y) => (football ? formPoints(y.form) - formPoints(x.form) : y.form.filter((f) => f === 'W').length - x.form.filter((f) => f === 'W').length) || y.all.p - x.all.p).slice(0, 8)

  const proj = a.projection
  const projRows = proj ? (allProjection ? proj.rows : proj.rows.slice(0, 8)) : []

  return (
    <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
      {a.league && (
        <Panel title={`${comp.name} in numbers`} className="lg:col-span-5" foot={source}>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Figure label={football ? 'Goals per game' : 'Points per game, both teams'} value={a.league.goalsPerGame.toFixed(football ? 2 : 1)} note={`${a.league.goals.toLocaleString()} in ${a.league.matches} games`} />
            {football ? (
              <Figure label="Draws" value={`${a.league.draws}%`} note="of games" />
            ) : (
              <Figure label="Home wins" value={`${a.league.homeWins}%`} note="of games" />
            )}
          </div>
          <div className="mt-4">
            <p className="mb-1.5 text-[12.5px] text-muted">Results, home win / draw / away win</p>
            <ShareBar parts={[{ label: 'Home win', value: a.league.homeWins, color: SERIES[0] }, { label: 'Draw', value: a.league.draws, color: '#c9d1dc' }, { label: 'Away win', value: a.league.awayWins, color: SERIES[1] }]} />
            <p className="mt-1.5 flex justify-between text-[12.5px] tabular-nums">
              <span className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block size-2 rounded-full" style={{ background: SERIES[0] }} />Home {a.league.homeWins}%</span>
              {(football || a.league.draws > 0) && <span className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block size-2 rounded-full bg-mirror-light" />Draw {a.league.draws}%</span>}
              <span className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block size-2 rounded-full" style={{ background: SERIES[1] }} />Away {a.league.awayWins}%</span>
            </p>
          </div>
          <dl className="mt-4 grid gap-2 text-[14px]">
            {a.league.biggestWin && <div><dt className="text-[12.5px] text-muted">Biggest win</dt><dd>{resultText(a.league.biggestWin)}</dd></div>}
            {a.league.highestScoring && a.league.highestScoring.id !== a.league.biggestWin?.id && <div><dt className="text-[12.5px] text-muted">Most {football ? 'goals' : 'points'} in a game</dt><dd>{resultText(a.league.highestScoring)}</dd></div>}
          </dl>
        </Panel>
      )}

      {race.length >= 2 && (
        <Panel
          title="The points race"
          className="lg:col-span-7"
          foot={
            h!.basis === 'matchday'
              ? `Points after each matchday for today's top ${race.length}. ${source}${h!.adjusted.length ? ` Rebuilt points differ from the official table for ${h!.adjusted.join(', ')}.` : ''}`
              : `Points by day, from our daily copy of the official ${comp.source} table.`
          }
        >
          <LineChart
            title={`Points, top ${race.length}`}
            labels={h!.labels}
            lines={race.map((x, i) => ({ key: x.team, name: x.team, values: x.pts, color: SERIES[i] }))}
            yMin={0}
            yMax={niceTicks(maxPts).at(-1)!}
            yTicks={niceTicks(maxPts)}
            xName={h!.basis === 'matchday' ? 'Matchday' : 'Day'}
            yName="Points"
            xFormat={dayLabel}
          />
        </Panel>
      )}

      {inForm.length > 0 && (
        <Panel title="In form" className={race.length >= 2 ? 'lg:col-span-4' : 'lg:col-span-7'} foot={`${football ? 'Points' : 'Wins'} from each team's last five league games. ${source}`}>
          <ol>
            {inForm.map((t, i) => (
              <li key={t.team} className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-2 border-t border-rule py-2 first:border-t-0">
                <span className="text-[13px] text-muted tabular-nums">{i + 1}</span>
                <button type="button" onClick={() => onTeam(t.team)} className="flex min-w-0 items-center gap-2 text-left text-[14.5px] decoration-signal decoration-2 underline-offset-4 hover:underline"><TeamBadge team={t.team} logo={crestOf(comp, t.team)} size={20} /><span className="truncate">{t.team}</span></button>
                <span className="flex items-center gap-2">
                  <FormChips form={t.form} small />
                  <b className="w-8 text-right text-[14px] tabular-nums">{football ? formPoints(t.form) : t.form.filter((f) => f === 'W').length}</b>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      {a.scorers && (
        <Panel title="Top scorers" className="lg:col-span-4" foot={<>Data: {a.scorers.source}{a.scorers.fetchedAt ? `, updated ${ago(a.scorers.fetchedAt)}` : ''}. League goals, penalties included.</>}>
          <table className="w-full border-collapse text-[14px] tabular-nums">
            <caption className="sr-only">Top scorers in the {comp.name}</caption>
            <thead>
              <tr className="text-[12px] text-muted">
                <th className="w-[26px] pb-1.5 text-left font-medium"><span className="sr-only">Rank</span></th>
                <th className="pb-1.5 text-left font-medium">Player</th>
                <th className="px-1.5 pb-1.5 text-right font-medium" title="Goals">G</th>
                <th className="px-1.5 pb-1.5 text-right font-medium" title="Assists">A</th>
              </tr>
            </thead>
            <tbody>
              {a.scorers.rows.slice(0, 8).map((r) => (
                <tr key={`${r.player}-${r.team}`} className="border-t border-rule">
                  <td className="py-1.5 text-muted">{r.rank}</td>
                  <td className="py-1.5"><span className="block truncate">{r.player}</span><span className="flex items-center gap-1.5 truncate text-[12px] text-muted"><TeamBadge team={r.team} logo={crestOf(comp, r.team)} size={14} /><span className="truncate">{r.team}</span></span></td>
                  <td className="px-1.5 text-right font-semibold">{r.goals}</td>
                  <td className="px-1.5 text-right text-muted">{r.assists ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {proj && (
        <Panel
          title="If the pace holds"
          className={a.scorers ? 'lg:col-span-4' : 'lg:col-span-5'}
          foot={`If every team kept its current points per game for the rest of the ${proj.gamesInSeason}-game season. A plain extrapolation from the official table, not a prediction or odds.`}
        >
          <table className="w-full border-collapse text-[14px] tabular-nums">
            <caption className="sr-only">Projected finish on current points per game</caption>
            <thead>
              <tr className="text-[12px] text-muted">
                <th className="w-[26px] pb-1.5 text-left font-medium"><span className="sr-only">Projected position</span></th>
                <th className="pb-1.5 text-left font-medium">Team</th>
                <th className="px-1.5 pb-1.5 text-right font-medium" title="Points per game">PPG</th>
                <th className="px-1.5 pb-1.5 text-right font-medium" title="Projected points at the end of the season">Proj.</th>
                <th className="pb-1.5 text-right font-medium" title="Places up or down from today"><span className="sr-only">Change from today</span></th>
              </tr>
            </thead>
            <tbody>
              {projRows.map((r) => (
                <tr key={r.team} className="border-t border-rule">
                  <td className="py-1.5 text-muted">{r.projectedPos}</td>
                  <td className="py-1.5"><button type="button" onClick={() => onTeam(r.team)} className="flex min-w-0 items-center gap-2 text-left hover:underline"><TeamBadge team={r.team} logo={crestOf(comp, r.team)} size={18} /><span className="truncate">{r.team}</span></button></td>
                  <td className="px-1.5 text-right text-muted">{r.ppg.toFixed(2)}</td>
                  <td className="px-1.5 text-right font-semibold">{r.projectedPts}</td>
                  <td className="pl-1 text-right text-[12px] text-muted">
                    {r.projectedPos === r.pos ? '' : r.projectedPos < r.pos ? <span aria-label={`up from ${ordinal(r.pos)}`}>↑{r.pos - r.projectedPos}</span> : <span aria-label={`down from ${ordinal(r.pos)}`}>↓{r.projectedPos - r.pos}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {proj.rows.length > projRows.length && (
            <button type="button" onClick={() => setAllProjection(true)} className="mt-2 text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-4">Show every team</button>
          )}
        </Panel>
      )}
    </div>
  )
}
