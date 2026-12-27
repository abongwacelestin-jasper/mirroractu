/**
 * Hotel search: a town, dates and guests, then hotels with a real price for that stay, from the
 * hotel rates provider the API is connected to (src/live/hotels.ts). Commercial content, and
 * labelled as such: a booking made through it earns MirrorActu a commission, and the newsroom has
 * no part in it.
 *
 * With no provider it renders nothing at all. Nothing here is a sample: before a search there is
 * only the form; a search with no rooms says so and offers nearby dates; a failed one says so and
 * offers to try again.
 *
 * The results can be put in order (price, guests' rating, distance from the town centre when the
 * provider gives positions) and narrowed (stars, free cancellation, breakfast): only by what the
 * answer itself carries. A hotel opens in place (HotelDetail.tsx): its pictures, rooms and every
 * rate; "back" returns to the results as they were.
 *
 * Booking is not done on this site. "Book" opens the provider's own hosted page for that hotel
 * and stay, where the price is confirmed and the payment is taken; the site never sees a card.
 * The search is kept in the address (?place=&in=&out=…), and so is the hotel that is open
 * (&hotel=&hk=), so both survive a reload and the browser's back button.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, BedDouble, Check, ChevronDown, Search } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import { AdTag } from '@/components/ads/AdSlot'
import { Container, buttonClass } from '@/components/ui'
import { COUNTRIES } from '@/data/geo'
import { TOWNS, townById } from '@/data/towns'
import { useEdition } from '@/lib/edition'
import { townOfPlace, usePlace } from '@/lib/place'
import { HotelRate, Stay, useHotelSearch, useHotelsStatus } from '@/live/hotels'
import { ago } from '@/live/webTrends'

import { HotelDetail } from './HotelDetail'
import { Stars, dayWords, fromCentre, guestWords, hasBreakfast, isDay, iso, money, nightsBetween, plural, plusDays } from './parts'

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
  const navigate = useNavigate()
  const location = useLocation()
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

  const [turn, setTurn] = useState(0)
  const search = useHotelSearch(status ? asked : null, turn)
  const [sort, setSort] = useState<Sort>('price')
  const [filter, setFilter] = useState<Filter>({ stars: 0, free: false, breakfast: false })
  const [problem, setProblem] = useState<string | null>(null)
  // The hotel that is open, when the address names one a search could have listed.
  const openId = /^[A-Za-z0-9_-]{2,40}$/.test(params.get('hotel') ?? '') ? params.get('hotel')! : null
  const openKey = /^[a-f0-9]{24}$/.test(params.get('hk') ?? '') ? params.get('hk')! : undefined
  const results = useRef<HTMLDivElement>(null)
  const cameFrom = useRef<string | null>(null)

  // Back at the results: the card that was opened is where the page and the focus return to.
  useEffect(() => {
    if (openId) {
      cameFrom.current = openId
      return
    }
    const id = cameFrom.current
    cameFrom.current = null
    if (!id) return
    const link = results.current?.querySelector<HTMLElement>(`[data-hotel="${CSS.escape(id)}"] [data-open]`)
    link?.scrollIntoView({ block: 'center', behavior: 'auto' })
    link?.focus({ preventScroll: true })
  }, [openId])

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
    p.delete('hotel')
    p.delete('hk')
    setFilter({ stars: 0, free: false, breakfast: false })
    setParams(p, { replace: true, preventScrollReset: true })
  }
  /** The same search on other dates: the stay moved by `days`, kept the same length. */
  const shift = (days: number) => {
    if (!asked) return
    const p = new URLSearchParams(params)
    p.set('in', plusDays(asked.checkin, days))
    p.set('out', plusDays(asked.checkout, days))
    setParams(p, { replace: true, preventScrollReset: true })
  }

  const town = townById(asked?.place)
  const hotels = search.answer?.hotels ?? []
  const km = (h: HotelRate) => fromCentre(h.location, town)?.km ?? null
  const shown = narrow(hotels, filter)
  const sorted =
    sort === 'rating' ? [...shown].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || a.price - b.price)
    : sort === 'distance' ? [...shown].sort((a, b) => (km(a) ?? 1e9) - (km(b) ?? 1e9) || a.price - b.price)
    : shown
  const can = choices(hotels, town)

  const open = (h: HotelRate) => {
    const p = new URLSearchParams(params)
    p.set('hotel', h.id)
    if (h.detailKey) p.set('hk', h.detailKey)
    navigate({ search: `?${p}` }, { preventScrollReset: true, state: { hotelFromResults: true } })
  }
  const close = () => {
    // Opened from the results in this visit: the browser's own way back. Otherwise (a reload, a shared link) the hotel is taken out of the address.
    if ((location.state as { hotelFromResults?: boolean } | null)?.hotelFromResults) return navigate(-1)
    const p = new URLSearchParams(params)
    p.delete('hotel')
    p.delete('hk')
    setParams(p, { replace: true, preventScrollReset: true })
  }
  const provider = status.credit?.name ?? 'the provider'

  if (openId && asked)
    return (
      <section id={id} aria-label="Hotel" className="scroll-mt-32 border-b border-rule bg-paper">
        <Container className="py-7 lg:py-9">
          <HotelDetail
            key={openId}
            id={openId}
            k={openKey}
            stay={asked}
            town={town}
            listed={hotels.find((h) => h.id === openId) ?? null}
            provider={provider}
            booking={status.booking}
            backLabel={hotels.length ? `Back to ${plural(hotels.length, 'hotel')} in ${town?.city ?? 'your search'}` : 'Back to the search'}
            onBack={close}
          />
        </Container>
      </section>
    )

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
        <div ref={results} aria-live="polite" aria-busy={search.status === 'searching'} className={asked ? 'mt-6' : ''}>
          {asked && search.status === 'searching' && (
            <>
              <p className="text-[15px] text-muted">Asking {provider} for prices in {town?.city}, {dayWords(asked.checkin)} to {dayWords(asked.checkout)}.</p>
              <ul aria-hidden="true" className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((i) => <CardSkeleton key={i} className={`${i === 2 ? 'max-xl:hidden' : ''} ${i === 1 ? 'max-sm:hidden' : ''}`} />)}
              </ul>
            </>
          )}
          {asked && search.status === 'problem' && (
            <State title="Prices could not be fetched" tone="signal" actions={<button type="button" onClick={() => setTurn(turn + 1)} className={buttonClass({ variant: 'ink', size: 'sm' })}>Try again</button>}>
              {search.problem}
            </State>
          )}
          {asked && search.status === 'ready' && !hotels.length && (
            <State
              title={`No rooms in ${town?.city} for these dates`}
              actions={
                <>
                  {asked.checkin > plusDays(today, 0) && <button type="button" onClick={() => shift(-1)} className={buttonClass({ variant: 'line', size: 'sm', className: 'bg-white' })}>A day earlier</button>}
                  <button type="button" onClick={() => shift(1)} className={buttonClass({ variant: 'line', size: 'sm', className: 'bg-white' })}>A day later</button>
                  <button type="button" onClick={() => shift(7)} className={buttonClass({ variant: 'line', size: 'sm', className: 'bg-white' })}>A week later</button>
                </>
              }
            >
              {provider} has no hotel with rooms on offer in {town?.city} for {dayWords(asked.checkin)} to {dayWords(asked.checkout)}, {guestWords(asked)}. Other dates often do, and so may a town nearby.
            </State>
          )}
          {asked && search.status === 'ready' && hotels.length > 0 && (
            <>
              <div className="border-b-2 border-ink pb-3">
                <p className="text-[15px]">
                  <b className="text-[21px] font-bold tracking-[-0.02em]">{shown.length === hotels.length ? plural(hotels.length, 'hotel') : `${shown.length} of ${plural(hotels.length, 'hotel')}`} in {town?.city}</b>
                  <span className="ml-2.5 text-muted">{dayWords(asked.checkin)} to {dayWords(asked.checkout)}, {plural(nightsBetween(asked.checkin, asked.checkout), 'night')}, {guestWords(asked)}</span>
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
                  {(can.stars.length > 0 || can.free || can.breakfast) && (
                    <div role="group" aria-label="Show only" className="flex flex-wrap items-center gap-1.5 text-[13.5px]">
                      <span className="mr-1 text-muted">Show only</span>
                      {can.free && <Toggle on={filter.free} onClick={() => setFilter({ ...filter, free: !filter.free })}>Free cancellation</Toggle>}
                      {can.breakfast && <Toggle on={filter.breakfast} onClick={() => setFilter({ ...filter, breakfast: !filter.breakfast })}>Breakfast included</Toggle>}
                      {can.stars.map((n) => <Toggle key={n} on={filter.stars === n} onClick={() => setFilter({ ...filter, stars: filter.stars === n ? 0 : n })}>{n === 5 ? '5 stars' : `${n} stars and up`}</Toggle>)}
                    </div>
                  )}
                  <div role="group" aria-label="Order" className="flex flex-wrap items-center gap-1.5 text-[13.5px]">
                    <span className="mr-1 text-muted">Order</span>
                    <Toggle on={sort === 'price'} onClick={() => setSort('price')}>Lowest price</Toggle>
                    {can.rating && <Toggle on={sort === 'rating'} onClick={() => setSort('rating')}>Guest rating</Toggle>}
                    {can.distance && <Toggle on={sort === 'distance'} onClick={() => setSort('distance')}>Nearest the centre</Toggle>}
                  </div>
                </div>
              </div>
              {sorted.length ? (
                <ul className="mt-5 grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {sorted.map((h) => <HotelCard key={h.id} hotel={h} stay={asked} booking={status.booking} provider={provider} where={fromCentre(h.location, town)?.words ?? null} onOpen={() => open(h)} />)}
                </ul>
              ) : (
                <div className="mt-5">
                  <State title="None of them match all of that" actions={<button type="button" onClick={() => setFilter({ stars: 0, free: false, breakfast: false })} className={buttonClass({ variant: 'ink', size: 'sm' })}>{`Show all ${hotels.length}`}</button>}>
                    The {plural(hotels.length, 'hotel')} found for these dates are still there; take a condition away to see them.
                  </State>
                </div>
              )}
              <p className="mt-5 max-w-[80ch] text-[12.5px] leading-snug text-muted">
                Prices are the lowest total {provider} found for the whole stay, {search.answer?.fetchedAt ? `${ago(search.answer.fetchedAt)}` : 'just now'}, with the taxes it collects included; anything paid at the hotel is shown beside the price.
                They change often: the price and conditions on the booking page are the ones that count, and they can differ from what is shown here.
              </p>
            </>
          )}
        </div>
      </Container>
    </section>
  )
}

type Sort = 'price' | 'rating' | 'distance'
type Filter = { stars: number; free: boolean; breakfast: boolean }

/** The hotels that meet every condition chosen. */
const narrow = (hotels: HotelRate[], f: Filter) => hotels.filter((h) => (!f.stars || (h.stars ?? 0) >= f.stars) && (!f.free || h.refundable === true) && (!f.breakfast || hasBreakfast(h.board)))

/** Which orders and conditions this answer can honour: only those that would tell hotels apart. */
function choices(hotels: HotelRate[], town: ReturnType<typeof townById>) {
  const some = (test: (h: HotelRate) => boolean) => hotels.some(test) && !hotels.every(test)
  return {
    free: some((h) => h.refundable === true),
    breakfast: some((h) => hasBreakfast(h.board)),
    stars: [3, 4, 5].filter((n) => some((h) => (h.stars ?? 0) >= n)),
    rating: hotels.filter((h) => h.rating != null).length > 1,
    distance: hotels.filter((h) => fromCentre(h.location, town)).length > 1,
  }
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={buttonClass({ variant: 'line', size: 'sm', className: 'bg-white px-3 py-1 text-[13px] aria-pressed:bg-ink' })}>{children}</button>
}

/** A search with nothing to list, or one that could not be made: what happened, and what to do next. */
function State({ title, children, actions, tone = 'ink' }: { title: string; children: React.ReactNode; actions?: React.ReactNode; tone?: 'ink' | 'signal' }) {
  return (
    <div className={`rounded-[10px] border border-rule bg-white p-5 sm:p-6 ${tone === 'signal' ? 'border-l-[3px] border-l-signal' : 'border-l-[3px] border-l-ink'}`}>
      <h3 className="text-[21px] font-bold tracking-[-0.02em]">{title}</h3>
      <p className="mt-1.5 max-w-[62ch] text-[15.5px] leading-[1.5] text-muted">{children}</p>
      {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/** The shape of a result while prices are asked for. */
function CardSkeleton({ className }: { className?: string }) {
  return (
    <li className={`overflow-hidden rounded-[8px] border border-rule bg-white ${className ?? ''}`}>
      <div className="shimmer aspect-[3/2] bg-paper-2" />
      <div className="p-4">
        <div className="shimmer h-5 w-[70%] rounded-full bg-paper-2" />
        <div className="shimmer mt-2.5 h-3.5 w-[50%] rounded-full bg-paper" />
        <div className="shimmer mt-5 h-3.5 w-[60%] rounded-full bg-paper" />
        <div className="shimmer mt-6 h-7 w-[40%] rounded-[6px] bg-paper-2" />
        <div className="mt-4 flex gap-2"><div className="shimmer h-10 flex-1 rounded-full bg-paper-2" /><div className="shimmer h-10 flex-1 rounded-full bg-paper" /></div>
      </div>
    </li>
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

function HotelCard({ hotel: h, stay, booking, provider, where, onOpen }: { hotel: HotelRate; stay: Stay; booking: boolean; provider: string; where: string | null; onOpen: () => void }) {
  const [failed, setFailed] = useState(false)
  const nights = nightsBetween(stay.checkin, stay.checkout)
  const until = h.freeUntil ? new Date(h.freeUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : null
  return (
    <li data-hotel={h.id} className="flex min-w-0 flex-col overflow-hidden rounded-[8px] border border-rule bg-white">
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
        <h3 className="text-[19px] font-bold leading-[1.15] tracking-[-0.02em]" translate="no">{h.name}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[13.5px] text-muted">
          {h.stars != null && <Stars n={h.stars} className="text-ink" />}
          {(where || h.address) && <span className="min-w-0 truncate">{where ?? h.address}</span>}
        </p>

        <ul className="mt-3 space-y-1 text-[13.5px]">
          {h.room && <li className="text-muted" translate="no">{h.room}</li>}
          {h.board && <li>{h.board}</li>}
          {h.refundable === true && <li className="flex items-center gap-1.5 font-semibold"><Check aria-hidden="true" className="size-4 text-signal-deep" strokeWidth={3} /> Free cancellation{until ? ` until ${until}` : ''}</li>}
          {h.refundable === false && <li className="text-muted">Non-refundable</li>}
        </ul>

        <div className="mt-auto pt-4">
          <p className="min-w-0">
            <b className="block text-[26px] font-extrabold leading-none tracking-[-0.03em] tabular-nums" translate="no">{money(h.price, h.currency)}</b>
            <span className="mt-1 block text-[12.5px] text-muted">
              total for {plural(nights, 'night')}{nights > 1 ? `, ${money(h.price / nights, h.currency)} a night` : ''}
            </span>
            {h.payAtHotel.map((f) => <span key={f.description + f.amount} className="block text-[12.5px] text-muted">plus {money(f.amount, f.currency)} at the hotel ({f.description.toLowerCase()})</span>)}
          </p>
        </div>

        <div className="mt-3.5 flex flex-wrap gap-2">
          {h.detailKey && (
            <button type="button" data-open onClick={onOpen} data-track="hotel:open" aria-label={`${h.name}: rooms, pictures and every rate`} className={buttonClass({ variant: 'ink', size: 'sm', className: 'min-h-10 flex-1' })}>
              Rooms and details <ArrowRight aria-hidden="true" className="size-4" />
            </button>
          )}
          {booking && h.bookUrl && (
            <a href={h.bookUrl} target="_blank" rel="noopener noreferrer sponsored" data-track="hotel:book" className={buttonClass({ variant: 'line', size: 'sm', className: 'min-h-10 flex-1' })}>
              Book at {provider} <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          )}
        </div>
      </div>
    </li>
  )
}
