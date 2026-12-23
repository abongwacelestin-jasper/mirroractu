import React from 'react'
import { Link } from 'react-router-dom'

import { useRates } from '@/components/live/LiveHub'
import { MatchState } from '@/components/sport/live'
import { LiveDot } from '@/components/ui'
import { currencyOf } from '@/data/currency'
import { useEdition } from '@/lib/edition'
import { Competition, Match, byWinRate, hasScore, inPlay, useSport } from '@/live/sport'
import { degrees, useWeather, weatherIcon } from '@/live/weather'
import { ago, useWebTrends } from '@/live/webTrends'
import { numberFormat } from '@/lib/intl'

/**
 * The front page's pulse: one line of what is moving right now, each cell from a live source and
 * each opening its full page. Exchange rates, the edition city's weather, the score or the table
 * of each competition we follow, and the top search. A cell with nothing to say is left out, and
 * the strip with it when every cell is empty.
 */
type Kind = 'fx' | 'weather' | 'sport' | 'trend'
const Light = React.createContext(false)

/** The pulse's cells, each with its kind, so a page can pick the ones that belong to it. */
function usePulseCells(): { kind: Kind; node: React.ReactNode }[] {
  const [edition] = useEdition()
  const { rates, asOf, source } = useRates()
  const weather = useWeather(edition.code)
  const sport = useSport()
  const trends = useWebTrends()
  const cells: { kind: Kind; node: React.ReactNode }[] = []

  // Money: the edition's currency against the dollar and the euro (or the euro and pound against the dollar).
  const cur = currencyOf(edition.code)
  const per = (from: string, to: string) => (rates[to] ?? 0) / (rates[from] || 1)
  const fmt = (v: number) => numberFormat('en', { maximumFractionDigits: v < 10 ? 4 : v < 100 ? 2 : 0, minimumFractionDigits: v < 10 ? 4 : 0 }).format(v)
  if (source === 'live') {
    const pairs: [string, string][] = cur === 'USD' || !rates[cur] ? [['EUR', 'USD'], ['GBP', 'USD']] : [['USD', cur], ['EUR', cur]]
    cells.push({ kind: 'fx', node: (
      <Cell key="fx" to="/live" label="Exchange rates" note={asOf ? `Daily, ${new Date(asOf).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'Daily'}>
        <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {pairs.map(([a, b]) => (
            <span key={a + b} className="whitespace-nowrap">
              <span className="mr-1.5 text-[12.5px] font-medium text-[color:var(--pulse-sub)]">{a}/{b}</span>
              <b className="font-semibold tabular-nums">{fmt(per(a, b))}</b>
            </span>
          ))}
        </span>
      </Cell>
    ) })
  }

  const w = weather.status === 'ready' ? weather.weather : null
  if (w?.now && w.location) {
    const { Icon, label } = weatherIcon(w.now.symbol)
    const next = w.days[0]
    cells.push({ kind: 'weather', node: (
      <Cell key="weather" to="/live" label={`Weather, ${w.location.city}`} note={w.sample ? 'Sample data' : w.stale ? `Stale, ${ago(w.fetchedAt)}` : `MET Norway, ${ago(w.fetchedAt)}`}>
        <span className="flex items-center gap-2.5">
          <Icon aria-hidden="true" className="size-5 flex-none text-[color:var(--pulse-sub)]" strokeWidth={1.8} />
          <b className="font-semibold tabular-nums">{degrees(w.now.temp)}</b>
          <span className="min-w-0 text-[13.5px] leading-tight text-[color:var(--pulse-sub)] lg:truncate">{label}{next ? `, tomorrow ${degrees(next.max)}` : ''}</span>
        </span>
      </Cell>
    ) })
  }

  if (sport.status === 'ready' && sport.board && !sport.board.sample) {
    for (const c of sport.board.competitions) {
      const cell = sportCell(c)
      if (cell) cells.push({ kind: 'sport', node: cell })
    }
  }

  const top = trends.flatMap((l) => l.lists).find((l) => l.source === 'google')?.items[0]
  if (top) {
    cells.push({ kind: 'trend', node: (
      <Cell key="trend" to="/trends" label="Rising on Google" note="Google Trends">
        <b className="block font-semibold leading-snug first-letter:uppercase max-lg:line-clamp-2 lg:truncate">{top.title}</b>
      </Cell>
    ) })
  }
  return cells
}

export function Pulse() {
  const cells = usePulseCells()
  if (!cells.length) return null
  return (
    <section aria-label="Live now" className="border-t border-rule-dark bg-ink-2/60">
      <div className="mx-auto max-w-[1440px] lg:px-10 xl:px-7">
        <ul className="no-scrollbar grid grid-cols-2 overflow-hidden [--pulse-sub:var(--color-mirror-light)] max-sm:[&>li:last-child:nth-child(odd)]:col-span-2 sm:grid-cols-3 lg:flex lg:snap-x lg:overflow-x-auto xl:grid xl:grid-cols-2 xl:overflow-visible xl:[&>li:last-child:nth-child(odd)]:col-span-2 xl:[&>li:nth-child(even)]:border-r-0 xl:[&>li:nth-child(even)>a]:pr-0 xl:[&>li:nth-child(n+3)]:border-t xl:[&>li:nth-child(odd)>a]:pl-0">{cells.map((c) => c.node)}</ul>
      </div>
    </section>
  )
}

/**
 * The pulse as a list for a side column, light: only the kinds asked for (a business page wants
 * rates, a sport page scores). Nothing when none of them has anything.
 */
export function PulseList({ kinds, title = 'Live now' }: { kinds: Kind[]; title?: string }) {
  const cells = usePulseCells().filter((c) => kinds.includes(c.kind))
  if (!cells.length) return null
  return (
    <section aria-label={title} data-reveal className="mb-10">
      <span aria-hidden="true" className="mb-2.5 block h-[3px] w-8 bg-ink" />
      <h2 className="flex items-center gap-2 text-[17px] tracking-[-0.01em]"><LiveDot /> {title}</h2>
      <Light.Provider value>
        <ul className="mt-2 [--pulse-sub:var(--color-muted)]">{cells.map((c) => c.node)}</ul>
      </Light.Provider>
    </section>
  )
}

function sportCell(c: Competition) {
  const live = c.matches.rows.filter(inPlay)
  const done = c.matches.rows.filter((m) => m.status === 'ft' && hasScore(m))
  const note = c.stale ? `Stale, ${ago(c.fetchedAt)}` : c.credit.name
  if (live[0]) {
    return (
      <Cell key={c.id} to="/sport" label={c.name} note={note} live>
        <MatchLine m={live[0]} compId={c.id} />
      </Cell>
    )
  }
  if (!byWinRate(c.sport) && c.table.rows[0]) {
    const [first, second] = c.table.rows
    return (
      <Cell key={c.id} to="/sport" label={c.name} note={note}>
        <span className="lg:whitespace-nowrap">
          <b className="font-semibold">{first.team}</b> <span className="text-[color:var(--pulse-sub)]">lead on</span> <b className="font-semibold tabular-nums">{first.pts}</b> <span className="text-[color:var(--pulse-sub)]">pts</span>
          {second && first.pts > second.pts && <span className="text-[13px] text-[color:var(--pulse-sub)]">{`, ${first.pts - second.pts} clear`}</span>}
        </span>
      </Cell>
    )
  }
  const last = done.at(-1)
  if (last) {
    return (
      <Cell key={c.id} to="/sport" label={`${c.name}, latest`} note={note}>
        <MatchLine m={last} />
      </Cell>
    )
  }
  return null
}

function MatchLine({ m, compId }: { m: Match; compId?: string }) {
  const short = (t: string) => t.split(' ').slice(-1)[0]
  return (
    <span className="flex flex-wrap items-center gap-x-2 whitespace-nowrap lg:flex-nowrap">
      <span>{short(m.home)}</span>
      <b className="font-semibold tabular-nums">{m.hs}–{m.as}</b>
      <span>{short(m.away)}</span>
      {compId && <MatchState m={m} />}
    </span>
  )
}

function Cell({ to, label, note, live = false, children }: { to: string; label: string; note?: string; live?: boolean; children: React.ReactNode }) {
  const light = React.useContext(Light)
  if (light) {
    return (
      <li className="border-b border-rule last:border-b-0">
        <Link to={to} className="group block py-3">
          <span className="flex items-center gap-2 text-[12.5px] font-semibold text-muted">
            {live && <LiveDot />}
            <span className="truncate">{label}</span>
          </span>
          <span className="mt-1 block text-[16.5px] text-ink">{children}</span>
          {note && <span className="mt-0.5 block truncate text-[12px] text-muted">{note}</span>}
        </Link>
      </li>
    )
  }
  return (
    // Below 1024px the cells are a grid (two across on phones, three on tablets) with hairlines
    // between them: each cell draws its top and left line and the list clips the outer ones.
    <li className="-ml-px -mt-px min-w-0 border-l border-t border-rule-dark lg:m-0 lg:flex-1 lg:snap-start lg:border-l-0 lg:border-r lg:border-t-0 lg:last:border-r-0 lg:first:[&>a]:pl-0">
      <Link to={to} className="group block h-full px-[18px] py-3 transition-colors duration-150 hover:bg-white/[0.04] sm:px-6 lg:min-w-[200px] lg:px-5 lg:py-3.5 xl:min-w-0">
        <span className="flex items-center gap-2 text-[12px] font-semibold text-mirror">
          {live && <LiveDot />}
          <span className="truncate">{label}</span>
        </span>
        <span className="mt-1 block text-[16px] text-white">{children}</span>
        {note && <span className="mt-0.5 block text-[11.5px] text-mirror/80 lg:truncate">{note}</span>}
      </Link>
    </li>
  )
}
