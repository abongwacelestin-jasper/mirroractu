/**
 * /flights: what is flying at one airport, as tracking data observed it. Live data, not
 * advertising, so it is on whether or not the advertiser offers pages are (src/lib/features.ts).
 *
 * Every figure comes from the API (src/live/flights.ts, contract in src/live/flightsApi.ts) and
 * names its source and age. Parts with nothing observed are left out, never shown empty; fares
 * appear only when a fare provider is configured and has found some. Airlines appear as facts
 * (who was seen flying where), never as advertisers.
 *
 * Two kinds of data, never mixed up: what tracking saw (positions, and take-offs and landings read
 * from them), and, when the API has a schedule provider's key, the airport's timetable (flight
 * numbers, planned and revised times, status, gate). Any flight can be looked up from the header
 * and opens in a view of its own (?flight=RWD464), which can be linked to.
 */
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, ChevronDown, LocateFixed, PlaneLanding, PlaneTakeoff, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { HeadlineCard } from '@/components/feed/Headlines'
import { FlightSearchField, FlightView, StatusChip, delayWords } from '@/components/flights/FlightFinder'
import { AdTag } from '@/components/ads/AdSlot'
import { Container, LiveDot, TextLink } from '@/components/ui'
import { TOWNS, nearestTown } from '@/data/towns'
import { useHotelsStatus } from '@/live/hotels'
import { AIRLINES } from '@/data/offers'
import { OFFERS } from '@/lib/features'
import { useEdition } from '@/lib/edition'
import { distanceKm, usePlace } from '@/lib/place'
import { useStoredValue } from '@/lib/store'
import { Aircraft, Airport, AirportBoard, FaresAnswer, FlightMovement, ScheduledFlight, Timetable, aircraftType, localTime, nearestAirport, useAirportBoard, useAirports, useFares } from '@/live/flights'
import { useHeadlines } from '@/live/headlines'
import { ago } from '@/live/webTrends'

/** Each edition's main airport: the last resort, when nothing is known about where the reader is. */
const EDITION_AIRPORT: Record<string, string> = {
  RW: 'HRYR', KE: 'HKJK', UG: 'HUEN', TZ: 'HTDA', BI: 'HBBA', CD: 'FZAA', ET: 'HAAB', SD: 'HSPN', SS: 'HJJJ', EG: 'HECA', MA: 'GMMN', NG: 'DNMM', GH: 'DGAA',
  SN: 'GOBD', CI: 'DIAP', CM: 'FKKD', ZA: 'FAOR', ZW: 'FVRG', GB: 'EGLL', FR: 'LFPG', DE: 'EDDF', TR: 'LTFM', US: 'KJFK', CA: 'CYYZ', BR: 'SBGR', IN: 'VIDP',
  CN: 'ZBAA', JP: 'RJAA', KR: 'RKSI', AE: 'OMDB', AU: 'YSSY', NZ: 'NZAA',
}
const HOME = 'HRYR'
/** The airport the reader last chose themselves (ICAO), kept on their device. */
const CHOICE = 'ma-airport'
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
const km = (n: number) => `${Math.round(n).toLocaleString('en')} km`

/* ---------- Page ---------- */

/**
 * Which airport opens, in order: the one in the link (?airport=), the one the reader last chose,
 * the one nearest the reader's town (src/lib/place.ts), the edition country's main airport.
 */
export function FlightsPage() {
  const [edition] = useEdition()
  const airports = useAirports()
  const { place, locate } = usePlace()
  const [params, setParams] = useSearchParams()
  const [stored, setStored] = useStoredValue(CHOICE, '')
  const asked = params.get('airport')?.toUpperCase() ?? null

  const near = useMemo(() => nearestAirport(airports, place), [airports, place])
  const editionIcao = useMemo(() => {
    const guess = EDITION_AIRPORT[edition.code] ?? HOME
    if (!airports.length || airports.some((a) => a.icao === guess)) return guess
    return airports.find((a) => a.country === edition.code)?.icao ?? airports.find((a) => a.icao === HOME)?.icao ?? airports[0].icao
  }, [airports, edition.code])
  /** What opens with no link and no choice of the reader's own. */
  const auto = near?.airport.icao ?? editionIcao
  const known = (c: string | null) => !!c && /^[A-Z]{4}$/.test(c) && (!airports.length || airports.some((a) => a.icao === c))
  const icao = known(asked) ? asked! : known(stored) ? stored : auto

  const { status, board } = useAirportBoard(icao)
  const shown = board?.airport.icao === icao ? board : null
  const airport = shown?.airport ?? airports.find((a) => a.icao === icao) ?? null
  const fares = useFares(airport?.iata)

  // Why this airport, in one line.
  const why = !airport
    ? null
    : near && icao === near.airport.icao
      ? `Nearest to ${place!.city}, ${km(near.km)} away`
      : icao !== auto
        ? place ? `The airport you chose, ${km(distanceKm(place, airport))} from ${place.city}` : 'The airport you chose'
        : EDITION_AIRPORT[edition.code] ? `Main airport for the ${edition.name} edition` : 'MirrorActu’s home airport'

  const go = (next: string | null) => {
    const p = new URLSearchParams(params)
    if (next) p.set('airport', next)
    else p.delete('airport')
    setParams(p, { replace: true })
  }
  /** The reader picks an airport: remembered, unless it is the one they would get anyway. */
  const choose = (next: string) => {
    setStored(next === auto ? '' : next)
    go(next === auto ? null : next)
  }
  /** Ask the device where it is, then follow the nearest airport again. False when no position came back. */
  const followLocation = async () => {
    const found = await locate().catch(() => null)
    if (!found) return false
    setStored('')
    go(null)
    return true
  }

  /** The flight open in its own view (?flight=): a callsign or a flight number. */
  const flight = (params.get('flight') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || null
  const openFlight = (id: string | null) => {
    const p = new URLSearchParams(params)
    if (id) p.set('flight', id)
    else p.delete('flight')
    setParams(p, { replace: !!flight === !!id, preventScrollReset: true })
  }

  const hasBoard = !!shown && (shown.departures.length > 0 || shown.arrivals.length > 0)
  const timetable = shown?.timetable ?? null
  const hasWeek = !!shown && (shown.routes.length > 0 || shown.airlines.length > 0)

  return (
    <>
      <Hero airport={airport} board={shown} unreachable={status === 'unavailable' && !shown} onChoose={choose}>
        <div className="grid gap-x-6 gap-y-3.5 sm:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          {airports.length > 1 && <AirportPicker airports={airports} value={icao} onChange={choose} why={why} home={place?.country ?? edition.code} nearest={near?.airport.icao ?? null} onLocate={followLocation} />}
          <FlightSearchField from={icao} onOpen={openFlight} />
        </div>
      </Hero>
      <div className="bg-paper">
        <Container className="pb-12 pt-6">
          {flight && <FlightView key={flight} id={flight} onClose={() => openFlight(null)} />}
          {timetable && <TimetableBoard timetable={timetable} airport={shown!.airport} onOpen={openFlight} />}
          {hasBoard && <Board board={shown!} onOpen={openFlight} first={!timetable} />}
          {hasWeek && <Week board={shown!} first={!hasBoard && !timetable} />}
          <Airlines board={shown} airport={airport} first={!hasBoard && !hasWeek && !timetable} />
          {fares && airport && <Fares answer={fares} airport={airport} />}
          <TravelNews />
          {airport && <StayNear airport={airport} />}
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

function Hero({ airport, board, unreachable, onChoose, children }: { airport: Airport | null; board: AirportBoard | null; unreachable: boolean; onChoose: (icao: string) => void; children?: React.ReactNode }) {
  const now = useNow()
  const airborne = board?.overhead.filter((a) => !a.onGround) ?? []
  const parked = board ? board.overhead.length - airborne.length : 0
  const quiet = board?.quiet ?? null
  const sentence = board && !quiet ? summary(board, airborne.length, parked) ?? nothingYet(board) : null
  const clock = airport ? localTime(new Date(now).toISOString(), airport.tz) : null
  const radar = !!board && !!airport && board.overhead.length > 0

  return (
    <section aria-labelledby="flights-title" className="relative z-10 bg-ink text-white">
      <Container className={`relative grid items-center gap-x-8 gap-y-4 pb-6 pt-5 ${radar ? 'md:grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
        <div className="min-w-0">
          {/* This line and the sentence below keep their room while the board loads, so the airport
              picker and the page under them do not jump down when it arrives. */}
          <p className="flex min-h-[20px] items-center gap-2.5 text-[13px] text-mirror-light">
            {board && <LiveDot live={!!board.fetchedAt && !board.stale} />}
            {board && <span className="tabular-nums">
              {[!board.fetchedAt ? null : board.stale ? `Last updated ${ago(board.fetchedAt)}` : 'Live', clock && airport ? `${clock} in ${airport.city}` : null].filter(Boolean).join(', ')}
            </span>}
          </p>

          {/* The airport's code beside its name: where you are, in one glance. */}
          <div className={`mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 ${airport ? '' : 'min-h-[101px] min-[480px]:min-h-[54px]'}`}>
            {airport && <p aria-hidden="true" className="rise select-none text-[56px] font-extrabold leading-[0.8] tracking-[-0.05em] text-white sm:text-[68px]" translate="no">
              {code(airport)}
            </p>}
            <div className="min-w-0">
              <h1 id="flights-title" className="rise text-[24px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[28px]" style={{ '--rise-delay': '80ms' } as React.CSSProperties}>
                {airport ? `Flights at ${airport.city}` : 'Flights live'}
              </h1>
              {airport && <p className="mt-1 text-[13.5px] leading-snug text-mirror-light">{airport.name}, {regionName(airport.country)}</p>}
            </div>
          </div>

          {sentence && <p className="rise mt-3.5 min-h-[4.05em] max-w-[36em] font-serif text-[17px] font-light leading-[1.35] text-mirror-light sm:min-h-[2.7em]" style={{ '--rise-delay': '160ms' } as React.CSSProperties}>{sentence}</p>}
          {quiet && airport && <Quiet quiet={quiet} airport={airport} onChoose={onChoose} />}
          {unreachable && (
            <p className="mt-3.5 min-h-[4.05em] max-w-[36em] font-serif text-[17px] font-light leading-[1.35] text-mirror-light sm:min-h-[2.7em]">
              Live flight data cannot be reached at the moment. This page fills in by itself as soon as it can.
            </p>
          )}
          {!board && !unreachable && <p className="mt-3.5 min-h-[4.05em] max-w-[36em] font-serif text-[17px] font-light leading-[1.35] text-mirror-light sm:min-h-[2.7em]">Reading the latest tracking data{airport ? ` for ${airport.city}` : ''}.</p>}
          {children && <div className="mt-4">{children}</div>}
        </div>

        {radar && <Radar airport={airport!} aircraft={board!.overhead} board={board!} />}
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

/** A board with nothing on it, said plainly (a long silence is the server's `quiet`, shown by Quiet). */
const nothingYet = (b: AirportBoard) =>
  b.fetchedAt
    ? `No aircraft are being picked up around ${b.airport.city} at the moment, and none were seen leaving or arriving in the last 12 hours.`
    : `We have only just begun looking at ${b.airport.city}. This page fills in by itself as tracking data arrives.`

/**
 * Tracking receivers do not reach every airport. When nothing has been picked up here for a long
 * time, say so in one line and offer the nearest airport that has data, rather than an empty page.
 */
function Quiet({ quiet, airport, onChoose }: { quiet: NonNullable<AirportBoard['quiet']>; airport: Airport; onChoose: (icao: string) => void }) {
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: airport.tz })
  const since = quiet.since ? `since ${day(quiet.since)}` : `since we began looking on ${day(quiet.watchedSince)}`
  const n = quiet.nearest
  return (
    <div className="mt-3.5 max-w-[36em]">
      <p className="font-serif text-[17px] font-light leading-[1.35] text-mirror-light">
        No aircraft have been picked up around {airport.city} {since}. Tracking receivers may not reach this airport.
        {n ? ` The nearest airport with live data is ${n.city}, ${km(n.km)} away.` : ' No airport nearby has live data either at the moment.'}
      </p>
      {n && (
        <button type="button" onClick={() => onChoose(n.icao)} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-[15px] font-bold text-ink hover:bg-mirror-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal">
          See flights at {n.city} <span className="font-medium text-muted" translate="no">{code(n)}</span>
        </button>
      )}
    </div>
  )
}

/** "Yaoundé" is found by "yaounde". */
const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * The airport picker. A button names the airport shown, with the reason above it; it opens a small
 * panel: a search field (city, country or code), "Use my location", then the airports grouped by
 * country, the reader's own first, the nearest marked. A combobox over a listbox: arrow keys move,
 * Enter chooses, Escape closes and returns to the button. The panel is drawn on the page itself
 * (a portal), anchored to the button, so no card can clip it: below the button, or above when
 * there is no room below. On a phone it is a sheet at the top of the screen, clear of the keyboard.
 */
const PANEL_H = 336
function AirportPicker({ airports, value, onChange, why, home, nearest, onLocate }: { airports: Airport[]; value: string; onChange: (icao: string) => void; why: string | null; home: string; nearest: string | null; onLocate: () => Promise<boolean> }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<string | null>(null)
  const [locating, setLocating] = useState<'no' | 'asking' | 'failed'>('no')
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const current = airports.find((a) => a.icao === value) ?? null

  const groups = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean)
    const by = new Map<string, Airport[]>()
    for (const a of airports) {
      const hay = fold(`${a.city} ${regionName(a.country)} ${a.iata ?? ''} ${a.icao} ${a.name}`)
      if (words.every((w) => hay.includes(w))) by.set(a.country, [...(by.get(a.country) ?? []), a])
    }
    return [...by.entries()]
      .map(([country, rows]) => ({ country, name: regionName(country), rows: rows.sort((a, b) => a.city.localeCompare(b.city)) }))
      .sort((a, b) => Number(b.country === home) - Number(a.country === home) || a.name.localeCompare(b.name))
  }, [airports, home, query])
  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups])

  const [at, setAt] = useState<React.CSSProperties | null>(null)
  const inside = (n: EventTarget | null) => n instanceof Node && (!!root.current?.contains(n) || !!panel.current?.contains(n))

  const show = () => {
    setQuery('')
    setActive(value)
    setOpen(true)
  }
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }
  const choose = (icao: string) => {
    setLocating('no')
    onChange(icao)
    close(true)
  }
  const locateMe = async () => {
    setLocating('asking')
    const found = await onLocate()
    setLocating(found ? 'no' : 'failed')
    close(true)
  }

  // Where the panel goes: anchored to the button, kept there as the page scrolls or resizes.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = button.current?.getBoundingClientRect()
      if (!r || !window.matchMedia('(min-width: 640px)').matches) return setAt(null)
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 348))
      const up = r.bottom + PANEL_H > window.innerHeight && r.top > PANEL_H
      setAt(up ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])
  // On opening the search field takes the keys (on a touch screen the panel does, so the
  // keyboard does not jump up before it is wanted). A press anywhere else closes it.
  useEffect(() => {
    if (!open) return
    const touch = window.matchMedia('(pointer: coarse)').matches
    ;(touch ? panel.current : input.current)?.focus({ preventScroll: true })
    const outside = (e: PointerEvent) => {
      if (!inside(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  // The highlighted row is always one of those listed, and always in view.
  useEffect(() => {
    if (open && !flat.some((a) => a.icao === active)) setActive(flat[0]?.icao ?? null)
  }, [open, flat, active])
  useEffect(() => {
    const box = list.current
    const row = open && active ? document.getElementById(`${id}-${active}`) : null
    if (!box || !row) return
    if (row.offsetTop < box.scrollTop + 26) box.scrollTop = row.offsetTop - 60
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight + 60 - box.clientHeight
  }, [open, active, id, flat])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      return close(true)
    }
    const i = flat.findIndex((a) => a.icao === active)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!flat.length) return
      const next = e.key === 'ArrowDown' ? (i + 1) % flat.length : (i - 1 + flat.length) % flat.length
      setActive(flat[next].icao)
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (active) choose(active)
    }
  }

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (open && e.relatedTarget && !inside(e.relatedTarget)) setOpen(false)
      }}
    >
      <p className="text-[13px] leading-snug text-mirror-light" aria-live="polite">
        {locating === 'failed' ? 'Your location could not be read. Choose an airport from the list.' : locating === 'asking' ? 'Finding the airport nearest you.' : why ?? 'Choose an airport'}
      </p>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={current ? `Airport: ${current.city} (${code(current)}). Change airport` : 'Choose an airport'}
        onClick={() => (open ? setOpen(false) : show())}
        className="mt-1.5 flex min-h-11 w-full max-w-[340px] items-center gap-2.5 rounded-full border border-rule-dark bg-ink-2 py-2 pl-4 pr-3.5 text-left text-[15px] font-semibold text-white outline-none transition-colors hover:border-mirror focus-visible:border-signal focus-visible:ring-2 focus-visible:ring-signal/40"
      >
        <span className="min-w-0 flex-1 truncate">{current ? current.city : 'Choose an airport'}</span>
        {current && <span className="text-[13px] font-medium tabular-nums text-mirror-light" translate="no">{code(current)}</span>}
        <ChevronDown aria-hidden="true" className={`size-[18px] shrink-0 text-mirror-light transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && createPortal(
        <>
          <div aria-hidden="true" className="fixed inset-0 z-[70] bg-ink/60 sm:hidden" />
          <div
            ref={panel}
            tabIndex={-1}
            onKeyDown={onKey}
            onBlur={(e) => {
              if (e.relatedTarget && !inside(e.relatedTarget)) setOpen(false)
            }}
            style={at ?? undefined}
            className="fixed inset-x-3 top-3 z-[71] overflow-hidden rounded-[10px] border border-rule bg-white text-ink shadow-[0_18px_48px_-12px_rgb(10_14_26/0.55)] outline-none sm:inset-x-auto sm:top-auto sm:w-[340px]"
          >
            <div className="relative border-b border-rule">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                ref={input}
                role="combobox"
                aria-expanded="true"
                aria-controls={`${id}-list`}
                aria-autocomplete="list"
                aria-activedescendant={active ? `${id}-${active}` : undefined}
                aria-label="Search airports by city, country or code"
                placeholder="City, country or code"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-11 w-full bg-transparent pl-9 pr-3 text-[16px] sm:h-10 font-medium outline-none placeholder:font-normal placeholder:text-muted sm:text-[14.5px]"
              />
            </div>
            <button
              type="button"
              onClick={locateMe}
              disabled={locating === 'asking'}
              className="flex h-11 w-full items-center gap-2.5 border-b border-rule px-3 text-left text-[14.5px] sm:h-[34px] sm:text-[13.5px] font-semibold text-signal-deep outline-none hover:bg-paper focus-visible:bg-paper disabled:opacity-60"
            >
              <LocateFixed aria-hidden="true" className="size-4" />
              {locating === 'asking' ? 'Finding you' : 'Use my location'}
            </button>
            <div ref={list} id={`${id}-list`} role="listbox" aria-label="Airports" className="relative max-h-[52vh] overflow-y-auto overscroll-contain pb-1 sm:max-h-[244px]">
              {groups.map((g) => (
                <div key={g.country} role="group" aria-label={g.name}>
                  <p aria-hidden="true" className="px-3 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{g.name}</p>
                  {g.rows.map((a) => {
                    const on = a.icao === active
                    const chosen = a.icao === value
                    return (
                      <div
                        key={a.icao}
                        id={`${id}-${a.icao}`}
                        role="option"
                        aria-selected={chosen}
                        onPointerMove={() => setActive(a.icao)}
                        onClick={() => choose(a.icao)}
                        className={`flex h-10 cursor-pointer items-center gap-2 px-3 text-[15px] sm:h-[30px] sm:text-[14px] ${on ? 'bg-paper-2' : ''} ${chosen ? 'font-bold' : 'font-medium'}`}
                      >
                        <span className="min-w-0 truncate">{a.city}</span>
                        {a.icao === nearest && <span className="shrink-0 rounded-full bg-signal/15 px-1.5 text-[11px] font-semibold leading-[18px] text-signal-deep">Nearest</span>}
                        {chosen && <Check aria-hidden="true" className="size-3.5 shrink-0 text-signal-deep" strokeWidth={3} />}
                        <span className="ml-auto shrink-0 text-[12.5px] font-medium tabular-nums text-muted" translate="no">{code(a)}</span>
                      </div>
                    )
                  })}
                </div>
              ))}
              {!flat.length && <p className="px-3 py-3 text-[13.5px] text-muted">No airport on our list matches “{query.trim()}”.</p>}
            </div>
          </div>
        </>,
        document.body
      )}
    </div>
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
    <figure className="relative mx-auto w-full max-w-[300px]">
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
      <figcaption className="mt-1 min-h-[36px] text-[12.5px] leading-snug text-mirror-light">
        {current ? (
          <span>
            <b className="font-semibold text-white" translate="no">{current.a.callsign?.trim() || current.a.icao24.toUpperCase()}</b>
            {current.a.airline && <>, {current.a.airline.name}</>}. {describe(current.a, current.km)}
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="inline-flex items-center gap-1.5"><svg viewBox="-10 -10 20 20" className="size-3.5"><path d={PLANE} fill="#ff5a36" /></svg> In the air</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-mirror" /> On the ground</span>
            <span>Positions {ago(seen || board.positionsAt || board.fetchedAt)}, from <a href={board.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-white">{board.credit.name}</a></span>
          </span>
        )}
      </figcaption>
    </figure>
  )
}

const feet = (m: number) => Math.round((m * 3.28084) / 100) * 100
function describe(a: Aircraft, km: number) {
  const bits = [
    aircraftType(a.type) ?? a.type ?? null,
    a.onGround ? 'on the ground' : a.altitude != null ? `${feet(a.altitude).toLocaleString('en')} ft` : null,
    a.speed != null && !a.onGround ? `${Math.round(a.speed * 3.6)} km/h` : null,
    `${Math.round(km)} km from the airport`,
    a.registration ? `registration ${a.registration}` : a.originCountry ? `registered in ${a.originCountry}` : null,
  ]
  const text = bits.filter(Boolean).join(', ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}. Seen ${ago(a.seenAt)}.`
}

/* ---------- Departures and arrivals ---------- */

/** "OpenSky Network and adsb.lol", each linked: who the board's data is from. */
function Sources({ board }: { board: AirportBoard }) {
  const list = board.credits?.length ? board.credits : [board.credit]
  return (
    <>
      {list.map((c, i) => (
        <React.Fragment key={c.name}>
          {i > 0 && (i === list.length - 1 ? ' and ' : ', ')}
          <a href={c.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{c.name}</a>
        </React.Fragment>
      ))}
    </>
  )
}

/** Two lists side by side on a wide screen; on a phone one at a time, chosen by a pair of tabs. */
function SideTabs({ value, onChange, label, sides }: { value: 'dep' | 'arr'; onChange: (v: 'dep' | 'arr') => void; label: string; sides: { id: 'dep' | 'arr'; label: string; count: number }[] }) {
  if (sides.length < 2) return null
  return (
    <div role="tablist" aria-label={label} className="mb-3 grid grid-cols-2 gap-1 rounded-full bg-paper-2 p-1 lg:hidden">
      {sides.map((t) => {
        const Icon = t.id === 'dep' ? PlaneTakeoff : PlaneLanding
        return (
          <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} className={`flex min-h-10 items-center justify-center gap-2 rounded-full text-[14.5px] font-semibold transition-colors ${value === t.id ? 'bg-ink text-white' : 'text-ink hover:bg-white/60'}`}>
            <Icon aria-hidden="true" className="size-4" strokeWidth={2.25} /> {t.label} <span className="tabular-nums opacity-70">{t.count}</span>
          </button>
        )
      })}
    </div>
  )
}

function Board({ board, onOpen, first }: { board: AirportBoard; onOpen: (id: string) => void; first: boolean }) {
  const [tab, setTab] = useState<'dep' | 'arr'>(board.departures.length ? 'dep' : 'arr')
  const both = board.departures.length > 0 && board.arrivals.length > 0
  const side = both ? tab : board.departures.length ? 'dep' : 'arr'
  // Aircraft from these lists that are in the air around the airport at the last look.
  const flying = useMemo(() => new Set(board.overhead.filter((a) => !a.onGround).map((a) => a.icao24)), [board.overhead])
  const positions = board.positionsAt ?? board.fetchedAt
  return (
    <section aria-labelledby="seen-title" className={first ? '' : 'mt-9'}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <h2 id="seen-title" className={H2}>Seen by tracking</h2>
        <p className="flex items-center gap-2 text-[13px] text-muted tabular-nums">
          <LiveDot live={!board.stale} />
          <span>Positions {ago(positions)}{board.movementsAt && Math.abs(Date.parse(board.movementsAt) - Date.parse(positions ?? board.movementsAt)) > 10 * 60000 ? `, flight lists ${ago(board.movementsAt)}` : ''}</span>
        </p>
      </div>
      <SideTabs value={side} onChange={setTab} label="Flights seen" sides={[{ id: 'dep', label: 'Leaving', count: board.departures.length }, { id: 'arr', label: 'Arriving', count: board.arrivals.length }]} />
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        {board.departures.length > 0 && <Movements kind="dep" list={board.departures} board={board} flying={flying} onOpen={onOpen} className={side === 'dep' ? '' : 'max-lg:hidden'} />}
        {board.arrivals.length > 0 && <Movements kind="arr" list={board.arrivals} board={board} flying={flying} onOpen={onOpen} className={side === 'arr' ? '' : 'max-lg:hidden'} />}
      </div>
      <p className="mt-3 text-[12.5px] leading-snug text-muted">
        Times are when tracking data saw each aircraft take off or land, in {board.airport.city} time, not timetable times. Choose a flight to see where it is now. Data from <Sources board={board} />.
      </p>
    </section>
  )
}

const FIRST = 8

/** One line a flight where it fits: time, the other city, the airline, the callsign (which opens the flight). */
function Movements({ kind, list, board, flying, onOpen, className }: { kind: 'dep' | 'arr'; list: FlightMovement[]; board: AirportBoard; flying: Set<string>; onOpen: (id: string) => void; className?: string }) {
  const [all, setAll] = useState(false)
  const rows = all ? list : list.slice(0, FIRST)
  const Icon = kind === 'dep' ? PlaneTakeoff : PlaneLanding
  const title = kind === 'dep' ? 'Seen leaving' : 'Seen arriving'
  return (
    <div className={`min-w-0 ${className ?? ''}`}>
      <h3 className="flex items-baseline gap-2.5 border-b-2 border-ink pb-1.5 text-[21px] font-bold tracking-[-0.02em]">
        <Icon aria-hidden="true" className="size-5 self-center text-signal-deep" strokeWidth={2.25} />
        {title}
        <span className="ml-auto text-[13px] font-medium tracking-normal text-muted tabular-nums">{list.length} in 12 hours</span>
      </h3>
      <ol>
        {rows.map((m) => {
          const callsign = m.callsign.trim()
          const opens = /^[A-Za-z0-9]{2,8}$/.test(callsign)
          return (
            <li key={`${m.icao24}-${m.at}`} className="grid grid-cols-[46px_minmax(0,1fr)_auto] items-baseline gap-x-2.5 border-b border-rule py-1">
              <time dateTime={m.at} className="text-[15.5px] font-bold tabular-nums">{localTime(m.at, board.airport.tz)}</time>
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 leading-tight">
                <span className="text-[15.5px] font-semibold">
                  {m.other ? (
                    <>
                      {kind === 'dep' ? 'To ' : 'From '}
                      {m.other.city}
                      {m.other.iata && <span className="ml-1.5 text-[12.5px] font-medium text-muted" translate="no">{m.other.iata}</span>}
                    </>
                  ) : (
                    <span className="font-medium text-muted">{kind === 'dep' ? 'Destination not reported' : 'Origin not reported'}</span>
                  )}
                </span>
                <span className="text-[13px] text-muted">{m.airline?.name ?? 'Airline not identified'}</span>
                {flying.has(m.icao24) && <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-signal-deep"><LiveDot /> In the air nearby</span>}
              </span>
              {opens ? (
                <button
                  type="button"
                  onClick={() => onOpen(callsign.toUpperCase())}
                  title="See this flight: where it is now and when it was seen"
                  className="-mr-2 inline-flex min-h-7 items-center gap-1 rounded-full px-2 text-[13px] font-semibold tabular-nums text-ink underline decoration-rule-strong underline-offset-[3px] hover:bg-paper-2 hover:decoration-ink pointer-coarse:min-h-10"
                  translate="no"
                >
                  {callsign}
                </button>
              ) : (
                <a href={`https://globe.adsbexchange.com/?icao=${encodeURIComponent(m.icao24)}`} target="_blank" rel="noopener noreferrer" title="Follow this aircraft on a flight tracker" className="-mr-2 inline-flex min-h-7 items-center gap-1 rounded-full px-2 text-[13px] font-semibold tabular-nums text-ink hover:bg-paper-2 pointer-coarse:min-h-10" translate="no">
                  {callsign || m.icao24.toUpperCase()}
                  <ArrowUpRight aria-hidden="true" className="size-3.5 text-muted" />
                </a>
              )}
            </li>
          )
        })}
      </ol>
      {list.length > FIRST && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2.5 min-h-9 rounded-full border border-rule-strong px-4 text-[13.5px] font-semibold hover:border-ink">
          {all ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
    </div>
  )
}

/* ---------- The timetable, from a schedule provider ---------- */

const SOON = 10

/**
 * The airport's timetable: what is meant to leave and arrive, from an hour ago onwards. Shown only
 * when the API has a schedule provider. Each row is the provider's own: a status, a revised time or
 * a gate appears only where it sent one; "seen" times are ours, from tracking, and say so.
 */
function TimetableBoard({ timetable, airport, onOpen }: { timetable: Timetable; airport: Airport; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState<'dep' | 'arr'>(timetable.departures.length ? 'dep' : 'arr')
  const both = timetable.departures.length > 0 && timetable.arrivals.length > 0
  const side = both ? tab : timetable.departures.length ? 'dep' : 'arr'
  return (
    <section aria-labelledby="timetable-title">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <h2 id="timetable-title" className={H2}>Timetable at {airport.city}</h2>
        <p className="flex items-center gap-2 text-[13px] text-muted tabular-nums"><LiveDot live={timetable.live && !timetable.stale} /> Updated {ago(timetable.fetchedAt)}</p>
      </div>
      <SideTabs value={side} onChange={setTab} label="Timetable" sides={[{ id: 'dep', label: 'Departures', count: timetable.departures.length }, { id: 'arr', label: 'Arrivals', count: timetable.arrivals.length }]} />
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        {timetable.departures.length > 0 && <TimetableSide kind="dep" list={timetable.departures} airport={airport} onOpen={onOpen} className={side === 'dep' ? '' : 'max-lg:hidden'} />}
        {timetable.arrivals.length > 0 && <TimetableSide kind="arr" list={timetable.arrivals} airport={airport} onOpen={onOpen} className={side === 'arr' ? '' : 'max-lg:hidden'} />}
      </div>
      <p className="mt-3 text-[12.5px] leading-snug text-muted">
        Timetable from <a href={timetable.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{timetable.credit.name}</a>, in {airport.city} time.{' '}
        {timetable.live
          ? 'A status or a new time appears where the airport reports one.'
          : `${timetable.credit.name} has the timetable for this airport but does not follow it live, so times are as planned and may have changed: check with the airline.`}{' '}
        “Seen” times are from tracking data.
      </p>
    </section>
  )
}

function TimetableSide({ kind, list, airport, onOpen, className }: { kind: 'dep' | 'arr'; list: ScheduledFlight[]; airport: Airport; onOpen: (id: string) => void; className?: string }) {
  const [all, setAll] = useState(false)
  // From an hour ago: what has just gone is still worth a glance; the rest of the past is behind "Show all".
  const from = Date.now() - 3600000
  const due = (f: ScheduledFlight) => Date.parse(f.revised ?? f.scheduled ?? '')
  const upcoming = list.filter((f) => due(f) >= from)
  const rows = all ? list : (upcoming.length ? upcoming : list).slice(0, SOON)
  const Icon = kind === 'dep' ? PlaneTakeoff : PlaneLanding
  return (
    <div className={`min-w-0 ${className ?? ''}`}>
      <h3 className="flex items-baseline gap-2.5 border-b-2 border-ink pb-1.5 text-[21px] font-bold tracking-[-0.02em]">
        <Icon aria-hidden="true" className="size-5 self-center text-signal-deep" strokeWidth={2.25} />
        {kind === 'dep' ? 'Departures' : 'Arrivals'}
      </h3>
      <ol>
        {rows.map((f) => {
          const moved = !!f.revised && !!f.scheduled && Math.abs(Date.parse(f.revised) - Date.parse(f.scheduled)) >= 60000
          const late = delayWords(f.delayMin)
          const facts = [f.terminal && `Terminal ${f.terminal}`, f.gate && `Gate ${f.gate}`, kind === 'dep' ? f.checkInDesk && `Check-in ${f.checkInDesk}` : f.baggageBelt && `Belt ${f.baggageBelt}`, f.aircraft?.model].filter(Boolean)
          const id = f.number.toUpperCase().replace(/[^A-Z0-9]/g, '')
          return (
            <li key={`${f.number}-${f.scheduled}`} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-baseline gap-x-2.5 border-b border-rule py-1.5">
              <span className="leading-tight">
                {f.scheduled && <time dateTime={f.scheduled} className={`block tabular-nums ${moved ? 'text-[12.5px] text-muted line-through decoration-1' : 'text-[15.5px] font-bold'}`}>{localTime(f.scheduled, airport.tz)}</time>}
                {moved && <time dateTime={f.revised!} className="block text-[15.5px] font-bold tabular-nums">{localTime(f.revised!, airport.tz)}</time>}
              </span>
              <span className="min-w-0 leading-tight">
                <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span className="text-[15.5px] font-semibold">
                    {f.other ? <>{kind === 'dep' ? 'To ' : 'From '}{f.other.city}{f.other.iata && <span className="ml-1.5 text-[12.5px] font-medium text-muted" translate="no">{f.other.iata}</span>}</> : <span className="font-medium text-muted">{kind === 'dep' ? 'Destination not given' : 'Origin not given'}</span>}
                  </span>
                  <StatusChip status={f.status} />
                  {late && <span className="text-[12.5px] font-semibold text-signal-deep">{late}</span>}
                </span>
                <span className="mt-0.5 block text-[13px] text-muted">
                  {[f.airline?.name, ...facts].filter(Boolean).join(' · ')}
                  {f.observedAt && <span className="text-ink"> · Seen {kind === 'dep' ? 'leaving' : 'landing'} {localTime(f.observedAt, airport.tz)}</span>}
                </span>
              </span>
              <button type="button" onClick={() => onOpen(id)} title="See this flight" className="-mr-2 inline-flex min-h-7 items-center rounded-full px-2 text-[13px] font-semibold tabular-nums text-ink underline decoration-rule-strong underline-offset-[3px] hover:bg-paper-2 hover:decoration-ink pointer-coarse:min-h-10" translate="no">
                {f.number}
              </button>
            </li>
          )
        })}
      </ol>
      {list.length > rows.length || all ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2.5 min-h-9 rounded-full border border-rule-strong px-4 text-[13.5px] font-semibold hover:border-ink">
          {all ? 'Show the next few' : `Show all ${list.length}`}
        </button>
      ) : null}
    </div>
  )
}

/* ---------- A hotel near the airport: commercial, and only with a hotel provider ---------- */

function StayNear({ airport }: { airport: Airport }) {
  const hotels = useHotelsStatus()
  // The listed town this airport serves: the nearest one in its country, within reach of the airport.
  const town = useMemo(() => nearestTown(airport, 60, TOWNS.filter((t) => t.country === airport.country))?.town ?? null, [airport])
  if (!hotels || !town) return null
  return (
    <Link to={`/hotels?place=${town.id}#hotel-search`} data-track="flights:hotels" className="group mt-9 flex items-center gap-4 rounded-[10px] border border-rule-strong bg-white px-5 py-4 hover:border-ink">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[12.5px] text-muted"><AdTag className="text-[9.5px]">Commercial</AdTag> Rates from {hotels.credit?.name}</span>
        <span className="mt-1 block text-[19px] font-bold leading-tight tracking-[-0.02em]">Find a hotel in {town.city}</span>
        <span className="block text-[13.5px] text-muted">Real prices for your dates. A booking earns MirrorActu a commission.</span>
      </span>
      <ArrowUpRight aria-hidden="true" className="size-5 flex-none rotate-45 text-signal-deep" />
    </Link>
  )
}

/* ---------- Travel news beside the boards ---------- */

/** The Travel desk's newest headlines from other outlets, each opening its own page here. Left out when there are none. */
function TravelNews() {
  const list = useHeadlines('travel', 5)
  const items = list?.configured ? list.items.slice(0, 4) : []
  if (items.length < 2) return null
  return (
    <section aria-labelledby="travel-news" className="mt-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h2 id="travel-news" className={H2}>Travel news</h2>
          <p className="mt-0.5 text-[14px] text-muted">Airlines, borders and destinations, from other outlets. Not MirrorActu reporting.</p>
        </div>
        <TextLink to="/travel" className="text-[14.5px]">All travel news</TextLink>
      </div>
      <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((h) => <HeadlineCard key={h.id} h={h} />)}
      </div>
    </section>
  )
}

/* ---------- This week: routes and airlines ---------- */

function Week({ board, first }: { board: AirportBoard; first: boolean }) {
  const city = board.airport.city
  return (
    <section aria-labelledby="week-title" className={first ? '' : 'mt-9'}>
      <h2 id="week-title" className={H2}>This week at {city}</h2>
      <p className="mt-0.5 max-w-[64ch] text-[14px] text-muted">Where flights from {city} went, and which airlines flew them, counted from the last seven days of tracking data.</p>
      <div className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2">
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

const H2 = 'text-[22px] font-bold leading-tight tracking-[-0.02em] sm:text-[24px]'

type BarRow = { key: string; label: string; code: string; value: number; note: string }
const TOP = 8

/** A ranked list with a bar for each count: one series, so one colour and no legend. */
function Bars({ title, unit, rows, more }: { title: string; unit: string; rows: BarRow[]; more: string }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, TOP)
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="min-w-0">
      <h3 className="border-b-2 border-ink pb-1.5 text-[17px] font-bold">{title}</h3>
      <ol>
        {shown.map((r) => (
          <li key={r.key} title={`${r.label}: ${plural(r.value, unit)} this week`} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-rule py-1.5">
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold leading-tight">
                {r.label} <span className="text-[12.5px] font-medium text-muted" translate="no">{r.code}</span>
              </span>
              <span aria-hidden="true" className="mt-1 block h-1.5 rounded-r-[4px] bg-ink" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
              {r.note && <span className="mt-0.5 block truncate text-[12px] text-muted">{r.note}</span>}
            </span>
            <span className="text-[15px] font-bold tabular-nums">{r.value.toLocaleString('en')}</span>
          </li>
        ))}
      </ol>
      {rows.length > TOP && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2.5 min-h-9 rounded-full border border-rule-strong px-4 text-[13.5px] font-semibold hover:border-ink">
          {all ? 'Show fewer' : `Show all ${rows.length} ${more}`}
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
function Airlines({ board, airport, first }: { board: AirportBoard | null; airport: Airport | null; first: boolean }) {
  const icao = airport?.icao ?? HOME
  const seen = new Map(board?.airlines.map((a) => [a.icao, a.movements]) ?? [])
  const list = board?.airlines.length ? AIRLINES.filter((a) => seen.has(a.icao)).sort((a, b) => (seen.get(b.icao) ?? 0) - (seen.get(a.icao) ?? 0)) : icao === HOME ? AIRLINES : []
  if (!list.length) return null
  const city = airport?.city ?? 'Kigali'
  const routesOf = (a: (typeof AIRLINES)[number]) => (board?.routes ?? []).filter((r) => r.airlines.some((x) => x === a.icao || x === a.name)).map((r) => r.other.city)

  return (
    <section id="airlines" aria-labelledby="airlines-title" className={`scroll-mt-40 ${first ? '' : 'mt-9'}`}>
      <h2 id="airlines-title" className={H2}>Airlines at {city}</h2>
      <p className="mt-0.5 max-w-[64ch] text-[14px] text-muted">For information, not advertising: these airlines have not paid to appear. Schedules change, so check times and fares with the airline.</p>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {list.map((a) => {
          const n = seen.get(a.icao)
          const to = routesOf(a)
          return (
            <li key={a.id} className="flex flex-col overflow-hidden rounded-[4px] bg-white">
              <div className="relative aspect-[2/1] overflow-hidden bg-paper-2">
                <img src={a.image.src} alt={a.image.alt} loading="lazy" className="size-full object-cover" />
                {n != null && (
                  <span className="absolute bottom-0 left-0 bg-ink px-3 py-1.5 text-white">
                    <b className="text-[18px] font-extrabold tabular-nums leading-none">{n.toLocaleString('en')}</b>
                    <span className="ml-1.5 text-[12.5px] text-mirror-light">{n === 1 ? 'movement' : 'movements'} this week</span>
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col p-3.5">
                <h3 className="text-[18px] font-bold leading-tight">{a.name}</h3>
                <p className="mt-1 text-[13.5px] leading-snug text-muted">{a.about}</p>
                <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 border-t border-rule pt-2.5 text-[13px]">
                  <dt className="text-muted">Hub</dt>
                  <dd>{a.hub}</dd>
                  {to.length > 0 && (
                    <>
                      <dt className="text-muted">Seen flying</dt>
                      <dd>{to.slice(0, 5).join(', ')}{to.length > 5 ? ` and ${to.length - 5} more` : ''}</dd>
                    </>
                  )}
                </dl>
                <p className="mt-auto pt-2.5 text-[11.5px] leading-snug text-muted">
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
    <section aria-labelledby="fares-title" className="mt-9">
      <h2 id="fares-title" className={H2}>Lowest fares found from {airport.city}</h2>
      <p className="mt-0.5 max-w-[64ch] text-[14px] text-muted">
        Prices as {answer.credit ? <a href={answer.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{answer.credit.name}</a> : 'the fare provider'} last found them. They change often: the price on the booking page is the one that counts.
      </p>
      <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
        {answer.fares.map((f) => {
          const dates = [day(f.departDate), day(f.returnDate)].filter(Boolean).join(' to ')
          const facts = [f.airline, f.stops == null ? null : f.stops === 0 ? 'Direct' : plural(f.stops, 'stop'), dates || null].filter(Boolean).join(', ')
          return (
            <li key={`${f.to.iata}-${f.url}`} className="border-b border-rule">
              <a href={f.url} target="_blank" rel="noopener noreferrer sponsored" className="group grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-2">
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
    <section aria-label="About this data" className="mt-9 grid gap-x-6 gap-y-3 border-t-2 border-ink pt-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <p className="max-w-[66ch] text-[14px] leading-[1.5] text-muted">
        Aircraft broadcast their position, and volunteer receivers on the ground pick it up. This page shows what those receivers saw
        {board ? <>, as <a href={board.credit.url} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-2">{board.credit.name}</a> reported it</> : null}: real movements, not a timetable,
        so a flight that was not picked up is missing, and a destination is shown only when the data includes it.
      </p>
      <div className="flex flex-wrap items-start gap-x-5 gap-y-1.5 text-[14px] lg:flex-col">
        <TextLink to="/travel">Travel news</TextLink>
        <TextLink to="/live">All live data</TextLink>
        {OFFERS && <Link to="/offers/flights" className="text-muted underline underline-offset-2 hover:text-ink">Advertiser flight offers</Link>}
      </div>
    </section>
  )
}
