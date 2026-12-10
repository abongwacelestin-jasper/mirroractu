import React, { useCallback, useState } from 'react'
import { CalendarDays, Trophy } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { LeagueTable } from './LeagueTable'
import { LiveConnection, LiveDot, MatchState, Score, justChanged, matchLabel } from './live'
import { MatchCentre } from './MatchCentre'
import { SportAnalytics } from './SportAnalytics'
import { TeamView } from './TeamView'
import { LiveBadge } from '@/components/live/LiveFeed'
import { Freshness, SportCredit, SportFreshness, recentMatches, upcomingMatches } from '@/components/live/LiveHub'
import { TextLink } from '@/components/ui'
import { storyPath } from '@/data'
import { useWire } from '@/live/feed'
import { Competition, Match, SportState, hasScore, inPlay, useSport, useTick } from '@/live/sport'
import { Analytics, useSportAnalytics } from '@/live/sportStats'
import { ago } from '@/live/webTrends'

/** The board's own freshness: the newest update, flagged if any competition is out of date. */
function BoardFreshness({ sport }: { sport: SportState }) {
  if (sport.status === 'loading') return <Freshness state="off">Loading</Freshness>
  if (sport.status === 'off') return <Freshness state="off">Not connected</Freshness>
  if (sport.status === 'unavailable') return <Freshness state="off">Could not be loaded</Freshness>
  const board = sport.board!
  if (board.sample) return <Freshness state="stale">Sample data, not live</Freshness>
  const times = board.competitions.map((c) => c.fetchedAt).filter((t): t is string => !!t).sort()
  if (!times.length) return <Freshness state="off">Waiting for the first update</Freshness>
  if (board.competitions.some((c) => c.stale)) return <Freshness state="stale">Some figures are stale. Last updated {ago(times.at(-1)!)}</Freshness>
  return <Freshness>Updated {ago(times.at(-1)!)}</Freshness>
}

/** Every match in play, across competitions, with its minute. Each opens the match centre. */
function LiveStrip({ comps, onMatch }: { comps: Competition[]; onMatch: (comp: Competition, id: string) => void }) {
  const live = comps.flatMap((c) => c.matches.rows.filter(inPlay).map((m) => ({ m, c })))
  if (!live.length) return null
  return (
    <div className="mb-6 bg-ink p-4 text-white">
      <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold"><LiveDot dark /> In play now <span className="font-normal text-mirror">({live.length})</span></p>
      <ul className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4">
        {live.map(({ m, c }) => (
          <li key={`${c.id}:${m.id}`} className="w-[236px] flex-none">
            <button
              type="button"
              onClick={() => onMatch(c, m.id)}
              aria-label={matchLabel(m)}
              className={twMerge('block w-full border border-rule-dark px-3 py-2 text-left transition-colors duration-150 hover:border-mirror', justChanged(c.id, m) && 'score-flash')}
            >
              <span className="flex items-baseline justify-between gap-2 text-[12px]">
                <span className="truncate text-mirror">{c.name}</span>
                <b className="flex items-center gap-1.5 text-signal">{m.status === 'ht' ? 'HT' : (m.minute ?? 'Live')}</b>
              </span>
              <span className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 text-[14.5px] tabular-nums">
                <span className="truncate">{m.home}</span><Score compId={c.id} m={m} side="home" />
                <span className="truncate">{m.away}</span><Score compId={c.id} m={m} side="away" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One fixture or result, as a row that opens the match centre. */
function FixtureRow({ comp, m, onOpen, note }: { comp: Competition; m: Match; onOpen: () => void; note?: React.ReactNode }) {
  const scored = hasScore(m)
  const homeWon = m.status === 'ft' && scored && m.hs! > m.as!
  const awayWon = m.status === 'ft' && scored && m.as! > m.hs!
  return (
    <li className="border-t border-rule first:border-t-0">
      <button
        type="button"
        onClick={onOpen}
        aria-label={matchLabel(m)}
        className={twMerge('grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 px-1 py-2.5 text-left text-[15px] transition-colors duration-150 hover:bg-paper/70', justChanged(comp.id, m) && 'score-flash')}
      >
        <span className={twMerge('truncate', homeWon && 'font-semibold')}>{m.home}</span>
        {scored ? (
          <span className="flex items-baseline gap-1 text-[20px] font-extrabold">
            <Score compId={comp.id} m={m} side="home" className={awayWon ? 'font-normal text-muted' : ''} />
            <span className="text-[15px] font-normal text-muted">–</span>
            <Score compId={comp.id} m={m} side="away" className={homeWon ? 'font-normal text-muted' : ''} />
          </span>
        ) : (
          <span className="text-muted">v</span>
        )}
        <span className={twMerge('truncate text-right', awayWon && 'font-semibold')}>{m.away}</span>
        <span className="col-span-3 -mt-0.5 flex flex-wrap items-center justify-center gap-x-2 text-center">
          <MatchState m={m} />
          {note}
        </span>
      </button>
    </li>
  )
}

/** In play and latest results, then what is next with each pairing's record, for the chosen competition. */
function MatchesPanel({ comp, analytics, onMatch }: { comp: Competition; analytics: Analytics | null; onMatch: (id: string) => void }) {
  const results = recentMatches(comp.matches.rows, 6)
  const next = upcomingMatches(comp.matches.rows, 6)
  const h2h = new Map((analytics?.upcoming ?? []).map((u) => [u.match.id, u.h2h]))
  return (
    <>
      <h3 className="mb-1 flex items-center gap-2 border-b border-rule pb-2.5 text-[15px] tracking-normal"><CalendarDays className="size-4" /> Results and fixtures</h3>
      {!results.length && !next.length && <p className="py-3 text-[14.5px] text-muted">No matches in the next few days.</p>}
      {results.length > 0 && <ul>{results.map((m) => <FixtureRow key={m.id} comp={comp} m={m} onOpen={() => onMatch(m.id)} />)}</ul>}
      {next.length > 0 && (
        <>
          <p className="mt-4 text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">Next up</p>
          <ul>
            {next.map((m) => {
              const r = h2h.get(m.id)
              return (
                <FixtureRow
                  key={m.id}
                  comp={comp}
                  m={m}
                  onOpen={() => onMatch(m.id)}
                  note={r && r.meetings > 0 ? <span className="text-[12px] text-muted">Last {r.meetings} met: {r.homeWins}–{r.draws}–{r.awayWins}</span> : undefined}
                />
              )
            })}
          </ul>
          {next.some((m) => (h2h.get(m.id)?.meetings ?? 0) > 0) && <p className="mt-1 text-[12px] text-muted">Meetings: home wins, draws, away wins, in the results we hold.</p>}
        </>
      )}
      <p className="mt-3 text-[12.5px] text-muted">Tap a match for its centre: {comp.provider === 'thesportsdb' ? 'timeline, stats, ' : ''}form and head to head.</p>
    </>
  )
}

/**
 * The sport desk's live hub: what is in play (pushed live), the league table with home and away
 * splits and form, results and fixtures, the analytics behind them, a match centre and a team view,
 * and the sport wire. Every block names its source and age. With no provider connected it says so
 * and shows no figures.
 */
export function SportHub() {
  const sport = useSport()
  useTick(15000)
  const comps = sport.status === 'ready' ? sport.board!.competitions : []
  const sample = !!sport.board?.sample
  const [chosen, setChosen] = useState<string | null>(null)
  const comp = comps.find((c) => c.id === chosen) ?? comps[0]
  const analytics = useSportAnalytics(comp && !sample ? comp.id : undefined)
  const { items: wire, status } = useWire({ cat: 'sport', max: 4 })
  const playing = comps.some((c) => c.matches.rows.some(inPlay))

  // The match centre and team view live in the address (?match=, ?team=), so they can be shared and Back closes them.
  const [params, setParams] = useSearchParams()
  const [matchComp, matchId] = (params.get('match') ?? '').split('~')
  const [teamComp, team] = (params.get('team') ?? '').split('~')
  const open = useCallback(
    (key: 'match' | 'team', value: string | null) => {
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.delete('match')
          next.delete('team')
          if (value) next.set(key, value)
          return next
        },
        { preventScrollReset: true }
      )
    },
    [setParams]
  )
  const openMatch = (c: Competition, id: string) => open('match', `${c.id}~${id}`)
  const openTeam = (c: Competition, t: string) => open('team', `${c.id}~${t}`)
  const centreComp = comps.find((c) => c.id === matchComp) ?? null
  const teamCompObj = comps.find((c) => c.id === teamComp) ?? null
  const teamAnalytics = useSportAnalytics(teamCompObj && teamCompObj.id !== comp?.id && !sample ? teamCompObj.id : undefined)

  return (
    <section aria-label="Scoreboard" className="-mx-[18px] border-b border-rule bg-paper px-[18px] py-8 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 lg:py-10">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-[28px] font-extrabold tracking-[-0.035em]"><Trophy className="size-6 text-signal" /> Scoreboard</h2>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <BoardFreshness sport={sport} />
          {sport.status === 'ready' && !sample && <LiveConnection playing={playing} everyS={comps.find((c) => c.matches.rows.some(inPlay))?.live?.everyS} />}
        </div>
      </div>

      {comps.length > 1 && (
        <div role="tablist" aria-label="Competition" className="mb-5 flex gap-5 overflow-x-auto border-b border-rule">
          {comps.map((c) => (
            <button
              key={c.id}
              role="tab"
              type="button"
              aria-selected={c.id === comp?.id}
              onClick={() => setChosen(c.id)}
              className="-mb-px flex flex-none items-center gap-1.5 border-b-[3px] border-transparent pb-2.5 text-left text-[15px] font-semibold text-muted transition-colors duration-150 hover:text-ink aria-selected:border-signal aria-selected:text-ink"
            >
              {c.name}
              {c.matches.rows.some(inPlay) && (
                <>
                  <LiveDot />
                  <span className="sr-only">(matches in play)</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}

      <LiveStrip comps={comps} onMatch={openMatch} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {comp ? (
          <>
            <div data-reveal className="min-w-0 bg-white p-5 lg:col-span-7">
              <h3 className="mb-3 border-b border-rule pb-2.5 text-[15px] tracking-normal">{comp.name}{comp.table.rows.some((r) => r.group) ? ' standings' : ' table'}</h3>
              <div className="mb-3"><SportFreshness comp={comp} sample={sample} /></div>
              {comp.table.rows.length ? (
                <LeagueTable key={comp.id} comp={comp} analytics={analytics.data} onTeam={sample ? undefined : (t) => openTeam(comp, t)} limit={comp.table.rows.some((r) => r.group) ? 5 : 8} />
              ) : (
                <p className="py-3 text-[14.5px] text-muted">{comp.status === 'unsupported' ? 'This competition is not covered by the current data plan.' : 'The table appears here after the first update.'}</p>
              )}
              <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
                <SportCredit comp={comp} sample={sample} />
                {comp.table.computed && <span>Table worked out by MirrorActu from the results, as {comp.source} has none for this league{comp.table.fetchedAt ? `; newest result stored ${ago(comp.table.fetchedAt)}` : ''}. It may differ from the official standings on tie-breaks.</span>}
                <TextLink to="/live" className="text-ink">All live data</TextLink>
              </p>
            </div>

            <div data-reveal className="min-w-0 bg-white p-5 lg:col-span-5">
              <MatchesPanel comp={comp} analytics={analytics.data} onMatch={(id) => openMatch(comp, id)} />
            </div>
          </>
        ) : (
          <div data-reveal className="bg-white p-5 lg:col-span-12">
            <h3 className="mb-2 text-[15px] tracking-normal">Live scores and tables</h3>
            <p className="text-[15px] text-muted">
              {sport.status === 'loading'
                ? 'Loading the scoreboard…'
                : sport.status === 'unavailable'
                  ? 'Live sports data could not be loaded. It will try again by itself.'
                  : 'Live sports data is not connected yet.'}
            </p>
          </div>
        )}
      </div>

      {comp && analytics.data && <SportAnalytics comp={comp} analytics={analytics.data} onTeam={(t) => openTeam(comp, t)} />}

      {/* Sport wire */}
      <div data-reveal className="mt-6 bg-ink p-5 text-white">
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-rule-dark pb-2.5">
          <h3 className="text-[15px] tracking-normal">Sport wire</h3>
          <LiveBadge dark note={false} />
        </div>
        {status === 'connecting' ? (
          <p className="py-3 text-[14.5px] text-mirror">Connecting to the wire…</p>
        ) : !wire.length ? (
          <p className="py-3 text-[14.5px] text-mirror">No sport updates yet.</p>
        ) : (
          <ol className="grid gap-x-8 md:grid-cols-2">
            {wire.map((w) => (
              <li key={w.id} className="border-b border-rule-dark last:border-b-0 md:[&:nth-last-child(2)]:border-b-0">
                <Link to={w.storyId ? storyPath(w.storyId) : '/live'} className="group grid grid-cols-[44px_minmax(0,1fr)] gap-2.5 py-2.5">
                  <span className="pt-0.5 font-mono text-xs tabular-nums text-mirror">{w.time}</span>
                  <span className="text-[14.5px] leading-snug decoration-signal decoration-2 underline-offset-4 group-hover:underline">{w.text}</span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </div>

      <MatchCentre comp={centreComp} matchId={centreComp ? matchId : null} sample={sample} onClose={() => open('match', null)} onTeam={sample || !centreComp ? undefined : (t) => openTeam(centreComp, t)} />
      <TeamView
        comp={teamCompObj}
        team={teamCompObj ? team : null}
        analytics={teamCompObj?.id === comp?.id ? analytics.data : teamAnalytics.data}
        onClose={() => open('team', null)}
        onMatch={teamCompObj ? (id) => openMatch(teamCompObj, id) : undefined}
      />
    </section>
  )
}

