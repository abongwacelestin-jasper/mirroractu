import React, { useState } from 'react'
import { CalendarDays, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { LiveBadge } from '@/components/live/LiveFeed'
import { Freshness, MatchRow, SportCredit, SportFreshness, StandingsTable, kickoffLabel, recentMatches, upcomingMatches } from '@/components/live/LiveHub'
import { TextLink } from '@/components/ui'
import { storyPath } from '@/data'
import { useWire } from '@/live/feed'
import { Competition, SportState, inPlay, useSport } from '@/live/sport'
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

/** Every match in play, across competitions, with its minute. */
function LiveStrip({ comps }: { comps: Competition[] }) {
  const live = comps.flatMap((c) => c.matches.rows.filter(inPlay).map((m) => ({ m, c })))
  if (!live.length) return null
  return (
    <div className="mb-6 bg-ink p-4 text-white">
      <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold"><span className="size-2 animate-pulse rounded-full bg-signal" aria-hidden="true" /> In play now</p>
      <ul className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4">
        {live.map(({ m, c }) => (
          <li key={`${c.id}:${m.id}`} className="w-[230px] flex-none border border-rule-dark px-3 py-2">
            <span className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="truncate text-mirror">{c.name}</span>
              <b className="text-signal">{m.status === 'ht' ? 'HT' : (m.minute ?? 'Live')}</b>
            </span>
            <span className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 text-[14.5px] tabular-nums">
              <span className="truncate">{m.home}</span><b>{m.hs ?? 0}</b>
              <span className="truncate">{m.away}</span><b>{m.as ?? 0}</b>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The table for one competition, the top six until the reader asks for all of it. */
function TablePanel({ comp, sample }: { comp: Competition; sample: boolean }) {
  const [all, setAll] = useState(false)
  const rows = comp.table.rows
  const groups = new Set(rows.map((r) => r.group ?? '')).size
  const limit = all ? undefined : groups > 1 ? 5 : 6
  const more = rows.length > (limit ?? Infinity) * groups
  return (
    <>
      <div className="mb-3"><SportFreshness comp={comp} sample={sample} /></div>
      {rows.length ? (
        <StandingsTable rows={rows} sport={comp.sport} limit={limit} />
      ) : comp.matches.rows.length ? (
        <ul>{recentMatches(comp.matches.rows, 6).map((m) => <MatchRow key={m.id} m={m} />)}</ul>
      ) : (
        <p className="py-3 text-[14.5px] text-muted">{comp.status === 'unsupported' ? 'This competition is not covered by the current data plan.' : 'The table appears here after the first update.'}</p>
      )}
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
        <SportCredit comp={comp} sample={sample} />
        {more && (
          <button type="button" onClick={() => setAll(true)} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">
            Show the full table
          </button>
        )}
        <TextLink to="/live" className="text-ink">All live data</TextLink>
      </p>
    </>
  )
}

/** Latest results and what is next, for the chosen competition. */
function MatchesPanel({ comp }: { comp: Competition }) {
  const results = recentMatches(comp.matches.rows, 4)
  const next = upcomingMatches(comp.matches.rows, 5)
  return (
    <>
      <h3 className="mb-1 flex items-center gap-2 border-b border-rule pb-2.5 text-[15px] tracking-normal"><CalendarDays className="size-4" /> {comp.name}: results and fixtures</h3>
      {!results.length && !next.length && <p className="py-3 text-[14.5px] text-muted">No matches in the next few days.</p>}
      {results.length > 0 && <ul>{results.map((m) => <MatchRow key={m.id} m={m} />)}</ul>}
      {next.length > 0 && (
        <>
          <p className="mt-3 text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">Next up</p>
          <ul>
            {next.map((m) => (
              <li key={m.id} className="border-b border-rule py-2 text-[14.5px] last:border-b-0">
                <span className="block font-mono text-[11px] uppercase tracking-[0.12em] text-muted">{m.status === 'postponed' ? 'Postponed' : kickoffLabel(m.kickoff)}</span>
                {m.home} v {m.away}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

/**
 * The sport desk's scoreboard: what is in play, the tables, results and fixtures from the
 * connected data provider, and the sport wire. Each block says where its figures come from and
 * how fresh they are. With no provider connected it says so and shows no figures.
 */
export function SportHub() {
  const sport = useSport()
  const comps = sport.status === 'ready' ? sport.board!.competitions : []
  const sample = !!sport.board?.sample
  const [chosen, setChosen] = useState<string | null>(null)
  const comp = comps.find((c) => c.id === chosen) ?? comps[0]
  const { items: wire, status } = useWire({ cat: 'sport', max: 4 })

  return (
    <section aria-label="Scoreboard" className="-mx-[18px] border-b border-rule bg-paper px-[18px] py-8 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 lg:py-10">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-[28px] font-extrabold tracking-[-0.035em]"><Trophy className="size-6 text-signal" /> Scoreboard</h2>
        <BoardFreshness sport={sport} />
      </div>

      <LiveStrip comps={comps} />

      <div className="grid gap-6 lg:grid-cols-12">
        {comp ? (
          <>
            {/* Tables, one tab per competition */}
            <div data-reveal className="bg-white p-5 lg:col-span-5">
              {comps.length > 1 && (
                <div role="tablist" aria-label="Competition" className="mb-4 flex gap-5 overflow-x-auto border-b border-rule">
                  {comps.map((c) => (
                    <button
                      key={c.id}
                      role="tab"
                      type="button"
                      aria-selected={c.id === comp.id}
                      onClick={() => setChosen(c.id)}
                      className="-mb-px flex-none border-b-[3px] border-transparent pb-2.5 text-left text-[15px] font-semibold text-muted transition-colors duration-150 hover:text-ink aria-selected:border-signal aria-selected:text-ink"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
              {comps.length === 1 && <h3 className="mb-3 border-b border-rule pb-2.5 text-[15px] tracking-normal">{comp.name}</h3>}
              <TablePanel key={comp.id} comp={comp} sample={sample} />
            </div>

            <div data-reveal className="bg-white p-5 lg:col-span-3">
              <MatchesPanel comp={comp} />
            </div>
          </>
        ) : (
          <div data-reveal className="bg-white p-5 lg:col-span-8">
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

        {/* Sport wire */}
        <div data-reveal className="bg-ink p-5 text-white lg:col-span-4">
          <div className="mb-3 flex items-center justify-between gap-3 border-b border-rule-dark pb-2.5">
            <h3 className="text-[15px] tracking-normal">Sport wire</h3>
            <LiveBadge dark note={false} />
          </div>
          {status === 'connecting' ? (
            <p className="py-3 text-[14.5px] text-mirror">Connecting to the wire…</p>
          ) : !wire.length ? (
            <p className="py-3 text-[14.5px] text-mirror">No sport updates yet.</p>
          ) : (
            <ol>
              {wire.map((w) => (
                <li key={w.id} className="border-b border-rule-dark last:border-b-0">
                  <Link to={w.storyId ? storyPath(w.storyId) : '/live'} className="group grid grid-cols-[44px_minmax(0,1fr)] gap-2.5 py-2.5">
                    <span className="pt-0.5 font-mono text-xs tabular-nums text-mirror">{w.time}</span>
                    <span className="text-[14.5px] leading-snug decoration-signal decoration-2 underline-offset-4 group-hover:underline">{w.text}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  )
}
