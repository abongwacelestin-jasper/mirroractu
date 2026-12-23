/**
 * /flights: what is flying at one airport, as tracking data observed it. Live data, not
 * advertising, so it is on whether or not the advertiser offers pages are (src/lib/features.ts).
 *
 * Every figure comes from the API (src/live/flights.ts, contract in src/live/flightsApi.ts) and
 * names its source and age. Parts with nothing observed are left out, never shown empty; fares
 * appear only when a fare provider is configured and has found some. Airlines appear as facts
 * (who was seen flying where), never as advertisers.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, PlaneLanding, PlaneTakeoff } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { Container, LiveDot, TextLink } from '@/components/ui'
import { AIRLINES } from '@/data/offers'
import { OFFERS } from '@/lib/features'
import { useEdition } from '@/lib/edition'
import { Aircraft, Airport, AirportBoard, FaresAnswer, FlightMovement, distanceKm, localTime, useAirportBoard, useAirports, useFares } from '@/live/flights'
import { ago } from '@/live/webTrends'

/** Each edition's main airport, the first guess before the API's list of airports arrives. */
const EDITION_AIRPORT: Record<string, string> = {
  RW: 'HRYR', KE: 'HKJK', UG: 'HUEN', TZ: 'HTDA', BI: 'HBBA', CD: 'FZAA', ET: 'HAAB', SD: 'HSPN', SS: 'HJJJ', EG: 'HECA', MA: 'GMMN', NG: 'DNMM', GH: 'DGAA',
  SN: 'GOBD', CI: 'DIAP', CM: 'FKKD', ZA: 'FAOR', ZW: 'FVRG', GB: 'EGLL', FR: 'LFPG', DE: 'EDDF', TR: 'LTFM', US: 'KJFK', CA: 'CYYZ', BR: 'SBGR', IN: 'VIDP',
  CN: 'ZBAA', JP: 'RJTT', KR: 'RKSI', AE: 'OMDB', AU: 'YSSY', NZ: 'NZAA',
}
const HOME = 'HRYR'
/** How far the radar reaches, in km (the API reports aircraft within about 150 km). */
const RANGE_KM = 150

const code = (a: { iata?: string | null; icao: string }) => a.iata ?? a.icao
const regionName = (() => {
  let names: Intl.DisplayNames | null = null
  try {
    names = new Intl.DisplayNames(['en'], { type: 'region' })
  } catch {
    /* old browser: codes instead */
  }
  return (cc: string) => (names?.of(cc) ?? cc) || cc
})()
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

/* ---------- Page ---------- */

export function FlightsPage() {
  const [edition] = useEdition()
  const airports = useAirports()
  const [params, setParams] = useSearchParams()
  const asked = params.get('airport')?.toUpperCase() ?? null

  const icao = useMemo(() => {
    if (asked && (!airports.length || airports.some((a) => a.icao === asked))) return asked
    const guess = EDITION_AIRPORT[edition.code] ?? HOME
    if (!airports.length || airports.some((a) => a.icao === guess)) return guess
    return airports.find((a) => a.country === edition.code)?.icao ?? airports.find((a) => a.icao === HOME)?.icao ?? airports[0].icao
  }, [asked, airports, edition.code])

  const { status, board } = useAirportBoard(icao)
  const shown = board?.airport.icao === icao ? board : null
  const airport = shown?.airport ?? airports.find((a) => a.icao === icao) ?? null
  const fares = useFares(airport?.iata)

  const choose = (next: string) => {
    const p = new URLSearchParams(params)
    if (next === (EDITION_AIRPORT[edition.code] ?? HOME)) p.delete('airport')
    else p.set('airport', next)
    setParams(p, { replace: true })
  }

  const hasBoard = !!shown && (shown.departures.length > 0 || shown.arrivals.length > 0)
  const hasWeek = !!shown && (shown.routes.length > 0 || shown.airlines.length > 0)

  return (
    <>
      <Hero airport={airport} board={shown} airports={airports} icao={icao} onChoose={choose} unreachable={status === 'unavailable' && !shown} />
      <div className="bg-paper">
        <Container className="pb-16 pt-8 sm:pt-10">
          {hasBoard && <Board board={shown!} />}
          {hasWeek && <Week board={shown!} />}
          <Airlines board={shown} airport={airport} />
          {fares && airport && <Fares answer={fares} airport={airport} />}
          <About board={shown} />
        </Container>
      </div>
    </>
  )
}

/* ---------- Hero: the airport, its clock, and the sky around it ---------- */

function useNow(everyMs = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), everyMs)
    return () => window.clearInterval(t)
  }, [everyMs])
  return now
}

function Hero({ airport, board, airports, icao, onChoose, unreachable }: { airport: Airport | null; board: AirportBoard | null; airports: Airport[]; icao: string; onChoose: (icao: string) => void; unreachable: boolean }) {
  const now = useNow()
  const airborne = board?.overhead.filter((a) => !a.onGround) ?? []
  const parked = board ? board.overhead.length - airborne.length : 0
  const sentence = board ? summary(board, airborne.length, parked) : null
  const clock = airport ? localTime(new Date(now).toISOString(), airport.tz) : null

  return (
    <section aria-labelledby="flights-title" className="relative overflow-hidden bg-ink text-white">
      <Container className="relative grid items-center gap-x-12 gap-y-6 pb-8 pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:pb-12 lg:pt-10 xl:grid-cols-1 xl:pb-9 xl:pt-8">
        <div className="min-w-0">
          {board && <p className="flex items-center gap-2.5 text-[13.5px] text-mirror-light">
            <LiveDot live={!!board && !board.stale} />
            <span className="tabular-nums">
              {[board?.stale ? `Last updated ${ago(board.fetchedAt)}` : 'Live', clock && airport ? `${clock} in ${airport.city}` : null].filter(Boolean).join(', ')}
            </span>
          </p>}

          {/* The airport's code, drawn large: the one thing on the page that says where you are. */}
          {airport && <p aria-hidden="true" className="rise mt-3 select-none text-[clamp(96px,17vw,220px)] xl:text-[120px] font-extrabold leading-[0.78] tracking-[-0.06em] text-white" translate="no">
            {code(airport)}
          </p>}
          <h1 id="flights-title" className="rise mt-4 text-[clamp(28px,3.4vw,44px)] font-bold leading-[1] tracking-[-0.035em]" style={{ '--rise-delay': '80ms' } as React.CSSProperties}>
            {airport ? `Flights at ${airport.city}` : 'Flights live'}
          </h1>
          {airport && <p className="mt-1.5 text-[14.5px] text-mirror-light">{airport.name}, {regionName(airport.country)}</p>}

          {sentence && <p className="rise mt-5 max-w-[34em] font-serif text-[19px] font-light leading-[1.35] text-mirror-light sm:text-[21px]" style={{ '--rise-delay': '160ms' } as React.CSSProperties}>{sentence}</p>}
          {unreachable && (
            <p className="mt-5 max-w-[34em] font-serif text-[19px] font-light leading-[1.35] text-mirror-light">
              Live flight data cannot be reached at the moment. This page fills in by itself as soon as it can.
            </p>
          )}

          {airports.length > 1 && <AirportPicker airports={airports} value={icao} onChange={onChoose} />}
        </div>

        {board && airport && board.overhead.length > 0 && <Radar airport={airport} aircraft={board.overhead} board={board} />}
      </Container>
      <div aria-hidden="true" className="axis-x draw-x h-0.5" />
    </section>
  )
}

function summary(b: AirportBoard, airborne: number, parked: number): string | null {
  const parts: string[] = []
  const d = b.departures.length
  const a = b.arrivals.length
  if (d && a) parts.push(`${plural(d, 'flight')} seen leaving and ${a.toLocaleString('en')} arriving in the last 12 hours.`)
  else if (d) parts.push(`${plural(d, 'flight')} seen leaving in the last 12 hours.`)
  else if (a) parts.push(`${plural(a, 'flight')} seen arriving in the last 12 hours.`)
  if (airborne) parts.push(`${plural(airborne, 'aircraft', 'aircraft')} in the air within ${RANGE_KM} km now${parked ? `, ${parked.toLocaleString('en')} on the ground` : ''}.`)
  else if (parked) parts.push(`${plural(parked, 'aircraft', 'aircraft')} on the ground at or near the airport now.`)
  return parts.length ? parts.join(' ') : null
}

function AirportPicker({ airports, value, onChange }: { airports: Airport[]; value: string; onChange: (icao: string) => void }) {
  const sorted = useMemo(() => [...airports].sort((a, b) => a.city.localeCompare(b.city)), [airports])
  return (
    <label className="mt-6 block max-w-[420px]">
      <span className="text-[13px] text-mirror-light">Show another airport</span>
      <span className="relative mt-1.5 block">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-12 w-full appearance-none rounded-full border border-rule-dark bg-ink-2 py-2.5 pl-5 pr-11 text-[15.5px] font-semibold text-white outline-none transition-colors hover:border-mirror focus-visible:border-signal focus-visible:ring-2 focus-visible:ring-signal/40"
        >
          {sorted.map((a) => (
            <option key={a.icao} value={a.icao}>{a.city}, {regionName(a.country)} ({code(a)})</option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-mirror-light" />
      </span>
    </label>
  )
}

/* ---------- Radar ---------- */

const PLANE = 'M0,-9 L1.4,-3 L8,1.6 L8,3.4 L1.4,1.6 L0.9,6.2 L3.2,8 L3.2,9.2 L0,8.4 L-3.2,9.2 L-3.2,8 L-0.9,6.2 L-1.4,1.6 L-8,3.4 L-8,1.6 L-1.4,-3 Z'

/**
 * The aircraft around the airport, placed by position (north up, the airport at the centre,
 * rings every 50 km) and pointed along their heading. No map: the sky, as a receiver sees it.
 */
function Radar({ airport, aircraft, board }: { airport: Airport; aircraft: Aircraft[]; board: AirportBoard }) {
  const S = 400
  const C = S / 2
  const R = 176
  const kmPerDegLon = 111.32 * Math.cos((airport.lat * Math.PI) / 180)
  const [focus, setFocus] = useState<string | null>(null)

  const placed = aircraft
    .map((a) => {
      const dx = (a.lon - airport.lon) * kmPerDegLon
      const dy = (a.lat - airport.lat) * 110.57
      const km = Math.hypot(dx, dy)
      return { a, km, x: C + (dx / RANGE_KM) * R, y: C - (dy / RANGE_KM) * R }
    })
    .filter((p) => p.km <= RANGE_KM * 1.04)
    // Draw high aircraft last, so they sit over those on the ground.
    .sort((p, q) => (p.a.altitude ?? 0) - (q.a.altitude ?? 0))
  const labelled = new Set(placed.filter((p) => !p.a.onGround && p.a.callsign).sort((p, q) => p.km - q.km).slice(0, 10).map((p) => p.a.icao24))
  const current = placed.find((p) => p.a.icao24 === focus) ?? null
  if (!placed.length) return null
  const seen = board.overhead.reduce((m, a) => (a.seenAt > m ? a.seenAt : m), '')

  return (
    <figure className="relative mx-auto w-full max-w-[500px]">
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label={`Aircraft within ${RANGE_KM} km of ${airport.city} now: ${placed.length}. Listed below the flight boards.`} className="block w-full touch-manipulation overflow-visible">
        <defs>
          <radialGradient id="scope" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#232c44" />
            <stop offset="100%" stopColor="#141b2e" />
          </radialGradient>
          <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ff5a36" stopOpacity="0" />
            <stop offset="100%" stopColor="#ff5a36" stopOpacity="0.22" />
          </linearGradient>
          <clipPath id="scope-clip"><circle cx={C} cy={C} r={R} /></clipPath>
        </defs>
        <circle cx={C} cy={C} r={R} fill="url(#scope)" stroke="rgb(174 184 198 / 0.35)" />
        {[50, 100].map((km) => (
          <circle key={km} cx={C} cy={C} r={(km / RANGE_KM) * R} fill="none" stroke="rgb(174 184 198 / 0.16)" strokeDasharray="2 4" />
        ))}
        <path d={`M${C},${C - R}V${C + R}M${C - R},${C}H${C + R}`} stroke="rgb(174 184 198 / 0.1)" />
        {/* One slow sweep: the scope is live. Still for readers who ask for less motion. */}
        <g clipPath="url(#scope-clip)" className="motion-reduce:hidden">
          <g style={{ transformOrigin: `${C}px ${C}px` }} className="animate-[spin_8s_linear_infinite]">
            <path d={`M${C},${C} L${C + R},${C} A${R},${R} 0 0,0 ${C + R * Math.cos(Math.PI / 5)},${C - R * Math.sin(Math.PI / 5)} Z`} fill="url(#sweep)" />
          </g>
        </g>
        {[50, 100, 150].map((km) => (
          <text key={km} x={C + 4} y={C - (km / RANGE_KM) * R + 12} fontSize="10" fill="#8a93a6" className="tabular-nums">{km} km</text>
        ))}
        <text x={C} y={C - R - 8} fontSize="11" fontWeight="700" textAnchor="middle" fill="#c9d1dc">N</text>

        {/* The airport */}
        <g transform={`translate(${C} ${C})`}>
          <circle r="16" fill="none" stroke="#ff5a36" strokeOpacity="0.5" />
          <rect x="-1.6" y="-9" width="3.2" height="18" rx="1" fill="#eef1f5" transform="rotate(-30)" />
          <text y="30" fontSize="11" fontWeight="700" textAnchor="middle" fill="#eef1f5" className="notranslate">{code(airport)}</text>
        </g>

        {placed.map(({ a, x, y }) => {
          const label = a.callsign?.trim() || a.icao24.toUpperCase()
          const on = focus === a.icao24
          return (
            <g
              key={a.icao24}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
              tabIndex={0}
              role="button"
              aria-label={`${label}${a.airline ? `, ${a.airline.name}` : ''}`}
              onPointerEnter={() => setFocus(a.icao24)}
              onPointerLeave={() => setFocus((f) => (f === a.icao24 ? null : f))}
              onFocus={() => setFocus(a.icao24)}
              onBlur={() => setFocus(null)}
              onClick={() => setFocus(a.icao24)}
              className="cursor-pointer outline-none"
            >
              <circle r="16" fill="transparent" />
              {a.onGround ? (
                <circle r="3.2" fill="#aeb8c6" stroke="#141b2e" strokeWidth="2" />
              ) : (
                <path d={PLANE} transform={`rotate(${a.heading ?? 0}) scale(${on ? 1.25 : 1})`} fill={on ? '#ffffff' : '#ff5a36'} stroke="#141b2e" strokeWidth="1.5" strokeLinejoin="round" />
              )}
              {(labelled.has(a.icao24) || on) && (
                <text x="11" y="-7" fontSize="10.5" fontWeight="600" fill={on ? '#ffffff' : '#c9d1dc'} paintOrder="stroke" stroke="#141b2e" strokeWidth="3" className="notranslate">{label}</text>
              )}
            </g>
          )
        })}
      </svg>

      {/* What the pointer (or keyboard) is on, in words; otherwise the key. */}
      <figcaption className="mt-2 min-h-[44px] text-[13px] leading-snug text-mirror-light">
        {current ? (
          <span>
            <b className="font-semibold text-white" translate="no">{current.a.callsign?.trim() || current.a.icao24.toUpperCase()}</b>
            {current.a.airline && <>, {current.a.airline.name}</>}. {describe(current.a, current.km)}
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5"><svg viewBox="-10 -10 20 20" className="size-3.5"><path d={PLANE} fill="#ff5a36" /></svg> In the air, pointing where it is heading</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-mirror" /> On the ground</span>
            <span>Positions {ago(seen || board.fetchedAt)}, from <a href={board.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-white">{board.credit.name}</a></span>
          </span>
        )}
      </figcaption>
    </figure>
  )
}

const feet = (m: number) => Math.round((m * 3.28084) / 100) * 100
function describe(a: Aircraft, km: number) {
  const bits = [a.onGround ? 'On the ground' : a.altitude != null ? `${feet(a.altitude).toLocaleString('en')} ft` : null, a.speed != null && !a.onGround ? `${Math.round(a.speed * 3.6)} km/h` : null, `${Math.round(km)} km from the airport`, `registered in ${a.originCountry}`]
  return `${bits.filter(Boolean).join(', ')}. Seen ${ago(a.seenAt)}.`
}

/* ---------- Departures and arrivals ---------- */

function Board({ board }: { board: AirportBoard }) {
  return (
    <section aria-label="Departures and arrivals" className="grid gap-x-10 gap-y-10 lg:grid-cols-2 xl:grid-cols-1">
      {board.departures.length > 0 && <Movements kind="dep" list={board.departures} board={board} />}
      {board.arrivals.length > 0 && <Movements kind="arr" list={board.arrivals} board={board} />}
      <p className="text-[12.5px] text-muted lg:col-span-2 xl:col-span-1">
        Times are when tracking data saw each aircraft take off or land, in {board.airport.city} time, not timetable times. Data from{' '}
        <a href={board.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{board.credit.name}</a>, updated {ago(board.fetchedAt)}.
      </p>
    </section>
  )
}

const FIRST = 8

function Movements({ kind, list, board }: { kind: 'dep' | 'arr'; list: FlightMovement[]; board: AirportBoard }) {
  const [all, setAll] = useState(false)
  const rows = all ? list : list.slice(0, FIRST)
  const Icon = kind === 'dep' ? PlaneTakeoff : PlaneLanding
  const title = kind === 'dep' ? 'Seen leaving' : 'Seen arriving'
  return (
    <div className="min-w-0">
      <h2 className="flex items-baseline gap-3 border-b-2 border-ink pb-2.5 text-[clamp(24px,2.4vw,32px)] font-bold tracking-[-0.03em]">
        <Icon aria-hidden="true" className="size-6 translate-y-0.5 self-center text-signal-deep" strokeWidth={2.25} />
        {title}
        <span className="ml-auto text-[14px] font-medium tracking-normal text-muted tabular-nums">{list.length} in 12 hours</span>
      </h2>
      <ol>
        {rows.map((m) => (
          <li key={`${m.icao24}-${m.at}`} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-rule py-3 sm:grid-cols-[64px_minmax(0,1fr)_auto]">
            <time dateTime={m.at} className="text-[17px] font-bold tabular-nums tracking-[-0.01em] sm:text-[19px]">{localTime(m.at, board.airport.tz)}</time>
            <span className="min-w-0">
              <span className="block truncate text-[17px] font-semibold leading-tight sm:text-[18px]">
                {m.other ? (
                  <>
                    {kind === 'dep' ? 'To ' : 'From '}
                    {m.other.city}
                    {m.other.iata && <span className="ml-1.5 text-[13px] font-medium text-muted" translate="no">{m.other.iata}</span>}
                  </>
                ) : (
                  <span className="font-medium text-muted">{kind === 'dep' ? 'Destination not reported' : 'Origin not reported'}</span>
                )}
              </span>
              <span className="mt-0.5 block truncate text-[13.5px] text-muted">{m.airline?.name ?? 'Airline not identified'}</span>
            </span>
            <a
              href={`https://globe.adsbexchange.com/?icao=${encodeURIComponent(m.icao24)}`}
              target="_blank"
              rel="noopener noreferrer"
              title="Follow this aircraft on a flight tracker"
              className="inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-[13px] font-semibold tabular-nums text-ink hover:bg-paper-2"
              translate="no"
            >
              {m.callsign.trim()}
              <ArrowUpRight aria-hidden="true" className="size-3.5 text-muted" />
            </a>
          </li>
        ))}
      </ol>
      {list.length > FIRST && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-3 min-h-10 rounded-full border border-rule-strong px-4 text-[14px] font-semibold hover:border-ink">
          {all ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
    </div>
  )
}

/* ---------- This week: routes and airlines ---------- */

function Week({ board }: { board: AirportBoard }) {
  const city = board.airport.city
  return (
    <section aria-labelledby="week-title" className="mt-14">
      <h2 id="week-title" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">This week at {city}</h2>
      <p className="mt-1 max-w-[60ch] font-serif text-[17px] text-muted">Where flights from {city} went, and which airlines flew them, counted from the last seven days of tracking data.</p>
      <div className="mt-6 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] xl:grid-cols-1">
        {board.routes.length > 0 && (
          <Bars
            title="Destinations"
            unit="flight"
            rows={board.routes.map((r) => ({ key: r.other.icao, label: r.other.city, code: r.other.iata ?? r.other.icao, value: r.flights, note: r.airlines.slice(0, 3).join(', ') + (r.airlines.length > 3 ? ` and ${r.airlines.length - 3} more` : '') }))}
            more="destinations"
          />
        )}
        {board.airlines.length > 0 && (
          <Bars title="Airlines" unit="movement" rows={board.airlines.map((a) => ({ key: a.icao, label: a.name, code: a.icao, value: a.movements, note: '' }))} more="airlines" />
        )}
      </div>
    </section>
  )
}

type BarRow = { key: string; label: string; code: string; value: number; note: string }
const TOP = 10

/** A ranked list with a bar for each count: one series, so one colour and no legend. */
function Bars({ title, unit, rows, more }: { title: string; unit: string; rows: BarRow[]; more: string }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, TOP)
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="min-w-0">
      <h3 className="border-b-2 border-ink pb-2 text-[19px] font-bold">{title}</h3>
      <ol>
        {shown.map((r) => (
          <li key={r.key} title={`${r.label}: ${plural(r.value, unit)} this week`} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-rule py-2.5">
            <span className="min-w-0">
              <span className="block truncate text-[16px] font-semibold leading-tight">
                {r.label} <span className="text-[12.5px] font-medium text-muted" translate="no">{r.code}</span>
              </span>
              <span aria-hidden="true" className="mt-1.5 block h-2 rounded-r-[4px] bg-ink" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
              {r.note && <span className="mt-1 block truncate text-[12.5px] text-muted">{r.note}</span>}
            </span>
            <span className="text-[16px] font-bold tabular-nums">{r.value.toLocaleString('en')}</span>
          </li>
        ))}
      </ol>
      {rows.length > TOP && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-3 min-h-10 rounded-full border border-rule-strong px-4 text-[14px] font-semibold hover:border-ink">
          {all ? 'Show the top ten' : `Show all ${rows.length} ${more}`}
        </button>
      )}
    </div>
  )
}

/* ---------- Airlines, as facts ---------- */

/**
 * The airlines we have pictures of, with what the tracking data saw them do here this week. Shown
 * when they were seen at this airport; at Kigali also before any data arrives, as reference.
 * Not adverts: they have not paid to appear.
 */
function Airlines({ board, airport }: { board: AirportBoard | null; airport: Airport | null }) {
  const icao = airport?.icao ?? HOME
  const seen = new Map(board?.airlines.map((a) => [a.icao, a.movements]) ?? [])
  const list = board?.airlines.length ? AIRLINES.filter((a) => seen.has(a.icao)).sort((a, b) => (seen.get(b.icao) ?? 0) - (seen.get(a.icao) ?? 0)) : icao === HOME ? AIRLINES : []
  if (!list.length) return null
  const city = airport?.city ?? 'Kigali'
  const routesOf = (a: (typeof AIRLINES)[number]) => (board?.routes ?? []).filter((r) => r.airlines.some((x) => x === a.icao || x === a.name)).map((r) => r.other.city)

  return (
    <section id="airlines" aria-labelledby="airlines-title" className="mt-14 scroll-mt-40">
      <h2 id="airlines-title" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Airlines at {city}</h2>
      <p className="mt-1 max-w-[64ch] text-[14.5px] text-muted">For information, not advertising: these airlines have not paid to appear. Schedules change, so check times and fares with the airline.</p>
      <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-2">
        {list.map((a) => {
          const n = seen.get(a.icao)
          const to = routesOf(a)
          return (
            <li key={a.id} className="flex flex-col overflow-hidden rounded-[4px] bg-white">
              <div className="relative aspect-[2/1] overflow-hidden bg-paper-2 sm:aspect-[16/9]">
                <img src={a.image.src} alt={a.image.alt} loading="lazy" className="size-full object-cover" />
                {n != null && (
                  <span className="absolute bottom-0 left-0 bg-ink px-3 py-1.5 text-white">
                    <b className="text-[22px] font-extrabold tabular-nums leading-none">{n.toLocaleString('en')}</b>
                    <span className="ml-1.5 text-[12.5px] text-mirror-light">{n === 1 ? 'movement' : 'movements'} this week</span>
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col p-4">
                <h3 className="text-[21px] font-bold leading-tight">{a.name}</h3>
                <p className="mt-1 text-[14.5px] text-muted">{a.about}</p>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-rule pt-3 text-[13.5px]">
                  <dt className="text-muted">Hub</dt>
                  <dd>{a.hub}</dd>
                  {to.length > 0 && (
                    <>
                      <dt className="text-muted">Seen flying</dt>
                      <dd>{to.slice(0, 5).join(', ')}{to.length > 5 ? ` and ${to.length - 5} more` : ''}</dd>
                    </>
                  )}
                </dl>
                <p className="mt-auto pt-3 text-[11.5px] leading-snug text-muted">
                  Photo: <a href={a.image.page} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{a.image.credit}, {a.image.licence}</a>
                </p>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/* ---------- Fares, only from a configured provider ---------- */

function Fares({ answer, airport }: { answer: FaresAnswer; airport: Airport }) {
  const day = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : null)
  const price = (n: number, cur: string) => {
    try {
      return new Intl.NumberFormat('en', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n)
    } catch {
      return `${Math.round(n)} ${cur}`
    }
  }
  return (
    <section aria-labelledby="fares-title" className="mt-14">
      <h2 id="fares-title" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Lowest fares found from {airport.city}</h2>
      <p className="mt-1 max-w-[64ch] text-[14.5px] text-muted">
        Prices as {answer.credit ? <a href={answer.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{answer.credit.name}</a> : 'the fare provider'} last found them. They change often: the price on the booking page is the one that counts.
      </p>
      <ul className="mt-5 grid gap-x-8 sm:grid-cols-2">
        {answer.fares.map((f) => {
          const dates = [day(f.departDate), day(f.returnDate)].filter(Boolean).join(' to ')
          const facts = [f.airline, f.stops == null ? null : f.stops === 0 ? 'Direct' : plural(f.stops, 'stop'), dates || null].filter(Boolean).join(', ')
          return (
            <li key={`${f.to.iata}-${f.url}`} className="border-b border-rule">
              <a href={f.url} target="_blank" rel="noopener noreferrer sponsored" className="group grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-[17px] font-semibold leading-tight">To {f.to.city} <span className="text-[12.5px] font-medium text-muted" translate="no">{f.to.iata}</span></span>
                  {facts && <span className="mt-0.5 block truncate text-[13px] text-muted">{facts}</span>}
                  <span className="block text-[12px] text-faint">Found {ago(f.foundAt)}</span>
                </span>
                <span className="text-right">
                  <b className="block text-[20px] font-extrabold tabular-nums leading-none" translate="no">{price(f.price, f.currency)}</b>
                  <span className="mt-1 inline-flex items-center gap-0.5 text-[13px] font-semibold text-signal-deep group-hover:underline">Book <ArrowUpRight aria-hidden="true" className="size-3.5" /></span>
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/* ---------- How this page knows ---------- */

function About({ board }: { board: AirportBoard | null }) {
  return (
    <section aria-label="About this data" className="mt-14 grid gap-6 border-t-2 border-ink pt-5 lg:grid-cols-[minmax(0,1fr)_auto]">
      <p className="max-w-[66ch] font-serif text-[16.5px] leading-[1.5] text-muted">
        Aircraft broadcast their position, and volunteer receivers on the ground pick it up. This page shows what those receivers saw
        {board ? <>, as <a href={board.credit.url} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-2">{board.credit.name}</a> reported it</> : null}: real movements, not a timetable,
        so a flight that was not picked up is missing, and a destination is shown only when the data includes it.
      </p>
      <div className="flex flex-col items-start gap-2 text-[14.5px]">
        <TextLink to="/live">All live data</TextLink>
        {OFFERS && <Link to="/offers/flights" className="text-muted underline underline-offset-2 hover:text-ink">Advertiser flight offers</Link>}
      </div>
    </section>
  )
}
