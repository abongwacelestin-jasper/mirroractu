/**
 * The full league table for the sport desk: sortable columns, an All / Home / Away switch (from the
 * home and away splits the API works out from stored results), a form column, and a live dot beside
 * any team playing now. Each team opens its team view. Phones scroll the figures sideways with the
 * team name held in place.
 */
import { useMemo, useState } from 'react'
import { twMerge } from 'tailwind-merge'

import { FormChips, LiveDot } from './live'
import { TeamBadge, crestOf } from './TeamBadge'
import { Competition, Standing, byWinRate, inPlay } from '@/live/sport'
import type { Analytics, Outcome, Split } from '@/live/sportStats'

type View = 'all' | 'home' | 'away'
type Key = 'pos' | 'team' | 'p' | 'w' | 'd' | 'l' | 'gf' | 'ga' | 'gd' | 'pts' | 'pct' | 'ppg'
type Row = { pos: number; team: string; p: number; w: number; d: number; l: number; gf: number; ga: number; gd: number; pts: number; pct: number; ppg: number; form: Outcome[]; group: string }

const COLS: Record<Key, { label: string; title: string; numeric: boolean; desc: boolean }> = {
  pos: { label: '#', title: 'Position', numeric: true, desc: false },
  team: { label: 'Team', title: 'Team', numeric: false, desc: false },
  p: { label: 'P', title: 'Played', numeric: true, desc: true },
  w: { label: 'W', title: 'Won', numeric: true, desc: true },
  d: { label: 'D', title: 'Drawn', numeric: true, desc: true },
  l: { label: 'L', title: 'Lost', numeric: true, desc: false },
  gf: { label: 'GF', title: 'Goals for', numeric: true, desc: true },
  ga: { label: 'GA', title: 'Goals against', numeric: true, desc: false },
  gd: { label: 'GD', title: 'Goal difference', numeric: true, desc: true },
  pts: { label: 'Pts', title: 'Points', numeric: true, desc: true },
  pct: { label: 'Pct', title: 'Win rate', numeric: true, desc: true },
  ppg: { label: 'PPG', title: 'Points per game', numeric: true, desc: true },
}

const fromSplit = (team: string, s: Split, form: Outcome[], group: string): Row => ({
  pos: 0, team, p: s.p, w: s.w, d: s.d, l: s.l, gf: s.gf, ga: s.ga, gd: s.gf - s.ga, pts: s.pts ?? s.w, pct: s.p ? (s.w + s.d / 2) / s.p : 0, ppg: s.p && s.pts !== null ? s.pts / s.p : 0, form, group,
})
const fromStanding = (r: Standing, form: Outcome[]): Row => ({
  pos: r.pos, team: r.team, p: r.p, w: r.w, d: r.d, l: r.l, gf: r.gf, ga: r.ga, gd: r.gf - r.ga, pts: r.pts, pct: r.pct ?? (r.p ? (r.w + r.d / 2) / r.p : 0), ppg: r.p ? r.pts / r.p : 0, form, group: r.group ?? '',
})
const pct3 = (v: number) => v.toFixed(3).replace(/^0/, '')

export function LeagueTable({ comp, analytics, onTeam, limit }: { comp: Competition; analytics: Analytics | null; onTeam?: (team: string) => void; limit?: number }) {
  const rate = byWinRate(comp.sport)
  const football = comp.sport === 'football'
  const [view, setView] = useState<View>('all')
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: 'pos', desc: false })
  const [all, setAll] = useState(false)
  const stats = useMemo(() => new Map((analytics?.teams ?? []).map((t) => [t.team, t])), [analytics])
  const playing = useMemo(() => new Set(comp.matches.rows.filter(inPlay).flatMap((m) => [m.home, m.away])), [comp.matches.rows])
  const draws = football || comp.table.rows.some((r) => r.d > 0)
  // Home and away tables need splits for every team in the table.
  const canSplit = !!analytics && comp.table.rows.length > 0 && comp.table.rows.every((r) => stats.has(r.team))
  const formOf = (r: Standing): Outcome[] => stats.get(r.team)?.form ?? ((r.form ?? '').slice(-5).split('').filter((c) => c === 'W' || c === 'D' || c === 'L') as Outcome[])
  const showForm = comp.table.rows.some((r) => formOf(r).length)

  const cols: Key[] = rate
    ? ['pos', 'team', 'p', 'w', ...(draws ? (['d'] as Key[]) : []), 'l', 'pct']
    : ['pos', 'team', 'p', 'w', ...(draws ? (['d'] as Key[]) : []), 'l', 'gf', 'ga', 'gd', 'pts', ...(football ? (['ppg'] as Key[]) : [])]

  // Phones show the columns that fit (the rest return from 640px), so the table never scrolls sideways.
  const narrow = (k: Key) =>
    rate ? (k === 'p' ? 'max-[359px]:hidden' : '') : k === 'p' || k === 'gf' || k === 'ga' ? 'max-sm:hidden' : k === 'w' || k === 'd' || k === 'l' ? 'max-[359px]:hidden' : ''

  const groups = useMemo(() => {
    const base = comp.table.rows.map((r) => (view === 'all' || !canSplit ? fromStanding(r, formOf(r)) : fromSplit(r.team, stats.get(r.team)![view], formOf(r), r.group ?? '')))
    const names = [...new Set(base.map((r) => r.group))]
    return names.map((g) => {
      let rows = base.filter((r) => r.group === g)
      // Home and away tables are ranked like the real one: points (or win rate), goal difference, goals.
      if (view !== 'all' && canSplit) {
        rows = [...rows].sort((a, b) => (rate ? b.pct - a.pct || b.w - a.w : b.pts - a.pts || b.gd - a.gd || b.gf - a.gf) || a.team.localeCompare(b.team)).map((r, i) => ({ ...r, pos: i + 1 }))
      }
      if (sort.key !== 'pos') {
        const k = sort.key
        rows = [...rows].sort((a, b) => {
          const av = a[k] as number | string
          const bv = b[k] as number | string
          const c = typeof av === 'string' ? av.localeCompare(bv as string) : (av as number) - (bv as number)
          return (sort.desc ? -c : c) || a.pos - b.pos
        })
      } else if (sort.desc) rows = [...rows].reverse()
      return { name: g, rows }
    })
  }, [comp.table.rows, view, canSplit, stats, sort, rate])

  const cap = all ? undefined : limit
  const more = !!cap && groups.some((g) => g.rows.length > cap)
  const clickSort = (key: Key) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: COLS[key].desc }))

  return (
    <div>
      {canSplit && (
        <div role="radiogroup" aria-label="Table" className="mb-3 inline-flex rounded-full border border-rule p-[3px] text-[13px]">
          {(['all', 'home', 'away'] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={twMerge('rounded-full px-3.5 py-1 font-semibold text-muted transition-colors duration-150 hover:text-ink', view === v && 'bg-ink text-white hover:text-white')}
            >
              {v === 'all' ? 'All games' : v === 'home' ? 'Home' : 'Away'}
            </button>
          ))}
        </div>
      )}
      <div className="-mx-1 px-1 sm:overflow-x-auto">
        {groups.map((g) => (
          <table key={g.name || 'all'} className="mb-3 w-full border-collapse sm:min-w-[520px] text-[14px] tabular-nums last:mb-0">
            <caption className={twMerge('pb-1.5 text-left text-[12.5px] font-semibold text-muted', !g.name && 'sr-only')}>
              {g.name || `${comp.name} table`}{view !== 'all' ? `, ${view} games only` : ''}
            </caption>
            <thead>
              <tr className="text-[12px] text-muted">
                {cols.map((k) => (
                  <th
                    key={k}
                    scope="col"
                    aria-sort={sort.key === k ? (sort.desc ? 'descending' : 'ascending') : undefined}
                    className={twMerge('pb-2 font-medium', k === 'team' ? 'sticky left-0 z-[1] bg-white px-1.5 text-left' : k === 'pos' ? 'w-[28px] text-left' : 'px-1.5 text-right', k === 'ppg' && 'hidden sm:table-cell', narrow(k))}
                  >
                    <button type="button" onClick={() => clickSort(k)} title={`Sort by ${COLS[k].title.toLowerCase()}`} className={twMerge('relative inline-flex items-center gap-0.5 hover:text-ink after:absolute after:-inset-x-1.5 after:-inset-y-3 after:content-[""]', sort.key === k && 'font-semibold text-ink')}>
                      {k === 'pos' ? <span aria-label="Position">#</span> : <abbr title={COLS[k].title} className="no-underline">{k === 'pts' && rate ? 'W' : COLS[k].label}</abbr>}
                      {sort.key === k && <span aria-hidden="true">{sort.desc ? '↓' : '↑'}</span>}
                    </button>
                  </th>
                ))}
                {showForm && <th scope="col" className="hidden px-1.5 pb-2 text-left font-medium md:table-cell">Form <span className="sr-only">(last five, oldest first)</span></th>}
              </tr>
            </thead>
            <tbody>
              {(cap ? g.rows.slice(0, cap) : g.rows).map((r) => (
                <tr key={r.team} className={twMerge('border-t border-rule', r.pos === 1 && sort.key === 'pos' && !sort.desc && 'font-semibold')}>
                  {cols.map((k) =>
                    k === 'team' ? (
                      <th key={k} scope="row" className={twMerge('sticky left-0 z-[1] max-w-[130px] bg-white px-1.5 py-[7px] text-left min-[400px]:max-w-[200px]', r.pos === 1 && sort.key === 'pos' && !sort.desc ? 'font-semibold' : 'font-normal')}>
                        <span className="flex items-center gap-2">
                          <TeamBadge team={r.team} logo={crestOf(comp, r.team)} size={20} />
                          {onTeam ? (
                            <button type="button" onClick={() => onTeam(r.team)} className="truncate text-left decoration-signal decoration-2 underline-offset-4 hover:underline">{r.team}</button>
                          ) : (
                            <span className="truncate">{r.team}</span>
                          )}
                          {playing.has(r.team) && (
                            <>
                              <LiveDot />
                              <span className="sr-only">(playing now)</span>
                            </>
                          )}
                        </span>
                      </th>
                    ) : (
                      <td key={k} className={twMerge('py-[8px]', k === 'pos' ? 'w-[28px] text-muted' : 'px-1.5 text-right', (k === 'pts' || k === 'pct') && 'font-semibold', (k === 'p' || k === 'gf' || k === 'ga') && 'text-muted', k === 'ppg' && 'hidden text-muted sm:table-cell', narrow(k))}>
                        {k === 'pct' ? pct3(r.pct) : k === 'ppg' ? r.ppg.toFixed(2) : k === 'gd' ? (r.gd > 0 ? `+${r.gd}` : r.gd) : r[k]}
                      </td>
                    )
                  )}
                  {showForm && <td className="hidden px-1.5 py-[6px] md:table-cell"><FormChips form={r.form} small /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      {more && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
          Show the full table
        </button>
      )}
    </div>
  )
}
