/**
 * A quick check of the MET Norway parser, the summary and the city table. No network, no database.
 *
 *   cd server && npx tsx src/weather/check.ts                 a built-in answer shaped like MET's
 *   cd server && npx tsx src/weather/check.ts kigali.json     also a real answer saved from api.met.no
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { COUNTRIES } from '../../../src/data/geo'
import { TOWNS, nearestTown, townNamed } from '../../../src/data/towns'
import { placeFromHeaders } from '../place'
import { LOCATIONS, editionsWithoutCity, locationFor, locationOf } from './locations'
import { parseForecast, round4, summarise } from './met'

/* Every edition but the international one has a city, with MET-ready coordinates and a real time zone. */
assert.deepEqual(editionsWithoutCity(), [])
assert.equal(locationFor('INT'), null)
assert.equal(locationFor('rw')?.city, 'Kigali')
assert.equal(LOCATIONS.length, TOWNS.length)
assert.equal(LOCATIONS.filter((l) => l.key === l.country).length, COUNTRIES.length - 1)
assert.equal(new Set(LOCATIONS.map((l) => l.key)).size, LOCATIONS.length, 'keys are unique')
assert.equal(locationFor('CM')?.city, 'Yaoundé')
assert.equal(locationOf('CM', 'cm-douala')?.city, 'Douala')
assert.equal(locationOf('CM', 'cm-yaounde')?.key, 'CM')
assert.equal(locationOf('CM', 'ke-mombasa')?.city, 'Yaoundé', 'a town of another country is ignored')
assert.equal(locationOf('CM', 'nonsense')?.city, 'Yaoundé')
assert.equal(locationOf('INT', 'cm-douala'), null)
for (const t of TOWNS) assert.ok(COUNTRIES.some((c) => c.code === t.country), t.id)
// No two towns of a list sit on top of each other (a typo in a coordinate would show here).
for (const t of TOWNS) assert.equal(nearestTown(t, 5)?.town.id, t.id, t.id)
assert.equal(townNamed('CM', 'NGAOUNDERE')?.id, 'cm-ngaoundere')

/* The reader's town from proxy headers: only what a header says, snapped to a listed town when near. */
assert.equal(placeFromHeaders({}), null)
assert.equal(placeFromHeaders({ 'cf-ipcountry': 'CM' }), null, 'a country alone names no town')
assert.deepEqual(placeFromHeaders({ 'cf-ipcountry': 'CM', 'cf-ipcity': 'Douala', 'cf-iplatitude': '4.05', 'cf-iplongitude': '9.70' }), { city: 'Douala', country: 'CM', lat: 4.0511, lon: 9.7679 })
assert.equal(placeFromHeaders({ 'x-vercel-ip-country': 'CI', 'x-vercel-ip-city': 'Bouak%C3%A9' })?.city, 'Bouaké', 'a listed town by name, without coordinates')
assert.deepEqual(placeFromHeaders({ 'cf-ipcountry': 'CM', 'cf-ipcity': 'Edea', 'cf-iplatitude': '3.80000', 'cf-iplongitude': '10.13333' }), { city: 'Edea', country: 'CM', lat: 3.8, lon: 10.1333 }, 'an unlisted town is kept as the header gave it')
assert.equal(placeFromHeaders({ 'cf-ipcountry': 'CM', 'cf-ipcity': 'Edea' }), null, 'an unlisted town without coordinates is no place')
assert.equal(placeFromHeaders({ 'cf-ipcountry': 'CM', 'cf-ipcity': '<b>x</b>', 'cf-iplatitude': '3.8', 'cf-iplongitude': '10.1' }), null)
assert.equal(placeFromHeaders({ 'cf-ipcountry': 'CM', 'cf-iplatitude': '4.05', 'cf-iplongitude': '9.70' }), null, 'coordinates alone name no town')
for (const l of LOCATIONS) {
  assert.equal(round4(l.lat), l.lat, `${l.city}: at most 4 decimals`)
  assert.equal(round4(l.lon), l.lon, `${l.city}: at most 4 decimals`)
  assert.ok(Math.abs(l.lat) <= 90 && Math.abs(l.lon) <= 180, l.city)
  assert.doesNotThrow(() => new Intl.DateTimeFormat('en', { timeZone: l.tz }), l.tz)
}

/* A built-in answer: hourly for two days from 06:00 UTC on 27 November 2026, then six-hourly. */
const start = Date.UTC(2026, 10, 27, 6)
const steps: any[] = []
for (let h = 0; h < 120; h += h < 48 ? 1 : 6) {
  const temp = 20 + 5 * Math.sin(((h - 6) / 24) * 2 * Math.PI)
  const data: any = { instant: { details: { air_temperature: Math.round(temp * 10) / 10, wind_speed: 2.4 } }, next_6_hours: { summary: { symbol_code: h % 24 < 12 ? 'rainshowers_day' : 'cloudy' }, details: { precipitation_amount: 1.2 } } }
  if (h < 48) data.next_1_hours = { summary: { symbol_code: 'partlycloudy_day' }, details: { precipitation_amount: 0.3 } }
  steps.push({ time: new Date(start + h * 3600000).toISOString().replace('.000Z', 'Z'), data })
}
steps.push({ time: 'nonsense', data: {} })
const f = parseForecast({ type: 'Feature', properties: { meta: { updated_at: '2026-11-27T05:40:12Z' }, timeseries: steps } }, start)
assert.equal(f.updatedAt, '2026-11-27T05:40:12Z')
assert.equal(f.points[0].s1, 'partlycloudy_day')
assert.equal(f.points[0].p1, 0.3)
assert.throws(() => parseForecast({ properties: {} }))

const at = start + 90 * 60000 // 07:30 UTC, 09:30 in Kigali
const s = summarise(f, 'Africa/Kigali', at)
assert.equal(s.now?.at, '2026-11-27T07:00:00.000Z')
assert.equal(s.now?.symbol, 'partlycloudy_day')
assert.equal(s.now?.wind, 2.4)
assert.equal(s.now?.precipNextHour, 0.3)
assert.deepEqual(s.days.map((d) => d.date), ['2026-11-28', '2026-11-29', '2026-11-30'])
for (const d of s.days) assert.ok(d.min <= d.max && d.symbol, JSON.stringify(d))
// Long after the forecast's start, "now" is gone rather than wrong.
assert.equal(summarise(f, 'Africa/Kigali', start + 10 * 86400000).now, null)

/* A real answer, if one was given. */
const file = process.argv[2]
if (file) {
  const real = parseForecast(JSON.parse(readFileSync(file, 'utf8')))
  const r = summarise(real, 'Africa/Kigali')
  assert.ok(real.points.length > 40 && r.days.length === 3)
  console.log(`Real answer: ${real.points.length} steps, model run ${real.updatedAt}`)
  console.log('now', r.now)
  console.log('days', r.days)
}

console.log('Weather checks passed')
