/**
 * Small hand-drawn SVG charts for the sport pages: no chart library. Built to the data-viz rules
 * the site follows: 2px lines, solid hairline grid, a crosshair and one tooltip listing every
 * series at that point, a legend for two or more series, the end of each line labelled only where
 * labels do not collide, and every chart with a table view (the same figures, as a table).
 *
 * Series colours (categorical, in this fixed order, checked for colour-blind separation):
 *   1 blue #257de0, 2 orange #f47230, 3 aqua #00b894, 4 yellow #f2a600.
 * A colour follows its team for as long as the chart shows it. Text never wears a series colour.
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600']
const INK = '#0e1424'
const GRID = 'rgb(14 20 36 / 0.10)'
const CONTEXT = 'rgb(14 20 36 / 0.16)'

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

export type Line = { key: string; name: string; values: (number | null)[]; color?: string; context?: boolean }

/**
 * A line chart over shared x labels. `invert`: 1 at the top (league positions). Context lines
 * (other teams) are drawn faint, without tooltip rows or a legend entry.
 */
export function LineChart({
  title,
  labels,
  lines,
  invert = false,
  yMin,
  yMax,
  yTicks,
  xName,
  yName,
  format = (v: number) => String(v),
  xFormat = (l: number | string) => String(l),
  height = 220,
  caption,
}: {
  title: string
  labels: (number | string)[]
  lines: Line[]
  invert?: boolean
  yMin: number
  yMax: number
  yTicks: number[]
  xName: string
  yName: string
  format?: (v: number) => string
  xFormat?: (l: number | string) => string
  height?: number
  caption?: React.ReactNode
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const id = useId()
  const main = lines.filter((l) => !l.context)
  const pad = { l: 30, r: 12, t: 10, b: 26 }
  // Room on the right for end labels on wider screens, where they fit.
  const endLabels = width >= 420 && main.length <= 4
  if (endLabels) pad.r = 92
  const w = Math.max(0, width - pad.l - pad.r)
  const h = height - pad.t - pad.b
  const n = labels.length
  const x = (i: number) => pad.l + (n <= 1 ? w / 2 : (i / (n - 1)) * w)
  const y = (v: number) => pad.t + (invert ? (v - yMin) / (yMax - yMin) : (yMax - v) / (yMax - yMin)) * h
  const path = (values: (number | null)[]) => {
    let d = ''
    let pen = false
    values.forEach((v, i) => {
      if (v === null) {
        pen = false
        return
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }
  // x ticks: about one every 70px.
  const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(w / 70))))
  const xTicks = labels.map((_, i) => i).filter((i) => i % step === 0 || i === n - 1).filter((i, k, all) => i === n - 1 || all[k + 1] - i >= step * 0.6)

  // End labels, kept only where they do not collide (14px apart).
  const ends = main
    .map((l) => {
      const last = l.values.map((v, i) => [v, i] as const).filter(([v]) => v !== null).at(-1)
      return last ? { l, yy: y(last[0]!), v: last[0]! } : null
    })
    .filter((e): e is NonNullable<typeof e> => !!e)
    .sort((a, b) => a.yy - b.yy)
  const labelled = new Set(ends.filter((e, i) => (i === 0 || e.yy - ends[i - 1].yy >= 14) && (i === ends.length - 1 || ends[i + 1].yy - e.yy >= 14)).map((e) => e.l.key))

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect()
    const px = e.clientX - box.left
    const i = n <= 1 ? 0 : Math.round(((px - pad.l) / Math.max(1, w)) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') setHover((i) => Math.min(n - 1, (i ?? -1) + 1))
    else if (e.key === 'ArrowLeft') setHover((i) => Math.max(0, (i ?? n) - 1))
    else if (e.key === 'Escape') setHover(null)
    else return
    e.preventDefault()
  }

  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[14.5px] font-semibold">{title}</span>
        <button type="button" onClick={() => setTable((t) => !t)} aria-expanded={table} aria-controls={`${id}-table`} className="text-[12.5px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
          {table ? 'Show the chart' : 'Show as a table'}
        </button>
      </figcaption>
      {main.length >= 2 && !table && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]" aria-label="Legend">
          {main.map((l, i) => (
            <li key={l.key} className="flex items-center gap-1.5">
              <svg width="16" height="8" aria-hidden="true"><line x1="1" y1="4" x2="15" y2="4" stroke={l.color ?? SERIES[i]} strokeWidth="2" strokeLinecap="round" /></svg>
              {l.name}
            </li>
          ))}
        </ul>
      )}
      <div ref={ref} className={twMerge('relative', table && 'hidden')}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${title}. ${yName} by ${xName}. Use the left and right arrow keys to read each point, or show the chart as a table.`}
            tabIndex={0}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
            className="block overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-signal"
          >
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={pad.l + w} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
                <text x={pad.l - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="#4a5166" className="tabular-nums">{format(t)}</text>
              </g>
            ))}
            {xTicks.map((i) => (
              <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'} fontSize="11" fill="#4a5166" className="tabular-nums">{xFormat(labels[i])}</text>
            ))}
            {lines.filter((l) => l.context).map((l) => (
              <path key={l.key} d={path(l.values)} fill="none" stroke={CONTEXT} strokeWidth="1" strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {main.map((l, k) => (
              <path key={l.key} d={path(l.values)} fill="none" stroke={l.color ?? SERIES[k]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {ends.map((e) => (
              <g key={e.l.key}>
                <circle cx={x(e.l.values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0).at(-1)!)} cy={e.yy} r="4" fill={e.l.color ?? SERIES[main.indexOf(e.l)]} stroke="#fff" strokeWidth="2" />
                {endLabels && labelled.has(e.l.key) && (
                  <text x={pad.l + w + 9} y={e.yy} dy="0.32em" fontSize="11.5" fill={INK}>
                    {e.l.name.length > 13 ? `${e.l.name.slice(0, 12)}…` : e.l.name} {format(e.v)}
                  </text>
                )}
              </g>
            ))}
            {hover !== null && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + h} stroke={INK} strokeOpacity="0.35" strokeWidth="1" />
                {main.map((l, k) => (l.values[hover] === null ? null : <circle key={l.key} cx={x(hover)} cy={y(l.values[hover]!)} r="4" fill={l.color ?? SERIES[k]} stroke="#fff" strokeWidth="2" />))}
              </g>
            )}
            <rect x={pad.l - 8} y={0} width={w + 16} height={height} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        {hover !== null && width > 0 && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-[140px] bg-ink px-3 py-2 text-[12.5px] text-white shadow-lg"
            style={x(hover) > width / 2 ? { right: width - x(hover) + 10 } : { left: x(hover) + 10 }}
            aria-hidden="true"
          >
            <p className="mb-1 text-mirror">{xName} {xFormat(labels[hover])}</p>
            {main.map((l, k) => (
              <p key={l.key} className="flex items-center gap-2 tabular-nums">
                <svg width="12" height="6"><line x1="1" y1="3" x2="11" y2="3" stroke={l.color ?? SERIES[k]} strokeWidth="2" strokeLinecap="round" /></svg>
                <b className="font-semibold">{l.values[hover] === null ? '–' : format(l.values[hover]!)}</b>
                <span className="text-mirror-light">{l.name}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      {table && (
        <div id={`${id}-table`} className="max-h-[320px] overflow-auto">
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="sticky top-0 bg-white py-1.5 pr-3 font-medium">{xName}</th>
                {main.map((l) => <th key={l.key} scope="col" className="sticky top-0 bg-white px-2 py-1.5 text-right font-medium">{l.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {labels.map((lab, i) => (
                <tr key={String(lab)} className="border-t border-rule">
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal">{xFormat(lab)}</th>
                  {main.map((l) => <td key={l.key} className="px-2 py-1.5 text-right">{l.values[i] === null ? '–' : format(l.values[i]!)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {caption && <p className="mt-2 text-[12.5px] text-muted">{caption}</p>}
    </figure>
  )
}

/** Clean ticks for league positions 1..n: 1, then every 5 (or 2 for small leagues), and n. */
export function positionTicks(n: number) {
  const every = n <= 8 ? 1 : n <= 12 ? 2 : 5
  const ticks = [1]
  for (let t = every; t < n; t += every) if (t > 1) ticks.push(t)
  if (!ticks.includes(n)) ticks.push(n)
  return ticks.filter((t, i, all) => i === all.length - 1 || all[i + 1] - t >= Math.max(1, every / 2))
}

/** Clean ticks from 0 to at least `max`. */
export function niceTicks(max: number, count = 4) {
  const raw = Math.max(1, max) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw
  const ticks: number[] = []
  for (let t = 0; t <= max + step * 0.001; t += step) ticks.push(Math.round(t))
  if (ticks.at(-1)! < max) ticks.push(Math.round(ticks.at(-1)! + step))
  return ticks
}

/**
 * Two teams' figures side by side (match stats): one bar each, home growing left from the middle,
 * away right, both from the same zero. Numbers at the ends; the larger in bold.
 */
export function PairBars({ rows, home, away }: { rows: { name: string; home: number; away: number; unit?: '%' }[]; home: string; away: string }) {
  return (
    <div>
      <div className="mb-2 flex justify-between text-[12.5px] text-muted">
        <span className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-2 w-3 rounded-[2px]" style={{ background: SERIES[0] }} />{home}</span>
        <span className="flex items-center gap-1.5">{away}<i aria-hidden="true" className="inline-block h-2 w-3 rounded-[2px]" style={{ background: SERIES[1] }} /></span>
      </div>
      <table className="w-full border-collapse text-[13.5px] tabular-nums">
        <caption className="sr-only">Match statistics, {home} against {away}</caption>
        <thead className="sr-only">
          <tr><th scope="col">{home}</th><th scope="col">Statistic</th><th scope="col">{away}</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const top = Math.max(1, r.home, r.away, r.unit === '%' ? 100 : 0)
            const fmt = (v: number) => `${v}${r.unit ?? ''}`
            return (
              <tr key={r.name}>
                <td className="w-[44px] py-1.5 pr-2 text-left"><span className={r.home > r.away ? 'font-bold' : ''}>{fmt(r.home)}</span></td>
                <th scope="row" className="py-1.5 font-normal">
                  <span className="mb-1 block text-center text-[12.5px] text-muted">{r.name}</span>
                  <span className="grid grid-cols-2 gap-[2px]" aria-hidden="true">
                    <span className="flex justify-end"><i className="block h-1.5 rounded-l-[3px]" style={{ width: `${(r.home / top) * 100}%`, background: SERIES[0] }} /></span>
                    <span className="flex"><i className="block h-1.5 rounded-r-[3px]" style={{ width: `${(r.away / top) * 100}%`, background: SERIES[1] }} /></span>
                  </span>
                </th>
                <td className="w-[44px] py-1.5 pl-2 text-right"><span className={r.away > r.home ? 'font-bold' : ''}>{fmt(r.away)}</span></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** A tiny unlabelled share bar (home win / draw / away win), with its numbers beside it in text. */
export function ShareBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1
  return (
    <span className="flex h-2 w-full gap-[2px]" aria-hidden="true">
      {parts.filter((p) => p.value > 0).map((p) => <i key={p.label} className="block h-2 rounded-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
    </span>
  )
}
