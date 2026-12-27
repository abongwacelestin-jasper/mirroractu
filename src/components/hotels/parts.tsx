/**
 * What the hotel search and a hotel's own view share: dates and money in words, the star rating,
 * where a hotel is from the centre of its town, a cancellation policy in plain words, and
 * facilities sorted into kinds. All of it is arithmetic and wording over the provider's own
 * figures; nothing here makes anything up.
 */
import React from 'react'
import { Star } from 'lucide-react'

import { distanceKm, type Town } from '@/data/towns'
import type { CancelStep, Stay } from '@/live/hotels'

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const plusDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() + n)
  return iso(d)
}
export const nightsBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
export const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
export const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n)
  } catch {
    return `${Math.round(n)} ${currency}`
  }
}

/** "2 adults, 1 child, 2 rooms" */
export const guestWords = (s: Pick<Stay, 'adults' | 'children' | 'rooms'>) => [plural(s.adults, 'adult'), s.children.length ? plural(s.children.length, 'child', 'children') : null, s.rooms > 1 ? `${s.rooms} rooms` : null].filter(Boolean).join(', ')

export function Stars({ n, className }: { n: number; className?: string }) {
  return (
    <span role="img" aria-label={`${n}-star hotel`} className={`inline-flex items-center gap-0.5 ${className ?? ''}`}>
      {Array.from({ length: Math.round(n) }, (_, i) => <Star key={i} aria-hidden="true" className="size-3.5 fill-current" />)}
    </span>
  )
}

/* ---------- Where it is ---------- */

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']

/** A hotel's place from the centre of its town: how far, and which way (degrees clockwise from north). Null when it is not near the town at all (a position that cannot be right). */
export function fromCentre(at: { lat: number; lon: number } | null | undefined, town: Pick<Town, 'lat' | 'lon'> | null): { km: number; bearing: number; words: string } | null {
  if (!at || !town) return null
  const km = distanceKm(town, at)
  if (!Number.isFinite(km) || km > 80) return null
  const rad = Math.PI / 180
  const dLon = (at.lon - town.lon) * rad
  const y = Math.sin(dLon) * Math.cos(at.lat * rad)
  const x = Math.cos(town.lat * rad) * Math.sin(at.lat * rad) - Math.sin(town.lat * rad) * Math.cos(at.lat * rad) * Math.cos(dLon)
  const bearing = (Math.atan2(y, x) / rad + 360) % 360
  const far = km < 0.3 ? 'In the centre' : `${km < 10 ? km.toFixed(1) : Math.round(km)} km ${POINTS[Math.round(bearing / 45) % 8]} of the centre`
  return { km, bearing, words: far }
}

/* ---------- Cancellation, in plain words ---------- */

/** An instant as its date and time in GMT, the zone the provider states its deadlines in: "Sun 24 Jan, 12:00 GMT". */
export const deadline = (isoTime: string) => {
  const d = new Date(isoTime)
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} GMT`
}

/** The policy as a headline and the lines under it. `now` decides whether a deadline has already passed. */
export function cancellationWords(o: { refundable: boolean | null; freeUntil: string | null; cancellation: CancelStep[]; price: number; currency: string }, now = Date.now()): { free: boolean; head: string; lines: string[] } {
  const charge = (s: CancelStep) => (s.currency === o.currency && s.amount >= o.price * 0.995 ? 'the full price' : money(s.amount, s.currency))
  const later = o.cancellation.filter((s) => s.from !== o.freeUntil)
  if (o.refundable && o.freeUntil && Date.parse(o.freeUntil) > now) {
    const first = o.cancellation.find((s) => s.from === o.freeUntil)
    return { free: true, head: `Free cancellation until ${deadline(o.freeUntil)}`, lines: [...(first ? [`After that, cancelling costs ${charge(first)}.`] : []), ...later.map((s) => `From ${deadline(s.from)}: ${charge(s)}.`)] }
  }
  if (o.refundable && !o.freeUntil) return { free: true, head: 'Free cancellation', lines: ['The deadline is shown on the booking page.'] }
  if (o.refundable === null && !o.cancellation.length) return { free: false, head: 'Cancellation terms on the booking page', lines: [] }
  const steps = o.cancellation.filter((s) => Date.parse(s.from) > now)
  return { free: false, head: o.refundable === false ? 'Non-refundable' : 'Cancellation is charged', lines: steps.length ? steps.map((s) => `From ${deadline(s.from)}, cancelling costs ${charge(s)}.`) : o.cancellation.length ? [`Cancelling costs ${charge(o.cancellation[o.cancellation.length - 1])}.`] : [] }
}

/* ---------- Facilities, by kind ---------- */

const KINDS: [name: string, test: RegExp][] = [
  ['Internet', /wi-?fi|internet|wlan/i],
  ['Food and drink', /restaurant|bar\b|breakfast|coffee|tea\b|snack|dining|kitchen|room service|minibar|buffet|caf[eé]|lunch|dinner|wine|grocer|vending|bbq|barbecue/i],
  ['Pool and wellness', /pool|spa\b|sauna|hammam|steam|massage|fitness|gym|hot tub|jacuzzi|wellness|yoga|beauty|solarium|turkish bath/i],
  ['Getting there and parking', /parking|shuttle|airport|car hire|car rental|garage|valet|charging station|bicycle|bike|transfer|taxi/i],
  ['Families', /child|kid|family|babysit|playground|crib|cot\b|game room|games room/i],
  ['Work and events', /business|meeting|conference|banquet|fax|photocopy|co-?working|event/i],
  ['Access', /wheelchair|accessib|lift\b|elevator|braille|grab rail|step-free|mobility|ground floor|visual aid|hearing/i],
  ['Outdoors', /garden|terrace|beach|balcon|patio|sun deck|picnic|golf|tennis|hiking|outdoor furniture/i],
  ['Safety', /security|cctv|smoke alarm|fire extinguisher|safe\b|safety deposit|first aid|24-hour security|key card|key access/i],
  ['Service', /reception|front desk|concierge|laundry|dry clean|ironing|luggage|housekeep|currency|tour desk|ticket|wake-?up|express check|invoice|multilingual|\bstaff\b|cleaning/i],
]

/** The provider's facility names under plain headings, each name once, in its first fitting kind. What fits none goes under "Also". */
export function groupFacilities(names: string[]): { kind: string; items: string[] }[] {
  const groups = new Map<string, string[]>()
  for (const name of names) {
    const kind = KINDS.find(([, test]) => test.test(name))?.[0] ?? 'Also'
    groups.set(kind, [...(groups.get(kind) ?? []), name])
  }
  return [...KINDS.map(([k]) => k), 'Also'].filter((k) => groups.has(k)).map((kind) => ({ kind, items: groups.get(kind)! }))
}

/** "BB", "Breakfast Included" → true. Only what the provider's own board name or code says. */
export const hasBreakfast = (board: string | null, code?: string | null) => (code ? /^(BB|BI|HB|FB|AI)$/.test(code) : false) || /breakfast|half board|full board|all.inclusive/i.test(board ?? '')
