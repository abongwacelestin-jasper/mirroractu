/**
 * Hotel search: a town, dates and guests, then hotels with a real price for that stay, from the
 * hotel rates provider the API is connected to (src/live/hotels.ts). Commercial content, and
 * labelled as such: a booking made through it earns MirrorActu a commission, and the newsroom has
 * no part in it.
 *
 * With no provider it renders nothing at all. Nothing here is a sample: before a search there is
 * only the form; a search with no rooms says so; a failed one says so and offers to try again.
 *
 * Booking is not done on this site. "Book" opens the provider's own hosted page for that hotel
 * and stay, where the price is confirmed and the payment is taken; the site never sees a card.
 * The search is kept in the address (?place=&in=&out=…), so it survives a reload and can be shared.
 */
import React, { useEffect, useId, useMemo, useState } from 'react'
import { ArrowUpRight, BedDouble, Check, ChevronDown, Search, Star } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { AdTag } from '@/components/ads/AdSlot'
import { Container, buttonClass } from '@/components/ui'
import { COUNTRIES } from '@/data/geo'
import { TOWNS, townById } from '@/data/towns'
import { useEdition } from '@/lib/edition'
import { townOfPlace, usePlace } from '@/lib/place'
import { HotelRate, Stay, useHotelDetail, useHotelSearch, useHotelsStatus } from '@/live/hotels'
import { ago } from '@/live/webTrends'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const plusDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() + n)
  return iso(d)
}
const nightsBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n)
  } catch {
    return `${Math.round(n)} ${currency}`
  }
}

/** The towns the site lists, by country: the reader's own first. */
function useDestinations(home: string) {
  return useMemo(() => {
    const names = new Map(COUNTRIES.map((c) => [c.code, c.name]))
    const by = new Map<string, typeof TOWNS>()
    for (const t of TOWNS) by.set(t.country, [...(by.get(t.country) ?? []), t])
    return [...by.entries()]
      .map(([code, towns]) => ({ code, name: names.get(code) ?? code, towns }))
      .sort((a, b) => Number(b.code === home) - Number(a.code === home) || a.name.localeCompare(b.name))
  }, [home])
}

/** The stay the address asks for, when it is a whole one. */
function stayFrom(p: URLSearchParams): Stay | null {
  const place = townById(p.get('place'))
  const [checkin, checkout] = [p.get('in'), p.get('out')]
  if (!place || !isDay(checkin) || !isDay(checkout) || nightsBetween(checkin, checkout) < 1) return null
  const n = (key: string, min: number, max: number, fallback: number) => {
    const v = Number(p.get(key))
    return Number.isInteger(v) && v >= min && v <= max ? v : fallback
  }
  const children = (p.get('kids') ?? '').split(',').map(Number).filter((a) => Number.isInteger(a) && a >= 0 && a <= 17).slice(0, 4)
  return { place: place.id, checkin, checkout, adults: n('adults', 1, 8, 2), rooms: n('rooms', 1, 4, 1), children: (p.get('kids') ?? '') ? children : [] }
}

const FIELD = 'h-12 w-full rounded-[8px] border border-rule-dark bg-ink-2 px-3.5 text-[16px] font-semibold text-white outline-none transition-colors hover:border-mirror focus-visible:border-signal focus-visible:ring-2 focus-visible:ring-signal/40 sm:text-[15px]'
const LABEL = 'mb-1.5 block text-[12.5px] font-semibold text-mirror-light'

export function HotelSearch({ id = 'hotel-search' }: { id?: string }) {
  const status = useHotelsStatus()
  const [edition] = useEdition()
  const { place } = usePlace()
  const [params, setParams] = useSearchParams()
  const uid = useId()
  const groups = useDestinations(place?.country ?? edition.code)

  const asked = useMemo(() => stayFrom(params), [params])
  const today = iso(new Date())
  // What the form opens with: the search in the address, else the reader's own town (or their edition's first), two nights a fortnight from now.
  const first = useMemo<Stay>(() => {
    const town = townOfPlace(place) ?? TOWNS.find((t) => t.country === edition.code) ?? TOWNS[0]
    return asked ?? { place: town.id, checkin: plusDays(today, 14), checkout: plusDays(today, 16), adults: 2, rooms: 1, children: [] }
    // Only when the page opens: after that the form is the reader's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [form, setForm] = useState<Stay>(first)
  // The address changed by itself (back, forward, a shared link): the form follows it.
  useEffect(() => {
    if (asked) setForm(asked)
  }, [asked])

  const search = useHotelSearch(status ? asked : null)
  const [sort, setSort] = useState<'price' | 'rating'>('price')
  const [problem, setProblem] = useState<string | null>(null)

  if (!status) return null

  const set = (patch: Partial<Stay>) => setForm((f) => ({ ...f, ...patch }))
  const nights = nightsBetween(form.checkin, form.checkout)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (form.checkin < plusDays(today, -1)) return setProblem('The check-in date has passed.')
    if (nights < 1) return setProblem('Check-out must be after check-in.')
    if (nights > 28) return setProblem('Stays of up to 28 nights can be searched.')
    setProblem(null)
    const p = new URLSearchParams(params)
    p.set('place', form.place)
    p.set('in', form.checkin)
    p.set('out', form.checkout)
    p.set('adults', String(form.adults))
    p.set('rooms', String(Math.min(form.rooms, form.adults)))
    if (form.children.length) p.set('kids', form.children.join(','))
    else p.delete('kids')
    setParams(p, { replace: true, preventScrollReset: true })
  }

  const town = townById(asked?.place)
  const hotels = search.answer?.hotels ?? []
  const sorted = sort === 'price' ? hotels : [...hotels].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || a.price - b.price)

  return (
    <section id={id} aria-labelledby={`${uid}-title`} className="scroll-mt-32 border-b border-rule bg-paper">
      <Container className="py-8 lg:py-10">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2.5 text-[12.5px] text-muted"><AdTag>Commercial</AdTag> Not from the newsroom</p>
            <h2 id={`${uid}-title`} className="mt-2.5 text-[clamp(28px,3vw,40px)] font-bold leading-[1.02] tracking-[-0.035em]">Find a hotel</h2>
          </div>
          <p className="max-w-[52ch] text-[14px] leading-[1.45] text-muted">
            Rates from <a href={status.credit?.url} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-2">{status.credit?.name}</a>, searched live.
            {status.booking ? ' You book and pay on their pages, and MirrorActu earns a commission on a booking.' : ''} Editors have no part in what is listed.{' '}
            <Link to="/how-we-work#advertising" className="text-ink underline underline-offset-2">Our advertising rules</Link>
          </p>
        </div>

        <form onSubmit={submit} className="mt-5 rounded-[10px] bg-ink p-4 text-white sm:p-5">
          <div className="grid gap-x-3 gap-y-3.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.6fr)_minmax(0,0.6fr)] lg:items-end">
            <div className="min-w-0 sm:col-span-2 lg:col-span-1">
              <label htmlFor={`${uid}-place`} className={LABEL}>Where</label>
              <div className="relative">
                <select id={`${uid}-place`} value={form.place} onChange={(e) => set({ place: e.target.value })} className={`${FIELD} appearance-none pr-10`}>
                  {groups.map((g) => (
                    <optgroup key={g.code} label={g.name}>
                      {g.towns.map((t) => <option key={t.id} value={t.id}>{t.city}</option>)}
                    </optgroup>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 size-[18px] -translate-y-1/2 text-mirror-light" />
              </div>
            </div>
            <div className="min-w-0">
              <label htmlFor={`${uid}-in`} className={LABEL}>Check-in</label>
              <input
                id={`${uid}-in`} type="date" required value={form.checkin} min={today} max={plusDays(today, 365)}
                onChange={(e) => e.target.value && set({ checkin: e.target.value, ...(nightsBetween(e.target.value, form.checkout) < 1 ? { checkout: plusDays(e.target.value, Math.max(1, nights)) } : {}) })}
                className={`${FIELD} [color-scheme:dark]`}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor={`${uid}-out`} className={LABEL}>Check-out{nights >= 1 && <span className="font-normal text-mirror"> · {plural(nights, 'night')}</span>}</label>
              <input id={`${uid}-out`} type="date" required value={form.checkout} min={plusDays(form.checkin, 1)} max={plusDays(form.checkin, 28)} onChange={(e) => e.target.value && set({ checkout: e.target.value })} className={`${FIELD} [color-scheme:dark]`} />
            </div>
            <Count id={`${uid}-adults`} label="Adults" value={form.adults} min={1} max={8} onChange={(adults) => set({ adults, rooms: Math.min(form.rooms, adults) })} />
            <Count id={`${uid}-rooms`} label="Rooms" value={form.rooms} min={1} max={Math.min(4, form.adults)} onChange={(rooms) => set({ rooms })} />
          </div>

          <div className="mt-3.5 flex flex-wrap items-end gap-x-3 gap-y-3">
            <Count id={`${uid}-kids`} label="Children" value={form.children.length} min={0} max={4} onChange={(n) => set({ children: Array.from({ length: n }, (_, i) => form.children[i] ?? 8) })} className="w-[104px]" />
            {form.children.map((age, i) => (
              <Count key={i} id={`${uid}-age-${i}`} label={`Age of child ${i + 1}`} value={age} min={0} max={17} onChange={(v) => set({ children: form.children.map((a, j) => (j === i ? v : a)) })} className="w-[124px]" />
            ))}
            <button type="submit" disabled={search.status === 'searching'} className={buttonClass({ className: 'h-12 w-full px-8 text-[15.5px] disabled:opacity-70 sm:ml-auto sm:w-auto' })}>
              <Search aria-hidden="true" className="size-[18px]" /> {search.status === 'searching' ? 'Searching' : 'Search'}
            </button>
          </div>
          <p role="alert" className={problem ? 'mt-3 text-[14px] font-semibold text-signal-hover' : 'sr-only'}>{problem}</p>
        </form>

        {/* Results: only once a search has been made. */}
        <div aria-live="polite" aria-busy={search.status === 'searching'} className={asked ? 'mt-6' : ''}>
          {asked && search.status === 'searching' && (
            <>
              <p className="text-[15px] text-muted">Asking for prices in {town?.city} for {dayWords(asked.checkin)} to {dayWords(asked.checkout)}.</p>
              <div aria-hidden="true" className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((i) => <div key={i} className={`shimmer h-[340px] rounded-[8px] ${i === 2 ? 'max-xl:hidden' : ''} ${i === 1 ? 'max-sm:hidden' : ''}`} />)}
              </div>
            </>
          )}
          {asked && search.status === 'problem' && <p className="max-w-[60ch] border-l-2 border-signal pl-4 text-[15.5px] leading-[1.5]">{search.problem}</p>}
          {asked && search.status === 'ready' && !hotels.length && (
            <p className="max-w-[60ch] border-l-2 border-ink pl-4 text-[15.5px] leading-[1.5]">
              No hotel in {town?.city} had rooms on offer for {dayWords(asked.checkin)} to {dayWords(asked.checkout)} with {status.credit?.name}. Try other dates, or a town nearby.
            </p>
          )}
          {asked && search.status === 'ready' && hotels.length > 0 && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b-2 border-ink pb-2.5">
                <p className="text-[15px]">
                  <b className="text-[19px] font-bold tracking-[-0.02em]">{plural(hotels.length, 'hotel')} in {town?.city}</b>
                  <span className="ml-2.5 text-muted">
                    {dayWords(asked.checkin)} to {dayWords(asked.checkout)}, {plural(nightsBetween(asked.checkin, asked.checkout), 'night')}, {plural(asked.adults, 'adult')}{asked.children.length ? `, ${plural(asked.children.length, 'child', 'children')}` : ''}{asked.rooms > 1 ? `, ${asked.rooms} rooms` : ''}
                  </span>
                </p>
                <div role="group" aria-label="Order" className="flex items-center gap-1.5 text-[13.5px]">
                  <span className="text-muted">Order</span>
                  {(['price', 'rating'] as const).map((s) => (
                    <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={buttonClass({ variant: 'line', size: 'sm', className: 'px-3 py-1 text-[13px]' })}>
                      {s === 'price' ? 'Lowest price' : 'Guest rating'}
                    </button>
                  ))}
                </div>
              </div>
              <ul className="mt-5 grid items-start gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {sorted.map((h) => <HotelCard key={h.id} hotel={h} stay={asked} booking={status.booking} provider={status.credit?.name ?? 'the provider'} />)}
              </ul>
              <p className="mt-5 max-w-[80ch] text-[12.5px] leading-snug text-muted">
                Prices are the lowest total {status.credit?.name} found for the whole stay, {search.answer?.fetchedAt ? `${ago(search.answer.fetchedAt)}` : 'just now'}, with the taxes it collects included; anything paid at the hotel is shown beside the price.
                They change often: the price and conditions on the booking page are the ones that count, and they can differ from what is shown here.
              </p>
            </>
          )}
        </div>
      </Container>
    </section>
  )
}

/** A small number, chosen from a list (a native menu: right on a phone, and by keyboard). */
function Count({ id, label, value, min, max, onChange, className }: { id: string; label: string; value: number; min: number; max: number; onChange: (n: number) => void; className?: string }) {
  return (
    <div className={`min-w-0 ${className ?? ''}`}>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="relative">
        <select id={id} value={Math.min(value, max)} onChange={(e) => onChange(Number(e.target.value))} className={`${FIELD} appearance-none pr-9 tabular-nums`}>
          {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-mirror-light" />
      </div>
    </div>
  )
}

function HotelCard({ hotel: h, stay, booking, provider }: { hotel: HotelRate; stay: Stay; booking: boolean; provider: string }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const nights = nightsBetween(stay.checkin, stay.checkout)
  const until = h.freeUntil ? new Date(h.freeUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null
  const panel = useId()
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-[8px] border border-rule bg-white">
      <div className="relative aspect-[3/2] bg-paper-2">
        {h.photo && !failed ? (
          <img src={h.photo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-full object-cover" />
        ) : (
          <span aria-hidden="true" className="plate grid size-full place-items-center text-muted"><BedDouble className="size-9" strokeWidth={1.5} /></span>
        )}
        {h.rating != null && (
          <span className="absolute bottom-0 left-0 bg-ink px-3 py-1.5 text-white">
            <b className="text-[18px] font-extrabold tabular-nums leading-none">{h.rating.toFixed(1)}</b>
            <span className="ml-1.5 text-[12.5px] text-mirror-light">out of 10{h.reviews ? `, ${h.reviews.toLocaleString('en')} reviews` : ''}</span>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-[19px] font-bold leading-[1.15] tracking-[-0.02em]">{h.name}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[13.5px] text-muted">
          {h.stars != null && (
            <span className="inline-flex items-center gap-0.5 text-ink" aria-label={`${h.stars}-star hotel`}>
              {Array.from({ length: Math.round(h.stars) }, (_, i) => <Star key={i} aria-hidden="true" className="size-3.5 fill-current" />)}
            </span>
          )}
          {h.address && <span className="min-w-0 truncate">{h.address}</span>}
        </p>

        <ul className="mt-3 space-y-1 text-[13.5px]">
          {h.room && <li className="text-muted">{h.room}</li>}
          {h.board && <li>{h.board}</li>}
          {h.refundable === true && <li className="flex items-center gap-1.5 font-semibold"><Check aria-hidden="true" className="size-4 text-signal-deep" strokeWidth={3} /> Free cancellation{until ? ` until ${until}` : ''}</li>}
          {h.refundable === false && <li className="text-muted">Non-refundable</li>}
        </ul>

        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          <p className="min-w-0">
            <b className="block text-[26px] font-extrabold leading-none tracking-[-0.03em] tabular-nums" translate="no">{money(h.price, h.currency)}</b>
            <span className="mt-1 block text-[12.5px] text-muted">
              total for {plural(nights, 'night')}{nights > 1 ? `, ${money(h.price / nights, h.currency)} a night` : ''}
            </span>
            {h.payAtHotel.map((f) => <span key={f.description + f.amount} className="block text-[12.5px] text-muted">plus {money(f.amount, f.currency)} at the hotel ({f.description.toLowerCase()})</span>)}
          </p>
        </div>

        <div className="mt-3.5 flex flex-wrap gap-2">
          {booking && h.bookUrl && (
            <a href={h.bookUrl} target="_blank" rel="noopener noreferrer sponsored" data-track="hotel:book" className={buttonClass({ variant: 'ink', size: 'sm', className: 'min-h-10 flex-1' })}>
              Book at {provider} <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          )}
          {h.detailKey && (
            <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((v) => !v)} className={buttonClass({ variant: 'line', size: 'sm', className: 'min-h-10 flex-1' })}>
              {open ? 'Hide details' : 'Details'}
            </button>
          )}
        </div>
        {open && <div id={panel}><Details id={h.id} k={h.detailKey} /></div>}
      </div>
    </li>
  )
}

/** A hotel's own description, pictures and facilities, read when the reader asks for them. The provider's words, shown as plain text. */
function Details({ id, k }: { id: string; k: string | undefined }) {
  const hotel = useHotelDetail(id, k)
  if (hotel === undefined) return <p role="status" className="mt-3.5 border-t border-rule pt-3 text-[13.5px] text-muted">Reading the hotel’s details.</p>
  if (!hotel) return <p className="mt-3.5 border-t border-rule pt-3 text-[13.5px] text-muted">This hotel’s details could not be read just now.</p>
  const times = [hotel.checkin && `Check-in from ${hotel.checkin}`, hotel.checkout && `check-out by ${hotel.checkout}`].filter(Boolean).join(', ')
  return (
    <div className="mt-3.5 border-t border-rule pt-3">
      {hotel.images.length > 1 && (
        <div className="no-scrollbar -mx-4 flex snap-x gap-1.5 overflow-x-auto px-4" tabIndex={0} role="group" aria-label={`Pictures of ${hotel.name}`}>
          {hotel.images.slice(1).map((i) => <img key={i.url} src={i.url} alt={i.caption ?? ''} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-[92px] w-[138px] flex-none snap-start rounded-[4px] bg-paper-2 object-cover" />)}
        </div>
      )}
      {hotel.description.slice(0, 3).map((p, i) => <p key={i} className="mt-2.5 text-[13.5px] leading-[1.5] text-muted">{p}</p>)}
      {hotel.facilities.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {hotel.facilities.map((f) => <li key={f} className="rounded-full bg-paper px-2.5 py-0.5 text-[12.5px]">{f}</li>)}
        </ul>
      )}
      {times && <p className="mt-2.5 text-[13px] text-muted">{times}.</p>}
      <p className="mt-2.5 text-[11.5px] text-faint">Description and pictures from {hotel.credit.name}.</p>
    </div>
  )
}
