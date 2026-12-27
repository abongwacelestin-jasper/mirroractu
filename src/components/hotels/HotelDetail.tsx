/**
 * One hotel, opened from a search result: its pictures, where it is, what it says of itself, every
 * room and rate it offers for the stay searched, its facilities and its rules. Commercial content,
 * labelled as on the search: a booking made through it earns MirrorActu a commission.
 *
 * Everything is the provider's own: the description and pictures as it sends them (as plain text
 * and plain images), the prices as it quotes them for this stay (the total, what of it is tax,
 * and what is paid at the hotel, each apart), the cancellation charges with their real times. The
 * provider's machine-written review summaries are not shown.
 *
 * Booking is not done here. "Book" opens the provider's own checkout for that very offer, where
 * the price is confirmed before anything is paid; the site never sees a card.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, BedDouble, Check, ChevronLeft, ChevronRight, Images, MapPin, Users, X } from 'lucide-react'

import { AdTag } from '@/components/ads/AdSlot'
import { buttonClass } from '@/components/ui'
import type { Town } from '@/data/towns'
import { HotelDetail as Detail, HotelOffer, HotelRate, HotelRoom, Stay, useHotelDetail, useHotelOffers } from '@/live/hotels'
import { ago } from '@/live/webTrends'

import { Stars, cancellationWords, dayWords, fromCentre, groupFacilities, guestWords, hasBreakfast, money, nightsBetween, plural } from './parts'

type Props = {
  id: string
  k: string | undefined
  stay: Stay
  town: Town | null
  /** The search's own line for this hotel, when the search that listed it is in hand. */
  listed: HotelRate | null
  provider: string
  booking: boolean
  /** "Back to 23 hotels in Kigali" */
  backLabel: string
  onBack: () => void
}

export function HotelDetail({ id, k, stay, town, listed, provider, booking, backLabel, onBack }: Props) {
  const hotel = useHotelDetail(id, k)
  const [turn, setTurn] = useState(0)
  const rates = useHotelOffers(id, k, stay, turn)
  const heading = useRef<HTMLHeadingElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState<number | null>(null)
  const nights = nightsBetween(stay.checkin, stay.checkout)

  // Opened: the view starts at its top, and the name takes the focus.
  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    top.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
    heading.current?.focus({ preventScroll: true })
  }, [id])

  const name = hotel?.name ?? listed?.name ?? null
  const stars = hotel?.stars ?? listed?.stars ?? null
  const rating = hotel?.rating ?? listed?.rating ?? null
  const reviews = hotel?.reviews ?? listed?.reviews ?? null
  const address = hotel?.address ?? listed?.address ?? null
  const where = fromCentre(hotel?.location ?? listed?.location, town)
  const offers = rates.answer?.offers ?? []
  const cheapest = offers[0] ?? null
  const images = hotel?.images ?? []

  return (
    <div ref={top} className="scroll-mt-32">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <button type="button" onClick={onBack} className={buttonClass({ variant: 'line', size: 'sm', className: 'min-h-10 bg-white' })}>
          <ArrowLeft aria-hidden="true" className="size-4" /> {backLabel}
        </button>
        <p className="text-[13.5px] text-muted">
          {town?.city ? `${town.city}, ` : ''}{dayWords(stay.checkin)} to {dayWords(stay.checkout)}, {plural(nights, 'night')}, {guestWords(stay)}
        </p>
      </div>

      {/* The hotel's name and standing */}
      <header className="mt-5">
        <p className="flex items-center gap-2.5 text-[12.5px] text-muted"><AdTag>Commercial</AdTag> Not from the newsroom</p>
        {name ? (
          <h2 ref={heading} tabIndex={-1} className="mt-2.5 max-w-[22em] text-[clamp(30px,4.2vw,58px)] font-bold leading-[0.98] tracking-[-0.04em] outline-none" translate="no">{name}</h2>
        ) : (
          <div ref={heading as React.RefObject<HTMLDivElement>} tabIndex={-1} className="shimmer mt-3 h-[clamp(34px,4.4vw,60px)] w-[min(80%,560px)] rounded-[6px] bg-paper-2 outline-none" role="status" aria-label="Reading the hotel’s details" />
        )}
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[14.5px]">
          {stars != null && <Stars n={stars} />}
          {rating != null && (
            <span>
              <b className="mr-1.5 bg-ink px-2 py-0.5 text-[15px] font-extrabold tabular-nums text-white">{rating.toFixed(1)}</b>
              <span className="text-muted">out of 10 from guests{reviews ? `, ${reviews.toLocaleString('en')} reviews` : ''}</span>
            </span>
          )}
          {hotel?.kind && <span className="text-muted">{hotel.kind}</span>}
        </p>
        {(address || where) && (
          <p className="mt-2 flex items-start gap-1.5 text-[14.5px] text-muted">
            <MapPin aria-hidden="true" className="mt-[3px] size-4 flex-none text-signal-deep" />
            <span>{[address, hotel?.city && !(address ?? '').includes(hotel.city) ? hotel.city : null].filter(Boolean).join(', ')}{where && town ? `${address ? '. ' : ''}${where.words} of ${town.city}` : ''}</span>
          </p>
        )}
      </header>

      {hotel === null && (
        <div className="mt-6 border-l-2 border-signal pl-4">
          <p className="max-w-[60ch] text-[15.5px] leading-[1.5]">This hotel’s description and pictures could not be read just now. Its rooms and prices are below when the provider has them; the search is still where you left it.</p>
        </div>
      )}

      {/* Pictures */}
      {hotel === undefined && <div aria-hidden="true" className="shimmer mt-6 h-[220px] rounded-[8px] bg-paper-2 sm:h-[380px]" />}
      {images.length > 0 && <Gallery images={images} name={hotel!.name} provider={provider} onOpen={setShown} />}
      {shown !== null && images.length > 0 && <Lightbox images={images} name={hotel!.name} at={shown} onClose={() => setShown(null)} />}

      <div className="mt-8 grid gap-x-10 gap-y-9 lg:grid-cols-12">
        <div className="order-2 min-w-0 lg:order-1 lg:col-span-8">
          {hotel && hotel.description.length > 0 && <About paragraphs={hotel.description} provider={provider} />}

          <section aria-labelledby={`${id}-rooms`} className={hotel && hotel.description.length ? 'mt-10' : ''}>
            <SectionHead id={`${id}-rooms`} title="Rooms and prices" note={`For ${dayWords(stay.checkin)} to ${dayWords(stay.checkout)}, ${guestWords(stay)}. Each price is the total for the stay.`} />
            <div aria-live="polite" aria-busy={rates.status === 'loading'}>
              {rates.status === 'loading' && <OffersSkeleton provider={provider} />}
              {rates.status === 'problem' && (
                <Notice title="Prices are not here just now" action={<button type="button" onClick={() => setTurn(turn + 1)} className={buttonClass({ variant: 'ink', size: 'sm' })}>Try again</button>}>
                  {rates.problem}
                </Notice>
              )}
              {rates.status === 'ready' && !offers.length && (
                <Notice title="No rooms left for these dates" action={<button type="button" onClick={onBack} className={buttonClass({ variant: 'ink', size: 'sm' })}>{backLabel}</button>}>
                  {provider} has nothing on offer at this hotel for {dayWords(stay.checkin)} to {dayWords(stay.checkout)}. Rooms go as people book: other dates, or another hotel from your search, may have them.
                </Notice>
              )}
              {rates.status === 'ready' && offers.length > 0 && (
                <>
                  <Offers offers={offers} rooms={hotel?.rooms ?? []} nights={nights} booking={booking} provider={provider} />
                  <p className="mt-4 max-w-[80ch] text-[12.5px] leading-snug text-muted">
                    Prices from {provider}, {rates.answer?.fetchedAt ? ago(rates.answer.fetchedAt) : 'just now'}, with the taxes it collects included; anything paid at the hotel is shown apart. They change often: the price and conditions on the booking page are the ones that count.
                    {rates.answer?.hotelUrl && booking && (
                      <> <a href={rates.answer.hotelUrl} target="_blank" rel="noopener noreferrer sponsored" data-track="hotel:page" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current">This hotel at {provider}</a></>
                    )}
                  </p>
                </>
              )}
            </div>
          </section>

          {hotel && hotel.facilities.length > 0 && (
            <section aria-labelledby={`${id}-facilities`} className="mt-10">
              <SectionHead id={`${id}-facilities`} title="What the hotel has" note={`As the hotel lists it with ${provider}.`} />
              <div className="grid gap-x-8 gap-y-6 border-t-2 border-ink pt-4 sm:grid-cols-2 xl:grid-cols-3">
                {groupFacilities(hotel.facilities).map((g) => (
                  <div key={g.kind} className="min-w-0">
                    <h4 className="text-[15px] font-bold tracking-[-0.01em]">{g.kind}</h4>
                    <ul className="mt-1.5 space-y-1 text-[14px] text-muted">
                      {g.items.map((f) => <li key={f} className="flex gap-2"><Check aria-hidden="true" className="mt-[3px] size-3.5 flex-none text-signal-deep" strokeWidth={3} />{f}</li>)}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          {hotel && <GoodToKnow hotel={hotel} id={id} />}
        </div>

        {/* The stay, the lowest price and where the hotel is */}
        <aside aria-label="Your stay" className="order-1 min-w-0 lg:order-2 lg:col-span-4">
          <div className="lg:sticky lg:top-[calc(72px+var(--head-x))]">
            <StayCard stay={stay} nights={nights} cheapest={cheapest} loading={rates.status === 'loading'} listed={rates.status === 'ready' ? null : listed} booking={booking} provider={provider} roomsId={`${id}-rooms`} />
            {(where || hotel?.location) && town && <Locator where={where} at={hotel?.location ?? listed?.location ?? null} town={town} name={name ?? 'The hotel'} />}
          </div>
        </aside>
      </div>
    </div>
  )
}

function SectionHead({ id, title, note }: { id: string; title: string; note?: string }) {
  return (
    <div className="mb-4">
      <h3 id={id} className="text-[clamp(22px,2vw,28px)] font-bold tracking-[-0.03em]">{title}</h3>
      {note && <p className="mt-1 max-w-[62ch] text-[14px] text-muted">{note}</p>}
    </div>
  )
}

function Notice({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-[8px] border border-rule bg-white p-5">
      <h4 className="text-[19px] font-bold tracking-[-0.02em]">{title}</h4>
      <p className="mt-1.5 max-w-[60ch] text-[15px] leading-[1.5] text-muted">{children}</p>
      {action && <p className="mt-4">{action}</p>}
    </div>
  )
}

/* ---------- Pictures ---------- */

type Picture = Detail['images'][number]

/** The main picture large, four more beside it; on a phone, a row to swipe. Each opens the full set. */
function Gallery({ images, name, provider, onOpen }: { images: Picture[]; name: string; provider: string; onOpen: (i: number) => void }) {
  const [gone, setGone] = useState<string[]>([])
  const live = images.map((img, i) => ({ img, i })).filter(({ img }) => !gone.includes(img.url))
  if (!live.length) return null
  const lead = live.slice(0, 5)
  const alt = (p: Picture, i: number) => p.caption ?? `${name}, picture ${i + 1}`
  return (
    <figure className="mt-6">
      {/* Phone: one row, each picture snapping into place */}
      <ul aria-label={`Pictures of ${name}`} className="no-scrollbar -mx-[18px] flex snap-x snap-mandatory gap-2 overflow-x-auto px-[18px] sm:hidden [&::-webkit-scrollbar]:hidden">
        {live.slice(0, 12).map(({ img, i }) => (
          <li key={img.url} className="w-[84%] flex-none snap-center">
            <button type="button" onClick={() => onOpen(i)} aria-label={`${alt(img, i)}: open larger`} className="media block aspect-[4/3] w-full bg-paper-2">
              <img src={img.url} alt="" loading={i ? 'lazy' : 'eager'} decoding="async" referrerPolicy="no-referrer" onError={() => setGone((g) => [...g, img.url])} className="size-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {/* Wider: the main picture, and up to four beside it */}
      <div className={`hidden gap-2 sm:grid ${lead.length >= 5 ? 'h-[clamp(300px,34vw,460px)] grid-cols-4 grid-rows-2' : lead.length >= 3 ? 'h-[clamp(280px,30vw,420px)] grid-cols-3 grid-rows-2' : 'h-[clamp(260px,30vw,420px)] grid-cols-1'}`}>
        {(lead.length >= 5 ? lead : lead.length >= 3 ? lead.slice(0, 3) : lead.slice(0, 1)).map(({ img, i }, n) => (
          <button key={img.url} type="button" onClick={() => onOpen(i)} aria-label={`${alt(img, i)}: open larger`} className={`media group block min-h-0 bg-paper-2 ${n === 0 ? 'col-span-2 row-span-2' : ''}`}>
            <img src={n === 0 ? (img.large ?? img.url) : img.url} alt="" loading={n ? 'lazy' : 'eager'} decoding="async" referrerPolicy="no-referrer" onError={() => setGone((g) => [...g, img.url])} className="size-full object-cover transition-transform duration-700 ease-[var(--ease-out-strong)] motion-safe:group-hover:scale-[1.03]" />
          </button>
        ))}
      </div>
      <figcaption className="mt-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[12.5px] text-muted">
        <span>Pictures from {provider}, as the hotel supplied them.</span>
        {live.length > 1 && (
          <button type="button" onClick={() => onOpen(live[0].i)} className="inline-flex items-center gap-1.5 font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">
            <Images aria-hidden="true" className="size-4" /> {`All ${live.length} pictures`}
          </button>
        )}
      </figcaption>
    </figure>
  )
}

/** Every picture, one at a time, over the page: arrows and the arrow keys move, Escape closes, and the focus goes back where it was. */
function Lightbox({ images, name, at, onClose }: { images: Picture[]; name: string; at: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [i, setI] = useState(at)
  const n = images.length
  const step = (by: number) => setI((v) => (v + by + n) % n)
  useEffect(() => {
    // Not closed again on the way out: leaving the page takes the dialog with it, and closing here would report a close nobody asked for.
    const el = dialog.current
    if (el && !el.open) el.showModal()
  }, [])
  const img = images[i]
  return (
    <dialog
      ref={dialog}
      aria-label={`Pictures of ${name}`}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') step(1)
        if (e.key === 'ArrowLeft') step(-1)
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-ink/95 p-0 text-white backdrop:bg-ink/80"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <p className="min-w-0 truncate text-[14px]"><b className="tabular-nums">{i + 1}</b> <span className="text-mirror-light">of {n}{img.caption ? `: ${img.caption}` : ''}</span></p>
          <button type="button" autoFocus onClick={onClose} aria-label="Close the pictures" className="grid size-10 flex-none place-items-center rounded-full border border-rule-dark hover:border-white">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          <img key={img.url} src={img.large ?? img.url} alt={img.caption ?? `${name}, picture ${i + 1} of ${n}`} decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 m-auto max-h-full max-w-full object-contain motion-safe:animate-[ma-fade_0.25s_var(--ease-out-strong)]" />
          {n > 1 && (
            <>
              <button type="button" onClick={() => step(-1)} aria-label="The picture before" className="absolute left-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-ink/70 hover:bg-ink sm:left-5"><ChevronLeft aria-hidden="true" className="size-6" /></button>
              <button type="button" onClick={() => step(1)} aria-label="The next picture" className="absolute right-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-ink/70 hover:bg-ink sm:right-5"><ChevronRight aria-hidden="true" className="size-6" /></button>
            </>
          )}
        </div>
        <p className="px-4 py-3 text-center text-[12.5px] text-mirror sm:px-6">{name}</p>
      </div>
    </dialog>
  )
}

/* ---------- What the hotel says of itself ---------- */

function About({ paragraphs, provider }: { paragraphs: string[]; provider: string }) {
  const long = paragraphs.length > 2 || paragraphs.join(' ').length > 620
  const [all, setAll] = useState(false)
  const shown = all || !long ? paragraphs : paragraphs.slice(0, 2)
  const panel = useId()
  return (
    <section aria-label="About the hotel">
      <div id={panel} className="max-w-[68ch] space-y-3 font-serif text-[18px] leading-[1.55] sm:text-[19.5px]">
        {shown.map((p, i) => <p key={i} className={!all && long && i === shown.length - 1 ? 'line-clamp-4' : ''}>{p}</p>)}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-muted">
        {long && (
          <button type="button" aria-expanded={all} aria-controls={panel} onClick={() => setAll(!all)} className="text-[14px] font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">
            {all ? 'Show less' : 'Read all of it'}
          </button>
        )}
        <span>The hotel’s own description, from {provider}.</span>
      </p>
    </section>
  )
}

/* ---------- Rooms and prices ---------- */

function OffersSkeleton({ provider }: { provider: string }) {
  return (
    <div>
      <p role="status" className="text-[14.5px] text-muted">Asking {provider} for this hotel’s rooms.</p>
      <div aria-hidden="true" className="mt-3 space-y-3">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-[8px] border border-rule bg-white p-4 sm:p-5">
            <div className="shimmer h-5 w-[46%] rounded-full bg-paper-2" />
            <div className="shimmer mt-2.5 h-3.5 w-[30%] rounded-full bg-paper" />
            <div className="mt-5 grid gap-4 border-t border-rule pt-4 sm:grid-cols-[1fr_auto]">
              <div><div className="shimmer h-4 w-[38%] rounded-full bg-paper-2" /><div className="shimmer mt-2 h-3.5 w-[64%] rounded-full bg-paper" /></div>
              <div className="shimmer h-10 w-36 rounded-full bg-paper-2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The offers under the room each is for, cheapest room first; within a room, cheapest rate first. */
function Offers({ offers, rooms, nights, booking, provider }: { offers: HotelOffer[]; rooms: HotelRoom[]; nights: number; booking: boolean; provider: string }) {
  const groups = useMemo(() => {
    const by = new Map<string, { room: HotelRoom | null; name: string; offers: HotelOffer[] }>()
    for (const o of offers) {
      const room = o.roomId != null ? (rooms.find((r) => r.id === o.roomId) ?? null) : null
      const key = room ? `r${room.id}` : `n${o.room}`
      const g = by.get(key) ?? { room, name: room?.name ?? o.room, offers: [] }
      g.offers.push(o)
      by.set(key, g)
    }
    return [...by.values()]
  }, [offers, rooms])
  const [more, setMore] = useState(false)
  const FIRST = 6
  const shown = more ? groups : groups.slice(0, FIRST)
  return (
    <>
      <ul className="space-y-3">
        {shown.map((g) => <RoomGroup key={g.room ? g.room.id : g.name} group={g} nights={nights} booking={booking} provider={provider} />)}
      </ul>
      {groups.length > FIRST && (
        <p className="mt-4">
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className={buttonClass({ variant: 'line', size: 'sm', className: 'bg-white' })}>
            {more ? 'Show fewer rooms' : `Show the other ${plural(groups.length - FIRST, 'room')}`}
          </button>
        </p>
      )}
    </>
  )
}

function RoomGroup({ group: g, nights, booking, provider }: { group: { room: HotelRoom | null; name: string; offers: HotelOffer[] }; nights: number; booking: boolean; provider: string }) {
  const [failed, setFailed] = useState(false)
  const r = g.room
  const photo = r?.photos[0]
  const facts = r ? [r.size, r.sleeps ? `Sleeps ${r.sleeps}` : null, ...r.beds].filter(Boolean) : []
  return (
    <li className="overflow-hidden rounded-[8px] border border-rule bg-white">
      <div className="flex gap-4 p-4 sm:p-5">
        {photo && !failed ? (
          <img src={photo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="hidden h-[96px] w-[132px] flex-none rounded-[4px] bg-paper-2 object-cover sm:block" />
        ) : (
          <span aria-hidden="true" className="plate hidden h-[96px] w-[132px] flex-none place-items-center rounded-[4px] text-muted sm:grid"><BedDouble className="size-7" strokeWidth={1.5} /></span>
        )}
        <div className="min-w-0">
          <h4 className="text-[19px] font-bold leading-[1.2] tracking-[-0.02em]" translate="no">{g.name}</h4>
          {facts.length > 0 && (
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13.5px] text-muted">
              {facts.map((f, i) => <span key={i} className="inline-flex items-center gap-1">{i === 1 && r?.sleeps ? <Users aria-hidden="true" className="size-3.5" /> : null}{f}</span>)}
            </p>
          )}
          {r && r.amenities.length > 0 && <p className="mt-1.5 line-clamp-2 text-[13.5px] text-muted">{r.amenities.slice(0, 8).join(', ')}</p>}
        </div>
      </div>
      <ul>
        {g.offers.map((o) => <Rate key={o.key} o={o} named={r ? o.room !== r.name : false} nights={nights} booking={booking} provider={provider} />)}
      </ul>
    </li>
  )
}

/** One rate: what is included, the cancellation terms with their real deadline, and the price with its taxes apart. */
function Rate({ o, named, nights, booking, provider }: { o: HotelOffer; named: boolean; nights: number; booking: boolean; provider: string }) {
  const cancel = cancellationWords(o)
  const taxes = o.included.reduce((sum, t) => (t.currency === o.currency ? sum + t.amount : sum), 0)
  return (
    <li className="grid gap-x-6 gap-y-3 border-t border-rule px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5">
      <div className="min-w-0">
        {/* The supplier's own name for the room is what the hotel is sent: always shown when it differs. */}
        {named && <p className="mb-1 text-[13px] text-muted" translate="no">{o.room}</p>}
        <p className="flex flex-wrap items-center gap-x-2 text-[15.5px] font-semibold">
          {o.board ?? 'Board not stated'}
          {hasBreakfast(o.board, o.boardCode) && !/breakfast/i.test(o.board ?? '') && <span className="text-[13px] font-normal text-muted">breakfast included</span>}
        </p>
        <p className={`mt-1 flex items-start gap-1.5 text-[14px] ${cancel.free ? 'font-semibold' : ''}`}>
          {cancel.free && <Check aria-hidden="true" className="mt-[3px] size-4 flex-none text-signal-deep" strokeWidth={3} />}
          <span>{cancel.head}</span>
        </p>
        {cancel.lines.map((l) => <p key={l} className="mt-0.5 text-[13px] text-muted">{l}</p>)}
      </div>
      <div className="min-w-0 sm:text-right">
        <p>
          <b className="block text-[24px] font-extrabold leading-none tracking-[-0.03em] tabular-nums" translate="no">{money(o.price, o.currency)}</b>
          <span className="mt-1 block text-[12.5px] text-muted">total for {plural(nights, 'night')}{nights > 1 ? `, ${money(o.price / nights, o.currency)} a night` : ''}</span>
          {taxes > 0 && <span className="block text-[12.5px] text-muted">includes {money(taxes, o.currency)} in taxes and fees</span>}
          {o.payAtHotel.map((f) => <span key={f.description + f.amount} className="block text-[12.5px] font-semibold text-ink">plus {money(f.amount, f.currency)} paid at the hotel ({f.description.toLowerCase()})</span>)}
        </p>
        {booking && o.bookUrl && (
          <a href={o.bookUrl} target="_blank" rel="noopener noreferrer sponsored" data-track="hotel:book-rate" className={buttonClass({ variant: 'ink', size: 'sm', className: 'mt-3 min-h-10 w-full sm:w-auto' })}>
            Book at {provider} <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        )}
      </div>
    </li>
  )
}

/* ---------- The stay ---------- */

function StayCard({ stay, nights, cheapest, loading, listed, booking, provider, roomsId }: { stay: Stay; nights: number; cheapest: HotelOffer | null; loading: boolean; listed: HotelRate | null; booking: boolean; provider: string; roomsId: string }) {
  // The hotel's own rates once they are in; until then the search's price for it, which is the same question asked a moment earlier.
  const from = cheapest ?? (listed ? { price: listed.price, currency: listed.currency, payAtHotel: listed.payAtHotel } : null)
  return (
    <div className="rounded-[10px] bg-ink p-5 text-white">
      <dl className="grid grid-cols-2 gap-x-4 border-b border-rule-dark pb-4">
        <div>
          <dt className="text-[12.5px] text-mirror">Check-in</dt>
          <dd className="mt-0.5 text-[16px] font-semibold">{dayWords(stay.checkin)}</dd>
        </div>
        <div className="border-l border-rule-dark pl-4">
          <dt className="text-[12.5px] text-mirror">Check-out</dt>
          <dd className="mt-0.5 text-[16px] font-semibold">{dayWords(stay.checkout)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-[13.5px] text-mirror-light">{plural(nights, 'night')}, {guestWords(stay)}</p>
      <div className="mt-4" aria-live="polite">
        {from ? (
          <p>
            <span className="block text-[12.5px] text-mirror">{cheapest ? 'Lowest price now' : 'From'}</span>
            <b className="mt-0.5 block text-[clamp(34px,3.2vw,44px)] font-extrabold leading-none tracking-[-0.04em] tabular-nums" translate="no">{money(from.price, from.currency)}</b>
            <span className="mt-1.5 block text-[13px] text-mirror-light">total for the stay{nights > 1 ? `, ${money(from.price / nights, from.currency)} a night` : ''}</span>
            {from.payAtHotel.map((f) => <span key={f.description + f.amount} className="block text-[13px] text-mirror-light">plus {money(f.amount, f.currency)} at the hotel ({f.description.toLowerCase()})</span>)}
          </p>
        ) : loading ? (
          <div aria-hidden="true"><div className="shimmer-dark h-3 w-20 rounded-full bg-ink-3" /><div className="shimmer-dark mt-2 h-10 w-40 rounded-[6px] bg-ink-3" /></div>
        ) : (
          <p className="text-[14.5px] text-mirror-light">No price for these dates at the moment.</p>
        )}
      </div>
      <div className="mt-5 flex flex-col gap-2">
        {booking && cheapest?.bookUrl && (
          <a href={cheapest.bookUrl} target="_blank" rel="noopener noreferrer sponsored" data-track="hotel:book" className={buttonClass({ className: 'min-h-11 w-full' })}>
            Book at {provider} <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        )}
        {(cheapest || loading) && <a href={`#${roomsId}`} className={buttonClass({ variant: 'line', className: 'min-h-11 w-full border-rule-dark text-white hover:border-white' })}>See every room and rate</a>}
      </div>
      {booking && <p className="mt-3 text-[12px] leading-snug text-mirror">You book and pay on {provider}’s pages, where the price is confirmed first. MirrorActu earns a commission on a booking; editors have no part in it.</p>}
    </div>
  )
}

/* ---------- Where it is ---------- */

/**
 * A dial, not a map: the centre of the town in the middle, north at the top, and the hotel at its
 * distance and direction. Drawn here from two positions; no map service is asked for anything.
 */
function Locator({ where, at, town, name }: { where: ReturnType<typeof fromCentre>; at: { lat: number; lon: number } | null; town: Town; name: string }) {
  const S = 220
  const C = S / 2
  // The outer ring is the first round distance beyond the hotel.
  const outer = where ? ([1, 2, 5, 10, 20, 50, 100].find((r) => r >= where.km * 1.15) ?? 100) : 0
  const reach = C - 26
  const rad = where ? (where.bearing - 90) * (Math.PI / 180) : 0
  const d = where ? (where.km / outer) * reach : 0
  const [x, y] = [C + Math.cos(rad) * d, C + Math.sin(rad) * d]
  const osm = at ? `https://www.openstreetmap.org/?mlat=${at.lat.toFixed(5)}&mlon=${at.lon.toFixed(5)}#map=16/${at.lat.toFixed(5)}/${at.lon.toFixed(5)}` : null
  return (
    <section aria-label="Where the hotel is" className="mt-4 rounded-[10px] border border-rule bg-white p-5">
      {where && (
        <div className="flex items-center gap-4">
          <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label={`${name}: ${where.words.toLowerCase()} of ${town.city}`} className="size-[132px] flex-none">
            {[1, 0.5].map((f) => <circle key={f} cx={C} cy={C} r={reach * f} fill="none" stroke="currentColor" strokeOpacity={0.16} strokeDasharray={f === 1 ? undefined : '3 5'} />)}
            <line x1={C} y1={C - reach} x2={C} y2={C + reach} stroke="currentColor" strokeOpacity={0.1} />
            <line x1={C - reach} y1={C} x2={C + reach} y2={C} stroke="currentColor" strokeOpacity={0.1} />
            <text x={C} y={15} textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor">N</text>
            <text x={C + 4} y={C + reach + 16} fontSize="13" fill="currentColor" fillOpacity={0.6} textAnchor="middle">{outer} km</text>
            {where.km >= 0.3 && <line x1={C} y1={C} x2={x} y2={y} stroke="#ff5a36" strokeWidth={2} strokeDasharray="5 4" />}
            <circle cx={C} cy={C} r={4.5} fill="currentColor" />
            <circle cx={x} cy={y} r={8} fill="#ff5a36" stroke="#fff" strokeWidth={2.5} />
          </svg>
          <p className="min-w-0">
            <b className="block text-[17px] font-bold leading-[1.2] tracking-[-0.015em]">{where.words}</b>
            <span className="mt-1 block text-[13.5px] text-muted">of {town.city}, in a straight line. The dot in the middle is the town centre.</span>
          </p>
        </div>
      )}
      {osm && (
        <p className={where ? 'mt-4 border-t border-rule pt-3 text-[14px]' : 'text-[14px]'}>
          <a href={osm} target="_blank" rel="noopener noreferrer" data-track="hotel:map" className="inline-flex items-center gap-1.5 font-semibold underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">
            See it on OpenStreetMap <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        </p>
      )}
    </section>
  )
}

/* ---------- Times and rules ---------- */

function GoodToKnow({ hotel, id }: { hotel: Detail; id: string }) {
  const times = [
    hotel.checkin ? ['Check-in', `from ${hotel.checkin}${hotel.checkinUntil ? ` to ${hotel.checkinUntil}` : ''}`] : null,
    hotel.checkout ? ['Check-out', `by ${hotel.checkout}`] : null,
  ].filter((t): t is string[] => !!t)
  const important = hotel.important ?? []
  const instructions = hotel.instructions ?? []
  const policies = hotel.policies ?? []
  if (!times.length && !important.length && !instructions.length && !policies.length) return null
  return (
    <section aria-labelledby={`${id}-know`} className="mt-10">
      <SectionHead id={`${id}-know`} title="Before you book" note="The hotel’s own times and rules, as it gives them." />
      <div className="border-t-2 border-ink">
        {times.length > 0 && (
          <dl className="grid gap-x-8 border-b border-rule py-4 sm:grid-cols-2">
            {times.map(([label, value]) => (
              <div key={label} className="flex items-baseline gap-3">
                <dt className="w-24 flex-none text-[13.5px] text-muted">{label}</dt>
                <dd className="text-[17px] font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {instructions.length > 0 && <Fold title="At check-in" lines={instructions} open />}
        {important.length > 0 && <Fold title="Important to know" lines={important} open={!instructions.length} />}
        {policies.map((p) => <Fold key={p.name} title={p.name} lines={[p.text]} />)}
      </div>
    </section>
  )
}

function Fold({ title, lines, open }: { title: string; lines: string[]; open?: boolean }) {
  return (
    <details open={open} className="group border-b border-rule">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3.5 text-[16px] font-semibold">
        {title}
        <ChevronRight aria-hidden="true" className="size-4 flex-none text-muted transition-transform duration-150 group-open:rotate-90" />
      </summary>
      <ul className="max-w-[72ch] space-y-1.5 pb-4 text-[14.5px] leading-[1.5] text-muted">
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
    </details>
  )
}
