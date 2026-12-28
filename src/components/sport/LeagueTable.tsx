/**
 * The full league table for the sport desk: sortable columns (the sort is announced), an All / Home
 * / Away switch (from the home and away splits the API works out from stored results), how far each
 * team is behind the leader, the places it moved since the last matchday, a form column, and a live
 * dot beside any team playing now. Each row opens its club's page: the name is the link (for the
 * keyboard and for "open in a new tab"), and a click anywhere on the row follows it.
 *
 * The table never scrolls sideways. Where every column fits (measured, not guessed from the window)
 * they are all shown; where they do not, the reader sees the core figures and form, and a "Columns"
 * menu swaps in the others a set at a time.
 */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { gamesBehind, gbText, movement, ordinalOf, pct3 } from './insights'
import { FormChips, LiveDot } from './live'
import { TeamBadge, crestOf, teamBrief } from './TeamBadge'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { Competition, Standing, byWinRate, inPlay } from '@/live/sport'
import type { Analytics, Outcome, Split, TeamStats } from '@/live/sportStats'

type View = 'all' | 'home' | 'away'
type Key = 'pos' | 'team' | 'p' | 'w' | 'd' | 'l' | 'gf' | 'ga' | 'gd' | 'pts' | 'gap' | 'pct' | 'ppg' | 'home' | 'away' | 'pf' | 'pa' | 'strk'
type Row = {
  pos: number; team: string; p: number; w: number; d: number; l: number; gf: number; ga: number; gd: number; pts: number; pct: number; ppg: number
  /** Points (or games) behind the first team of its table, in this view. */
  gap: number
  form: Outcome[]; group: string
  home: Split | null; away: Split | null; pf: number | null; pa: number | null
  /** The current run: wins as a positive number, defeats as a negative one. */
  strk: number | null
}

const COLS: Record<Key, { label: string; title: string; desc: boolean; w: number }> = {
  pos: { label: '#', title: 'Position', desc: false, w: 40 },
  team: { label: 'Team', title: 'Team', desc: false, w: 0 },
  p: { label: 'P', title: 'Played', desc: true, w: 34 },
  w: { label: 'W', title: 'Won', desc: true, w: 34 },
  d: { label: 'D', title: 'Drawn', desc: true, w: 34 },
  l: { label: 'L', title: 'Lost', desc: false, w: 34 },
  gf: { label: 'GF', title: 'Goals for', desc: true, w: 36 },
  ga: { label: 'GA', title: 'Goals against', desc: false, w: 36 },
  gd: { label: 'GD', title: 'Goal difference', desc: true, w: 40 },
  pts: { label: 'Pts', title: 'Points', desc: true, w: 40 },
  gap: { label: 'Gap', title: 'Points behind the leader', desc: false, w: 42 },
  pct: { label: 'Pct', title: 'Win rate', desc: true, w: 46 },
  ppg: { label: 'PPG', title: 'Points per game', desc: true, w: 46 },
  home: { label: 'Home', title: 'Home record, wins and losses', desc: true, w: 54 },
  away: { label: 'Away', title: 'Away record, wins and losses', desc: true, w: 54 },
  pf: { label: 'PF', title: 'Points scored per game', desc: true, w: 52 },
  pa: { label: 'PA', title: 'Points allowed per game', desc: false, w: 52 },
  strk: { label: 'Strk', title: 'Current streak', desc: true, w: 46 },
}
const TEAM_W = { football: 150, other: 196 }
const FORM_W = 112

const streakOf = (t: TeamStats | undefined) => (t ? (t.runs.wins > 0 ? t.runs.wins : t.runs.losses > 0 ? -t.runs.losses : 0) : null)
const rateOf = (s: Split | null) => (s && s.p ? s.w / s.p : -1)

const fromSplit = (team: string, s: Split, form: Outcome[], group: string): Row => ({
  pos: 0, team, p: s.p, w: s.w, d: s.d, l: s.l, gf: s.gf, ga: s.ga, gd: s.gf - s.ga, pts: s.pts ?? s.w, pct: s.p ? (s.w + s.d / 2) / s.p : 0, ppg: s.p && s.pts !== null ? s.pts / s.p : 0, gap: 0, form, group,
  home: null, away: null, pf: s.p ? s.gf / s.p : null, pa: s.p ? s.ga / s.p : null, strk: null,
})
const fromStanding = (r: Standing, form: Outcome[], t: TeamStats | undefined): Row => ({
  pos: r.pos, team: r.team, p: r.p, w: r.w, d: r.d, l: r.l, gf: r.gf, ga: r.ga, gd: r.gf - r.ga, pts: r.pts, pct: r.pct ?? (r.p ? (r.w + r.d / 2) / r.p : 0), ppg: r.p ? r.pts / r.p : 0, gap: 0, form, group: r.group ?? '',
  home: t?.home ?? null, away: t?.away ?? null, pf: r.p ? r.gf / r.p : null, pa: r.p ? r.ga / r.p : null, strk: streakOf(t),
})

/** The value a column sorts by. */
const sortValue = (r: Row, k: Key): number | string => (k === 'home' || k === 'away' ? rateOf(r[k]) : k === 'pf' || k === 'pa' || k === 'strk' ? r[k] ?? -Infinity : r[k])

export function LeagueTable({ comp, analytics, onTeam, teamHref, limit, all = false, onAll }: { comp: Competition; analytics: Analytics | null; onTeam?: (team: string) => void; /** The club's own page: with it the name is a link and the whole row opens it. */ teamHref?: (team: string) => string; limit?: number; /** The whole table is open. */ all?: boolean; onAll?: () => void }) {
  const rate = byWinRate(comp.sport)
  const football = comp.sport === 'football'
  const [view, setView] = useState<View>('all')
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: 'pos', desc: false })
  const [said, setSaid] = useState('')
  const [set, setSet] = useState('core')
  const stats = useMemo(() => new Map((analytics?.teams ?? []).map((t) => [t.team, t])), [analytics])
  const playing = useMemo(() => new Set(comp.matches.rows.filter(inPlay).flatMap((m) => [m.home, m.away])), [comp.matches.rows])
  const moved = useMemo(() => movement(analytics), [analytics])
  const draws = football || comp.table.rows.some((r) => r.d > 0)
  // Home and away tables need splits for every team in the table.
  const canSplit = !!analytics && comp.table.rows.length > 0 && comp.table.rows.every((r) => stats.has(r.team))
  const formOf = (r: Standing): Outcome[] => stats.get(r.team)?.form ?? ((r.form ?? '').slice(-5).split('').filter((c) => c === 'W' || c === 'D' || c === 'L') as Outcome[])
  const showForm = comp.table.rows.some((r) => formOf(r).length)
  const split = view !== 'all' && canSplit
  // Records, scoring and streaks come from the analytics; without them those columns are left out.
  const extras = canSplit && !split

  const D: Key[] = draws ? ['d'] : []
  const full: Key[] = rate
    ? ['pos', 'team', 'w', ...D, 'l', 'pct', 'gap', ...(extras ? (['home', 'away'] as Key[]) : []), 'pf', 'pa', ...(extras ? (['strk'] as Key[]) : [])]
    : ['pos', 'team', 'p', 'w', ...D, 'l', 'gf', 'ga', 'gd', 'pts', 'gap', ...(football ? (['ppg'] as Key[]) : [])]
  // Whether every column fits is measured on the table's own box.
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 1024 : window.innerWidth >= 1280 ? 720 : window.innerWidth - 80))
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const teamW = football ? TEAM_W.football : TEAM_W.other
  const widthOf = (list: Key[]) => list.reduce((n, k) => n + COLS[k].w, 0) + teamW + (showForm ? FORM_W : 0)
  const need = widthOf(full)
  const wide = width >= need
  // Not quite room for everything: the main figures stay together, and the "Columns" menu holds the rest.
  const main: Key[] = rate ? ['pos', 'team', 'w', ...D, 'l', 'pct', 'gap', ...(extras ? (['home', 'away', 'strk'] as Key[]) : [])] : ['pos', 'team', 'p', 'w', ...D, 'l', 'gd', 'pts']
  const roomy = !wide && width >= widthOf(main)
  // Narrow: the core figures, and the rest a set at a time.
  const sets: { value: string; label: string; cols: Key[]; form: boolean }[] = rate
    ? [
        roomy ? { value: 'core', label: 'Record, streak and form', cols: main.slice(2), form: true } : { value: 'core', label: 'Record and form', cols: ['w', ...D, 'l', 'pct'], form: true },
        ...(roomy ? [] : [{ value: 'race', label: 'Games behind and streak', cols: ['pct', 'gap', ...(extras ? (['strk'] as Key[]) : [])] as Key[], form: false }]),
        ...(extras && !roomy ? [{ value: 'venue', label: 'Home and away', cols: ['home', 'away'] as Key[], form: false }] : []),
        { value: 'scoring', label: 'Points for and against', cols: ['w', ...D, 'l', 'pf', 'pa'].slice(roomy ? 0 : D.length + 2) as Key[], form: roomy },
      ]
    : [
        roomy ? { value: 'core', label: 'Results, points and form', cols: main.slice(2), form: true } : { value: 'core', label: 'Points and form', cols: ['p', 'gd', 'pts'], form: true },
        ...(roomy ? [] : [{ value: 'results', label: 'Won, drawn, lost', cols: ['p', 'w', ...D, 'l', 'pts'] as Key[], form: false }]),
        { value: 'goals', label: 'Goals', cols: ['gf', 'ga', 'gd', 'pts'], form: roomy },
        { value: 'pace', label: football ? 'Gap and points per game' : 'Gap to the leader', cols: ['pts', 'gap', ...(football ? (['ppg'] as Key[]) : [])], form: roomy },
      ]
  const chosen = sets.find((s) => s.value === set) ?? sets[0]
  const cols: Key[] = wide ? full : ['pos', 'team', ...chosen.cols]
  const formCol = showForm && (wide || chosen.form)
  // Phones: smaller form chips and no movement arrows; the narrowest also drop the crest.
  const snug = !wide && width < 380
  const tiny = !wide && width < 300
  // Spare room goes mostly to the figures, so the team name is never an island at the far left.
  const slack = Math.max(0, width - need)
  const each = wide ? Math.floor((slack - Math.min(slack * 0.15, 40)) / (full.length - 1 + (showForm ? 1 : 0))) : 0

  const groups = useMemo(() => {
    const base = comp.table.rows.map((r) => (split ? fromSplit(r.team, stats.get(r.team)![view as 'home' | 'away'], formOf(r), r.group ?? '') : fromStanding(r, formOf(r), stats.get(r.team))))
    const names = [...new Set(base.map((r) => r.group))]
    return names.map((g) => {
      let rows = base.filter((r) => r.group === g)
      // Home and away tables are ranked like the real one: points (or win rate), goal difference, goals.
      if (split) rows = [...rows].sort((a, b) => (rate ? b.pct - a.pct || b.w - a.w : b.pts - a.pts || b.gd - a.gd || b.gf - a.gf) || a.team.localeCompare(b.team)).map((r, i) => ({ ...r, pos: i + 1 }))
      const leader = rows[0]
      rows = rows.map((r) => ({ ...r, gap: rate ? gamesBehind(leader, r) : leader.pts - r.pts }))
      if (sort.key !== 'pos') {
        const k = sort.key
        rows = [...rows].sort((a, b) => {
          const av = sortValue(a, k)
          const bv = sortValue(b, k)
          const c = typeof av === 'string' ? av.localeCompare(bv as string) : (av as number) - (bv as number)
          return (sort.desc ? -c : c) || a.pos - b.pos
        })
      } else if (sort.desc) rows = [...rows].reverse()
      return { name: g, rows }
    })
  }, [comp.table.rows, view, split, stats, sort, rate])

  const cap = all ? undefined : limit
  const more = !!cap && groups.some((g) => g.rows.length > cap)
  const title = (k: Key) => (k === 'gap' && rate ? 'Games behind the leader' : COLS[k].title)
  const label = (k: Key) => (k === 'gap' && rate ? 'GB' : COLS[k].label)
  const clickSort = (key: Key) => {
    const next = sort.key === key ? { key, desc: !sort.desc } : { key, desc: COLS[key].desc }
    setSort(next)
    setSaid(`Table sorted by ${title(key).toLowerCase()}, ${key === 'team' ? (next.desc ? 'Z to A' : 'A to Z') : next.desc ? 'highest first' : 'lowest first'}.`)
  }
  // A sort on a column that is no longer shown goes back to the table's own order.
  const sorted = cols.includes(sort.key) ? sort.key : 'pos'
  if (sorted !== sort.key) setSort({ key: 'pos', desc: false })
  const byPos = sort.key === 'pos' && !sort.desc

  const cell = (r: Row, k: Key) => {
    switch (k) {
      case 'pct': return pct3(r.pct)
      case 'ppg': return r.ppg.toFixed(2)
      case 'gd': return r.gd > 0 ? `+${r.gd}` : r.gd
      case 'gap': return r.pos === 1 ? '–' : rate ? gbText(r.gap) : r.gap === 0 ? '0' : `−${r.gap}`
      case 'home': case 'away': return r[k] ? `${r[k]!.w}–${r[k]!.l}` : '–'
      case 'pf': case 'pa': return r[k] === null ? '–' : (Math.round(r[k]! * 10) / 10).toFixed(1)
      case 'strk': return r.strk === null || r.strk === 0 ? '–' : r.strk > 0 ? `W${r.strk}` : `L${-r.strk}`
      default: return r[k as 'p']
    }
  }
  const strong = (k: Key) => k === 'pts' || k === 'pct'
  // A click anywhere on a row opens the club, unless it was on the link itself (which does it) or a selection is being made.
  const rowClick = (e: React.MouseEvent, team: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return
    onTeam?.(team)
  }
  // A plain click on the name goes through onTeam too, so the desk can note the reader's place first; a new-tab click is the browser's.
  const linkClick = (e: React.MouseEvent, team: string) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    onTeam?.(team)
  }
  const quiet = (k: Key) => k === 'p' || k === 'gf' || k === 'ga' || k === 'ppg' || k === 'pf' || k === 'pa' || k === 'home' || k === 'away' || k === 'gap'

  return (
    <div ref={box}>
      {(canSplit || !wide) && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {canSplit && (
            <div role="radiogroup" aria-label="Table" className="inline-flex flex-none rounded-full border border-rule p-[3px] text-[13px]">
              {(['all', 'home', 'away'] as View[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={view === v}
                  onClick={() => setView(v)}
                  className={twMerge('rounded-full px-3 py-1 font-semibold text-muted transition-colors duration-150 hover:text-ink', view === v && 'bg-ink text-white hover:text-white')}
                >
                  {v === 'all' ? 'All games' : v === 'home' ? 'Home' : 'Away'}
                </button>
              ))}
            </div>
          )}
          {!wide && <ChoiceMenu className="h-9 min-w-[190px] flex-1 text-[14px] sm:max-w-[320px]" label="Columns" value={chosen.value} options={sets.map((s) => ({ value: s.value, label: s.label }))} onChange={setSet} />}
        </div>
      )}
      {groups.map((g) => (
        <table key={g.name || 'all'} className={twMerge('mb-3 w-full table-fixed border-collapse tabular-nums last:mb-0', tiny ? 'text-[12px]' : snug ? 'text-[13.5px]' : 'text-[14px]')}>
          <caption className={twMerge('pb-1 text-left text-[12.5px] font-semibold text-muted', !g.name && 'sr-only')}>
            {g.name || `${comp.name} table`}{view !== 'all' ? `, ${view} games only` : ''}
          </caption>
          <colgroup>
            {cols.map((k) => <col key={k} style={k === 'team' ? undefined : { width: wide ? COLS[k].w + (k === 'pos' ? 0 : each) : k === 'pos' ? (moved.since !== null && !snug ? 34 : tiny ? 16 : snug ? 20 : 22) : Math.min(COLS[k].w, tiny ? (k === 'gd' || k === 'pct' ? 32 : 22) : snug ? (k === 'gd' || k === 'pct' ? 34 : 27) : roomy ? COLS[k].w : 44) }} />)}
            {formCol && <col style={{ width: wide ? FORM_W + each : snug ? (tiny ? 74 : 88) : 108 }} />}
          </colgroup>
          <thead>
            <tr className="text-[12px] text-muted">
              {cols.map((k) => (
                <th key={k} scope="col" aria-sort={sort.key === k ? (sort.desc ? 'descending' : 'ascending') : undefined} className={twMerge('pb-1.5 font-medium', k === 'team' ? (tiny ? 'px-1 text-left' : 'px-1.5 text-left') : k === 'pos' ? 'text-left' : tiny ? 'px-0.5 text-right' : 'px-1 text-right')}>
                  <button type="button" onClick={() => clickSort(k)} title={`Sort by ${title(k).toLowerCase()}`} className={twMerge('relative inline-flex items-center gap-0.5 whitespace-nowrap hover:text-ink after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[""]', sort.key === k && 'font-semibold text-ink')}>
                    {k === 'pos' ? <span aria-label="Position">#</span> : <abbr title={title(k)} className="no-underline">{label(k)}</abbr>}
                    {sort.key === k && <span aria-hidden="true">{sort.desc ? '↓' : '↑'}</span>}
                  </button>
                </th>
              ))}
              {formCol && <th scope="col" className={twMerge('pb-1.5 text-left font-medium', snug ? 'pl-1.5' : 'pl-2.5')}>Form <span className="sr-only">(last five, oldest first)</span></th>}
            </tr>
          </thead>
          <tbody>
            {(cap ? g.rows.slice(0, cap) : g.rows).map((r) => {
              const first = r.pos === 1 && byPos
              const mv = !split && !snug ? moved.moves.get(r.team) : undefined
              const by = mv ? mv.from - mv.to : 0
              return (
                <tr key={r.team} onClick={onTeam ? (e) => rowClick(e, r.team) : undefined} className={twMerge('group/row border-t border-rule', first && 'font-semibold', onTeam && 'cursor-pointer transition-colors duration-150 hover:bg-paper/70 has-[a:focus-visible]:bg-paper/70')}>
                  {cols.map((k) =>
                    k === 'team' ? (
                      <th key={k} scope="row" className={twMerge('py-[6px] text-left leading-tight', tiny ? 'px-1' : 'px-1.5', first ? 'font-semibold' : 'font-normal')}>
                        <span className={twMerge('flex items-center', snug ? 'gap-1.5' : 'gap-2')}>
                          {!tiny && <TeamBadge team={r.team} logo={crestOf(comp, r.team)} size={snug ? 18 : 20} />}
                          {onTeam && teamHref ? (
                            <Link to={teamHref(r.team)} state={{ fromSport: true }} onClick={(e) => linkClick(e, r.team)} title={`${r.team}: results, squad and season statistics`} className="min-w-0 text-left decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere] hover:underline group-hover/row:underline">{snug ? teamBrief(r.team) : r.team}</Link>
                          ) : onTeam ? (
                            <button type="button" onClick={() => onTeam(r.team)} className="min-w-0 text-left decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere] hover:underline group-hover/row:underline">{snug ? teamBrief(r.team) : r.team}</button>
                          ) : (
                            <span className="min-w-0 [overflow-wrap:anywhere]">{snug ? teamBrief(r.team) : r.team}</span>
                          )}
                          {playing.has(r.team) && (
                            <>
                              <LiveDot />
                              <span className="sr-only">(playing now)</span>
                            </>
                          )}
                        </span>
                      </th>
                    ) : k === 'pos' ? (
                      <td key={k} className="whitespace-nowrap py-[7px] text-muted">
                        {r.pos}
                        {by !== 0 && (
                          <span className={twMerge('ml-[3px] text-[10.5px] font-semibold', by > 0 ? 'text-ink' : 'text-signal-deep')}>
                            <span aria-hidden="true">{by > 0 ? `▲${by}` : `▼${-by}`}</span>
                            <span className="sr-only">{`${by > 0 ? 'up' : 'down'} from ${ordinalOf(mv!.from)} since matchday ${moved.since}`}</span>
                          </span>
                        )}
                      </td>
                    ) : (
                      <td key={k} className={twMerge('whitespace-nowrap py-[7px] text-right', tiny ? 'px-0.5' : 'px-1', strong(k) && 'font-semibold', quiet(k) && 'text-muted')}>{cell(r, k)}</td>
                    )
                  )}
                  {formCol && <td className={twMerge('py-[5px]', snug ? 'pl-1.5' : 'pl-2.5')}><FormChips form={r.form} small={!snug} tiny={tiny ? 'xs' : snug} /></td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      ))}
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
      {(more || moved.since !== null || full.includes('gap') || (onTeam && teamHref)) && (
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
          {more && (
            <button type="button" onClick={onAll} className="text-[13px] font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">
              Show the full table
            </button>
          )}
          <span>
            {[
              onTeam && teamHref ? `Select a ${football ? 'club' : 'team'} for its results, fixtures and season statistics.` : '',
              cols.includes('gap') ? (rate ? 'GB: games behind the leader.' : 'Gap: points behind the leader.') : '',
              moved.since !== null && !split && !snug ? `▲ ▼: places moved since matchday ${moved.since}.` : '',
            ].filter(Boolean).join(' ')}
          </span>
        </p>
      )}
    </div>
  )
}
