/**
 * A quick check of the Flights logic, with answers shaped like OpenSky's and Travelpayouts' real
 * ones (December 2026). No network, no database.
 *
 *   cd server && npx tsx src/flights/check.ts
 */
import assert from 'node:assert/strict'

import { AIRLINES, AIRPORTS, HOME, PLACES, airlineFor, airportByIata, airportFor, editionsWithoutAirport, placeFor, publicAirport } from './airports'
import { aggregateAirlines, aggregateRoutes, boxArea, boxFor, deriveMovements, distanceKm, flightMovements, isQuiet, nearestAirports, overhead, paceSeconds, standInPace, STAND_IN_HOME_S, STAND_IN_HOME_EMPTY_S } from './derive'
import { parseAircraft } from './adsblol'
import { mapTravelpayouts } from './fares'
import { AIRLINE_IATA, isCallsign, middleTime, planSearch, routeOf, timetableMatches, usualOf } from './flight'
import { adbTime, aerodatabox, callsignOf, mapAeroDataBox, withObserved } from './timetable'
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

// The stand-in's few hundred requests a day go where readers are (270 for positions without a key).
assert.equal(standInPace({ home: true, empty: false, others: 0, left: 270, secondsLeft: 86400 }), STAND_IN_HOME_S, 'Kigali on the stand-in: every 20 minutes')
assert.equal(standInPace({ home: true, empty: true, others: 3, left: 5, secondsLeft: 600 }), STAND_IN_HOME_EMPTY_S, 'Kigali unheard: once an hour, whatever else is open')
assert.ok(24 * 3600 / STAND_IN_HOME_S <= 270 * 0.3, 'Kigali never takes more than three tenths of the stand-in positions budget')
assert.equal(standInPace({ home: false, empty: false, others: 1, left: 270, secondsLeft: 86400 }), Math.ceil(86400 / (270 - 72)), 'one open board all day: about every 7 minutes')
assert.equal(standInPace({ home: false, empty: false, others: 1, left: 200, secondsLeft: 3600 }), 240, 'plenty left late in the day: the minimum, every 4 minutes')
assert.equal(standInPace({ home: false, empty: false, others: 6, left: 20, secondsLeft: 43200 }), 1800, 'little left: an open board is still refreshed every 30 minutes, until the budget itself says stop')
assert.equal(standInPace({ home: false, empty: false, others: 0, left: 0, secondsLeft: 10 }), 1800, 'nothing left: no division by zero')
{
  // A whole day with three boards open throughout never plans more than the budget.
  let left = 270, t = 0, used = 0
  const next = [0, 0, 0]
  let home = 0
  while (t < 86400 && left > 0) {
    if (t >= home) { left--; used++; home = t + STAND_IN_HOME_S }
    for (let i = 0; i < 3 && left > 0; i++) if (t >= next[i]) { left--; used++; next[i] = t + standInPace({ home: false, empty: false, others: 3, left, secondsLeft: 86400 - t }) }
    t += 15
  }
  assert.ok(t >= 86400 - 1800, `three open boards and Kigali last the day on the stand-in (ran out at ${Math.round(t / 3600)} h, ${used} used)`)
}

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

/* ---------- adsb.lol, the stand-in ---------- */

const lol = parseAircraft({
  now: 1798334216000,
  ac: [
    { hex: 'a44962', flight: 'UAL2127 ', r: 'N37547', t: 'B39M', alt_baro: 18275, alt_geom: 18375, gs: 362.6, track: 259.03, baro_rate: 1472, lat: 40.815262, lon: -75.042664, seen_pos: 0, seen: 0 },
    { hex: '43bff8', alt_baro: 'ground', gs: 1.8, lat: 51.1567, lon: -0.1776, seen_pos: 2 },
    { hex: '~2a0f31', flight: 'TISB1', lat: 1, lon: 1 },
    { hex: '4ca810', flight: 'RYR23EF ' },
  ],
})
assert.equal(lol.length, 2, 'no position, or not a real address: left out')
assert.equal(lol[0].callsign, 'UAL2127')
assert.equal(lol[0].registration, 'N37547')
assert.equal(lol[0].type, 'B39M')
assert.ok(Math.abs(lol[0].baroAltitude! - 5570.2) < 1, 'feet to metres')
assert.ok(Math.abs(lol[0].velocity! - 186.5) < 0.5, 'knots to m/s')
assert.ok(Math.abs(lol[0].verticalRate! - 7.48) < 0.05, 'feet a minute to m/s')
assert.equal(lol[1].onGround, true)
assert.equal(lol[1].timePosition, 1798334214)
assert.deepEqual(parseAircraft({}), [])
const seenNear = overhead({ ...AIRPORTS[0], lat: 40.8, lon: -75 }, lol)
assert.equal(seenNear[0].registration, 'N37547', 'registration and type are passed on when the source sends them')
assert.ok(!('registration' in overhead(AIRPORTS[0], parseStates({ states: [['abc123', 'RWD1', 'Rwanda', 1, 1, AIRPORTS[0].lon, AIRPORTS[0].lat, 3000, false, 100, 90, 0, null, 3000]] }))[0]), 'and never invented when it does not')

/* ---------- Finding one flight ---------- */

assert.equal(planSearch('a'), null)
assert.deepEqual(planSearch('RWD464')!.callsigns, ['RWD464%'])
assert.ok(planSearch('wb 464')!.callsigns.includes('RWD464%'), 'a flight number becomes the airline\'s callsign')
assert.ok(planSearch('WB0464')!.callsigns.includes('RWD464%'))
assert.ok(planSearch('KQ')!.callsigns.includes('KQA%'))
assert.ok(planSearch('rwandair')!.callsigns.includes('RWD%'))
assert.ok(planSearch('Nairobi')!.places.includes('HKJK'))
assert.ok(planSearch('nbo')!.places.includes('HKJK'))
assert.ok(planSearch('yaounde')!.places.length > 0 || planSearch('douala')!.places.includes('FKKD'))
assert.ok(planSearch('100%_')!.callsigns.every((c) => !/[^\\][%_]./.test(c)), 'LIKE wildcards a reader types are escaped')
for (const [iata, icao] of Object.entries(AIRLINE_IATA)) {
  assert.match(iata, /^[A-Z0-9]{2}$/)
  assert.ok(AIRLINES[icao], `${iata} → ${icao} is an airline we name`)
}
assert.equal(new Set(Object.values(AIRLINE_IATA)).size, Object.keys(AIRLINE_IATA).length)
assert.ok(isCallsign('RWD464') && !isCallsign('RWD 464') && !isCallsign('x'))

const kglPlace = { icao: 'HRYR', iata: 'KGL', city: 'Kigali', country: 'RW', tz: 'Africa/Kigali' }
const nbo = { icao: 'HKJK', iata: 'NBO', city: 'Nairobi', country: 'KE' }
const seenAt = (day: number, hhmm: string, kind: 'departure' | 'arrival' = 'departure', other: typeof nbo | null = nbo) => ({ kind, airport: kglPlace, other, at: `2026-12-${String(day).padStart(2, '0')}T${hhmm}:00Z`, icao24: 'abc123' })
// Kigali is UTC+2: 12:20 UTC is 14:20 there.
const tenDays = [seenAt(26, '12:25'), seenAt(25, '12:20'), seenAt(24, '12:10', 'departure', null), seenAt(24, '18:00', 'arrival')]
assert.deepEqual(usualOf(tenDays), [{ kind: 'departure', airport: { icao: 'HRYR', iata: 'KGL', city: 'Kigali', country: 'RW' }, days: 3, around: '14:20' }], 'three days or more, the middle time, local')
assert.deepEqual(usualOf(tenDays.slice(0, 2)), [], 'two days is not a pattern')
assert.equal(middleTime([new Date('2026-12-24T21:50:00Z'), new Date('2026-12-25T22:10:00Z'), new Date('2026-12-26T22:05:00Z')], 'Africa/Kigali'), '00:05', 'either side of midnight')
assert.deepEqual(routeOf(tenDays), { from: { icao: 'HRYR', iata: 'KGL', city: 'Kigali', country: 'RW' }, to: nbo })
assert.deepEqual(routeOf([seenAt(24, '18:00', 'arrival', null)])!.from, null, 'an end the data did not name stays unnamed')
assert.equal(routeOf([]), null)

/* ---------- The timetable (AeroDataBox) ---------- */

const leg = (icao: string, iata: string, city: string, cc: string, over: Record<string, unknown> = {}) => ({ airport: { icao, iata, name: `${city} International`, shortName: city, municipalityName: city, countryCode: cc, timeZone: 'Africa/Kigali' }, quality: ['Basic'], ...over })
const adb = mapAeroDataBox({
  departures: [
    // A timetable-only airport (Kigali): the "revised" time repeats the planned one and the status is Unknown.
    { number: 'WB 464', status: 'Unknown', codeshareStatus: 'IsOperator', isCargo: false, airline: { name: 'RwandAir', iata: 'WB', icao: 'RWD' }, aircraft: { model: 'Boeing 737-800' },
      departure: leg('HRYR', 'KGL', 'Kigali', 'RW', { scheduledTime: { utc: '2026-12-27 12:20Z', local: '2026-12-27 14:20+02:00' }, revisedTime: { utc: '2026-12-27 12:20Z', local: '2026-12-27 14:20+02:00' }, terminal: '1' }),
      arrival: leg('HKJK', 'NBO', 'Nairobi', 'KE', { scheduledTime: { utc: '2026-12-27 13:50Z', local: '2026-12-27 16:50+03:00' } }) },
    { number: 'KQ 4464', status: 'Unknown', codeshareStatus: 'IsCodeshared', airline: { name: 'Kenya Airways', iata: 'KQ', icao: 'KQA' }, departure: leg('HRYR', 'KGL', 'Kigali', 'RW', { scheduledTime: { utc: '2026-12-27 12:20Z' } }), arrival: leg('HKJK', 'NBO', 'Nairobi', 'KE') },
    { status: 'Unknown', departure: leg('HRYR', 'KGL', 'Kigali', 'RW', { scheduledTime: { utc: '2026-12-27 09:00Z' } }) },
    { number: 'XX 1', status: 'Unknown', departure: leg('HRYR', 'KGL', 'Kigali', 'RW') },
  ],
  arrivals: [
    // An airport followed live: status, a revised time, the gate and the belt.
    { number: 'BA 117', callSign: 'baw117', status: 'Delayed', codeshareStatus: 'IsOperator', airline: { name: 'British Airways', iata: 'BA', icao: 'BAW' }, aircraft: { reg: 'G-XWBA', modeS: '4074B6', model: 'Airbus A350-1000' },
      arrival: leg('KJFK', 'JFK', 'New York', 'US', { scheduledTime: { utc: '2026-12-27 15:00Z' }, revisedTime: { utc: '2026-12-27 15:42Z' }, runwayTime: { utc: '2026-12-27 15:36Z' }, terminal: '8', gate: 'B22', baggageBelt: '4', checkInDesk: 'ZZ', quality: ['Basic', 'Live'] }),
      departure: leg('EGLL', 'LHR', 'London', 'GB') },
    // Without withLeg the other airport comes under `movement`.
    { number: 'QR 1387', status: 'Bogus', movement: leg('OTHH', 'DOH', 'Doha', 'QA', { scheduledTime: { utc: '2026-12-27 05:10Z' } }) },
  ],
})
assert.deepEqual(adb.departures.map((f) => f.number), ['WB 464', 'KQ 4464'], 'no flight number, or no time: left out')
const wb = adb.departures[0]
assert.equal(wb.scheduled, '2026-12-27T12:20:00.000Z')
assert.equal(wb.revised, null, 'no live data: the repeated time is not a revision')
assert.equal(wb.delayMin, null)
assert.equal(wb.live, false)
assert.equal(wb.status, 'Unknown')
assert.equal(wb.gate, null, 'a field the provider did not send stays empty')
assert.equal(wb.terminal, '1')
assert.deepEqual(wb.other, { icao: 'HKJK', iata: 'NBO', city: 'Nairobi', country: 'KE' })
assert.equal(wb.aircraft?.model, 'Boeing 737-800')
assert.equal(adb.departures[1].codeshare, true)
const ba = adb.arrivals.find((f) => f.number === 'BA 117')!
assert.equal(ba.live, true)
assert.equal(ba.delayMin, 42)
assert.equal(ba.runway, '2026-12-27T15:36:00.000Z')
assert.equal(ba.gate, 'B22')
assert.equal(ba.baggageBelt, '4')
assert.equal(ba.checkInDesk, null, 'check-in desks belong to departures')
assert.equal(ba.callsign, 'BAW117')
assert.equal(ba.other?.city, 'London')
const qr = adb.arrivals.find((f) => f.number === 'QR 1387')!
assert.equal(qr.other?.city, 'Doha')
assert.equal(qr.status, 'Unknown', 'a status word that is not theirs is not passed on')
assert.deepEqual(mapAeroDataBox(null), { departures: [], arrivals: [] })
assert.equal(adbTime({ utc: 'soon' }), null)
assert.equal(adbTime({ utc: '2026-12-27T12:20:00Z' }), '2026-12-27T12:20:00.000Z')

assert.equal(callsignOf(wb), 'RWD464', 'the airline\'s ICAO code and the number\'s digits')
assert.equal(callsignOf(ba), 'BAW117', 'the provider\'s own callsign first')
assert.equal(callsignOf({ callsign: null, number: 'WB 0464', airline: { name: 'RwandAir', iata: 'WB', icao: 'RWD' } }), 'RWD464')
assert.equal(callsignOf({ callsign: null, number: 'WB 464', airline: null }), null)
const tracked = [{ kind: 'departure', callsign: 'RWD464 ', at: new Date('2026-12-27T12:34:00Z') }, { kind: 'arrival', callsign: 'RWD464', at: new Date('2026-12-27T12:00:00Z') }, { kind: 'departure', callsign: 'RWD464', at: new Date('2026-12-26T12:31:00Z') }]
assert.equal(withObserved(wb, 'departure', tracked).observedAt, '2026-12-27T12:34:00.000Z', 'the same callsign and direction, near its time')
assert.equal(withObserved(wb, 'departure', tracked.slice(1)).observedAt, undefined, 'yesterday\'s flight is not today\'s')
assert.equal(aerodatabox.cost, 2, 'FIDS is a TIER 2 endpoint: 2 units')
assert.equal(aerodatabox.configured(), false, 'off without a key')

const rowAt = (f: (typeof adb.departures)[number], kind: 'departure' | 'arrival') => ({ ...f, kind, airport: kglPlace })
const table = [...adb.departures.map((f) => rowAt(f, "departure")), ...adb.arrivals.map((f) => rowAt(f, "arrival"))]
const find = (words: string) => timetableMatches(table, words, planSearch(words) ?? { callsigns: [], places: [] }).map((f) => f.number)
assert.deepEqual(find('WB464'), ['WB 464'], 'the number on the ticket')
assert.deepEqual(find('wb 464'), ['WB 464'])
assert.deepEqual(find('RWD464'), ['WB 464'], 'or the callsign')
assert.ok(find('Nairobi').includes('WB 464'), 'or the city at the other end')
assert.ok(find('british').includes('BA 117'), 'or the airline')
assert.deepEqual(find('ZZ999'), [])

console.log(`Flights check passed: ${AIRPORTS.length} airports, ${PLACES.length} places, ${Object.keys(AIRLINES).length} airlines.`)
