/**
 * A quick check of the hotel search's logic, with answers shaped like the ones in LiteAPI's
 * documentation (December 2026). No network, no key.
 *
 *   cd server && npx tsx src/hotels/check.ts
 */
import assert from 'node:assert/strict'

import { bookingUrl, cancellationOf, mapHotel, mapOffers, mapRates, occupancies, offerUrl, type Stay } from './liteapi'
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

/* ---------- Cancellation, in the provider's own terms ---------- */

// Their reference example: refundable, one charge from a time on. Free until then.
assert.deepEqual(cancellationOf({ cancelPolicyInfos: [{ cancelTime: '2027-01-24 22:59:00', amount: 416.92, currency: 'USD', type: 'amount', timezone: 'GMT' }], hotelRemarks: [], refundableTag: 'RFN' }, 'USD'), {
  refundable: true, freeUntil: '2027-01-24T22:59:00.000Z', steps: [{ from: '2027-01-24T22:59:00.000Z', amount: 416.92, currency: 'USD' }],
})
// Their guide's example: a first entry that costs nothing (the free period), then the charge. Free until the charge, not until the first time.
const stepped = cancellationOf({ cancelPolicyInfos: [{ cancelTime: '2026-12-08 22:27:00', amount: 0, currency: 'USD' }, { cancelTime: '2027-01-20 10:00:00', amount: 890.43, currency: 'USD' }], refundableTag: 'RFN' }, 'USD')
assert.equal(stepped.freeUntil, '2027-01-20T10:00:00.000Z')
assert.equal(stepped.steps.length, 1)
assert.equal(cancellationOf({ cancelPolicyInfos: [{ cancelTime: '2026-11-20 02:00:00', amount: 142.2, currency: 'USD' }], refundableTag: 'NRFN' }, 'USD').freeUntil, null, 'non-refundable: no free period, whatever the times')
assert.deepEqual(cancellationOf(null, 'USD'), { refundable: null, freeUntil: null, steps: [] }, 'not said: not guessed')
assert.equal(heights.location, undefined)
assert.deepEqual(mapRates({ data: answer.data, hotels: [{ ...answer.hotels[0], latitude: -1.9536, longitude: 30.0606 }] }, stay, '')[0].location, { lat: -1.9536, lon: 30.0606 }, 'the position their hotel data carries')

/* ---------- One hotel's rooms and rates (POST /hotels/rates with hotelIds and roomMapping) ---------- */

const offered = {
  data: [
    {
      hotelId: 'lp1',
      roomTypes: [
        // Room only, non-refundable, with a fee paid at the hotel; mapped to the hotel's room 7001.
        { roomTypeId: 'x', offerId: 'GE5ESNBSIZKVEQ2OJJNEKRSOKNDTKR2LLBDVMVCTJNFEERSPKRCVMS2', supplier: 'nuitee', supplierId: 2, rates: [{ rateId: 'r1', occupancyNumber: 1, name: 'Standard Room', maxOccupancy: 2, adultCount: 2, childCount: 0, boardType: 'RO', boardName: 'Room Only', remarks: '', priceType: 'commission', commission: [{ amount: 6.72, currency: 'USD' }], retailRate: { total: [{ amount: 163.66, currency: 'USD' }], suggestedSellingPrice: [{ amount: 191.52, currency: 'USD', source: 'booking.com' }], initialPrice: [{ amount: 163.66, currency: 'USD' }], taxesAndFees: [{ included: true, description: 'Taxes and fees', amount: 10.2, currency: 'USD' }, { included: false, description: 'Facility Fee', amount: 43.61, currency: 'USD' }] }, cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: '2026-11-20 02:00:00', amount: 163.66, currency: 'USD', type: 'amount', timezone: 'GMT' }], hotelRemarks: [], refundableTag: 'NRFN' }, mappedRoomId: 7001, paymentTypes: ['NUITEE_PAY'] }], offerRetailRate: { amount: 163.66, currency: 'USD' }, suggestedSellingPrice: { amount: 191.52, currency: 'USD', source: 'booking.com' }, offerInitialPrice: { amount: 163.66, currency: 'USD' }, priceType: 'commission', rateType: 'standard' },
        // The same room with breakfast, refundable; taxesAndFees null ("all taxes and fees are included"); prices as lists, as their schema has them.
        { offerId: 'BREAKFASTOFFER', rates: [{ name: 'Standard Room', boardType: 'BB', boardName: 'Breakfast Included', retailRate: { total: [{ amount: 210, currency: 'USD' }], taxesAndFees: null }, cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: '2027-01-24 12:00:00', amount: 210, currency: 'USD', type: 'amount', timezone: 'GMT' }], hotelRemarks: [], refundableTag: 'RFN' }, mappedRoomId: 7001 }], offerRetailRate: [{ amount: 210, currency: 'USD' }], suggestedSellingPrice: [{ amount: 205, currency: 'USD' }], rateType: 'standard' },
        // The very same offer from another supplier: shown once.
        { offerId: 'BREAKFASTOFFER2', rates: [{ name: 'Standard Room', boardType: 'BB', boardName: 'Breakfast Included', retailRate: { total: [{ amount: 210, currency: 'USD' }], taxesAndFees: null }, cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: '2027-01-24 12:00:00', amount: 210, currency: 'USD' }], refundableTag: 'RFN' }, mappedRoomId: 7001 }], offerRetailRate: [{ amount: 210, currency: 'USD' }], rateType: 'standard' },
        // A package rate: not for public display on its own.
        { offerId: 'PKG', rates: [{ name: 'Suite', boardName: 'Room Only', retailRate: { total: [{ amount: 90, currency: 'USD' }] }, cancellationPolicies: { refundableTag: 'RFN' } }], offerRetailRate: { amount: 90, currency: 'USD' }, rateType: 'package' },
        // Two rooms in one offer (two occupancies): one refundable, one not, each with a tax.
        { offerId: 'TWO ROOMS', rates: [
          { occupancyNumber: 1, name: 'Deluxe Room', boardType: 'RO', boardName: 'Room Only', retailRate: { total: [{ amount: 150, currency: 'USD' }], taxesAndFees: [{ included: true, description: 'VAT', amount: 12, currency: 'USD' }] }, cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: '2027-01-20 10:00:00', amount: 150, currency: 'USD' }], refundableTag: 'RFN' }, mappedRoomId: 7002 },
          { occupancyNumber: 2, name: 'Deluxe Room', boardType: 'RO', boardName: 'Room Only', retailRate: { total: [{ amount: 150, currency: 'USD' }], taxesAndFees: [{ included: true, description: 'VAT', amount: 12, currency: 'USD' }] }, cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: '2027-01-20 10:00:00', amount: 150, currency: 'USD' }], refundableTag: 'NRFN' }, mappedRoomId: 7002 },
        ], offerRetailRate: { amount: 300, currency: 'USD' } },
        { offerId: 'NOPRICE', rates: [{ name: 'Mystery Room' }], offerRetailRate: { amount: 0, currency: 'USD' } },
      ],
    },
    { hotelId: 'other', roomTypes: [{ offerId: 'z', rates: [{ name: 'Elsewhere' }], offerRetailRate: { amount: 1, currency: 'USD' } }] },
  ],
  guestLevel: 0, sandbox: true,
}
const offers = mapOffers(offered, 'lp1', 'mirroractu.nuitee.link')
assert.deepEqual(offers.map((o) => [o.key, o.room, o.board, o.price]), [['o1', 'Standard Room', 'Room Only', 191.52], ['o2', 'Standard Room', 'Breakfast Included', 210], ['o3', '2 × Deluxe Room', 'Room Only', 300]], 'this hotel only, cheapest first; no package rate, no priceless offer, nothing twice; never below the suggested selling price')
const [roomOnly, breakfast, twoRooms] = offers
assert.deepEqual([roomOnly.roomId, roomOnly.boardCode, roomOnly.refundable, roomOnly.freeUntil], [7001, 'RO', false, null])
assert.deepEqual(roomOnly.included, [{ description: 'Taxes and fees', amount: 10.2, currency: 'USD' }], 'taxes already in the total, itemised')
assert.deepEqual(roomOnly.payAtHotel, [{ description: 'Facility Fee', amount: 43.61, currency: 'USD' }], 'and what is paid at the hotel, apart')
assert.deepEqual(roomOnly.cancellation, [{ from: '2026-11-20T02:00:00.000Z', amount: 163.66, currency: 'USD' }])
assert.deepEqual([breakfast.refundable, breakfast.freeUntil, breakfast.included, breakfast.payAtHotel], [true, '2027-01-24T12:00:00.000Z', [], []], 'taxesAndFees null: all included, nothing to itemise')
assert.equal(twoRooms.refundable, false, 'one room that cannot be refunded makes the offer non-refundable')
assert.deepEqual(twoRooms.cancellation, [{ from: '2027-01-20T10:00:00.000Z', amount: 300, currency: 'USD' }], 'charges falling at the same time are one charge')
assert.deepEqual(twoRooms.included, [{ description: 'VAT', amount: 24, currency: 'USD' }])
assert.equal(roomOnly.bookUrl, 'https://mirroractu.nuitee.link/booking?offerId=GE5ESNBSIZKVEQ2OJJNEKRSOKNDTKR2LLBDVMVCTJNFEERSPKRCVMS2&currency=USD', 'their checkout for exactly this offer')
assert.equal(twoRooms.bookUrl, null, 'an offer id that is not one makes no link')
assert.equal(mapOffers(offered, 'lp1', '')[0].bookUrl, null, 'no whitelabel set: no link')
assert.equal(offerUrl('mirroractu.nuitee.link', 'a&b=c#d', 'USD'), 'https://mirroractu.nuitee.link/booking?offerId=a%26b%3Dc%23d&currency=USD', 'an offer id cannot add to the address')
assert.deepEqual(mapOffers(offered, 'lp9', 'x.nuitee.link'), [])
assert.deepEqual(mapOffers(null, 'lp1', ''), [], 'nothing available (204)')
assert.deepEqual(mapOffers({ error: { code: 2001, message: 'no availability found' } }, 'lp1', ''), [])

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
assert.equal(hotel.checkinUntil, '23:00')
assert.deepEqual([hotel.location, hotel.important, hotel.policies, hotel.rooms, hotel.instructions], [null, [], [], [], []], 'what the provider does not give is not there')

// The whole documented record (GET /data/hotel, their reference page).
const full = mapHotel({
  data: {
    id: 'lp1', name: 'Kigali Heights Hotel', hotelDescription: '<p>On a hill.</p>', hotelImportantInformation: 'Guests are required to show a photo ID.\nPets are not allowed.\n', hotelType: 'Hotels', starRating: 4,
    checkinCheckoutTimes: { checkout: '11:00 AM', checkin_start: '04:00 PM', checkin_end: '12:00 AM', instructions: [{ id: 10397, instruction: 'Government-issued photo identification is required.' }], special_instructions: '' },
    hotelImages: [{ url: 'https://static.example.test/1.jpg', urlHd: 'https://static.example.test/1-hd.jpg', caption: '', order: 0, defaultImage: true }],
    country: 'rw', city: 'Kigali', address: 'KG 7 Ave', location: { latitude: -1.9536, longitude: 30.0926 },
    hotelFacilities: ['Free WiFi'], facilities: [{ facilityId: 1, name: 'Free WiFi' }],
    rooms: [
      { id: 7001, roomName: 'Standard Room', description: '<p>A room with a <b>view</b>.</p>', roomSizeSquare: 28, roomSizeUnit: 'm2', hotelId: 'lp1', maxAdults: 2, maxChildren: 1, maxOccupancy: 3, bedTypes: [{ quantity: 1, bedType: 'King bed', bedSize: '181-210 cm wide', Id: 4 }], roomAmenities: [{ amenitiesId: 2, name: 'Desk', sort: 20 }, { amenitiesId: 1, name: 'Air conditioning', sort: 1 }], photos: [{ url: 'https://static.example.test/r2.jpg', hd_url: '', imageDescription: '', mainPhoto: false }, { url: 'https://static.example.test/r1.jpg', mainPhoto: true }, { url: 'http://insecure.example.test/r3.jpg' }] },
      { id: 0, roomName: 'No id' }, { id: 7003 },
    ],
    policies: [{ policy_type: 'POLICY_HOTEL_PETS', name: 'Pets', description: 'Pets are <b>not</b> allowed.', child_allowed: '', pets_allowed: '', parking: '' }, { name: '', description: 'x' }],
    rating: 8.44, reviewCount: 812, sentiment_analysis: { pros: ['Invented by nobody here'], cons: [], categories: [] },
  },
})!
assert.deepEqual(full.location, { lat: -1.9536, lon: 30.0926 })
assert.deepEqual(full.important, ['Guests are required to show a photo ID.', 'Pets are not allowed.'])
assert.deepEqual(full.instructions, ['Government-issued photo identification is required.'])
assert.deepEqual([full.checkin, full.checkinUntil, full.checkout, full.kind], ['04:00 PM', '12:00 AM', '11:00 AM', 'Hotels'])
assert.deepEqual(full.policies, [{ name: 'Pets', text: 'Pets are not allowed.' }], 'plain words, no markup; a policy with no name is not shown')
assert.deepEqual(full.rooms, [{ id: 7001, name: 'Standard Room', description: 'A room with a view.', size: '28 m²', sleeps: 3, beds: ['1 × King bed'], amenities: ['Air conditioning', 'Desk'], photos: ['https://static.example.test/r1.jpg', 'https://static.example.test/r2.jpg'] }], 'a room: in their order of amenities, its main picture first, https only')
assert.deepEqual(full.images, [{ url: 'https://static.example.test/1.jpg', caption: null, large: 'https://static.example.test/1-hd.jpg' }])
assert.ok(!JSON.stringify(full).includes('Invented'), 'the provider\'s machine-written review summary is not shown')
assert.equal(mapHotel({ data: { id: 'lp1', name: 'Old Guide Hotel', checkinCheckoutTimes: { checkin: '04:00 PM', checkinStart: '03:00 PM', checkout: '11:00 AM' } } })!.checkin, '03:00 PM', 'the older spelling of the check-in time, too')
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
