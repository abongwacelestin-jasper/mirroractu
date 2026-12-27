/**
 * The dashboard's analytical charts, drawn in SVG and HTML with no chart library.
 *
 * One way of doing things throughout:
 *   - one series is ink; the period before is a thinner grey line behind it; several kinds side
 *     by side (sources, devices) take the fixed colours in SERIES, always in the same order, so
 *     a kind keeps its colour whatever the filters;
 *   - axes and gridlines are quiet, numbers are in the text colour, never the series colour;
 *   - every value can be read without a pointer: the plot takes the keyboard (arrow keys move
 *     along it, the reading is announced), and "Show as a table" has the same numbers;
 *   - a day that is not over is drawn open (dashed, hollow) and says "so far";
 *   - days before a measurement existed are a gap in the line, not a zero;
 *   - motion is short, uses transform and opacity only, and is off when the reader asks for less.
 */
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { m, useReducedMotion } from 'framer-motion'
import { twMerge } from 'tailwind-merge'

export const EASE = [0.23, 1, 0.32, 1] as const
/** Categorical colours, in fixed order. Checked for colour-blind separation on white (dataviz validator). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2'] as const
const INK = '#0e1424'
const GHOST = '#8a93a6'
const GRID = 'rgb(14 20 36 / 0.10)'

export const num = (n: number) => n.toLocaleString('en-GB')
/** 1,284 stays whole; 12,900 becomes 12.9K: for axes and tiles, where room is short. */
export const compact = (n: number) => (Math.abs(n) < 10000 ? num(Math.round(n)) : new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(n))
/** 75 → "1m 15s" */
export const duration = (s: number) => (s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}m`)
export const percent = (share: number) => `${(share * 100).toFixed(share > 0 && share < 0.1 ? 1 : 0)}%`

/** Round axis steps: 0, 50, 100, 150 rather than 0, 47, 94. */
export function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1]
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? 10 * pow)
  const whole = Number.isInteger(step) ? step : Math.ceil(step)
  const out: number[] = []
  for (let v = 0; v < max + whole; v += whole) out.push(v)
  return out
}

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

/** The point under the pointer or chosen with the arrow keys. */
function useCursor(count: number) {
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => setAt(null), [count])
  const onKeyDown = (e: React.KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (move) setAt((i) => Math.min(count - 1, Math.max(0, (i ?? (move > 0 ? -1 : count)) + move)))
    else if (e.key === 'Home') setAt(0)
    else if (e.key === 'End') setAt(count - 1)
    else if (e.key === 'Escape') setAt(null)
    else return
    e.preventDefault()
  }
  return { at, setAt, onKeyDown }
}

function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-[13px]">
      <summary className="cursor-pointer text-muted hover:text-ink">Show as a table</summary>
      <div className="mt-2 max-h-[280px] overflow-auto">
        <table className="w-full max-w-[520px] border-collapse tabular-nums">
          <thead><tr className="border-b border-ink text-left text-[11.5px] uppercase tracking-[0.08em] text-muted">{head.map((h, i) => <th key={h} className={twMerge('py-1.5 font-medium', i > 0 && 'text-right')}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-rule">{r.map((c, j) => <td key={j} className={twMerge('py-1', j > 0 && 'text-right')}>{typeof c === 'number' ? num(c) : c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  )
}

function Tip({ x, width, children }: { x: number; width: number; children: React.ReactNode }) {
  // Kept inside the plot: it flips to the other side of the cursor near the right edge.
  const right = x > width - 190
  return (
    <div className="pointer-events-none absolute top-0 z-10 min-w-[150px] bg-ink px-2.5 py-2 text-[12.5px] leading-snug text-white shadow-[0_12px_28px_-14px_rgba(14,20,36,.7)]" style={right ? { right: Math.max(0, width - x + 10) } : { left: x + 10 }}>
      {children}
    </div>
  )
}

/* ---------- Over time: a line, with the period before behind it ---------- */

export type TimePoint = { key: string; label: string; value: number | null; /** The day or hour is not over */ partial?: boolean }

export function TimeChart({ points, previous, name, previousName = 'Period before', format = num, height = 250 }: { points: TimePoint[]; previous?: { label: string; value: number | null }[] | null; name: string; previousName?: string; format?: (n: number) => string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const reduce = useReducedMotion()
  const id = useId()
  const n = points.length
  const cursor = useCursor(n)
  const M = { l: 46, r: 14, t: 14, b: 26 }
  const w = Math.max(120, width)
  const pw = w - M.l - M.r
  const ph = height - M.t - M.b
  const top = Math.max(1, ...points.map((p) => p.value ?? 0), ...(previous ?? []).map((p) => p.value ?? 0))
  const axis = ticks(top)
  const max = axis[axis.length - 1]
  const x = (i: number) => M.l + (n > 1 ? (i / (n - 1)) * pw : pw / 2)
  const y = (v: number) => M.t + ph - (v / max) * ph

  /** A line through the values, lifting the pen over gaps. */
  const path = (values: (number | null)[], upTo = values.length) => {
    let d = ''
    let pen = false
    values.slice(0, upTo).forEach((v, i) => {
      if (v == null) return void (pen = false)
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }
  const values = points.map((p) => p.value)
  // The point that is not over yet (today, or the current hour): the line reaches it dashed.
  const pi = points.findIndex((p) => p.partial)
  const open = pi > 0 && values[pi] != null && values[pi - 1] != null
  const solid = open ? pi : n
  const line = path(values, solid)
  const firstAt = values.findIndex((v) => v != null)
  let lastSolid = solid - 1
  while (lastSolid > 0 && values[lastSolid] == null) lastSolid--
  const area = firstAt >= 0 && firstAt < lastSolid && !values.slice(firstAt, lastSolid + 1).includes(null) ? `${line}L${x(lastSolid).toFixed(1)},${y(0)}L${x(firstAt).toFixed(1)},${y(0)}Z` : ''
  const ghost = previous?.length ? path(previous.map((p) => p.value)) : ''
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 76))))
  const peakAt = values.reduce<number>((best, v, i) => ((v ?? -1) > (values[best] ?? -1) ? i : best), 0)
  const at = cursor.at
  const here = at != null ? points[at] : null
  const before = at != null ? previous?.[at] : null

  const onMove = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    const share = n > 1 ? (e.clientX - box.left - M.l) / pw : 0
    cursor.setAt(Math.min(n - 1, Math.max(0, Math.round(share * (n - 1)))))
  }
  const draw = reduce ? {} : { initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 }, transition: { duration: 0.45, ease: EASE } }

  return (
    <figure>
      {ghost && (
        <figcaption className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-muted">
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-5 bg-ink" />{name}</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-5" style={{ background: GHOST }} />{previousName}</span>
        </figcaption>
      )}
      <div ref={ref} className="relative touch-pan-y outline-none focus-visible:shadow-[0_0_0_3px_rgba(255,90,54,.35)]" tabIndex={0} role="group" aria-label={`${name}, ${n} points${values[peakAt] != null ? `, highest ${format(values[peakAt]!)} at ${points[peakAt].label}` : ''}. Use the left and right arrow keys to read each one.`} onKeyDown={cursor.onKeyDown} onBlur={() => cursor.setAt(null)} onPointerMove={onMove} onPointerLeave={() => cursor.setAt(null)}>
        {width > 0 && (
          <svg width={w} height={height} role="presentation" className="block overflow-visible">
            {axis.map((t) => (
              <g key={t}>
                <line x1={M.l} x2={w - M.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'rgb(14 20 36 / 0.35)' : GRID} strokeWidth="1" />
                <text x={M.l - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">{compact(t)}</text>
              </g>
            ))}
            {points.map((p, i) => (i % every === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= every * 0.6) && <text key={p.key} x={x(i)} y={height - 7} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="fill-muted text-[11px]">{p.label}</text>)}
            {ghost && <path d={ghost} fill="none" stroke={GHOST} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />}
            {area && <m.path key={`a${id}${n}`} d={area} fill={INK} {...(reduce ? { opacity: 0.07 } : { initial: { opacity: 0 }, animate: { opacity: 0.07 }, transition: { duration: 0.45, delay: 0.15 } })} />}
            {/* Keyed on the shape of the data, so a new range draws in; the same range with new figures moves. */}
            <m.path key={`l${id}${n}`} d={line} fill="none" stroke={INK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" {...draw} />
            {open && <line x1={x(pi - 1)} y1={y(values[pi - 1]!)} x2={x(pi)} y2={y(values[pi]!)} stroke={INK} strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round" />}
            {/* A point with nothing measured on either side has no line to sit on: it is drawn as a dot. */}
            {values.map((v, i) => v != null && values[i - 1] == null && values[i + 1] == null && <circle key={i} cx={x(i)} cy={y(v)} r="4.5" fill={points[i].partial ? '#fff' : INK} stroke={points[i].partial ? INK : '#fff'} strokeWidth="2" />)}
            {open && <circle cx={x(pi)} cy={y(values[pi]!)} r="4" fill="#fff" stroke={INK} strokeWidth="2" />}
            {at != null && (
              <g>
                <line x1={x(at)} x2={x(at)} y1={M.t} y2={M.t + ph} stroke="rgb(14 20 36 / 0.45)" strokeWidth="1" />
                {before?.value != null && <circle cx={x(at)} cy={y(before.value)} r="4" fill={GHOST} stroke="#fff" strokeWidth="2" />}
                {here?.value != null && <circle cx={x(at)} cy={y(here.value)} r="4.5" fill={here.partial ? '#fff' : INK} stroke={here.partial ? INK : '#fff'} strokeWidth="2" />}
              </g>
            )}
          </svg>
        )}
        {width === 0 && <div style={{ height }} />}
        {at != null && here && (
          <Tip x={x(at)} width={w}>
            <span className="block text-mirror-light">{here.label}{here.partial ? ', so far' : ''}</span>
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-3 bg-white" /><b className="tabular-nums">{here.value == null ? 'Not measured' : format(here.value)}</b><span className="text-mirror-light">{name.toLowerCase()}</span></span>
            {before && <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-3" style={{ background: GHOST }} /><b className="tabular-nums">{before.value == null ? 'Not measured' : format(before.value)}</b><span className="text-mirror-light">{before.label}</span></span>}
          </Tip>
        )}
        <span className="sr-only" aria-live="polite">{here ? `${here.label}${here.partial ? ', so far' : ''}: ${here.value == null ? 'not measured' : format(here.value)}${before ? `. ${previousName}, ${before.label}: ${before.value == null ? 'not measured' : format(before.value)}` : ''}` : ''}</span>
      </div>
      <TableView head={['When', name, ...(previous?.length ? [previousName] : [])]} rows={points.map((p, i) => [`${p.label}${p.partial ? ' (so far)' : ''}`, p.value == null ? 'not measured' : format(p.value), ...(previous?.length ? [previous[i]?.value == null ? '' : format(previous[i].value!)] : [])])} />
    </figure>
  )
}

/* ---------- Over time, by kind: stacked columns ---------- */

export type Stack = { id: string; name: string; values: number[] }

export function StackedColumns({ labels, stacks, unit, partialLast = false, height = 230 }: { labels: string[]; stacks: Stack[]; unit: string; partialLast?: boolean; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const reduce = useReducedMotion()
  const n = labels.length
  const cursor = useCursor(n)
  const M = { l: 46, r: 8, t: 12, b: 26 }
  const w = Math.max(120, width)
  const pw = w - M.l - M.r
  const ph = height - M.t - M.b
  const sums = labels.map((_, i) => stacks.reduce((t, s) => t + (s.values[i] ?? 0), 0))
  const axis = ticks(Math.max(1, ...sums))
  const max = axis[axis.length - 1]
  const slot = pw / Math.max(1, n)
  const bar = Math.max(2, Math.min(24, slot - 2))
  const cx = (i: number) => M.l + slot * (i + 0.5)
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 76))))
  const at = cursor.at
  const onMove = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    cursor.setAt(Math.min(n - 1, Math.max(0, Math.floor((e.clientX - box.left - M.l) / slot))))
  }
  return (
    <figure>
      <figcaption className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
        {stacks.map((s, k) => <span key={s.id} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-[2px]" style={{ background: SERIES[k % SERIES.length] }} />{s.name}</span>)}
      </figcaption>
      <div ref={ref} className="relative touch-pan-y outline-none focus-visible:shadow-[0_0_0_3px_rgba(255,90,54,.35)]" tabIndex={0} role="group" aria-label={`${unit} by day, split by kind: ${stacks.map((s) => s.name).join(', ')}. Use the left and right arrow keys to read each day.`} onKeyDown={cursor.onKeyDown} onBlur={() => cursor.setAt(null)} onPointerMove={onMove} onPointerLeave={() => cursor.setAt(null)}>
        {width > 0 && (
          <svg width={w} height={height} role="presentation" className="block overflow-visible">
            {axis.map((t) => (
              <g key={t}>
                <line x1={M.l} x2={w - M.r} y1={M.t + ph - (t / max) * ph} y2={M.t + ph - (t / max) * ph} stroke={t === 0 ? 'rgb(14 20 36 / 0.35)' : GRID} />
                <text x={M.l - 8} y={M.t + ph - (t / max) * ph + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">{compact(t)}</text>
              </g>
            ))}
            {at != null && <rect x={cx(at) - slot / 2} y={M.t} width={slot} height={ph} fill="rgb(14 20 36 / 0.06)" />}
            {/* Columns grow from the baseline once, together. */}
            <m.g style={{ transformOrigin: `0px ${M.t + ph}px`, transformBox: 'view-box' }} {...(reduce ? {} : { initial: { scaleY: 0 }, animate: { scaleY: 1 }, transition: { duration: 0.4, ease: EASE } })}>
              {labels.map((label, i) => {
                let base = M.t + ph
                return (
                  <g key={label} opacity={partialLast && i === n - 1 ? 0.55 : 1}>
                    {stacks.map((s, k) => {
                      const h = ((s.values[i] ?? 0) / max) * ph
                      if (h <= 0) return null
                      base -= h
                      // A 2px gap in the surface colour between touching segments.
                      return <rect key={s.id} x={cx(i) - bar / 2} y={base + (h > 3 ? 2 : 0)} width={bar} height={Math.max(1, h - (h > 3 ? 2 : 0))} rx={Math.min(3, bar / 2)} fill={SERIES[k % SERIES.length]} />
                    })}
                  </g>
                )
              })}
            </m.g>
            {labels.map((label, i) => (i % every === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= every * 0.6) && <text key={label} x={cx(i)} y={height - 7} textAnchor="middle" className="fill-muted text-[11px]">{label}</text>)}
          </svg>
        )}
        {width === 0 && <div style={{ height }} />}
        {at != null && (
          <Tip x={cx(at)} width={w}>
            <span className="block text-mirror-light">{labels[at]}{partialLast && at === n - 1 ? ', so far' : ''}</span>
            {stacks.map((s, k) => <span key={s.id} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-3" style={{ background: SERIES[k % SERIES.length] }} /><b className="tabular-nums">{num(s.values[at] ?? 0)}</b><span className="text-mirror-light">{s.name}</span></span>)}
            <span className="mt-1 block border-t border-white/20 pt-1"><b className="tabular-nums">{num(sums[at])}</b> <span className="text-mirror-light">{unit} in all</span></span>
          </Tip>
        )}
        <span className="sr-only" aria-live="polite">{at != null ? `${labels[at]}: ${stacks.map((s) => `${s.name} ${num(s.values[at] ?? 0)}`).join(', ')}. ${num(sums[at])} in all.` : ''}</span>
      </div>
      <TableView head={['Day', ...stacks.map((s) => s.name), 'All']} rows={labels.map((l, i) => [l, ...stacks.map((s) => s.values[i] ?? 0), sums[i]])} />
    </figure>
  )
}

/* ---------- A whole split into parts ---------- */

export function PartsBar({ parts, unit, onPick }: { parts: { id: string; name: string; value: number }[]; unit: string; onPick?: (id: string) => void }) {
  const reduce = useReducedMotion()
  const total = parts.reduce((t, p) => t + p.value, 0)
  if (total <= 0) return <p className="text-[14px] text-muted">Nothing measured in this period.</p>
  return (
    <div>
      <m.div className="flex h-7 gap-[2px]" role="img" aria-label={parts.map((p) => `${p.name} ${percent(p.value / total)}`).join(', ')} style={{ transformOrigin: 'left' }} {...(reduce ? {} : { initial: { scaleX: 0 }, animate: { scaleX: 1 }, transition: { duration: 0.4, ease: EASE } })}>
        {parts.map((p, k) => p.value > 0 && <div key={p.id} title={`${p.name}: ${num(p.value)} ${unit} (${percent(p.value / total)})`} className="h-full min-w-[3px] rounded-[4px]" style={{ flexGrow: p.value, flexBasis: 0, background: SERIES[k % SERIES.length] }} />)}
      </m.div>
      <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-[13.5px] sm:grid-cols-2">
        {parts.map((p, k) => {
          const row = (
            <>
              <span aria-hidden="true" className="size-2.5 flex-none rounded-[2px]" style={{ background: SERIES[k % SERIES.length] }} />
              <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
              <span className="font-semibold tabular-nums">{num(p.value)}</span>
              <span className="w-11 text-right tabular-nums text-muted">{percent(p.value / total)}</span>
            </>
          )
          return <li key={p.id}>{onPick ? <button type="button" onClick={() => onPick(p.id)} aria-label={`${p.name}: ${num(p.value)} ${unit}, ${percent(p.value / total)}. Show only this.`} className="-mx-1.5 flex w-[calc(100%+12px)] items-center gap-2 rounded-sm px-1.5 py-0.5 transition-colors hover:bg-ink/[0.05]">{row}</button> : <span className="flex items-center gap-2 py-0.5">{row}</span>}</li>
        })}
      </ul>
    </div>
  )
}

/* ---------- Rankings ---------- */

export type Rank = { key: string; label: string; value: number; note?: string }

/** Ranked horizontal bars. Each row settles in a moment after the one above; the bar grows from the left. */
export function Ranking({ rows, unit, format = num, empty = 'Nothing measured in this period.', onPick, pickWord = 'Show only this' }: { rows: Rank[]; unit: string; format?: (n: number) => string; empty?: string; onPick?: (key: string) => void; pickWord?: string }) {
  const reduce = useReducedMotion()
  const max = Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="text-[14px] text-muted">{empty}</p>
  return (
    <ol className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
      {rows.map((r, i) => (
        <m.li key={r.key} className="relative min-w-0" {...(reduce ? {} : { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.3, ease: EASE, delay: Math.min(i, 10) * 0.03 } })}>
          {onPick && <button type="button" onClick={() => onPick(r.key)} aria-label={`${r.label}: ${format(r.value)} ${unit}. ${pickWord}.`} className="absolute -inset-x-2 -inset-y-1 z-[1] rounded-sm transition-colors hover:bg-ink/[0.05] focus-visible:bg-ink/[0.05]" />}
          <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
            <span className="min-w-0 truncate" title={r.label}><span className="mr-2 font-mono text-[11px] text-muted">{i + 1}</span>{r.label}</span>
            <span className="flex-none tabular-nums"><b className="font-semibold">{format(r.value)}</b>{r.note && <span className="ml-2 text-[12px] text-muted">{r.note}</span>}</span>
          </div>
          <div className="mt-1 h-1.5 bg-paper-2"><m.div className="h-full rounded-r-[3px] bg-ink" style={{ width: `${(r.value / max) * 100}%`, transformOrigin: 'left' }} {...(reduce ? {} : { initial: { scaleX: 0 }, animate: { scaleX: 1 }, transition: { duration: 0.4, ease: EASE, delay: Math.min(i, 10) * 0.03 } })} /></div>
        </m.li>
      ))}
    </ol>
  )
}

/* ---------- A funnel ---------- */

export function Funnel({ steps, unit }: { steps: { id: string; label: string; about: string; value: number }[]; unit: string }) {
  const reduce = useReducedMotion()
  const first = steps[0]?.value ?? 0
  if (first <= 0) return <p className="text-[14px] text-muted">No visits measured in this period.</p>
  return (
    <ol className="grid gap-3">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].value : 0
        return (
          <li key={s.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[14px]">
              <span><b className="font-semibold">{s.label}</b> <span className="text-[12.5px] text-muted">{s.about}</span></span>
              <span className="tabular-nums"><b className="font-semibold">{num(s.value)}</b> <span className="text-[12.5px] text-muted">{unit} · {percent(s.value / first)} of all{i > 0 ? ` · ${prev > 0 ? percent(s.value / prev) : '0%'} of the step before` : ''}</span></span>
            </div>
            <div className="mt-1.5 h-6 bg-paper-2">
              <m.div className="h-full rounded-r-[4px] bg-ink" style={{ width: `${Math.max(s.value > 0 ? 0.6 : 0, (s.value / first) * 100)}%`, transformOrigin: 'left', opacity: 1 - i * 0.14 }} {...(reduce ? {} : { initial: { scaleX: 0 }, animate: { scaleX: 1 }, transition: { duration: 0.45, ease: EASE, delay: i * 0.07 } })} />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/* ---------- Cohorts: a heat table ---------- */

// One hue, light to dark: the share of a week's new readers who came back.
const HEAT = ['#e9f2fd', '#cce3fd', '#9dc8f7', '#519ced', '#1b64be', '#0e3d7e']
const heat = (share: number) => (share <= 0 ? 0 : share < 0.05 ? 1 : share < 0.15 ? 2 : share < 0.3 ? 3 : share < 0.5 ? 4 : 5)

export function CohortTable({ cohorts, weekLabel, since }: { cohorts: { cohort: string; size: number; weeks: (number | null)[] }[]; weekLabel: (day: string) => string; /** The Monday of the week counting began: earlier weeks were not measured */ since?: string }) {
  const width = Math.max(...cohorts.map((c) => c.weeks.length))
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-separate border-spacing-[2px] text-[12.5px] tabular-nums">
        <caption className="sr-only">Of the readers whose first visit was in each week, the share who came back in each later week.</caption>
        <thead>
          <tr className="text-left text-[11.5px] uppercase tracking-[0.08em] text-muted">
            <th scope="col" className="py-1.5 pr-2 font-medium">First visit in the week of</th>
            <th scope="col" className="py-1.5 pr-2 text-right font-medium">New readers</th>
            {Array.from({ length: width - 1 }, (_, k) => <th key={k} scope="col" className="py-1.5 text-center font-medium">+{k + 1} wk</th>)}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((c) => (
            <tr key={c.cohort}>
              <th scope="row" className="whitespace-nowrap py-1.5 pr-2 text-left font-semibold">{weekLabel(c.cohort)}</th>
              <td className="py-1.5 pr-2 text-right">{since && c.cohort < since ? <span className="text-muted">not counted yet</span> : c.size ? num(c.size) : <span className="text-muted">none</span>}</td>
              {c.weeks.slice(1).map((v, k) => {
                if (since && c.cohort < since) return <td key={k} className="bg-transparent" />
                if (v == null) return <td key={k} className="bg-transparent" />
                if (!c.size) return <td key={k} className="bg-paper text-center text-faint">·</td>
                const share = v / c.size
                const step = heat(share)
                return <td key={k} title={`${num(v)} of ${num(c.size)} came back ${k + 1} week${k ? 's' : ''} later`} className="py-1.5 text-center" style={{ background: HEAT[step], color: step >= 4 ? '#fff' : INK }}>{percent(share)}<span className="sr-only"> ({num(v)} readers)</span></td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
        <span>Fewer came back</span>
        {HEAT.map((c) => <span key={c} aria-hidden="true" className="h-2.5 w-6" style={{ background: c }} />)}
        <span>More came back</span>
      </p>
    </div>
  )
}

/* ---------- Figures ---------- */

/** A number that runs from its last value to the new one. Screen readers and reduced motion get the figure at once. */
export function Running({ value, format = num }: { value: number; format?: (n: number) => string }) {
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  const first = useRef(true)
  useEffect(() => {
    // The first figure counts up from nothing; a change runs from the old figure.
    const start = first.current ? 0 : from.current
    first.current = false
    from.current = value
    if (reduce || start === value) return void setShown(value)
    let frame = 0
    const began = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - began) / 420)
      const eased = 1 - (1 - t) ** 3
      setShown(start + (value - start) * eased)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, reduce])
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  )
}

function Spark({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values)
  const step = values.length > 1 ? 100 / (values.length - 1) : 100
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${(26 - (v / max) * 24).toFixed(1)}`).join('')
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" role="img" aria-label={label} className="mt-2 h-7 w-full">
      <path d={d} fill="none" stroke={GHOST} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * One headline figure: what it is, the number, how it moved against the period before (in words,
 * with the direction marked by a sign as well as a colour), and the shape of the period.
 */
export function Tile({ label, value, format = compact, change, against, upIsGood = true, trend, note, selected, onSelect }: { label: string; value: number | null; format?: (n: number) => string; change?: number | null; against?: string; upIsGood?: boolean; trend?: number[]; note?: string; selected?: boolean; onSelect?: () => void }) {
  const up = (change ?? 0) >= 0
  const good = up === upIsGood
  const body = (
    <>
      <p className="truncate text-[12.5px] text-muted">{label}</p>
      <p className="mt-1 text-[30px] font-extrabold leading-none tracking-[-0.035em] tabular-nums sm:text-[34px]">{value == null ? <span className="text-[18px] font-semibold tracking-normal text-muted">Not measured yet</span> : <Running value={value} format={format} />}</p>
      {change != null && value != null && (
        <p className="mt-1.5 text-[12px]"><span className="font-semibold" style={{ color: Math.abs(change) < 0.005 ? undefined : good ? '#1d5b2c' : '#b3261e' }}>{Math.abs(change) < 0.005 ? 'No change' : `${up ? '▲ +' : '▼ −'}${Math.abs(change * 100).toFixed(Math.abs(change) < 0.1 ? 1 : 0)}%`}</span>{against && <span className="text-muted"> {against}</span>}</p>
      )}
      {change == null && against && value != null && <p className="mt-1.5 text-[12px] text-muted">Nothing {against.replace(/^vs /, 'in ')} to compare with</p>}
      {trend && trend.some((v) => v > 0) && <Spark values={trend} label={`${label} over the period`} />}
      {note && <p className="mt-1.5 text-[11.5px] leading-snug text-muted">{note}</p>}
    </>
  )
  const cls = twMerge('block h-full w-full min-w-0 border-t-2 bg-white p-4 text-left shadow-[0_1px_0_rgba(14,20,36,.08)] transition-colors duration-150', selected ? 'border-signal' : 'border-ink')
  return onSelect ? <button type="button" onClick={onSelect} aria-pressed={selected} className={twMerge(cls, 'hover:bg-paper/60')}>{body}</button> : <div className={cls}>{body}</div>
}

/* ---------- Arriving and waiting ---------- */

/** Children settle in one after another: a short rise and fade. Nothing moves for readers who ask for less motion. */
export function Settle({ children, className, index = 0 }: { children: React.ReactNode; className?: string; index?: number }) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className}>{children}</div>
  return <m.div className={className} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: EASE, delay: Math.min(index, 8) * 0.045 }}>{children}</m.div>
}

/** Placeholder blocks in the shape of what is coming. */
export function Skeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={twMerge('grid gap-3', className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="shimmer h-[84px] bg-paper-2" style={{ opacity: 1 - i * 0.2 }} />)}
    </div>
  )
}

/** Wraps content that is being fetched again: it keeps its place and dims, so nothing jumps. */
export function Refreshing({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return <div aria-busy={busy} className={twMerge('transition-opacity duration-200', busy && 'opacity-55')}>{children}</div>
}

/** useMemo for a keyed list of numbers, so charts get the same array while the figures are the same. */
export const useStable = <T,>(value: T): T => useMemo(() => value, [JSON.stringify(value)])
