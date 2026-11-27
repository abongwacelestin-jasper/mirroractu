/**
 * A quick check of the TVmaze parser and the "tonight" slice, with answers shaped like TVmaze's
 * real ones (November 2026). No network, no database.
 *
 *   cd server && npx tsx src/tv/check.ts
 *   cd server && npx tsx src/tv/check.ts saved-answer.json broadcast GB    # also parse a saved answer
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { ZONE, parseSchedule, streaming, tonight } from './tvmaze'

const net = (name: string, tz: string) => ({ id: 1, name, country: { code: 'GB', timezone: tz } })
const ep = (id: number, airtime: string, airstamp: string, show: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id, url: `https://www.tvmaze.com/episodes/${id}/x`, name: `Episode ${id}`, season: 1, number: id, airtime, airstamp, image: null, show, ...extra,
})
const show = (id: number, name: string, type: string, network: unknown, webChannel: unknown = null) => ({
  id, url: `https://www.tvmaze.com/shows/${id}/x`, name, type, genres: ['Comedy'], network, webChannel,
  image: { medium: `https://static.tvmaze.com/uploads/images/medium_portrait/1/${id}.jpg` },
})

const gb = parseSchedule(
  [
    ep(1, '21:00', '2026-11-27T21:00:00+00:00', show(10, 'Have I Got News for You', 'Panel Show', net('BBC One', 'Europe/London'))),
    ep(2, '18:55', '2026-11-27T18:55:00+00:00', show(11, '5 News at 18.55', 'News', net('5', 'Europe/London'))),
    ep(3, '06:00', '2026-11-27T06:00:00+00:00', show(12, 'Mandy', 'Scripted', null, { id: 26, name: 'BBC iPlayer' })),
    ep(4, '19:30', '2026-11-27T19:30:00+00:00', show(13, 'Naturewatch', 'Documentary', net('BBC Two', 'Europe/London'))),
    ep(5, '22:30', '2026-11-27T22:30:00+00:00', show(13, 'Naturewatch', 'Documentary', net('BBC Two', 'Europe/London'))),
    ep(6, '16:00', '2026-11-27T16:00:00+00:00', show(14, 'Deal or No Deal', 'Game Show', net('ITV1', 'Europe/London'))),
    { id: 7, show: { name: 'broken' } },
  ],
  'broadcast',
  ZONE.GB
)
// The web release in the broadcast answer and the malformed entry are skipped.
assert.deepEqual(gb.map((l) => l.id), [6, 2, 4, 1, 5])
assert.equal(gb[0].channel, 'ITV1')
assert.equal(gb[0].image, 'https://static.tvmaze.com/uploads/images/medium_portrait/1/14.jpg')
// Tonight: 18:00 onwards, no bulletins, each show once.
assert.deepEqual(tonight(gb).map((l) => [l.time, l.channel, l.show]), [
  ['19:30', 'BBC Two', 'Naturewatch'],
  ['21:00', 'BBC One', 'Have I Got News for You'],
])

// Local time comes from the airstamp, in the edition's zone (Paris is UTC+1 in November).
const fr = parseSchedule([ep(8, '21:00', '2026-11-27T20:00:00+00:00', show(15, 'Astrid et Raphaëlle', 'Scripted', net('France 2', 'Europe/Paris')))], 'broadcast', ZONE.FR)
assert.equal(fr[0].time, '21:00')
assert.equal(ZONE.US, 'America/New_York')

// Web answers keep the show under _embedded; a release with no time has time null and goes last.
const web = parseSchedule(
  [
    { ...ep(9, '', '2026-11-27T12:00:00+00:00', undefined as any), show: undefined, _embedded: { show: show(16, 'A Ghost Story for Christmas', 'Scripted', null, { id: 26, name: 'BBC iPlayer' }) } },
    { ...ep(10, '06:00', '2026-11-27T06:00:00+00:00', undefined as any), show: undefined, _embedded: { show: show(12, 'Mandy', 'Scripted', null, { id: 26, name: 'BBC iPlayer' }) } },
  ],
  'web',
  ZONE.GB
)
assert.deepEqual(streaming(web).map((l) => [l.time, l.show, l.channel]), [
  ['06:00', 'Mandy', 'BBC iPlayer'],
  [null, 'A Ghost Story for Christmas', 'BBC iPlayer'],
])
assert.throws(() => parseSchedule({ error: 'x' }, 'web', ZONE.GB))

const [file, kind, country] = process.argv.slice(2)
if (file) {
  const rows = parseSchedule(JSON.parse(readFileSync(file, 'utf8')), kind === 'web' ? 'web' : 'broadcast', ZONE[country ?? 'GB'] ?? 'UTC')
  const pick = kind === 'web' ? streaming(rows) : tonight(rows)
  console.log(`${rows.length} listings parsed, ${pick.length} shown:`)
  for (const l of pick) console.log(`  ${l.time ?? '--:--'}  ${l.channel.padEnd(16)} ${l.show}${l.episode ? ` · ${l.episode}` : ''}${l.image ? '' : '  (no image)'}`)
}
console.log('TV checks passed')
