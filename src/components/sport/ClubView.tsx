/**
 * A club's own page (/sport/club/<competition>/<club>), opened from the league table and from
 * "What the table says": where it stands, its next and last match, the season in numbers, what
 * those numbers say about how it plays, its position and points matchday by matchday, home and
 * away, the record against the top and the bottom of the table, goals by half, its scorers and
 * squad, every result and the fixtures to come, the meetings with its next opponent, and the
 * newest headlines that mention it.
 *
 * Every block is drawn only from figures the API holds, names where they came from and how old
 * they are, and is simply absent when its figures are: nothing is estimated or filled in. The
 * page is drawn at once from the scoreboard and the league's analytics; the club's fuller record
 * (GET /api/v1/sport/club) adds the rest when it arrives.
 */
import React, { useId, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { LineChart, niceTicks, positionTicks } from './charts'
import { clubPhrases, clubQuery, mentions, readingsFor, standing } from './clubReadings'
import { ordinalOf, pct3 } from './insights'
import { FormChips, LiveDot, MatchState, kickoffLabel } from './live'
import { MatchCentre } from './MatchCentre'
import { TeamBadge, crestOf } from './TeamBadge'
import { HeadlineCard, NotOurs } from '@/components/feed/Headlines'
import { SportCredit } from '@/components/live/LiveHub'
import { Container } from '@/components/ui'
import { useHeadlineSearch } from '@/live/headlines'
import { Competition, Match, Sport, byWinRate, hasScore, inPlay, startWord, useTick } from '@/live/sport'
import { Club, ClubGame, Player, clubPath } from '@/live/sportClub'
import type { Analytics, Loaded, Outcome, Scorer, Split, TeamGame, TeamStats } from '@/live/sportStats'
import { ago } from '@/live/webTrends'

const shortDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const longDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const dayLabel = (l: number | string) => (typeof l === 'number' ? `MD ${l}` : new Date(`${l}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }))

/** "2 days 9 hr", "3 hr 12 min", "12 min". Null once the start is under a minute away. */
function countdown(iso: string): [number, string][] | null {
  const ms = new Date(iso).getTime() - Date.now()
  if (ms <= 60000) return null
  const m = Math.floor(ms / 60000)
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  if (d) return [[d, d === 1 ? 'day' : 'days'], [h, 'hr']]
  if (h) return [[h, 'hr'], [m % 60, 'min']]
  return [[m, 'min']]
}

/* ---------- Small parts ---------- */

function Panel({ title, note, children, className }: { title: string; note?: React.ReactNode; children: React.ReactNode; className?: string }) {
  const id = useId()
  return (
    <section data-reveal aria-labelledby={id} className={twMerge('min-w-0 bg-white p-4 sm:p-5', className)}>
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 border-b border-rule pb-2.5">
        <h2 id={id} className="text-[17px] font-semibold tracking-[-0.015em]">{title}</h2>
        {note && <p className="text-[12.5px] leading-snug text-muted">{note}</p>}
      </div>
      {children}
    </section>
  )
}

function Tile({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="border-t border-rule pt-2.5">
      <p className="text-[12.5px] text-muted">{label}</p>
      <p className="mt-0.5 text-[30px] font-extrabold leading-none tracking-[-0.035em] tabular-nums">{value}</p>
      {note && <p className="mt-1.5 text-[12.5px] leading-snug text-muted">{note}</p>}
    </div>
  )
}

/** Won, drawn, lost as one bar, in the form chips' own fills. The figures are always beside it in text. */
function RecordBar({ w, d, l, className }: { w: number; d: number; l: number; className?: string }) {
  const total = w + d + l
  if (!total) return <span className={twMerge('block h-2.5 bg-paper', className)} aria-hidden="true" />
  return (
    <span className={twMerge('flex h-2.5 gap-[2px]', className)} aria-hidden="true">
      {w > 0 && <i className="block bg-ink" style={{ flexGrow: w, flexBasis: 0 }} />}
      {d > 0 && <i className="block bg-mirror" style={{ flexGrow: d, flexBasis: 0 }} />}
      {l > 0 && <i className="block bg-white ring-1 ring-inset ring-ink/40" style={{ flexGrow: l, flexBasis: 0 }} />}
    </span>
  )
}

const OUTCOME: Record<Outcome, { word: string; cls: string }> = {
  W: { word: 'Won', cls: 'bg-ink text-white' },
  D: { word: 'Drew', cls: 'bg-paper-2 text-ink' },
  L: { word: 'Lost', cls: 'bg-white text-ink ring-1 ring-inset ring-ink/40' },
}
function ResultChip({ res }: { res: Outcome }) {
  return (
    <span className={twMerge('inline-flex size-[22px] flex-none items-center justify-center rounded-[3px] font-mono text-[12px] font-medium', OUTCOME[res].cls)}>
      <span aria-hidden="true">{res}</span>
      <span className="sr-only">{OUTCOME[res].word}</span>
    </span>
  )
}

function Pills<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-none rounded-full border border-rule p-[3px] text-[13px]">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} className={twMerge('rounded-full px-3 py-1 font-semibold text-muted transition-colors duration-150 hover:text-ink', value === o.value && 'bg-ink text-white hover:text-white')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

const more = 'mt-3 text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-4'

/** A club's name as a link to its own page. */
function ClubLink({ comp, team, size = 20, className }: { comp: Competition; team: string; size?: number; className?: string }) {
  return (
    <Link to={clubPath(comp, team)} className={twMerge('group/club inline-flex min-w-0 items-center gap-2', className)}>
      <TeamBadge team={team} logo={crestOf(comp, team)} size={size} />
      <span className="min-w-0 truncate decoration-signal decoration-2 underline-offset-4 group-hover/club:underline">{team}</span>
    </Link>
  )
}

/* ---------- The head, on ink ---------- */

function Head({ comp, team, analytics, club, next, last }: { comp: Competition; team: string; analytics: Analytics | null; club: Club | null; next: Match | null; last: TeamGame | null }) {
  useTick(30000)
  const location = useLocation()
  const navigate = useNavigate()
  const row = comp.table.rows.find((r) => r.team === team)
  const s = analytics?.teams.find((t) => t.team === team)
  const rate = byWinRate(comp.sport)
  const group = row?.group ? comp.table.rows.filter((r) => r.group === row.group) : comp.table.rows
  const form: Outcome[] = s?.form ?? ((row?.form ?? '').slice(-5).split('').filter((c) => c === 'W' || c === 'D' || c === 'L') as Outcome[])
  const p = club?.profile
  const full = p?.name && p.name !== team ? p.name : null
  const facts = [p?.founded ? `Founded ${p.founded}` : '', p?.venue ? `${p.venue}${p.city ? `, ${p.city}` : ''}` : '', p?.coach ? `${comp.sport === 'football' ? 'Head coach' : 'Coach'} ${p.coach.name}` : ''].filter(Boolean)
  const live = next && inPlay(next)
  const cd = next && next.status === 'scheduled' ? countdown(next.kickoff) : null
  const opp = next ? (next.home === team ? next.away : next.home) : null
  // Opened from the table: "back" is the browser's own Back, so the desk returns where it was left.
  const back = (e: React.MouseEvent) => {
    if (!(location.state as { fromSport?: boolean } | null)?.fromSport || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    navigate(-1)
  }
  const figure = 'text-[clamp(30px,3.4vw,44px)] font-extrabold leading-none tracking-[-0.04em] tabular-nums'

  return (
    <div className="bg-ink text-white">
      <Container className="pb-7 pt-5 lg:pb-9 lg:pt-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px]">
          <Link to="/sport" onClick={back} className="inline-flex items-center gap-2 font-semibold text-white decoration-signal decoration-2 underline-offset-4 hover:underline">
            <ArrowLeft className="size-4 text-signal" aria-hidden="true" />
            {comp.name} {row?.group ? 'standings' : 'table'}
          </Link>
          <p className="text-mirror">
            {comp.table.fetchedAt ? `Table updated ${ago(comp.table.fetchedAt)}. ` : ''}
            <SportCredit comp={comp} />
          </p>
        </div>

        <div className="mt-6 grid gap-8 lg:mt-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">
            <div className="flex items-center gap-4 sm:gap-6">
              <TeamBadge team={team} logo={crestOf(comp, team)} size={96} plate className="max-sm:!hidden" />
              <TeamBadge team={team} logo={crestOf(comp, team)} size={64} plate className="sm:!hidden" />
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold uppercase tracking-[0.12em] text-mirror">{comp.name}{row?.group ? `, ${row.group}` : ''}</p>
                <h1 className="mt-1.5 text-[clamp(34px,5vw,64px)] font-extrabold leading-[0.98] tracking-[-0.045em] [overflow-wrap:anywhere]">{team}</h1>
                {full && <p className="mt-2 text-[15px] text-mirror-light">{full}</p>}
              </div>
            </div>
            {facts.length > 0 && (
              <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[14px] text-mirror-light">
                {facts.map((f) => <span key={f}>{f}</span>)}
              </p>
            )}

            {row && (
              <dl className="mt-6 grid grid-cols-3 border-t border-rule-dark sm:max-w-[620px]">
                <div className="border-r border-rule-dark py-3.5 pr-3">
                  <dt className="text-[12.5px] text-mirror">Position</dt>
                  <dd className="mt-1.5">
                    <span className={figure}>{row.pos}<span className="text-[0.45em] font-semibold tracking-normal">{ordinalOf(row.pos).replace(String(row.pos), '')}</span></span>
                    <span className="mt-1.5 block text-[12.5px] text-mirror">of {group.length}{comp.table.computed ? ', worked out from results' : ''}</span>
                  </dd>
                </div>
                <div className="border-r border-rule-dark px-3 py-3.5 sm:px-5">
                  <dt className="text-[12.5px] text-mirror">{rate ? 'Record' : 'Points'}</dt>
                  <dd className="mt-1.5">
                    <span className={figure}>{rate ? `${row.w}–${row.l}` : row.pts}</span>
                    <span className="mt-1.5 block text-[12.5px] text-mirror">{rate ? `Win rate ${pct3(row.pct ?? (row.p ? row.w / row.p : 0))}` : `from ${plural(row.p, 'game')}`}</span>
                  </dd>
                </div>
                <div className="py-3.5 pl-3 sm:pl-5">
                  <dt className="text-[12.5px] text-mirror">Form, last five</dt>
                  <dd className="mt-2.5">
                    {form.length ? <FormChips form={form} dark small className="sm:hidden" /> : <span className="text-[13px] text-mirror">No results yet</span>}
                    {form.length > 0 && <FormChips form={form} dark className="max-sm:hidden" />}
                    {form.length > 0 && <span className="mt-2 block text-[12.5px] text-mirror">Oldest first</span>}
                  </dd>
                </div>
              </dl>
            )}
          </div>

          {(next || last) && (
            <div className="grid min-w-0 content-start gap-px self-start overflow-hidden rounded-[var(--radius-media)] bg-rule-dark sm:grid-cols-2 lg:grid-cols-1">
              {next && opp && (
                <div className="bg-ink-2 p-4 sm:p-5">
                  <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mirror">
                    {live && <LiveDot />}
                    {live ? 'In play now' : next.status === 'postponed' ? 'Next match, postponed' : 'Next match'}
                    {next.round && next.round < 100 ? <span className="font-normal">{comp.sport === 'football' ? 'Matchday' : 'Round'} {next.round}</span> : null}
                  </p>
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2.5 text-[20px] font-bold leading-tight tracking-[-0.02em]">
                        <TeamBadge team={opp} logo={crestOf(comp, opp)} size={30} plate />
                        <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-normal text-mirror">{next.home === team ? 'v' : 'at'}</span> {opp}</span>
                      </p>
                      <p className="mt-2 text-[13.5px] tabular-nums text-mirror-light">{longDay(next.kickoff)}, {clock(next.kickoff)} your time, {next.home === team ? 'home' : 'away'}</p>
                    </div>
                    <div className="flex-none text-right">
                      {live || hasScore(next) ? (
                        <p className="text-[34px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">{next.home === team ? `${next.hs ?? 0}–${next.as ?? 0}` : `${next.as ?? 0}–${next.hs ?? 0}`}<span className="mt-1.5 block text-[12.5px] font-semibold tracking-normal text-signal">{next.status === 'ht' ? 'Half time' : next.minute ?? 'In play'}</span></p>
                      ) : cd ? (
                        <p className="tabular-nums">
                          <span className="flex items-baseline justify-end gap-2.5 text-[30px] font-extrabold leading-none tracking-[-0.04em]">
                            {cd.map(([v, u]) => <span key={u}>{v}<span className="ml-1 text-[12.5px] font-semibold tracking-normal text-mirror">{u}</span></span>)}
                          </span>
                          <span className="mt-1.5 block text-[12.5px] text-mirror">to {startWord(comp.sport)}</span>
                        </p>
                      ) : (
                        <p className="text-[15px] font-semibold">{next.status === 'postponed' ? 'Date to come' : kickoffLabel(next.kickoff)}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {last && (
                <div className="bg-ink-2 p-4 sm:p-5">
                  <p className="text-[12.5px] font-semibold text-mirror">Last result</p>
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2.5 text-[20px] font-bold leading-tight tracking-[-0.02em]">
                        <TeamBadge team={last.opp} logo={crestOf(comp, last.opp)} size={30} plate />
                        <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-normal text-mirror">{last.venue === 'H' ? 'v' : 'at'}</span> {last.opp}</span>
                      </p>
                      <p className="mt-2 text-[13.5px] text-mirror-light">{longDay(last.kickoff)}, {last.venue === 'H' ? 'home' : 'away'}</p>
                    </div>
                    <p className="flex flex-none items-center gap-3 text-[34px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">
                      <span className={twMerge('inline-flex size-7 items-center justify-center rounded-[3px] font-mono text-[14px] font-medium tracking-normal', last.res === 'W' ? 'bg-white text-ink' : last.res === 'D' ? 'bg-white/15 text-white' : 'text-mirror-light ring-1 ring-inset ring-white/35')}>
                        <span aria-hidden="true">{last.res}</span><span className="sr-only">{OUTCOME[last.res].word}</span>
                      </span>
                      {last.gf}–{last.ga}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </Container>
    </div>
  )
}

/* ---------- The season in numbers ---------- */

function Numbers({ comp, team, analytics }: { comp: Competition; team: string; analytics: Analytics }) {
  const teams = analytics.teams.filter((t) => t.all.p > 0)
  const s = teams.find((t) => t.team === team)
  if (!s) return null
  const football = comp.sport === 'football'
  const game = (g: TeamGame) => `${g.venue === 'H' ? 'v' : 'at'} ${g.opp}, ${shortDay(g.kickoff)}`
  const proj = analytics.projection?.rows.find((r) => r.team === team)
  const gd = s.all.gf - s.all.ga
  const run = football
    ? s.runs.wins >= 2 ? `Won the last ${s.runs.wins} league games.` : s.runs.unbeaten >= 3 ? `Unbeaten in the last ${s.runs.unbeaten} league games.` : s.runs.losses >= 2 ? `Lost the last ${s.runs.losses} league games.` : s.runs.winless >= 3 ? `Without a win in the last ${s.runs.winless} league games.` : ''
    : s.runs.wins >= 2 ? `Won the last ${s.runs.wins}.` : s.runs.losses >= 2 ? `Lost the last ${s.runs.losses}.` : ''
  const rank = (score: (t: TeamStats) => number, words: { best: string; worst: string }) => {
    const r = standing(teams, team, score, words)
    return r ? `${cap(r)}` : undefined
  }
  return (
    <Panel title="The season in numbers" note={`From ${plural(s.all.p, 'league result')}${analytics.results.updatedAt ? `, newest stored ${ago(analytics.results.updatedAt)}` : ''}`}>
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
        {football ? (
          <>
            <Tile label="Points per game" value={s.ppg?.toFixed(2) ?? '–'} note={rank((t) => t.ppg ?? 0, { best: 'best', worst: 'lowest' })} />
            <Tile label="Goals scored" value={s.all.gf} note={`${s.gfPer.toFixed(2)} a game`} />
            <Tile label="Goals conceded" value={s.all.ga} note={`${s.gaPer.toFixed(2)} a game`} />
            <Tile label="Goal difference" value={gd > 0 ? `+${gd}` : gd < 0 ? `−${-gd}` : '0'} note={rank((t) => t.all.gf - t.all.ga, { best: 'best', worst: 'worst' })} />
            <Tile label="Clean sheets" value={s.cleanSheets} note={`in ${plural(s.all.p, 'game')}`} />
            <Tile label="Failed to score" value={s.failedToScore} note={`in ${plural(s.all.p, 'game')}`} />
          </>
        ) : (
          <>
            <Tile label="Win rate" value={pct3(s.winRate)} note={rank((t) => t.winRate, { best: 'best', worst: 'lowest' })} />
            <Tile label="Scored, per game" value={s.gfPer.toFixed(1)} note={rank((t) => t.all.gf / t.all.p, { best: 'most', worst: 'fewest' })} />
            <Tile label="Allowed, per game" value={s.gaPer.toFixed(1)} note={rank((t) => -t.all.ga / t.all.p, { best: 'fewest', worst: 'most' })} />
            <Tile label="Average margin" value={`${gd > 0 ? '+' : gd < 0 ? '−' : ''}${Math.abs(gd / s.all.p).toFixed(1)}`} />
            <Tile label="At home" value={`${s.home.w}–${s.home.l}`} note={s.home.p ? `Win rate ${pct3(s.home.w / s.home.p)}` : undefined} />
            <Tile label="Away" value={`${s.away.w}–${s.away.l}`} note={s.away.p ? `Win rate ${pct3(s.away.w / s.away.p)}` : undefined} />
          </>
        )}
        {s.biggestWin ? <Tile label="Biggest win" value={`${s.biggestWin.gf}–${s.biggestWin.ga}`} note={game(s.biggestWin)} /> : <Tile label="Biggest win" value="–" note="No win yet" />}
        {s.heaviestDefeat ? <Tile label="Heaviest defeat" value={`${s.heaviestDefeat.gf}–${s.heaviestDefeat.ga}`} note={game(s.heaviestDefeat)} /> : <Tile label="Heaviest defeat" value="–" note="No defeat yet" />}
      </div>
      {(run || proj) && (
        <div className="mt-5 grid gap-x-8 gap-y-2 border-t border-rule pt-3.5 text-[14.5px] leading-snug md:grid-cols-2">
          {run && <p><b className="font-semibold">Current run.</b> {run}</p>}
          {proj && (
            <p>
              <b className="font-semibold">At this rate.</b> {proj.ppg.toFixed(2)} points a game over the {analytics.projection!.gamesInSeason - proj.p} games left would mean about {proj.projectedPts} points, {ordinalOf(proj.projectedPos)} place. <span className="text-muted">Arithmetic, not a prediction.</span>
            </p>
          )}
        </div>
      )}
    </Panel>
  )
}

/** The readings, as a ledger on ink: the same panel the table's findings use. */
function Readings({ comp, team, analytics, club }: { comp: Competition; team: string; analytics: Analytics; club: Club | null }) {
  const list = useMemo(() => readingsFor(comp, analytics, team, club), [comp, analytics, team, club])
  if (!list.length) return null
  return (
    <section data-reveal aria-label={`How ${team} play, read from results`} className="flex min-w-0 flex-col bg-ink p-4 text-white sm:p-5 xl:col-span-4">
      <h2 className="border-b border-rule-dark pb-2.5 text-[17px] font-semibold tracking-[-0.015em]">How they play, in results</h2>
      <ul className="grid flex-1 grid-cols-1 gap-x-8 sm:grid-cols-2 xl:flex xl:flex-col">
        {list.map((r) => (
          <li key={r.key} className="flex flex-col border-b border-rule-dark py-2.5 xl:flex-1 xl:justify-center">
            <p className="text-[12px] leading-tight text-mirror">{r.label}</p>
            <p className="mt-1 text-[16px] font-bold leading-snug tracking-[-0.01em] tabular-nums">{r.value}</p>
            {r.detail && <p className="mt-0.5 text-[12.5px] leading-snug text-mirror">{r.detail}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[12px] leading-snug text-mirror">
        Read by MirrorActu from the scores of {plural(analytics.teams.find((t) => t.team === team)?.all.p ?? 0, 'league game')}{club?.halves ? ' and their half-time scores' : ''}. We hold no possession, shots, pressing or formation data for this {comp.sport === 'football' ? 'club' : 'team'}, so nothing here describes tactics.
      </p>
    </section>
  )
}

/* ---------- Position and points over time ---------- */

function Charts({ team, analytics }: { team: string; analytics: Analytics }) {
  const h = analytics.history
  const mine = h?.series.find((x) => x.team === team)
  if (!h || !mine || h.labels.length < 2) return null
  const others = h.series.filter((x) => x.team !== team)
  const topPts = Math.max(1, ...h.series.flatMap((x) => x.pts.filter((v): v is number => typeof v === 'number')))
  const ticks = niceTicks(topPts)
  const rebuilt = h.basis === 'matchday'
  const note = rebuilt ? `Rebuilt from the ${analytics.results.count} results we hold` : 'From our daily copy of the official table'
  const hasPts = mine.pts.some((v) => typeof v === 'number' && v > 0)
  return (
    <div className={twMerge('grid gap-4', hasPts && 'lg:grid-cols-2')}>
      <Panel title="League position" note={note}>
        <LineChart
          title={`${team}: position ${rebuilt ? 'after each matchday' : 'by day'}`}
          labels={h.labels}
          lines={[...others.map((x) => ({ key: x.team, name: x.team, values: x.pos, context: true })), { key: team, name: team, values: mine.pos, color: '#257de0' }]}
          invert
          yMin={1}
          yMax={Math.max(2, h.series.length)}
          yTicks={positionTicks(h.series.length)}
          xName={rebuilt ? 'Matchday' : 'Day'}
          yName="Position"
          xFormat={dayLabel}
          height={240}
          caption={`${rebuilt ? 'Ordered by points, then goal difference, then goals scored.' : ''} Every other team is a grey line.${h.adjusted.includes(team) ? ' The official table differs for this club (for example a points deduction).' : ''}`.trim()}
        />
      </Panel>
      {hasPts && (
        <Panel title="Points gathered" note={note}>
          <LineChart
            title={`${team}: points ${rebuilt ? 'after each matchday' : 'by day'}`}
            labels={h.labels}
            lines={[...others.map((x) => ({ key: x.team, name: x.team, values: x.pts, context: true })), { key: team, name: team, values: mine.pts, color: '#257de0' }]}
            yMin={0}
            yMax={ticks.at(-1)!}
            yTicks={ticks}
            xName={rebuilt ? 'Matchday' : 'Day'}
            yName="Points"
            xFormat={dayLabel}
            height={240}
            caption="Running total. Every other team is a grey line: the gap to the highest is the gap to the leaders."
          />
        </Panel>
      )}
    </div>
  )
}

/* ---------- Home and away, against the table, by half ---------- */

function SplitTable({ rows, football, caption }: { rows: { label: string; hint?: string; s: Split }[]; football: boolean; caption: string }) {
  const draws = football || rows.some((r) => r.s.d > 0)
  const th = 'px-1.5 pb-1.5 text-right font-medium'
  return (
    <table className="w-full border-collapse text-[14px] tabular-nums">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="text-[12px] text-muted">
          <th scope="col" className="pb-1.5 text-left font-medium"><span className="sr-only">Games</span></th>
          <th scope="col" className={th}><abbr title="Played" className="no-underline">P</abbr></th>
          <th scope="col" className={th}><abbr title="Won" className="no-underline">W</abbr></th>
          {draws && <th scope="col" className={th}><abbr title="Drawn" className="no-underline">D</abbr></th>}
          <th scope="col" className={th}><abbr title="Lost" className="no-underline">L</abbr></th>
          <th scope="col" className={th}>{football ? 'Goals' : 'Points'}</th>
          <th scope="col" className={twMerge(th, 'pr-0')}>{football ? <abbr title="Points per game" className="no-underline">PPG</abbr> : 'Win rate'}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, hint, s }) => (
          <tr key={label} className="border-t border-rule align-top">
            <th scope="row" className="py-2 pr-2 text-left font-normal">
              <span className="block font-semibold">{label}</span>
              {hint && <span className="block text-[12px] text-muted">{hint}</span>}
              <RecordBar w={s.w} d={s.d} l={s.l} className="mt-1.5 max-w-[220px]" />
            </th>
            <td className="px-1.5 py-2 text-right text-muted">{s.p}</td>
            <td className="px-1.5 py-2 text-right">{s.w}</td>
            {draws && <td className="px-1.5 py-2 text-right">{s.d}</td>}
            <td className="px-1.5 py-2 text-right">{s.l}</td>
            <td className="whitespace-nowrap px-1.5 py-2 text-right text-muted">{s.gf}–{s.ga}</td>
            <td className="py-2 pl-1.5 text-right font-semibold">{!s.p ? '–' : football && s.pts !== null ? (s.pts / s.p).toFixed(2) : pct3((s.w + s.d / 2) / s.p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const barKey = (draws: boolean) => (
  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted" aria-hidden="true">
    <span className="flex items-center gap-1.5"><i className="block h-2.5 w-4 bg-ink" />Won</span>
    {draws && <span className="flex items-center gap-1.5"><i className="block h-2.5 w-4 bg-mirror" />Drawn</span>}
    <span className="flex items-center gap-1.5"><i className="block h-2.5 w-4 bg-white ring-1 ring-inset ring-ink/40" />Lost</span>
  </p>
)

function Splits({ comp, team, analytics, club, extra }: { comp: Competition; team: string; analytics: Analytics; club: Club | null; /** One more panel for the row, when there is room for it. */ extra?: React.ReactNode }) {
  const s = analytics.teams.find((t) => t.team === team)
  if (!s || !s.all.p) return null
  const football = comp.sport === 'football'
  const by = club?.byRank
  const h = club?.halves
  const n = 1 + (by ? 1 : 0) + (h ? 1 : 0) + (extra ? 1 : 0)
  const bandName = (b: NonNullable<typeof by>['bands'][number]) => (b.key === 'top' ? `Against the top ${by!.band}` : b.key === 'bottom' ? `Against the bottom ${by!.band}` : 'Against the middle')
  const halfMax = h ? Math.max(1, h.first.gf, h.first.ga, h.second.gf, h.second.ga) : 1
  return (
    <div className={twMerge('grid gap-4', n === 2 && 'lg:grid-cols-2', n === 3 && 'lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)]')}>
      <Panel title="Home and away" note={`${plural(s.home.p, 'home game')}, ${s.away.p} away`}>
        <SplitTable football={football} caption={`${team}: home and away records`} rows={[{ label: 'Home', s: s.home }, { label: 'Away', s: s.away }, { label: 'All games', s: s.all }]} />
        {barKey(football || s.all.d > 0)}
      </Panel>
      {by && (
        <Panel title="Against the table" note={`Opponents by their place today, of ${by.size}`}>
          <SplitTable football={football} caption={`${team}: results by the opponent's place in the table`} rows={by.bands.map((b) => ({ label: bandName(b), hint: `${ordinalOf(b.from)} to ${ordinalOf(b.to)}`, s: b.split }))} />
          <p className="mt-3 text-[12.5px] text-muted">A club is counted where it stands now, not where it stood on the day.</p>
        </Panel>
      )}
      {h && (
        <Panel title="Goals by half" note={h.games < h.of ? `${h.games} of ${h.of} games have a half-time score` : `${plural(h.games, 'game')}, ${comp.source} half-time scores`} className={n === 3 ? 'lg:col-span-2 xl:col-span-1' : undefined}>
          <table className="w-full border-collapse text-[14px] tabular-nums">
            <caption className="sr-only">{team}: goals scored and conceded in each half</caption>
            <thead>
              <tr className="text-[12px] text-muted">
                <th scope="col" className="pb-1.5 text-left font-medium"><span className="sr-only">Half</span></th>
                <th scope="col" className="w-[42%] pb-1.5 text-left font-medium">Scored</th>
                <th scope="col" className="w-[42%] pb-1.5 text-left font-medium">Conceded</th>
              </tr>
            </thead>
            <tbody>
              {([['First', h.first], ['Second', h.second]] as const).map(([name, v]) => (
                <tr key={name} className="border-t border-rule">
                  <th scope="row" className="py-2.5 pr-2 text-left font-semibold">{name}</th>
                  {[v.gf, v.ga].map((g, i) => (
                    <td key={i} className="py-2.5 pr-3">
                      <span className="flex items-center gap-2">
                        <b className="w-6 font-semibold">{g}</b>
                        <span className="block h-2.5 flex-1 bg-paper" aria-hidden="true"><i className={twMerge('block h-2.5', i === 0 ? 'bg-ink' : 'bg-mirror')} style={{ width: `${(g / halfMax) * 100}%` }} /></span>
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-3 grid grid-cols-3 gap-3 border-t border-rule pt-3 text-[13px]">
            {([['Ahead at half time', h.ahead], ['Level', h.level], ['Behind', h.behind]] as const).map(([name, t]) => (
              <div key={name}>
                <dt className="text-[12px] text-muted">{name}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{t.p ? `W${t.w} D${t.d} L${t.l}` : '–'}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      {extra}
    </div>
  )
}

/* ---------- Players ---------- */

const GROUPS = ['Goalkeepers', 'Defenders', 'Midfielders', 'Guards', 'Forwards', 'Centers', 'Others'] as const
/** The line of the team a position belongs to, from the provider's own word for it. Basketball has guards, forwards and centers. */
const groupOf = (position: string | undefined, sport: Sport): (typeof GROUPS)[number] => {
  const p = (position ?? '').toLowerCase()
  if (sport === 'basketball') return /guard/.test(p) ? 'Guards' : /forward/.test(p) ? 'Forwards' : /cent(er|re)/.test(p) ? 'Centers' : 'Others'
  if (sport !== 'football') return 'Others'
  if (/keeper/.test(p)) return 'Goalkeepers'
  if (/back|defen/.test(p)) return 'Defenders'
  if (/midfield/.test(p)) return 'Midfielders'
  if (/wing|forward|strik|offen|attack/.test(p)) return 'Forwards'
  return 'Others'
}
const ageOf = (born: string | undefined) => {
  if (!born) return null
  const b = new Date(`${born}T00:00:00Z`)
  if (Number.isNaN(b.getTime())) return null
  const now = new Date()
  const age = now.getUTCFullYear() - b.getUTCFullYear() - (now.getUTCMonth() < b.getUTCMonth() || (now.getUTCMonth() === b.getUTCMonth() && now.getUTCDate() < b.getUTCDate()) ? 1 : 0)
  return age > 13 && age < 60 ? age : null
}

function Scorers({ team, rows, among, clubGoals, source, fetchedAt, className }: { team: string; rows: Scorer[]; among: number; clubGoals: number; source: string; fetchedAt: string | null; className?: string }) {
  const has = (k: 'assists' | 'penalties' | 'played') => rows.some((r) => typeof r[k] === 'number')
  const th = 'px-1.5 pb-1.5 text-right font-medium'
  return (
    <Panel title="Scorers" note={`${source}${fetchedAt ? `, updated ${ago(fetchedAt)}` : ''}`} className={className}>
      {rows.length ? (
        <table className="w-full border-collapse text-[14px] tabular-nums">
          <caption className="sr-only">{team}: league goals by player</caption>
          <thead>
            <tr className="text-[12px] text-muted">
              <th scope="col" className="pb-1.5 text-left font-medium">Player</th>
              {has('played') && <th scope="col" className={th}>Games</th>}
              <th scope="col" className={th}>Goals</th>
              {has('assists') && <th scope="col" className={twMerge(th, 'max-[420px]:hidden')}>Assists</th>}
              {has('penalties') && <th scope="col" className={twMerge(th, 'max-[420px]:hidden')}><abbr title="Penalties scored" className="no-underline">Pens</abbr></th>}
              {clubGoals > 0 && <th scope="col" className="w-[30%] pb-1.5 pl-3 text-left font-medium">Share of club’s goals</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pc = clubGoals > 0 ? Math.min(100, Math.round((r.goals / clubGoals) * 100)) : 0
              return (
                <tr key={r.player} className="border-t border-rule">
                  <th scope="row" className="py-2 pr-2 text-left font-semibold" translate="no">{r.player}<span className="block text-[12px] font-normal text-muted">{ordinalOf(r.rank)} in the league</span></th>
                  {has('played') && <td className="px-1.5 py-2 text-right text-muted">{r.played ?? '–'}</td>}
                  <td className="px-1.5 py-2 text-right text-[16px] font-extrabold">{r.goals}</td>
                  {has('assists') && <td className="px-1.5 py-2 text-right max-[420px]:hidden">{r.assists ?? '–'}</td>}
                  {has('penalties') && <td className="px-1.5 py-2 text-right text-muted max-[420px]:hidden">{r.penalties ?? '–'}</td>}
                  {clubGoals > 0 && (
                    <td className="py-2 pl-3">
                      <span className="flex items-center gap-2">
                        <span className="block h-2.5 flex-1 bg-paper" aria-hidden="true"><i className="block h-2.5 bg-ink" style={{ width: `${pc}%` }} /></span>
                        <span className="w-9 text-right text-[13px]">{pc}%</span>
                      </span>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : (
        <p className="text-[14.5px] text-muted">No {team} player is among the league’s {among} leading scorers.</p>
      )}
      <p className="mt-3 text-[12.5px] leading-snug text-muted">
        {rows.length ? `The club’s players among the league’s ${among} leading scorers` : 'Only the league’s leading scorers are listed by the provider'}{clubGoals > 0 && rows.length ? `; share is of the club’s ${clubGoals} league goals, own goals by opponents included` : ''}. No minutes, shots or passes are in the data.
      </p>
    </Panel>
  )
}

function Squad({ team, sport, players, coach, source, fetchedAt, className }: { team: string; sport: Sport; players: Player[]; coach?: { name: string; nationality?: string }; source: string; fetchedAt: string | null; className?: string }) {
  const sorted = GROUPS.map((g) => ({ name: g as string, list: players.filter((p) => groupOf(p.position, sport) === g) })).filter((g) => g.list.length)
  // A sport whose positions we do not sort into lines: one list, each player with the provider's own word for the position.
  const groups = sorted.length === 1 && sorted[0].name === 'Others' ? [{ name: 'Players', list: sorted[0].list }] : sorted
  const ages = players.map((p) => ageOf(p.born)).filter((a): a is number => a !== null)
  const nations = new Set(players.map((p) => p.nationality).filter(Boolean))
  const facts = [plural(players.length, 'player'), ages.length >= players.length * 0.8 && ages.length ? `average age ${(ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1)}` : '', nations.size > 1 ? `${nations.size} nationalities` : ''].filter(Boolean)
  return (
    <Panel title="Squad" note={`${source}${fetchedAt ? `, updated ${ago(fetchedAt)}` : ''}`} className={className}>
      <p className="mb-3 text-[14px]">
        <b className="font-semibold">{cap(facts.join(', '))}.</b>
        {coach && <span className="text-muted"> Head coach: <span className="text-ink" translate="no">{coach.name}</span>{coach.nationality ? ` (${coach.nationality})` : ''}.</span>}
      </p>
      <div className={twMerge('grid gap-x-6 gap-y-5 sm:grid-cols-2', groups.length === 3 && 'lg:grid-cols-3', groups.length >= 4 && 'xl:grid-cols-4')}>
        {groups.map((g) => (
          <div key={g.name} className="min-w-0">
            <h3 className="flex items-baseline justify-between border-b border-ink pb-1.5 text-[13px] font-semibold tracking-normal">{g.name}<span className="font-normal tabular-nums text-muted">{g.list.length}</span></h3>
            <ul className="max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4">
              {g.list.map((p) => {
                const age = ageOf(p.born)
                const role = p.position && !/^(goalkeeper|defence|defender|midfield|midfielder|offence|forward|attacker)$/i.test(p.position) ? p.position : ''
                return (
                  <li key={`${p.name}-${p.born ?? ''}`} className="border-b border-rule py-1.5 text-[14px] leading-snug">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 font-semibold [overflow-wrap:anywhere]" translate="no">{p.name}</span>
                      {age !== null && <span className="flex-none text-[12.5px] tabular-nums text-muted">{age}<span className="sr-only"> years old</span></span>}
                    </span>
                    {(role || p.nationality) && <span className="block text-[12.5px] text-muted">{[role, p.nationality].filter(Boolean).join(', ')}</span>}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] text-muted">As {source} lists the {team} squad: name, position, nationality and age (from the date of birth), where it gives them. Nothing else about a player is shown.</p>
    </Panel>
  )
}

/* ---------- Matches ---------- */

type Venue = 'all' | 'H' | 'A'

function Results({ comp, team, games, complete, pending, onMatch, note }: { comp: Competition; team: string; games: ClubGame[]; complete: boolean; /** The full list has been asked for and is not in yet. */ pending: boolean; onMatch: (id: string) => void; note?: string }) {
  const [venue, setVenue] = useState<Venue>('all')
  const [open, setOpen] = useState(false)
  const list = games.filter((g) => venue === 'all' || g.venue === venue)
  const FIRST = 10
  const shown = open ? list : list.slice(0, FIRST)
  const halfTimes = games.some((g) => g.ht)
  return (
    <Panel title={complete ? 'Every result this season' : 'Latest results'} note={note} className="lg:col-span-7">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <Pills label="Results" value={venue} onChange={(v) => { setVenue(v); setOpen(false) }} options={[{ value: 'all', label: `All ${games.length}` }, { value: 'H', label: 'Home' }, { value: 'A', label: 'Away' }]} />
        <p className="text-[12.5px] text-muted">Newest first{halfTimes ? '. Half-time score in brackets' : ''}</p>
      </div>
      {list.length ? (
        <ul className="tabular-nums">
          {shown.map((g) => (
            <li key={g.id} className="border-t border-rule first:border-t-0">
              <button type="button" onClick={() => onMatch(g.id)} aria-label={`${OUTCOME[g.res].word} ${g.gf}–${g.ga} ${g.venue === 'H' ? 'at home to' : 'away at'} ${g.opp}, ${longDay(g.kickoff)}. Open the match centre.`} className="grid w-full grid-cols-[52px_minmax(0,1fr)_auto_22px] items-center gap-x-2.5 py-2 text-left text-[14.5px] transition-colors duration-150 hover:bg-paper/70 sm:grid-cols-[64px_minmax(0,1fr)_auto_22px] sm:gap-x-3.5">
                <span className="text-[12.5px] text-muted">{shortDay(g.kickoff)}</span>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="w-[14px] flex-none text-center text-[12px] font-semibold text-muted" title={g.venue === 'H' ? 'Home' : 'Away'}>{g.venue}</span>
                  <TeamBadge team={g.opp} logo={crestOf(comp, g.opp)} size={20} />
                  <span className="min-w-0 truncate font-semibold">{g.opp}</span>
                  {g.oppPos !== undefined && <span className="flex-none text-[12px] text-muted max-[400px]:hidden">{ordinalOf(g.oppPos)}</span>}
                </span>
                <span className="whitespace-nowrap text-right">
                  {g.ht && <span className="mr-2 text-[12.5px] text-muted">({g.ht.gf}–{g.ht.ga})</span>}
                  <b className="text-[16px] font-extrabold">{g.gf}–{g.ga}</b>
                </span>
                <ResultChip res={g.res} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2 text-[14.5px] text-muted">No {venue === 'H' ? 'home' : 'away'} results yet.</p>
      )}
      {!open && list.length > FIRST && <button type="button" onClick={() => setOpen(true)} className={more}>{`Show all ${list.length} results`}</button>}
      {!complete && <p className="mt-3 text-[12.5px] text-muted">The last five league results.{pending ? ' The rest of the season’s games are loading.' : ''}</p>}
    </Panel>
  )
}

function Fixtures({ comp, team, fixtures, whole, onMatch }: { comp: Competition; team: string; fixtures: Match[]; whole: boolean; onMatch: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const FIRST = 6
  const shown = open ? fixtures : fixtures.slice(0, FIRST)
  return (
    <Panel title="Fixtures to come" note={`${comp.source}${comp.matches.fetchedAt ? `, updated ${ago(comp.matches.fetchedAt)}` : ''}`}>
      <ul>
        {shown.map((m) => {
          const opp = m.home === team ? m.away : m.home
          return (
            <li key={m.id} className="border-t border-rule first:border-t-0">
              <button type="button" onClick={() => onMatch(m.id)} aria-label={`${m.home === team ? 'At home to' : 'Away at'} ${opp}, ${m.status === 'postponed' ? 'postponed' : `${longDay(m.kickoff)} ${clock(m.kickoff)}`}. Open the match centre.`} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 text-left text-[14.5px] transition-colors duration-150 hover:bg-paper/70">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="w-[14px] flex-none text-center text-[12px] font-semibold text-muted" title={m.home === team ? 'Home' : 'Away'}>{m.home === team ? 'H' : 'A'}</span>
                  <TeamBadge team={opp} logo={crestOf(comp, opp)} size={20} />
                  <span className="min-w-0 truncate font-semibold">{opp}</span>
                </span>
                {m.status === 'scheduled' ? <span className="whitespace-nowrap text-[12.5px] tabular-nums text-muted">{longDay(m.kickoff)}, {clock(m.kickoff)}</span> : <MatchState m={m} />}
              </button>
            </li>
          )
        })}
      </ul>
      {!open && fixtures.length > FIRST && <button type="button" onClick={() => setOpen(true)} className={more}>{`Show all ${fixtures.length} fixtures`}</button>}
      <p className="mt-3 text-[12.5px] text-muted">{whole ? 'Times are in your own time zone. Dates can move for television and cup ties.' : 'The next few days of the schedule. Times are in your own time zone.'}</p>
    </Panel>
  )
}

function HeadToHead({ comp, team, h, summary }: { comp: Competition; team: string; h: Club['h2h']; summary: { opponent: string; meetings: number; wins: number; draws: number; losses: number } | null }) {
  const opp = h?.opponent ?? summary?.opponent
  const t = h ? { meetings: h.meetings.length, wins: h.wins, draws: h.draws, losses: h.losses } : summary
  if (!opp || !t || !t.meetings) return null
  return (
    <Panel title={`Against ${opp}`} note="Next opponent, stored league meetings">
      <div className="flex items-center gap-4">
        <ClubLink comp={comp} team={opp} size={28} className="text-[15px] font-semibold" />
        <p className="ml-auto text-[14px] tabular-nums"><b className="font-semibold">{team}</b> won {t.wins}, drew {t.draws}, lost {t.losses}</p>
      </div>
      <RecordBar w={t.wins} d={t.draws} l={t.losses} className="mt-3" />
      {h && (
        <ul className="mt-3 text-[14px] tabular-nums">
          {h.meetings.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 border-t border-rule py-1.5">
              <span className="text-[12.5px] text-muted">{new Date(r.kickoff).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              <span className="min-w-0 truncate text-right">{r.home} <b className="font-extrabold">{r.hs}–{r.as}</b> {r.away}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[12.5px] text-muted">Only the meetings our results store holds{h && h.meetings.length ? `, back to ${new Date(h.meetings.at(-1)!.kickoff).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : ''}: not the clubs’ whole history.</p>
    </Panel>
  )
}

/* ---------- Headlines that mention the club ---------- */

function InTheNews({ team, fullName, kind }: { team: string; fullName?: string; kind: 'club' | 'team' }) {
  const phrases = useMemo(() => clubPhrases(team, fullName), [team, fullName])
  const found = useHeadlineSearch(clubQuery(team, fullName))
  const named = found.filter((h) => mentions(`${h.title} ${h.description ?? ''}`, phrases))
  if (named.length < 2) return null
  // Whole rows of four where there are enough.
  const list = named.slice(0, named.length >= 8 ? 8 : named.length >= 4 ? 4 : named.length)
  return (
    <section data-reveal aria-label={`Headlines that mention ${team}`} className="min-w-0 bg-white p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 border-b border-rule pb-2.5">
        <h2 className="text-[17px] font-semibold tracking-[-0.015em]">{team} in the news</h2>
        <p className="text-[12.5px] text-muted">The newest headlines from the last week that name the {kind}</p>
      </div>
      <div className="grid grid-cols-2 gap-x-5 gap-y-7 lg:grid-cols-4">
        {list.map((h) => <HeadlineCard key={h.id} h={h} size="sm" />)}
      </div>
      <NotOurs small className="mt-5 border-t border-rule pt-3.5" />
    </section>
  )
}

/* ---------- The page ---------- */

export function ClubView({ comp, team, analytics, club }: { comp: Competition; team: string; analytics: Loaded<Analytics>; club: Loaded<Club> }) {
  const a = analytics.data
  const c = club.data
  const s = a?.teams.find((t) => t.team === team)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const matchId = params.get('match')
  const openMatch = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p)
      if (id) next.set('match', id)
      else next.delete('match')
      return next
    }, { preventScrollReset: true })

  const games: ClubGame[] = c?.games ?? s?.last ?? []
  const pending = (m: Match) => m.status !== 'ft' && m.status !== 'cancelled'
  const fixtures = (c?.fixtures ?? comp.matches.rows.filter((m) => m.home === team || m.away === team)).filter(pending)
  const now = Date.now()
  const next = fixtures.find(inPlay) ?? fixtures.find((m) => m.status === 'scheduled' && new Date(m.kickoff).getTime() > now - 3 * 3600000) ?? fixtures.find((m) => m.status === 'postponed') ?? null
  const last = games[0] ?? null
  const nextOpp = next ? (next.home === team ? next.away : next.home) : null
  // Before the club's own record is in: the tally the league's analytics already carry for this fixture.
  const up = next ? a?.upcoming.find((u) => u.match.id === next.id) : undefined
  const summary = up && nextOpp ? { opponent: nextOpp, meetings: up.h2h.meetings, draws: up.h2h.draws, wins: up.match.home === team ? up.h2h.homeWins : up.h2h.awayWins, losses: up.match.home === team ? up.h2h.awayWins : up.h2h.homeWins } : null

  const row = comp.table.rows.find((r) => r.team === team)
  const scorers = c?.scorers
    ? { rows: c.scorers.rows, among: c.scorers.among, clubGoals: c.scorers.clubGoals, source: c.scorers.source, fetchedAt: c.scorers.fetchedAt }
    : a?.scorers
      ? { rows: a.scorers.rows.filter((r) => r.team === team), among: a.scorers.rows.length, clubGoals: row?.gf ?? 0, source: a.scorers.source, fetchedAt: a.scorers.fetchedAt }
      : null
  const squad = c?.squad?.players.length ? c.squad : null
  const loading = analytics.status === 'loading'
  const h2hShown = !!(c?.h2h?.meetings.length || summary?.meetings)

  return (
    <article aria-label={`${team}: the season so far`}>
      <Head comp={comp} team={team} analytics={a} club={c} next={next} last={last} />
      <div className="bg-paper">
        <Container className="space-y-4 py-5 lg:py-8">
          {loading && (
            <div aria-busy="true" aria-label="Loading the season’s figures" className="grid gap-4 xl:grid-cols-12">
              <div className="shimmer h-[300px] xl:col-span-8" />
              <div className="shimmer h-[300px] xl:col-span-4" />
            </div>
          )}
          {/* The figures and the charts on the left; what they say, as a ledger, down the right. */}
          {a && s ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <div className="grid min-w-0 content-start gap-4 xl:col-span-8">
                <Numbers comp={comp} team={team} analytics={a} />
                <Charts team={team} analytics={a} />
              </div>
              <Readings comp={comp} team={team} analytics={a} club={c} />
            </div>
          ) : (
            a && <Charts team={team} analytics={a} />
          )}
          {/* Without a squad list the scorers sit beside the home and away record; with one, players have a row of their own. */}
          {a && <Splits comp={comp} team={team} analytics={a} club={c} extra={scorers && !squad && !c?.byRank && !c?.halves ? <Scorers team={team} {...scorers} /> : undefined} />}

          {(squad || (scorers && (!a || c?.byRank || c?.halves))) && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {scorers && <Scorers team={team} {...scorers} className={squad ? 'lg:col-span-5' : 'lg:col-span-12'} />}
              {squad && <Squad team={team} sport={comp.sport} players={squad.players} coach={c?.profile?.coach} source={squad.source} fetchedAt={squad.fetchedAt} className={scorers ? 'lg:col-span-7' : 'lg:col-span-12'} />}
            </div>
          )}

          {(games.length > 0 || fixtures.length > 0) && (
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
              {games.length > 0 && (
                <Results comp={comp} team={team} games={games} complete={!!c} pending={club.status === 'loading'} onMatch={openMatch} note={`${comp.source} results${(c?.results.updatedAt ?? a?.results.updatedAt) ? `, newest stored ${ago(c?.results.updatedAt ?? a!.results.updatedAt)}` : ''}`} />
              )}
              {(fixtures.length > 0 || h2hShown) && (
                <div className={twMerge('grid min-w-0 gap-4', games.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12')}>
                  {fixtures.length > 0 && <Fixtures comp={comp} team={team} fixtures={fixtures} whole={!!c} onMatch={openMatch} />}
                  <HeadToHead comp={comp} team={team} h={c?.h2h ?? null} summary={summary} />
                </div>
              )}
            </div>
          )}

          {!loading && !s && games.length === 0 && (
            <p className="bg-white p-5 text-[15px] text-muted">No league results for {team} are stored yet this season. The figures appear here after the first one.</p>
          )}

          <InTheNews team={team} fullName={c?.profile?.name} kind={comp.sport === 'football' ? 'club' : 'team'} />

          <p className="text-[12.5px] leading-relaxed text-muted">
            Worked out by MirrorActu from the {comp.source} {['table', 'results', squad ? 'squad list' : '', scorers?.rows.length ? 'scorers' : ''].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')} we hold. League games of the current season only; cups and friendlies are not counted.{' '}
            <Link to="/sport" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">Back to the sport desk</Link>
          </p>
        </Container>
      </div>
      <MatchCentre comp={matchId ? comp : null} matchId={matchId} onClose={() => openMatch(null)} onTeam={(t) => navigate(clubPath(comp, t))} />
    </article>
  )
}
