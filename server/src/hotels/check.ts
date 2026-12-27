/**
 * A quick check of the hotel search's logic, with answers shaped like the ones in LiteAPI's
 * documentation (December 2026). No network, no key.
 *
 *   cd server && npx tsx src/hotels/check.ts
 */
import assert from 'node:assert/strict'

import { bookingUrl, mapHotel, mapRates, occupancies, type Stay } from './liteapi'
import { detailKey, detailKeyOk, stayOf } from './routes'

const stay: Stay = { city: 'Kigali', country: 'RW', checkin: '2027-01-26', checkout: '2027-01-28', adults: 2, children: [], rooms: 1 }

/* ---------- Guests and rooms ---------- */

assert.deepEqual(occupancies(stay), [{ adults: 2, children: [] }])
assert.deepEqual(occupancies({ adults: 5, children: [8, 6, 2], rooms: 2 }), [{ adults: 3, children: [8, 2] }, { adults: 2, children: [6] }])
assert.equal(occupancies({ adults: 1, children: [], rooms: 3 }).length, 1, 'never a room without an adult')

/* ---------- The hosted booking page ---------- */

const url = new URL(bookingUrl('mirroractu.nuitee.link', 'lp1897', stay, 'USD')!)
assert.equal(url.origin + url.pathname, 'https://mirroractu.nuitee.link/hotels/lp1897')
assert.equal(url.searchParams.get('occupancies'), 'W3siYWR1bHRzIjoyLCJjaGlsZHJlbiI6W119XQ==', 'two adults, as their documentation encodes it')
assert.equal(url.searchParams.get('checkin'), '2027-01-26')
assert.equal(bookingUrl('', 'lp1897', stay, 'USD'), null, 'no whitelabel set: no link')

/* ---------- Rates ---------- */

const rate = (over: Record<string, unknown> = {}) => ({
  name: 'Standard Room', boardName: 'Room Only',
  retailRate: { total: [{ amount: 163.66, currency: 'USD' }], taxesAndFees: [{ included: true, description: 'Taxes and fees', amount: 10.2, currency: 'USD' }, { included: false, description: 'Facility Fee', amount: 43.61, currency: 'USD' }] },
  cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: '2026-11-20 02:00:00', amount: 142.2, currency: 'USD', type: 'amount', timezone: 'GMT' }], refundableTag: 'NRFN' },
  ...over,
})
const answer = {
  data: [
    // Their examples show the price as an object; their schema says a list. Both must read.
    { hotelId: 'lp1', roomTypes: [{ offerId: 'o1', rates: [rate()], offerRetailRate: { amount: 163.66, currency: 'USD' }, suggestedSellingPrice: { amount: 191.52, currency: 'USD', source: 'booking.com' } }, { offerId: 'o2', rates: [rate()], offerRetailRate: { amount: 300, currency: 'USD' } }] },
    { hotelId: 'lp2', roomTypes: [{ offerId: 'o3', rates: [rate({ boardName: 'Breakfast Included', cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: '2027-01-24 12:00:00' }], refundableTag: 'RFN' }, retailRate: { total: [{ amount: 120, currency: 'USD' }], taxesAndFees: [] } })], offerRetailRate: [{ amount: 120, currency: 'USD' }], suggestedSellingPrice: [{ amount: 110, currency: 'USD' }] }] },
    { hotelId: 'lp3', roomTypes: [{ offerId: 'o4', rates: [rate()], offerRetailRate: [{ amount: 0, currency: 'USD' }] }] },
    { hotelId: 'lp4', roomTypes: [{ offerId: 'o5', rates: [rate()], offerRetailRate: [{ amount: 90, currency: 'USD' }] }] },
  ],
  hotels: [
    { id: 'lp1', name: 'Kigali Heights Hotel', main_photo: 'https://static.example.test/a.jpg', address: 'KG 7 Ave', city_name: 'Kigali', rating: 8.44, stars: 4, review_count: 812 },
    { id: 'lp2', name: 'Lakeside Lodge', main_photo: 'http://insecure.example.test/b.jpg', thumbnail: 'https://static.example.test/b-small.jpg', address: '', city_name: 'Kigali', rating: 0, stars: 0, review_count: 0 },
    { id: 'lp3', name: 'No Price Inn' },
  ],
}
const hotels = mapRates(answer, stay, 'mirroractu.nuitee.link')
assert.deepEqual(hotels.map((h) => h.id), ['lp2', 'lp1'], 'cheapest first; no usable price, or no name, is left out')
const [lodge, heights] = hotels
assert.equal(heights.price, 191.52, 'never below the suggested selling price')
assert.equal(lodge.price, 120, 'above the floor: the retail total')
assert.deepEqual(heights.payAtHotel, [{ description: 'Facility Fee', amount: 43.61, currency: 'USD' }], 'fees paid at the hotel are kept apart')
assert.equal(heights.refundable, false)
assert.equal(heights.freeUntil, null)
assert.equal(lodge.refundable, true)
assert.equal(lodge.freeUntil, '2027-01-24T12:00:00.000Z', 'their cancellation times are GMT')
assert.equal(lodge.photo, 'https://static.example.test/b-small.jpg', 'https pictures only')
assert.equal(lodge.stars, null)
assert.equal(lodge.rating, null, 'a zero is "none", never shown as a score')
assert.equal(heights.rating, 8.4)
assert.equal(heights.board, 'Room Only')
assert.match(heights.bookUrl!, /^https:\/\/mirroractu\.nuitee\.link\/hotels\/lp1\?/)
assert.equal(mapRates(answer, stay, '')[0].bookUrl, null)
assert.deepEqual(mapRates(null, stay, ''), [], 'nothing available (204)')
assert.deepEqual(mapRates({ error: { code: 401 } }, stay, ''), [])

/* ---------- One hotel ---------- */

const hotel = mapHotel({
  data: {
    id: 'lp1', name: 'Kigali Heights Hotel', hotelDescription: '<p>On a hill above the city.</p><p><strong>Rooms</strong> have balconies &amp; desks.</p>',
    hotelImages: [{ url: 'https://static.example.test/2.jpg', caption: 'Pool', order: 2, defaultImage: false }, { url: 'https://static.example.test/1.jpg', caption: '', order: 5, defaultImage: true }, { url: 'ftp://x/3.jpg' }],
    hotelFacilities: ['Free WiFi', 'Pool', 'Free WiFi'], address: 'KG 7 Ave', city: 'Kigali', country: 'rw', starRating: 4, rating: 8.44, reviewCount: 812,
    checkinCheckoutTimes: { checkout: '11:00', checkin_start: '14:00', checkin_end: '23:00' },
  },
})!
assert.deepEqual(hotel.description, ['On a hill above the city.', 'Rooms have balconies & desks.'], 'plain paragraphs, no markup')
assert.deepEqual(hotel.images.map((i) => i.url), ['https://static.example.test/1.jpg', 'https://static.example.test/2.jpg'], 'the main picture first; https only')
assert.deepEqual(hotel.facilities, ['Free WiFi', 'Pool'])
assert.equal(hotel.country, 'RW')
assert.equal(hotel.checkin, '14:00')
assert.equal(mapHotel({ data: { id: 'x' } }), null)
assert.equal(mapHotel(null), null)

/* ---------- What a reader may ask ---------- */

const now = Date.parse('2026-12-27T10:00:00Z')
const good = stayOf({ place: 'tz-dar-es-salaam', checkin: '2027-01-26', checkout: '2027-01-28', adults: '3', rooms: '2', children: '8,6' }, now)
assert.ok('stay' in good)
assert.deepEqual(good.stay, { city: 'Dar es Salaam', country: 'TZ', checkin: '2027-01-26', checkout: '2027-01-28', adults: 3, children: [6, 8], rooms: 2 }, 'the town the site lists, by its id; children in order, so the same family is the same question')
assert.equal(good.nights, 2)
assert.equal(good.place, 'tz-dar-es-salaam')
const bad = (over: Record<string, string>) => 'problem' in stayOf({ place: 'rw-kigali', checkin: '2027-01-26', checkout: '2027-01-28', ...over }, now)
assert.ok(!bad({}))
assert.ok(bad({ checkin: '2026-12-01' }), 'in the past')
assert.ok(bad({ checkout: '2027-01-26' }), 'no nights')
assert.ok(bad({ checkout: '2027-03-26' }), 'too long')
assert.ok(bad({ checkin: '2028-06-01', checkout: '2028-06-02' }), 'too far ahead')
assert.ok(bad({ checkin: '2027-02-30', checkout: '2027-03-02' }), 'not a date')
assert.ok(bad({ place: 'Kigali' }) && bad({ place: 'rw-kigalii' }) && bad({ place: 'xx-nowhere' }), 'only towns the site lists: no free text reaches the provider')
assert.ok(bad({ children: '18' }))
assert.ok(bad({ adults: '9' }))
assert.equal((stayOf({ place: 'rw-kigali', checkin: '2027-01-26', checkout: '2027-01-28', adults: '1', rooms: '3' }, now) as { stay: Stay }).stay.rooms, 1, 'never more rooms than adults')

/* ---------- A hotel's details open only for hotels a search returned ---------- */

const k = detailKey('lp1897', now, 'secret')
assert.match(k, /^[a-f0-9]{24}$/)
assert.ok(detailKeyOk('lp1897', k, now, 'secret'))
assert.ok(detailKeyOk('lp1897', k, now + 20 * 3600000, 'secret'), 'still good the next day')
assert.ok(!detailKeyOk('lp1897', k, now + 3 * 86400000, 'secret'), 'not for ever')
assert.ok(!detailKeyOk('lp1898', k, now, 'secret'), 'not for another hotel')
assert.ok(!detailKeyOk('lp1897', k, now, 'other-secret'))
assert.ok(!detailKeyOk('lp1897', '', now, 'secret') && !detailKeyOk('lp1897', 'zz', now, 'secret'))

console.log('Hotels check passed.')
