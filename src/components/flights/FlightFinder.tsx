/**
 * Finding one flight, and one flight's own view, for the Flights page.
 *
 *   FlightSearchField   a field in the page's ink header: a callsign or flight number, an airline or
 *                       a city. Matches are listed under it as they are found; choosing one opens it.
 *   FlightView          the flight itself: where it is now when a tracker can see it, its timetable
 *                       entry when a schedule provider is configured, what the last ten days show,
 *                       and every time it was seen.
 *
 * Everything is what the API stored or a tracker reported, with its source named. A part with
 * nothing known is left out; nothing is filled in.
 */
import React, { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, PlaneLanding, PlaneTakeoff, Search, X } from 'lucide-react'

import { LiveDot } from '@/components/ui'
import { FlightDetail, FlightHit, FlightLive, ScheduledAt, aircraftType, compass, localDay, localTime, useFlight, useFlightSearch } from '@/live/flights'
import { ago } from '@/live/webTrends'

const feet = (m: number) => Math.round((m * 3.28084) / 100) * 100
const iata = (p: { iata: string | null; icao?: string | null } | null | undefined) => p?.iata ?? p?.icao ?? null

/** "Left Kigali for Nairobi" / "Arrived in Kigali from Doha": one sighting in words. */
const sightingWords = (s: { kind: 'departure' | 'arrival'; airport: { city: string }; other: { city: string } | null }) =>
  s.kind === 'departure' ? `Left ${s.airport.city}${s.other ? ` for ${s.other.city}` : ''}` : `Arrived in ${s.airport.city}${s.other ? ` from ${s.other.city}` : ''}`

/** A status word from the timetable provider, as readers say it. "Unknown" is no status: null. */
export function statusWords(status: string): string | null {
  const words: Record<string, string> = {
    Expected: 'Expected', EnRoute: 'In the air', CheckIn: 'Check-in open', Boarding: 'Boarding', GateClosed: 'Gate closed', Departed: 'Departed', Delayed: 'Delayed',
    Approaching: 'Approaching', Arrived: 'Arrived', Canceled: 'Cancelled', Diverted: 'Diverted', CanceledUncertain: 'Possibly cancelled',
  }
  return words[status] ?? null
}
export const statusTone = (status: string) => (/^(Canceled|Diverted|CanceledUncertain|Delayed)$/.test(status) ? 'warn' : /^(Departed|Arrived)$/.test(status) ? 'done' : 'now')

/** "42 min late" / "12 min early"; nothing within five minutes of the timetable. */
export const delayWords = (min: number | null) => (min == null || Math.abs(min) < 5 ? null : min > 0 ? `${min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`} late` : `${-min} min early`)

/* ---------- The search field ---------- */

export function FlightSearchField({ from, onOpen }: { from: string | null; onOpen: (id: string) => void }) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const search = useFlightSearch(query, from)
  const input = useRef<HTMLInputElement>(null)
  const asked = query.trim().replace(/[^a-z0-9]/gi, '').length >= 2
  const rows = search.flights.slice(0, 8)
  useEffect(() => setActive(0), [search.q, rows.length])

  const open = (hit: FlightHit) => {
    setQuery('')
    onOpen(hit.callsign)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && query) {
      e.preventDefault()
      setQuery('')
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
      e.preventDefault()
      setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % rows.length : (i - 1 + rows.length) % rows.length))
    } else if (e.key === 'Enter' && rows[active]) {
      e.preventDefault()
      open(rows[active])
    }
  }

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[13px] leading-snug text-mirror-light">Find a flight</label>
      <div className="relative mt-1.5 max-w-[340px]">
        <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-mirror-light" />
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={asked}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={asked && rows[active] ? `${id}-${active}` : undefined}
          placeholder="WB464, RwandAir or Nairobi"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value.slice(0, 40))}
          onKeyDown={onKey}
          className="h-11 w-full rounded-full border border-rule-dark bg-ink-2 pl-10 pr-10 text-[16px] font-semibold text-white outline-none transition-colors placeholder:font-normal placeholder:text-mirror/70 hover:border-mirror focus-visible:border-signal focus-visible:ring-2 focus-visible:ring-signal/40 sm:text-[15px]"
        />
        {query && (
          <button type="button" aria-label="Clear the search" onClick={() => (setQuery(''), input.current?.focus())} className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-mirror-light hover:bg-white/10 hover:text-white">
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>

      <div id={`${id}-list`} role="listbox" aria-label="Flights found" className={asked ? 'mt-2 max-w-[560px]' : 'hidden'}>
        {asked && rows.map((hit, i) => <HitRow key={hit.callsign} id={`${id}-${i}`} hit={hit} on={i === active} onHover={() => setActive(i)} onOpen={() => open(hit)} />)}
      </div>
      <p aria-live="polite" className={asked && !rows.length ? 'mt-2 max-w-[560px] rounded-[var(--radius-media)] bg-white/[0.045] px-4 py-3 text-[14px] leading-snug text-mirror-light' : 'sr-only'}>
        {!asked
          ? ''
          : rows.length
            ? `${rows.length} ${rows.length === 1 ? 'flight' : 'flights'} found`
            : search.status === 'unavailable'
              ? 'Flights cannot be searched at the moment.'
              : search.status === 'ready'
                ? `No flight matching “${query.trim()}” has been seen at the airports we follow in the last ten days. Try the callsign, the airline or a city.`
                : 'Looking.'}
      </p>
    </div>
  )
}

function HitRow({ id, hit, on, onHover, onOpen }: { id: string; hit: FlightHit; on: boolean; onHover: () => void; onOpen: () => void }) {
  const s = hit.scheduled
  const line = hit.last
    ? `${sightingWords(hit.last)}, ${ago(hit.last.at)}`
    : s?.scheduled
      ? `${s.kind === 'departure' ? `Leaves ${s.airport.city}${s.other ? ` for ${s.other.city}` : ''}` : `Arrives in ${s.airport.city}${s.other ? ` from ${s.other.city}` : ''}`} at ${localTime(s.scheduled, s.airport.tz)}`
      : 'In the air near an airport we follow'
  return (
    <div
      id={id}
      role="option"
      aria-selected={on}
      onPointerMove={onHover}
      onClick={onOpen}
      className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-rule-dark px-3 py-2 first:rounded-t-[var(--radius-media)] last:rounded-b-[var(--radius-media)] last:border-b-0 ${on ? 'bg-white/[0.1]' : 'bg-white/[0.045]'}`}
    >
      <span className="min-w-[74px] text-[15.5px] font-bold tabular-nums text-white" translate="no">{hit.number ?? hit.callsign}</span>
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-semibold text-white">{hit.airline?.name ?? s?.airline?.name ?? 'Airline not identified'}{hit.number && <span className="ml-2 text-[12px] font-medium text-mirror" translate="no">{hit.callsign}</span>}</span>
        <span className="block truncate text-[12.5px] text-mirror-light">{line}</span>
      </span>
      {hit.airborne ? <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-white"><LiveDot /> <span className="max-[400px]:sr-only">In the air</span></span> : hit.seen > 1 ? <span className="text-[12px] tabular-nums text-mirror max-[400px]:hidden">seen {hit.seen} times</span> : <span />}
    </div>
  )
}

/* ---------- One flight ---------- */

const PLANE = 'M0,-9 L1.4,-3 L8,1.6 L8,3.4 L1.4,1.6 L0.9,6.2 L3.2,8 L3.2,9.2 L0,8.4 L-3.2,9.2 L-3.2,8 L-0.9,6.2 L-1.4,1.6 L-8,3.4 L-8,1.6 L-1.4,-3 Z'

export function FlightView({ id, onClose }: { id: string; onClose: () => void }) {
  const { status, flight } = useFlight(id)
  const title = useRef<HTMLHeadingElement>(null)
  // Opened from a row far down the page: bring the view to the reader, and tell a screen reader.
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
    title.current?.closest('section')?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [id])

  const name = flight?.number ?? flight?.callsign ?? id
  return (
    <section aria-labelledby="flight-title" className="page-in mb-8 scroll-mt-40 overflow-hidden rounded-[10px] border border-rule-strong bg-white">
      <div className="flex items-start gap-4 border-b-2 border-ink px-4 pb-3.5 pt-4 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="kicker text-muted">Flight</p>
          <h2 ref={title} id="flight-title" tabIndex={-1} className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 outline-none">
            <span className="text-[40px] font-extrabold leading-[0.9] tracking-[-0.045em] sm:text-[52px]" translate="no">{name}</span>
            {flight?.airline && <span className="text-[19px] font-bold tracking-[-0.02em] sm:text-[22px]">{flight.airline.name}</span>}
          </h2>
          {flight?.number && <p className="mt-1.5 text-[13px] text-muted">Callsign <b className="font-semibold text-ink" translate="no">{flight.callsign}</b></p>}
        </div>
        <button type="button" onClick={onClose} className="inline-flex min-h-10 flex-none items-center gap-1.5 rounded-full border border-rule-strong px-3.5 text-[13.5px] font-semibold hover:border-ink">
          <X aria-hidden="true" className="size-4" /> Close
        </button>
      </div>

      {status === 'loading' && <p className="px-4 py-6 text-[15px] text-muted sm:px-6" role="status">Reading what is known about {id}.</p>}
      {status === 'unknown' && (
        <p className="max-w-[60ch] px-4 py-6 text-[15.5px] leading-[1.5] text-muted sm:px-6">
          Nothing is known about <b className="text-ink" translate="no">{id}</b>: it has not been seen at the airports we follow in the last ten days, and no tracker we can ask is picking it up now.
        </p>
      )}
      {status === 'unavailable' && <p className="px-4 py-6 text-[15.5px] text-muted sm:px-6">This flight cannot be read at the moment. It fills in by itself as soon as it can.</p>}
      {flight && <Flight flight={flight} />}
    </section>
  )
}

function Flight({ flight }: { flight: FlightDetail }) {
  const { live, sightings, usual, route } = flight
  const scheduled = flight.scheduled ?? []
  const hex = live?.icao24 ?? flight.aircraft[0]
  const [all, setAll] = useState(false)
  const shown = all ? sightings : sightings.slice(0, 6)
  const from = route?.from ?? (scheduled[0] ? (scheduled[0].kind === 'arrival' ? scheduled[0].other : scheduled[0].airport) : null)
  const to = route?.to ?? (scheduled[0] ? (scheduled[0].kind === 'departure' ? scheduled[0].other : scheduled[0].airport) : null)

  return (
    <div className="grid gap-x-10 gap-y-6 px-4 pb-5 pt-4 sm:px-6 lg:grid-cols-2">
      <div className="min-w-0">
        {(from || to) && (
          <p className="flex flex-wrap items-baseline gap-x-3 text-[24px] font-bold leading-tight tracking-[-0.025em] sm:text-[28px]">
            <span>{from?.city ?? 'Origin not reported'}{iata(from) && <span className="ml-1.5 text-[13px] font-medium tracking-normal text-muted" translate="no">{iata(from)}</span>}</span>
            <span aria-hidden="true" className="text-signal-deep">→</span><span className="sr-only">to</span>
            <span>{to?.city ?? 'Destination not reported'}{iata(to) && <span className="ml-1.5 text-[13px] font-medium tracking-normal text-muted" translate="no">{iata(to)}</span>}</span>
          </p>
        )}

        {live ? <Now live={live} /> : (
          <p className="mt-3 max-w-[52ch] text-[15px] leading-[1.5] text-muted">
            No tracker we can ask is picking this flight up at the moment: it may be on the ground with its transponder off, out of receivers’ reach, or not flying now.
          </p>
        )}

        {scheduled.length > 0 && <Scheduled rows={scheduled} />}
      </div>

      <div className="min-w-0">
        {usual.length > 0 && (
          <div className="mb-5">
            <h3 className="border-b border-rule pb-1.5 text-[15px] font-bold">The last ten days</h3>
            <ul>
              {usual.map((u) => (
                <li key={`${u.kind}-${u.airport.icao}`} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 border-b border-rule py-1.5 text-[14.5px]">
                  <b className="text-[18px] font-extrabold tabular-nums">{u.around}</b>
                  <span>Seen {u.kind === 'departure' ? 'leaving' : 'arriving in'} {u.airport.city} on {u.days} days, around this time</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {sightings.length > 0 && (
          <div>
            <h3 className="border-b border-rule pb-1.5 text-[15px] font-bold">Seen by tracking data</h3>
            <ol>
              {shown.map((s) => {
                const Icon = s.kind === 'departure' ? PlaneTakeoff : PlaneLanding
                return (
                  <li key={`${s.kind}-${s.at}`} className="grid grid-cols-[18px_78px_46px_minmax(0,1fr)] items-baseline gap-x-2 border-b border-rule py-1.5 text-[14.5px]">
                    <Icon aria-hidden="true" className="size-4 self-center text-signal-deep" strokeWidth={2.25} />
                    <span className="text-[13px] text-muted tabular-nums">{localDay(s.at, s.airport.tz)}</span>
                    <time dateTime={s.at} className="font-bold tabular-nums">{localTime(s.at, s.airport.tz)}</time>
                    <span className="min-w-0">{sightingWords(s)}</span>
                  </li>
                )
              })}
            </ol>
            {sightings.length > 6 && (
              <button type="button" onClick={() => setAll((v) => !v)} className="mt-2.5 min-h-9 rounded-full border border-rule-strong px-4 text-[13.5px] font-semibold hover:border-ink">
                {all ? 'Show fewer' : `Show all ${sightings.length}`}
              </button>
            )}
          </div>
        )}
      </div>

      <p className="border-t border-rule pt-3 text-[12.5px] leading-snug text-muted lg:col-span-2">
        {sightings.length > 0 && 'Times are when tracking data saw the aircraft take off or land, in each airport’s own time, not timetable times. '}
        A callsign is what the aircraft broadcasts; it usually, but not always, carries the flight number on the ticket. Data from{' '}
        {flight.credits.map((c, i) => (
          <React.Fragment key={c.name}>
            {i > 0 && (i === flight.credits.length - 1 ? ' and ' : ', ')}
            <a href={c.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{c.name}</a>
          </React.Fragment>
        ))}
        .{' '}
        {hex && (
          <a href={`https://globe.adsbexchange.com/?icao=${encodeURIComponent(hex)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-ink underline underline-offset-2">
            Follow this aircraft on a live map <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </a>
        )}
      </p>
    </div>
  )
}

/** Where it is now: a sentence, then the figures a tracker reported. */
function Now({ live }: { live: FlightLive }) {
  const type = aircraftType(live.type)
  const trend = live.verticalRate == null || live.onGround ? null : live.verticalRate > 1.5 ? 'climbing' : live.verticalRate < -1.5 ? 'descending' : 'level'
  const where = live.near ? `${live.near.km < 15 ? 'at' : `${live.near.km.toLocaleString('en')} km from`} ${live.near.airport.city}` : null
  const recent = Date.now() - Date.parse(live.seenAt) < 10 * 60000
  return (
    <div className="mt-3">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[16px] font-semibold">
        <LiveDot live={recent} />
        <span>{live.onGround ? 'On the ground' : 'In the air'}{where ? `, ${where}` : ''}</span>
        <span className="text-[13px] font-normal text-muted">position {ago(live.seenAt)}, from <a href={live.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">{live.credit.name}</a></span>
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-[var(--radius-media)] bg-rule">
        <Figure label="Altitude" value={live.onGround ? '0' : live.altitude != null ? feet(live.altitude).toLocaleString('en') : null} unit="ft" note={trend} />
        <Figure label="Speed" value={live.speed != null ? Math.round(live.speed * 3.6).toLocaleString('en') : null} unit="km/h" note="over the ground" />
        <div className="bg-paper px-3 py-2.5">
          <dt className="text-[12px] font-semibold text-muted">Heading</dt>
          <dd className="mt-1 flex items-center gap-2">
            {live.heading != null ? (
              <>
                <svg viewBox="-12 -12 24 24" aria-hidden="true" className="size-7 flex-none max-[380px]:hidden"><path d={PLANE} transform={`rotate(${live.heading})`} fill="var(--color-signal-deep)" /></svg>
                <span className="min-w-0">
                  <b className="block text-[20px] font-extrabold leading-none tabular-nums">{Math.round(live.heading)}°</b>
                  <span className="block truncate text-[12px] text-muted">{compass(live.heading)}</span>
                </span>
              </>
            ) : <span className="text-[13px] text-muted">Not reported</span>}
          </dd>
        </div>
      </dl>
      {(live.type || live.registration) && (
        <p className="mt-2.5 text-[14px] text-muted">
          Aircraft: <b className="font-semibold text-ink">{type ?? live.type ?? 'type not reported'}</b>
          {type && live.type && <span translate="no"> ({live.type})</span>}
          {live.registration && <>, registration <b className="font-semibold text-ink" translate="no">{live.registration}</b></>}
        </p>
      )}
    </div>
  )
}

function Figure({ label, value, unit, note }: { label: string; value: string | null; unit: string; note?: string | null }) {
  return (
    <div className="bg-paper px-3 py-2.5">
      <dt className="text-[12px] font-semibold text-muted">{label}</dt>
      <dd className="mt-1">
        {value != null ? <><b className="text-[20px] font-extrabold leading-none tabular-nums">{value}</b> <span className="text-[12.5px] text-muted">{unit}</span></> : <span className="text-[13px] text-muted">Not reported</span>}
        {value != null && note && <span className="block truncate text-[12px] text-muted">{note}</span>}
      </dd>
    </div>
  )
}

/** The flight's timetable entries (a schedule provider's): planned and revised times, status, where to go. */
function Scheduled({ rows }: { rows: ScheduledAt[] }) {
  return (
    <div className="mt-5">
      <h3 className="border-b border-rule pb-1.5 text-[15px] font-bold">On the timetable</h3>
      <ul>
        {rows.slice(0, 4).map((r) => {
          const late = delayWords(r.delayMin)
          const moved = !!r.revised && !!r.scheduled && Math.abs(Date.parse(r.revised) - Date.parse(r.scheduled)) >= 60000
          const facts = [r.terminal && `Terminal ${r.terminal}`, r.gate && `Gate ${r.gate}`, r.checkInDesk && `Check-in ${r.checkInDesk}`, r.baggageBelt && `Baggage belt ${r.baggageBelt}`, r.aircraft?.model].filter(Boolean)
          return (
            <li key={`${r.kind}-${r.airport.icao}-${r.scheduled}`} className="border-b border-rule py-2">
              <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[15px]">
                {r.scheduled && <time dateTime={r.scheduled} className={`text-[17px] font-extrabold tabular-nums ${moved ? 'text-muted line-through decoration-1' : ''}`}>{localTime(r.scheduled, r.airport.tz)}</time>}
                {moved && <time dateTime={r.revised!} className="text-[17px] font-extrabold tabular-nums">{localTime(r.revised!, r.airport.tz)}</time>}
                <span className="font-semibold">{r.kind === 'departure' ? `Leaves ${r.airport.city}` : `Arrives in ${r.airport.city}`}</span>
                <span className="text-[13px] text-muted">{r.scheduled ? localDay(r.scheduled, r.airport.tz) : ''}</span>
                <StatusChip status={r.status} />
                {late && <span className="text-[13px] font-semibold text-signal-deep">{late}</span>}
              </p>
              {facts.length > 0 && <p className="mt-0.5 text-[13px] text-muted">{facts.join(' · ')}</p>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function StatusChip({ status }: { status: string }) {
  const words = statusWords(status)
  if (!words) return null
  const tone = statusTone(status)
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 text-[11.5px] font-bold leading-[19px] ${tone === 'warn' ? 'bg-signal-wash text-signal-deep ring-1 ring-inset ring-signal-deep/30' : tone === 'done' ? 'bg-paper-2 text-ink' : 'bg-ink text-white'}`}>
      {words}
    </span>
  )
}
