/**
 * One team's season: where it stands, its form, home and away, goals per game, clean sheets, best
 * and worst results, and its league position over time. Everything is worked out from results and
 * tables the API already holds; each block says so. Its address (?team=…) can be shared.
 */
import React from 'react'
import { twMerge } from 'tailwind-merge'

import { LineChart, positionTicks } from './charts'
import { FormChips, MatchState } from './live'
import { TeamBadge, crestOf } from './TeamBadge'
import { Modal } from '@/components/overlays/Modal'
import { Competition, byWinRate, hasScore } from '@/live/sport'
import type { Analytics, Split, TeamGame } from '@/live/sportStats'
import { ago } from '@/live/webTrends'

const dayLabel = (l: number | string) => (typeof l === 'number' ? `MD ${l}` : new Date(`${l}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }))

function Tile({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="border-t border-rule pt-2">
      <p className="text-[12.5px] text-muted">{label}</p>
      <p className="text-[24px] font-semibold leading-tight tracking-[-0.02em]">{value}</p>
      {note && <p className="text-[12px] text-muted">{note}</p>}
    </div>
  )
}

const gameText = (g: TeamGame) => `${g.gf}–${g.ga} ${g.venue === 'H' ? 'v' : 'at'} ${g.opp}, ${new Date(g.kickoff).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`

export function TeamView({ comp, team, analytics, onClose, onMatch }: { comp: Competition | null; team: string | null; analytics: Analytics | null; onClose: () => void; onMatch?: (id: string) => void }) {
  const open = !!comp && !!team
  const s = analytics?.teams.find((t) => t.team === team) ?? null
  const row = comp?.table.rows.find((r) => r.team === team)
  const rate = comp ? byWinRate(comp.sport) : false
  const football = comp?.sport === 'football'
  const history = analytics?.history
  const mine = history?.series.find((x) => x.team === team)
  const fixtures = (comp?.matches.rows ?? []).filter((m) => m.home === team || m.away === team)
  const proj = analytics?.projection?.rows.find((r) => r.team === team)
  const splitRow = (label: string, x: Split) => (
    <tr className="border-t border-rule">
      <th scope="row" className="py-1.5 text-left font-normal">{label}</th>
      <td className="px-1.5 text-right text-muted">{x.p}</td>
      <td className="px-1.5 text-right">{x.w}</td>
      {(football || x.d > 0) && <td className="px-1.5 text-right">{x.d}</td>}
      <td className="px-1.5 text-right">{x.l}</td>
      <td className="px-1.5 text-right text-muted">{x.gf}–{x.ga}</td>
      <td className="px-1.5 text-right font-semibold">{football ? (x.p ? (x.pts! / x.p).toFixed(2) : '–') : x.p ? ((x.w + x.d / 2) / x.p).toFixed(3).replace(/^0/, '') : '–'}</td>
    </tr>
  )

  return (
    <Modal open={open} onClose={onClose} title={`${team ?? 'Team'}: season so far`} className="sm:max-w-[680px]">
      {open && (
        <>
          <p className="pr-10 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-muted">{comp!.name}</p>
          <h2 className="mt-2 flex items-center gap-3.5 pr-10 text-[28px] font-extrabold tracking-[-0.03em]"><TeamBadge team={team!} logo={crestOf(comp, team!)} size={48} />{team}</h2>
          {row && (
            <p className="mt-1 text-[15px] text-muted">
              {row.group ? `${row.group}, ` : ''}
              {ordinal(row.pos)} with {rate ? `${row.w} wins and ${row.l} losses` : `${row.pts} points from ${row.p} games`}
              {comp!.table.computed ? ' (worked out from results)' : ''}.
            </p>
          )}
          {!s ? (
            <p className="mt-5 text-[14.5px] text-muted">{analytics ? 'No results for this team are stored yet this season.' : 'Loading the season…'}</p>
          ) : (
            <>
              <div className="mt-5">
                <p className="mb-1.5 text-[12.5px] text-muted">Form, last five (oldest first)</p>
                <FormChips form={s.form} />
              </div>
              <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                {football ? <Tile label="Points per game" value={s.ppg?.toFixed(2) ?? '–'} /> : <Tile label="Win rate" value={s.winRate.toFixed(3).replace(/^0/, '')} />}
                <Tile label={football ? 'Goals for, per game' : 'Scored, per game'} value={s.gfPer.toFixed(football ? 2 : 1)} />
                <Tile label={football ? 'Goals against, per game' : 'Conceded, per game'} value={s.gaPer.toFixed(football ? 2 : 1)} />
                {football ? <Tile label="Clean sheets" value={s.cleanSheets} note={`Failed to score in ${s.failedToScore}`} /> : <Tile label="Current run" value={s.runs.wins ? `${s.runs.wins} W` : `${s.runs.losses} L`} />}
              </div>
              {football && (s.runs.unbeaten >= 3 || s.runs.winless >= 3) && (
                <p className="mt-3 text-[14px]">{s.runs.unbeaten >= 3 ? `Unbeaten in ${s.runs.unbeaten} league games.` : `Without a win in ${s.runs.winless} league games.`}</p>
              )}

              <h3 className="mb-1 mt-6 border-b border-rule pb-2 text-[15px] tracking-normal">Home and away</h3>
              <table className="w-full border-collapse text-[14px] tabular-nums">
                <thead>
                  <tr className="text-[12px] text-muted">
                    <th className="pb-1.5 text-left font-medium"><span className="sr-only">Where</span></th>
                    <th className="px-1.5 pb-1.5 text-right font-medium" title="Played">P</th>
                    <th className="px-1.5 pb-1.5 text-right font-medium" title="Won">W</th>
                    {(football || s.all.d > 0) && <th className="px-1.5 pb-1.5 text-right font-medium" title="Drawn">D</th>}
                    <th className="px-1.5 pb-1.5 text-right font-medium" title="Lost">L</th>
                    <th className="px-1.5 pb-1.5 text-right font-medium">{football ? 'Goals' : 'Points'}</th>
                    <th className="px-1.5 pb-1.5 text-right font-medium">{football ? 'Pts per game' : 'Win rate'}</th>
                  </tr>
                </thead>
                <tbody>
                  {splitRow('Home', s.home)}
                  {splitRow('Away', s.away)}
                  {splitRow('All', s.all)}
                </tbody>
              </table>

              {(s.biggestWin || s.heaviestDefeat) && (
                <dl className="mt-4 grid gap-2 text-[14px] sm:grid-cols-2">
                  {s.biggestWin && <div><dt className="text-[12.5px] text-muted">Biggest win</dt><dd>{gameText(s.biggestWin)}</dd></div>}
                  {s.heaviestDefeat && <div><dt className="text-[12.5px] text-muted">Heaviest defeat</dt><dd>{gameText(s.heaviestDefeat)}</dd></div>}
                </dl>
              )}

              {history && mine && history.labels.length >= 2 && (
                <div className="mt-6">
                  <LineChart
                    title={`${team}: league position ${history.basis === 'matchday' ? 'after each matchday' : 'by day'}`}
                    labels={history.labels}
                    lines={[
                      ...history.series.filter((x) => x.team !== team).map((x) => ({ key: x.team, name: x.team, values: x.pos, context: true })),
                      { key: team!, name: team!, values: mine.pos, color: '#257de0' },
                    ]}
                    invert
                    yMin={1}
                    yMax={Math.max(2, history.series.length)}
                    yTicks={positionTicks(history.series.length)}
                    xName={history.basis === 'matchday' ? 'Matchday' : 'Day'}
                    yName="Position"
                    xFormat={dayLabel}
                    caption={
                      history.basis === 'matchday'
                        ? `Worked out from the ${analytics!.results.count} results we hold (points, then goal difference, then goals). Other teams in grey.${history.adjusted.includes(team!) ? ' The official table differs for this team (for example a points deduction).' : ''}`
                        : 'From our daily copy of the official table. Other teams in grey.'
                    }
                  />
                </div>
              )}
              {(!history || !mine) && (
                <p className="mt-6 text-[13px] text-muted">Position over time appears once there are two days of tables (one copy is kept each day) or a full season of results.</p>
              )}

              {proj && (
                <p className="mt-5 bg-paper px-4 py-3 text-[14px]">
                  <b>On current form</b>: keeping {proj.ppg.toFixed(2)} points a game for the {analytics!.projection!.gamesInSeason - proj.p} games left would mean about {proj.projectedPts} points, {ordinal(proj.projectedPos)} place. <span className="text-muted">A simple extrapolation, not a prediction.</span>
                </p>
              )}

              {s.last.length > 0 && (
                <>
                  <h3 className="mb-1 mt-6 border-b border-rule pb-2 text-[15px] tracking-normal">Latest results</h3>
                  <ul className="text-[14px] tabular-nums">
                    {s.last.map((g) => (
                      <li key={g.id} className="flex items-center justify-between gap-3 border-t border-rule py-1.5 first:border-t-0">
                        <button type="button" onClick={() => onMatch?.(g.id)} disabled={!onMatch} className="flex min-w-0 items-center gap-2 text-left enabled:hover:underline">
                          <span className="text-muted">{g.venue === 'H' ? 'v' : 'at'}</span> <TeamBadge team={g.opp} logo={crestOf(comp, g.opp)} size={18} /><span className="truncate">{g.opp}</span>
                        </button>
                        <span className="flex-none"><b className={twMerge('mr-1.5 font-semibold', g.res === 'L' && 'text-muted')}>{g.res}</b>{g.gf}–{g.ga}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}

          {fixtures.some((m) => m.status !== 'ft') && (
            <>
              <h3 className="mb-1 mt-6 border-b border-rule pb-2 text-[15px] tracking-normal">Now and next</h3>
              <ul className="text-[14px]">
                {fixtures.filter((m) => m.status !== 'ft').map((m) => (
                  <li key={m.id} className="border-t border-rule first:border-t-0">
                    <button type="button" onClick={() => onMatch?.(m.id)} className="flex w-full items-center justify-between gap-3 py-1.5 text-left hover:underline">
                      <span className="flex min-w-0 items-center gap-2"><span className="text-muted">{m.home === team ? 'v' : 'at'}</span><TeamBadge team={m.home === team ? m.away : m.home} logo={m.home === team ? m.awayLogo : m.homeLogo} size={18} /><span className="truncate">{m.home === team ? m.away : m.home}{hasScore(m) ? `, ${m.hs}–${m.as}` : ''}</span></span>
                      <MatchState m={m} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="mt-6 text-[12.5px] text-muted">
            Worked out by MirrorActu from the {comp!.source} results and tables we hold{analytics?.results.updatedAt ? `, newest result stored ${ago(analytics.results.updatedAt)}` : ''}. League games of the current season only.
          </p>
        </>
      )}
    </Modal>
  )
}

export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}
