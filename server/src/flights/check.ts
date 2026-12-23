/**
 * A quick check of the Flights logic, with answers shaped like OpenSky's and Travelpayouts' real
 * ones (December 2026). No network, no database.
 *
 *   cd server && npx tsx src/flights/check.ts
 */
import assert from 'node:assert/strict'

import { AIRLINES, AIRPORTS, HOME, PLACES, airlineFor, airportByIata, airportFor, editionsWithoutAirport, placeFor, publicAirport } from './airports'
import { aggregateAirlines, aggregateRoutes, boxArea, boxFor, deriveMovements, distanceKm, flightMovements, isQuiet, nearestAirports, overhead, paceSeconds } from './derive'
import { mapTravelpayouts } from './fares'
import { parseFlights, parseStates, type State } from './opensky'

/* ---------- Airports and airlines ---------- */

assert.equal(AIRPORTS[0].icao, HOME)
assert.deepEqual(editionsWithoutAirport(), [], 'every edition has an airport')
for (const a of AIRPORTS) {
  assert.match(a.icao, /^[A-Z]{4}$/)
  assert.match(a.iata ?? '', /^[A-Z]{3}$/)
  assert.ok(Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180, a.icao)
  assert.ok(Intl.DateTimeFormat(undefined, { timeZone: a.tz }), a.tz)
  // OpenSky charges 1 credit for a box of 25 square degrees or less.
  assert.ok(boxArea(boxFor(a)) <= 25, `${a.icao} box ${boxArea(boxFor(a)).toFixed(1)} sq°`)
}
const codes = [...AIRPORTS.map((a) => a.icao), ...PLACES.map((p) => p.icao)]
assert.equal(new Set(codes).size, codes.length, 'no airport listed twice')
for (const k of Object.keys(AIRLINES)) assert.match(k, /^[A-Z]{3}$/)
assert.ok(!('elev' in publicAirport(AIRPORTS[0])))
assert.equal(airportFor('hryr')?.iata, 'KGL')
assert.equal(airportByIata('kgl')?.icao, 'HRYR')
assert.equal(placeFor('OTHH')?.city, 'Doha')
assert.equal(placeFor('ZZZZ'), null)

assert.deepEqual(airlineFor('RWD464  '), { icao: 'RWD', name: 'RwandAir' })
assert.deepEqual(airlineFor('KQA2AB'), { icao: 'KQA', name: 'Kenya Airways' })
assert.equal(airlineFor('ETH'), null, 'a bare prefix is not a flight')
assert.equal(airlineFor('5YKQA'), null, 'a registration is not an airline')
assert.equal(airlineFor('GABCD'), null)
assert.equal(airlineFor('XYZ123'), null, 'an unknown prefix shows no airline')
assert.equal(airlineFor(null), null)

/* ---------- OpenSky answers ---------- */

const kgl = airportFor('HRYR')!
const sv = (icao24: string, callsign: string, lat: number, lon: number, baro: number | null, onGround: boolean, track: number, vr: number) =>
  [icao24, callsign, 'Rwanda', 1798035800, 1798035805, lon, lat, baro, onGround, 80, track, vr, null, baro, null, false, 0]
const states = parseStates({
  time: 1798035810,
  states: [
    // Climbing out of Kigali towards the east (the runway runs roughly east-west), 8 km east.
    sv('04c1a2', 'RWD464  ', -1.9686, 30.2115, 2100, false, 95, 8),
    // Descending towards Kigali from the west, 20 km out.
    sv('04c1a3', 'KQA442  ', -1.98, 29.96, 2600, false, 85, -5),
    // Cruising high overhead: neither.
    sv('06a0b1', 'QTR1361 ', -1.7, 30.4, 11000, false, 160, 0),
    // On the ground at the terminal.
    sv('04c1a4', 'RWD101  ', -1.9675, 30.139, null, true, 0, 0),
    // Far away (Entebbe): not overhead Kigali.
    sv('4ca123', 'UGD301  ', 0.04, 32.44, 3000, false, 200, -4),
    ['bad'],
  ],
})
assert.equal(states.length, 5)
assert.equal(states[0].callsign, 'RWD464')
assert.equal(parseStates({ time: 1, states: null }).length, 0, 'no aircraft is an empty list')

const over = overhead(kgl, states)
assert.equal(over.length, 4, 'Entebbe is 290 km away')
assert.equal(over[0].icao24, '04c1a4', 'nearest first')
assert.equal(over[0].altitude, 0)
assert.equal(over.find((a) => a.icao24 === '06a0b1')?.airline?.name, 'Qatar Airways')
assert.ok(distanceKm(kgl, { lat: 0.0424, lon: 32.4435 }) > 250)

const once = deriveMovements(kgl, null, states)
assert.deepEqual(once.map((m) => `${m.kind}:${m.callsign}`).sort(), ['arrival:KQA442', 'departure:RWD464'])
assert.ok(once.every((m) => m.source === 'observed' && m.other === null), 'positions never name the other airport')

// The aircraft at the terminal is airborne the next time: a departure. One that was descending is now on the ground: an arrival.
const later: State[] = [
  { ...states[3], onGround: false, baroAltitude: 1700, verticalRate: 6, trueTrack: 275, lon: 30.12 },
  { ...states[1], onGround: true, lat: -1.968, lon: 30.13, baroAltitude: null, verticalRate: 0 },
]
const twice = deriveMovements(kgl, states, later)
assert.deepEqual(twice.map((m) => `${m.kind}:${m.callsign}`).sort(), ['arrival:KQA442', 'departure:RWD101'])

const near = { estDepartureAirportHorizDistance: 1200, estDepartureAirportVertDistance: 40, estArrivalAirportHorizDistance: 2500, estArrivalAirportVertDistance: 90 }
const flights = parseFlights([
  { icao24: '04C1A2', firstSeen: 1798020000, lastSeen: 1798026000, estDepartureAirport: 'HRYR', estArrivalAirport: 'HKJK', callsign: 'RWD464  ', ...near },
  { icao24: '04c1a5', firstSeen: 1798021000, lastSeen: 1798035000, estDepartureAirport: 'HRYR', estArrivalAirport: null, callsign: 'RWD300  ', ...near },
  { icao24: '04c1a6', firstSeen: 1798022000, lastSeen: 1798023000, estDepartureAirport: 'HRYR', estArrivalAirport: 'HRYR', callsign: null, ...near },
  // Lost from coverage at cruise height near Entebbe: OpenSky's estimate is a guess, not shown.
  { icao24: '04c1a7', firstSeen: 1798022000, lastSeen: 1798025000, estDepartureAirport: 'HRYR', estArrivalAirport: 'HUEN', callsign: 'RWD440', ...near, estArrivalAirportHorizDistance: 30000, estArrivalAirportVertDistance: 10500 },
  { icao24: 'x', firstSeen: null },
])
assert.equal(flights.length, 4)
const deps = flightMovements('HRYR', 'departure', flights)
assert.equal(deps[0].icao24, '04c1a2')
assert.equal(deps[0].other, 'HKJK')
assert.equal(deps[0].at.toISOString(), new Date(1798020000 * 1000).toISOString(), 'departures at firstSeen')
assert.equal(deps[2].other, null, 'a circuit has no other end')
assert.equal(deps[3].other, null, 'an end guessed at cruise height is not named')
const arrs = flightMovements('HKJK', 'arrival', flights)
assert.equal(arrs.length, 1)
assert.equal(arrs[0].other, 'HRYR')
assert.equal(arrs[0].at.getTime(), 1798026000 * 1000, 'arrivals at lastSeen')

/* ---------- Aggregates ---------- */

const week = [
  { kind: 'departure', callsign: 'RWD464', other: 'HKJK' },
  { kind: 'departure', callsign: 'KQA443', other: 'HKJK' },
  { kind: 'departure', callsign: 'RWD300', other: 'OTHH' },
  { kind: 'departure', callsign: 'RWD302', other: null },
  { kind: 'departure', callsign: 'RWD303', other: 'ZZZZ' },
  { kind: 'arrival', callsign: 'ETH812', other: 'HAAB' },
  { kind: 'arrival', callsign: '5YKQA', other: null },
]
const airlines = aggregateAirlines(week)
assert.deepEqual(airlines.map((a) => `${a.icao}:${a.movements}`), ['RWD:4', 'ETH:1', 'KQA:1'])
const routes = aggregateRoutes(week)
assert.deepEqual(routes.map((r) => `${r.other.icao}:${r.flights}`), ['HKJK:2', 'OTHH:1'], 'departures only, named ends only')
assert.deepEqual(routes[0].airlines, ['Kenya Airways', 'RwandAir'])

assert.equal(paceSeconds(1, 380, 1, 1, 240), 240, 'Kigali alone: the minimum')
assert.equal(paceSeconds(5, 380, 1, 1, 240), Math.ceil((5 * 86400) / 380))
assert.equal(paceSeconds(1, 360, 30, 2, 3 * 3600), 4 * 3600, 'anonymous flights for Kigali: every 4 hours')

/* ---------- Fares ---------- */

const names = {
  cities: new Map([
    ['NBO', { code: 'NBO', name: 'Nairobi', country_code: 'KE' }],
    ['DXB', { code: 'DXB', name: 'Dubai', country_code: 'AE' }],
  ]),
  airlines: new Map([['WB', 'RwandAir'], ['KQ', 'Kenya Airways']]),
}
const at = new Date('2026-12-23T12:00:00Z')
const fares = mapTravelpayouts(
  {
    success: true,
    currency: 'usd',
    data: [
      { origin: 'KGL', destination: 'DXB', origin_airport: 'KGL', destination_airport: 'DXB', price: 412, airline: 'WB', flight_number: '302', departure_at: '2027-01-14T01:25:00+02:00', transfers: 0, link: '/search/KGL1401DXB1?t=WB' },
      { origin: 'KGL', destination: 'NBO', origin_airport: 'KGL', destination_airport: 'NBO', price: 189, airline: 'KQ', departure_at: '2027-01-09T07:40:00+02:00', transfers: 0, link: '/search/KGL0901NBO1?t=KQ' },
      { origin: 'KGL', destination: 'NBO', destination_airport: 'NBO', price: 250, airline: 'WB', link: '/search/x' },
      { origin: 'KGL', destination: 'XXX', price: 99, link: '/search/y' },
      { origin: 'KGL', destination: 'DXB', price: 0, link: '/search/z' },
      { origin: 'KGL', destination: 'DXB', price: 300 },
    ],
  },
  names,
  'm123',
  'usd',
  at
)
assert.equal(fares.length, 2, 'unnamed places, zero prices, missing links and repeats are left out')
assert.equal(fares[0].to.city, 'Nairobi')
assert.equal(fares[0].price, 189)
assert.equal(fares[0].currency, 'USD')
assert.equal(fares[0].airline, 'Kenya Airways')
assert.equal(fares[0].departDate, '2027-01-09')
assert.equal(fares[0].stops, 0)
assert.equal(fares[0].foundAt, at.toISOString())
assert.equal(new URL(fares[0].url).hostname, 'www.aviasales.com')
assert.equal(new URL(fares[0].url).searchParams.get('marker'), 'm123')
assert.equal(new URL(fares[0].url).searchParams.get('t'), 'KQ')
assert.deepEqual(mapTravelpayouts({ success: false, data: [] }, names, '', 'usd', at), [])
assert.deepEqual(mapTravelpayouts(null, names, '', 'usd', at), [])

/* ---------- Coverage ---------- */

const H = 3600000
const t0 = Date.parse('2026-12-23T12:00:00Z')
const ago = (h: number) => new Date(t0 - h * H)
assert.equal(isQuiet({ watchedSince: null, seenAt: null, emptyLooks: 0 }, t0), false, 'never looked at: not called quiet')
assert.equal(isQuiet({ watchedSince: ago(2), seenAt: null, emptyLooks: 20 }, t0), false, 'two hours is not a long time')
assert.equal(isQuiet({ watchedSince: ago(30), seenAt: null, emptyLooks: 2 }, t0), false, 'two looks are not enough to say')
assert.equal(isQuiet({ watchedSince: ago(30), seenAt: null, emptyLooks: 40 }, t0), true)
assert.equal(isQuiet({ watchedSince: ago(90), seenAt: ago(1), emptyLooks: 9 }, t0), false, 'seen an hour ago')
assert.equal(isQuiet({ watchedSince: ago(90), seenAt: ago(40), emptyLooks: 9 }, t0), true)
const fromKigali = nearestAirports(kgl, AIRPORTS)
assert.deepEqual(fromKigali.slice(0, 3).map((a) => a.icao), ['FZNA', 'HRZA', 'HBBA'], 'Goma, Kamembe and Bujumbura are nearest Kigali')
assert.ok(!fromKigali.some((a) => a.icao === 'HRYR' || a.km > 1500))
assert.equal(nearestAirports(kgl, AIRPORTS.filter((a) => ['HUEN', 'HKJK', 'EGLL'].includes(a.icao)))[0].icao, 'HUEN')
assert.equal(new Set(AIRPORTS.map((a) => a.iata)).size, AIRPORTS.length, 'no IATA code twice')

console.log(`Flights check passed: ${AIRPORTS.length} airports, ${PLACES.length} places, ${Object.keys(AIRLINES).length} airlines.`)
