/**
 * The account page's charts, drawn in SVG and HTML with no chart library, in the same manner as
 * the dashboard's (src/admin/charts.tsx), which is not imported here: the reader's pages do not
 * carry staff code.
 *
 *   - one series, in ink; gridlines and axes quiet; every value written next to its mark;
 *   - a week that is not over is drawn open (dashed, hollow) and says "so far";
 *   - each chart has its numbers as text too: a table under it, or the list it is made of;
 *   - nothing moves.
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import type { Ranked, StreakDay, Week } from '@/components/account/activity'

const INK = '#0e1424'
const MUTED = '#4a5166'
const GRID = 'rgb(14 20 36 / 0.10)'

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** Whole-number axis steps: 0, 2, 4 rather than 0, 1.3, 2.6. */
function steps(max: number): number[] {
  const step = max <= 4 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : Math.ceil(max / 4 / 10) * 10
  const out: number[] = []
  for (let v = 0; v < max + step; v += step) out.push(v)
  return out
}

/** One column per week. `unit` names what is counted, singular and plural: ['headline saved', 'headlines saved']. */
export function WeekColumns({ weeks, unit, height = 196 }: { weeks: Week[]; unit: [string, string]; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const id = useId()
  const M = { l: 30, r: 6, t: 22, b: 24 }
  const w = Math.max(240, width)
  const pw = w - M.l - M.r
  const ph = height - M.t - M.b
  const axis = steps(Math.max(1, ...weeks.map((k) => k.value)))
  const max = axis[axis.length - 1]
  const slot = pw / weeks.length
  const bar = Math.min(46, slot * 0.62)
  const y = (v: number) => M.t + ph - (v / max) * ph
  const total = weeks.reduce((n, k) => n + k.value, 0)
  const best = weeks.reduce((a, b) => (b.value > a.value ? b : a), weeks[0])
  // On a narrow screen every second week is named, so the dates do not run into each other.
  const every = slot < 44 ? 2 : 1
  const say = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`

  return (
    <figure className="m-0">
      <div ref={ref}>
        {width > 0 && (
          <svg width={w} height={height} role="img" aria-labelledby={`${id}-t`} className="block overflow-visible">
            <title id={`${id}-t`}>{`${say(total)} in the last ${weeks.length} weeks. The most in one week: ${best.value}, in the ${best.long.toLowerCase()}.`}</title>
            {axis.map((v) => (
              <g key={v}>
                <line x1={M.l} x2={w - M.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? INK : GRID} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={M.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11.5} fill={MUTED} className="tabular-nums">{v}</text>
              </g>
            ))}
            {weeks.map((k, i) => {
              const cx = M.l + slot * i + slot / 2
              const h = Math.max(0, y(0) - y(k.value))
              return (
                <g key={k.key}>
                  {k.value > 0 &&
                    (k.partial ? (
                      <rect x={cx - bar / 2 + 0.75} y={y(k.value) + 0.75} width={bar - 1.5} height={Math.max(0, h - 0.75)} fill="#fff" stroke={INK} strokeWidth={1.5} strokeDasharray="4 3" />
                    ) : (
                      <rect x={cx - bar / 2} y={y(k.value)} width={bar} height={h} fill={INK} />
                    ))}
                  <text x={cx} y={y(k.value) - 6} textAnchor="middle" fontSize={12} fontWeight={600} fill={k.value ? INK : MUTED} className="tabular-nums">{k.value}</text>
                  {(weeks.length - 1 - i) % every === 0 && (
                    <text x={cx} y={height - M.b + 16} textAnchor="middle" fontSize={11.5} fill={MUTED} className="tabular-nums">{k.label}</text>
                  )}
                </g>
              )
            })}
          </svg>
        )}
      </div>
      <figcaption className="mt-1 text-[12.5px] text-muted">Each column is a week, named by its Monday. The dashed one is this week, so far.</figcaption>
      <details className="mt-2 text-[13px]">
        <summary className="inline-flex min-h-8 cursor-pointer items-center text-muted hover:text-ink">Show as a table</summary>
        <table className="mt-1 w-full max-w-[360px] border-collapse tabular-nums">
          <thead>
            <tr className="border-b border-ink text-left text-[12px] text-muted">
              <th scope="col" className="py-1.5 font-medium">Week</th>
              <th scope="col" className="py-1.5 text-right font-medium capitalize">{unit[1]}</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((k) => (
              <tr key={k.key} className="border-t border-rule">
                <th scope="row" className="py-1 text-left font-normal">{k.long}{k.partial ? ' (so far)' : ''}</th>
                <td className="py-1 text-right">{k.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/**
 * A ranked list with a bar for each row. It is a list first: the name and the number are text, and
 * the bar only repeats the number, so it needs no separate table.
 */
export function RankBars({ rows, max, format = (n) => String(n), label }: { rows: Ranked[]; max?: number; format?: (n: number) => string; label: string }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.score))
  return (
    <ol aria-label={label} className="m-0 list-none p-0">
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[minmax(0,9.5rem)_1fr_3.25rem] items-center gap-x-3 border-t border-rule py-[7px] text-[14.5px] first:border-t-0 sm:grid-cols-[minmax(0,11rem)_1fr_3.25rem]">
          <span className="min-w-0 truncate" translate={r.to ? undefined : 'no'}>
            {r.to ? <Link to={r.to} className="decoration-signal decoration-2 underline-offset-4 hover:underline">{r.name}</Link> : r.name}
          </span>
          <span aria-hidden="true" className="block h-[10px] bg-paper">
            <span className="block h-full bg-ink" style={{ width: `${Math.max(1.5, Math.min(100, (r.score / top) * 100))}%` }} />
          </span>
          <span className="text-right font-semibold tabular-nums">{format(r.score)}</span>
        </li>
      ))}
    </ol>
  )
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Four weeks as a small calendar: the days of the current run are ink, today has a signal ring. */
export function StreakCalendar({ days, summary }: { days: StreakDay[]; summary: string }) {
  return (
    <div>
      <p className="sr-only">{summary}</p>
      <div aria-hidden="true" className="grid max-w-[340px] grid-cols-7 gap-[5px] text-center text-[12.5px] tabular-nums">
        {WEEKDAYS.map((d) => <span key={d} className="pb-0.5 text-[11.5px] text-muted">{d}</span>)}
        {days.map((d) => (
          <span
            key={d.iso}
            className={`flex aspect-square items-center justify-center ${d.inRun ? 'bg-ink font-semibold text-white' : d.future ? 'text-faint' : 'bg-paper text-muted'} ${d.today ? 'outline outline-2 outline-offset-2 outline-signal' : ''}`}
          >
            {d.day}
          </span>
        ))}
      </div>
    </div>
  )
}

export type Part = { name: string; value: number; tone: 'ink' | 'signal' | 'mid' | 'pale' }
const TONE: Record<Part['tone'], string> = { ink: 'bg-ink', signal: 'bg-signal', mid: 'bg-faint', pale: 'bg-paper-2' }

/** Parts of a whole as one bar, with every part named and counted beneath it. */
export function PartsBar({ parts, label }: { parts: Part[]; label: string }) {
  const total = parts.reduce((n, p) => n + p.value, 0)
  const shown = parts.filter((p) => p.value > 0)
  return (
    <div>
      <div aria-hidden="true" className="flex h-[14px] gap-[2px]">
        {shown.map((p) => <span key={p.name} className={`block h-full ${TONE[p.tone]}`} style={{ width: `${(p.value / total) * 100}%`, minWidth: 4 }} />)}
      </div>
      <ul aria-label={label} className="m-0 mt-3 grid list-none grid-cols-2 gap-x-6 gap-y-1.5 p-0 text-[14px]">
        {parts.map((p) => (
          <li key={p.name} className="flex items-baseline gap-2">
            <span aria-hidden="true" className={`inline-block size-[10px] flex-none translate-y-[1px] ${TONE[p.tone]}`} />
            <span className="min-w-0 flex-1 text-muted">{p.name}</span>
            <b className="font-semibold tabular-nums">{p.value}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}
