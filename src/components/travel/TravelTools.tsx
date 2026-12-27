/**
 * The Travel desk's own tools, between its header and its news: the live flight boards for the
 * reader's airport (real tracking data, with its age), and the hotel search when a hotel provider
 * is configured (commercial, and labelled). Each card leaves itself out when it has nothing real
 * to show, and the whole strip with them.
 */
import React from 'react'
import { ArrowRight, BedDouble, Plane } from 'lucide-react'
import { Link } from 'react-router-dom'

import { AdTag } from '@/components/ads/AdSlot'
import { Container, LiveDot } from '@/components/ui'
import { TOWNS } from '@/data/towns'
import { useEdition } from '@/lib/edition'
import { townOfPlace, usePlace } from '@/lib/place'
import { nearestAirport, useAirportBoard, useAirports } from '@/live/flights'
import { useHotelsStatus } from '@/live/hotels'
import { ago } from '@/live/webTrends'

const HOME = 'HRYR'

export function TravelTools() {
  const [edition] = useEdition()
  const { place } = usePlace()
  const airports = useAirports()
  const hotels = useHotelsStatus()
  const town = townOfPlace(place) ?? TOWNS.find((t) => t.country === edition.code) ?? null
  // The airport nearest the reader (or, with no place set, nearest the town the hotel card names,
  // so the two cards agree), else their edition country's first listed one, else Kigali.
  const airport = nearestAirport(airports, place ?? town)?.airport ?? airports.find((a) => a.country === edition.code) ?? airports.find((a) => a.icao === HOME) ?? null
  const { board } = useAirportBoard(airport?.icao ?? null)

  if (!airport && !hotels) return null
  const shown = board?.airport.icao === airport?.icao ? board : null
  const airborne = shown?.overhead.filter((a) => !a.onGround).length ?? 0
  const seen = (shown?.departures.length ?? 0) + (shown?.arrivals.length ?? 0)
  const scheduled = (shown?.timetable?.departures.length ?? 0) + (shown?.timetable?.arrivals.length ?? 0)
  const facts = [
    airborne ? `${airborne} aircraft in the air within 150 km` : null,
    seen ? `${seen} ${seen === 1 ? 'flight' : 'flights'} seen leaving or arriving in 12 hours` : null,
    scheduled ? `${scheduled} on the timetable` : null,
  ].filter(Boolean)

  return (
    <section aria-label="Travel tools" className="border-b border-rule bg-paper">
      <Container className={`grid gap-4 py-6 lg:py-8 ${airport && hotels ? 'md:grid-cols-2' : ''}`}>
        {airport && (
          <Link to={`/flights?airport=${airport.icao}`} data-track="travel:flights" className="group flex min-w-0 items-center gap-5 rounded-[10px] bg-ink px-5 py-5 text-white transition-colors duration-150 hover:bg-ink-2 sm:px-6">
            <span aria-hidden="true" className="select-none text-[52px] font-extrabold leading-[0.8] tracking-[-0.05em] sm:text-[64px]" translate="no">{airport.iata ?? airport.icao}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[12.5px] text-mirror-light">
                {facts.length ? <LiveDot live={!shown!.stale} /> : <Plane aria-hidden="true" className="size-3.5" />}
                {facts.length ? `Live, updated ${ago(shown!.positionsAt ?? shown!.fetchedAt)}` : 'Live flight boards'}
              </span>
              <span className="mt-1 block text-[21px] font-bold leading-tight tracking-[-0.025em] sm:text-[24px]">Flights at {airport.city}</span>
              <span className="mt-1 block text-[14px] leading-snug text-mirror-light">
                {facts.length ? `${facts.join(', ')}.` : 'What is flying, as tracking data sees it.'} Find any flight by its number.
              </span>
            </span>
            <ArrowRight aria-hidden="true" className="size-5 flex-none text-signal transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
        )}
        {hotels && (
          <Link to={town ? `/hotels?place=${town.id}#hotel-search` : '/hotels#hotel-search'} data-track="travel:hotels" className="group flex min-w-0 items-center gap-5 rounded-[10px] border border-rule-strong bg-white px-5 py-5 transition-colors duration-150 hover:border-ink sm:px-6">
            <BedDouble aria-hidden="true" className="size-11 flex-none text-signal-deep" strokeWidth={1.5} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[12.5px] text-muted"><AdTag className="text-[9.5px]">Commercial</AdTag> Rates from {hotels.credit?.name}</span>
              <span className="mt-1 block text-[21px] font-bold leading-tight tracking-[-0.025em] sm:text-[24px]">Find a hotel{town ? ` in ${town.city}` : ''}</span>
              <span className="mt-1 block text-[14px] leading-snug text-muted">Real prices for your dates, in {TOWNS.length} towns. A booking earns MirrorActu a commission.</span>
            </span>
            <ArrowRight aria-hidden="true" className="size-5 flex-none text-signal-deep transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
        )}
      </Container>
    </section>
  )
}
