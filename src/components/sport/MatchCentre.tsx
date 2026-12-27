/**
 * The match centre: one match's score and state (patched live as it changes), its timeline, stats
 * and line-ups where the provider gives them, both teams' recent form and their stored meetings.
 * Opened from any fixture on the sport desk; its address (?match=…) can be shared.
 */
import React from 'react'
import { twMerge } from 'tailwind-merge'

import { PairBars } from './charts'
import { FormChips, LiveDot, MatchState, Score } from './live'
import { TeamBadge, crestOf } from './TeamBadge'
import { Modal } from '@/components/overlays/Modal'
import { SportCredit, SportFreshness, kickoffLabel } from '@/components/live/LiveHub'
import { Competition, Match, hasScore, inPlay, startWord } from '@/live/sport'
import { TeamGame, TimelineItem, useMatchCentre } from '@/live/sportStats'
import { ago } from '@/live/webTrends'

const KIND: Record<TimelineItem['kind'], string> = {
  goal: 'Goal',
  'own-goal': 'Own goal',
  penalty: 'Penalty scored',
  'missed-penalty': 'Penalty missed',
  yellow: 'Yellow card',
  red: 'Red card',
  sub: 'Substitution',
  var: 'VAR',
  other: '',
}
const MARK: Record<TimelineItem['kind'], React.ReactNode> = {
  goal: <span className="inline-block size-3 rounded-full bg-ink" />,
  'own-goal': <span className="inline-block size-3 rounded-full ring-2 ring-inset ring-ink" />,
  penalty: <span className="inline-block size-3 rounded-full bg-ink" />,
  'missed-penalty': <span className="inline-block size-3 rounded-full ring-1 ring-inset ring-muted" />,
  yellow: <span className="inline-block h-3.5 w-2.5 rounded-[2px] bg-dew" />,
  red: <span className="inline-block h-3.5 w-2.5 rounded-[2px] bg-signal" />,
  sub: <span className="font-mono text-[11px] text-muted">⇄</span>,
  var: <span className="font-mono text-[10px] text-muted">VAR</span>,
  other: <span className="inline-block size-1.5 rounded-full bg-muted" />,
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-baseline justify-between gap-3 border-b border-rule pb-2 text-[15px] tracking-normal">
        {title}
        {aside && <span className="text-[12px] font-normal text-muted">{aside}</span>}
      </h3>
      {children}
    </section>
  )
}

function Games({ games, comp }: { games: TeamGame[]; comp: Competition }) {
  return (
    <ul className="mt-2 text-[13px] tabular-nums">
      {games.map((g) => (
        <li key={g.id} className="flex justify-between gap-2 border-t border-rule py-1.5 first:border-t-0">
          <span className="flex min-w-0 items-center gap-1.5"><span className="text-muted">{g.venue === 'H' ? 'v' : '@'}</span><TeamBadge team={g.opp} logo={crestOf(comp, g.opp)} size={16} /><span className="truncate">{g.opp}</span></span>
          <span className="flex-none"><b className="font-semibold">{g.res}</b> {g.gf}–{g.ga}</span>
        </li>
      ))}
    </ul>
  )
}

export function MatchCentre({ comp, matchId, sample, onClose, onTeam }: { comp: Competition | null; matchId: string | null; sample?: boolean; onClose: () => void; onTeam?: (team: string) => void }) {
  const open = !!comp && !!matchId
  const centre = useMatchCentre(open && !sample ? comp!.id : null, matchId)
  // The board's own copy is patched live, so the score here moves the moment it is pushed.
  const board = comp?.matches.rows.find((m) => m.id === matchId)
  const m: Match | null = board ?? centre.data?.match ?? null
  const d = centre.data
  const detail = d?.detail
  const title = m ? `${m.home} v ${m.away}` : 'Match centre'

  return (
    <Modal open={open} onClose={onClose} title={`Match centre: ${title}`} className="sm:max-w-[640px]">
      {!m ? (
        <p className="pr-8 text-[15px] text-muted">{centre.status === 'loading' ? 'Loading the match…' : 'This match is no longer on the scoreboard.'}</p>
      ) : (
        <>
          <p className="pr-10 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            {comp!.name}
            {m.round && m.round < 100 ? `, matchday ${m.round}` : ''}
          </p>
          <div className={twMerge('mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-3', inPlay(m) && 'text-ink')}>
            <button type="button" onClick={() => onTeam?.(m.home)} disabled={!onTeam} className="group flex flex-col items-start gap-2 text-left text-[19px] font-bold leading-tight sm:text-[22px]">
              <TeamBadge team={m.home} logo={m.homeLogo ?? crestOf(comp, m.home)} size={56} />
              <span className="decoration-signal decoration-2 underline-offset-4 group-enabled:group-hover:underline">{m.home}</span>
            </button>
            {hasScore(m) || m.status !== 'scheduled' ? (
              <span className="flex items-baseline gap-1.5 text-[38px] font-extrabold leading-none tracking-[-0.03em] sm:text-[46px]" aria-live="polite">
                <Score compId={comp!.id} m={m} side="home" />
                <span className="text-[24px] font-normal text-muted">–</span>
                <Score compId={comp!.id} m={m} side="away" />
              </span>
            ) : (
              // Not started: the kick-off where the score will be.
              <span className="flex flex-col items-center pb-1 text-center">
                <span className="text-[12px] font-semibold text-muted">{((w) => w[0].toUpperCase() + w.slice(1))(startWord(comp?.sport))}</span>
                <time dateTime={m.kickoff} className="mt-0.5 text-[30px] font-extrabold leading-none tracking-[-0.03em] tabular-nums sm:text-[36px]">
                  {new Date(m.kickoff).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                </time>
                <span className="mt-1 text-[13px] text-muted">{new Date(m.kickoff).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              </span>
            )}
            <button type="button" onClick={() => onTeam?.(m.away)} disabled={!onTeam} className="group flex flex-col items-end gap-2 text-right text-[19px] font-bold leading-tight sm:text-[22px]">
              <TeamBadge team={m.away} logo={m.awayLogo ?? crestOf(comp, m.away)} size={56} />
              <span className="decoration-signal decoration-2 underline-offset-4 group-enabled:group-hover:underline">{m.away}</span>
            </button>
          </div>
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
            {m.status !== 'scheduled' && <MatchState m={m} className="text-[14px]" />}
            {m.status !== 'scheduled' && <span className="text-[12.5px] text-muted">{((w) => w[0].toUpperCase() + w.slice(1))(startWord(comp?.sport))} {kickoffLabel(m.kickoff)}</span>}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
            <SportFreshness comp={comp!} sample={sample} />
            <SportCredit comp={comp!} sample={sample} />
          </div>
          {inPlay(m) && comp!.live?.note && <p className="mt-2 text-center text-[12.5px] text-muted">{comp!.live.note}</p>}

          {detail && detail.timeline.length > 0 && (
            <Section title="Timeline" aside={`TheSportsDB, updated ${ago(detail.fetchedAt)}`}>
              <ol className="text-[13.5px]">
                {detail.timeline.map((t, i) => (
                  <li key={i} className={twMerge('grid grid-cols-[minmax(0,1fr)_42px_minmax(0,1fr)] items-center gap-2 border-t border-rule py-1.5 first:border-t-0')}>
                    <span className={twMerge('text-right', t.side !== 'home' && 'invisible')}>{t.side === 'home' && <TimelineText t={t} />}</span>
                    <span className="flex flex-col items-center gap-0.5">
                      <span aria-hidden="true">{MARK[t.kind]}</span>
                      <span className="font-mono text-[11px] tabular-nums text-muted">{t.minute}'</span>
                    </span>
                    <span className={twMerge(t.side !== 'away' && 'invisible')}>{t.side === 'away' && <TimelineText t={t} />}</span>
                  </li>
                ))}
              </ol>
            </Section>
          )}

          {detail && detail.stats.length > 0 && (
            <Section title="Match stats" aside={`TheSportsDB, updated ${ago(detail.fetchedAt)}`}>
              <PairBars rows={detail.stats} home={m.home} away={m.away} />
            </Section>
          )}

          {detail && detail.lineup.length > 0 && (
            <Section title="Line-ups" aside="TheSportsDB">
              <div className="grid grid-cols-2 gap-4 text-[13px]">
                {(['home', 'away'] as const).map((side) => (
                  <div key={side}>
                    <p className="mb-1 flex items-center gap-2 font-semibold"><TeamBadge team={side === 'home' ? m.home : m.away} logo={crestOf(comp, side === 'home' ? m.home : m.away)} size={18} /><span className="truncate">{side === 'home' ? m.home : m.away}</span></p>
                    <ul>
                      {detail.lineup.filter((p) => p.side === side && !p.sub).map((p) => (
                        <li key={p.player} className="flex gap-2 py-0.5"><span className="w-5 flex-none text-right font-mono text-[11.5px] text-muted">{p.number ?? ''}</span>{p.player}</li>
                      ))}
                    </ul>
                    {detail.lineup.some((p) => p.side === side && p.sub) && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[12.5px] text-muted">Substitutes</summary>
                        <ul>
                          {detail.lineup.filter((p) => p.side === side && p.sub).map((p) => (
                            <li key={p.player} className="flex gap-2 py-0.5 text-muted"><span className="w-5 flex-none text-right font-mono text-[11.5px]">{p.number ?? ''}</span>{p.player}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {d && (d.form.home.length > 0 || d.form.away.length > 0) && (
            <Section title="Form" aside="Last five league games this season">
              <div className="grid grid-cols-2 gap-4">
                {([['home', m.home], ['away', m.away]] as const).map(([side, team]) => (
                  <div key={side}>
                    <p className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold"><TeamBadge team={team} logo={crestOf(comp, team)} size={18} /><span className="truncate">{team}</span></p>
                    <FormChips form={[...d.form[side]].reverse().map((g) => g.res)} />
                    <Games games={d.form[side]} comp={comp!} />
                  </div>
                ))}
              </div>
            </Section>
          )}

          {d && d.h2h.meetings.length === 0 && (
            <p className="mt-6 border-t border-rule pt-3 text-[13px] text-muted">Their first meeting in the results we hold (this season onwards, from {comp!.source}).</p>
          )}
          {d && d.h2h.meetings.length > 0 && (
            <Section title="Head to head" aside={d.h2h.meetings.length ? `Last ${d.h2h.meetings.length} we hold` : undefined}>
              {d.h2h.meetings.length ? (
                <>
                  <p className="mb-2 text-[14px]">
                    <b>{m.home}</b> {d.h2h.homeWins} {d.h2h.homeWins === 1 ? 'win' : 'wins'}, {d.h2h.draws} {d.h2h.draws === 1 ? 'draw' : 'draws'}, <b>{m.away}</b> {d.h2h.awayWins} {d.h2h.awayWins === 1 ? 'win' : 'wins'}. Goals {d.h2h.homeGoals}–{d.h2h.awayGoals}.
                  </p>
                  <ul className="text-[13.5px] tabular-nums">
                    {d.h2h.meetings.map((r) => (
                      <li key={r.id} className="grid grid-cols-[88px_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-t border-rule py-1.5 first:border-t-0">
                        <span className="font-mono text-[11px] uppercase text-muted">{new Date(r.kickoff).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        <span className={twMerge('truncate text-right', r.hs > r.as && 'font-semibold')}>{r.home}</span>
                        <b>{r.hs}–{r.as}</b>
                        <span className={twMerge('truncate', r.as > r.hs && 'font-semibold')}>{r.away}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-[14px] text-muted">No earlier meetings in the results we hold (this season onwards, from {comp!.source}).</p>
              )}
            </Section>
          )}

          {centre.status === 'ready' && !detail && m.status !== 'scheduled' && (
            <p className="mt-6 text-[12.5px] text-muted">
              {comp!.provider === 'thesportsdb' ? 'Match stats and the timeline appear here while the match is on, when TheSportsDB has them.' : `${comp!.source} does not provide match stats or a timeline on the plan in use.`}
            </p>
          )}
          {centre.status === 'loading' && <p className="mt-6 text-[13px] text-muted">Loading form and head to head…</p>}
          {inPlay(m) && (
            <p className="mt-5 flex items-center justify-center gap-2 text-[12.5px] text-muted"><LiveDot /> This page updates by itself.</p>
          )}
        </>
      )}
    </Modal>
  )
}

function TimelineText({ t }: { t: TimelineItem }) {
  if (t.kind === 'sub')
    return (
      <span>
        <span className="sr-only">Substitution: </span>
        {t.player} <span className="text-muted">on{t.assist ? `, ${t.assist} off` : ''}</span>
      </span>
    )
  return (
    <span>
      <span className="sr-only">{KIND[t.kind]}: </span>
      <b className="font-semibold">{t.player}</b>
      {t.kind !== 'goal' && KIND[t.kind] && <span className="text-muted"> ({KIND[t.kind].toLowerCase()})</span>}
      {t.assist && (t.kind === 'goal' || t.kind === 'penalty') && <span className="block text-[12px] text-muted">assist {t.assist}</span>}
      {t.detail && <span className="block text-[12px] text-muted">{t.detail}</span>}
    </span>
  )
}
