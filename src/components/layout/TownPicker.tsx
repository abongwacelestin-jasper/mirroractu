import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, m as motion } from 'framer-motion'
import { Check, LocateFixed, MapPin } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { COUNTRIES, getCountry } from '@/data/geo'
import { townsOf } from '@/data/towns'
import { useEdition } from '@/lib/edition'
import { LocateProblem, NEAR_KM, locateProblem, townOfPlace, usePlace } from '@/lib/place'

const HOW = { ip: 'Estimated from your connection', device: 'Nearest town to your device', picked: 'You chose it' } as const
const PROBLEM: Record<LocateProblem, string> = {
  unsupported: 'This browser cannot share a position. Choose a town below.',
  denied: 'Location is blocked for this site in your browser. Choose a town below.',
  unavailable: 'Your device could not find its position. Choose a town below.',
  far: `No town we cover is within ${NEAR_KM} km of you. Choose the nearest below.`,
}

/**
 * The reader's town: what it is and how we know, "Use my location", and the edition's towns.
 * Dense on purpose: it sits in a small panel under the top bar, and in the edition dialog.
 */
export function TownPanel({ onDone, className }: { onDone?: () => void; className?: string }) {
  const [edition, setEdition] = useEdition()
  const { place, locate, pick } = usePlace()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<LocateProblem | null>(null)
  const towns = townsOf(edition.code)
  const current = townOfPlace(place)
  const elsewhere = !!place && edition.code !== 'INT' && place.country !== edition.code
  const theirs = place ? getCountry(place.country) : null
  const hasEdition = !!place && COUNTRIES.some((c) => c.code === place.country)

  const useDevice = async () => {
    setBusy(true)
    setProblem(null)
    const found = await locate()
    setBusy(false)
    if (found) onDone?.()
    else setProblem(locateProblem() ?? 'unavailable')
  }

  return (
    <div className={twMerge('text-ink', className)} translate="no">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Your town</p>
        {place && place.source !== 'ip' && (
          <button type="button" onClick={() => pick(null)} className="text-[12px] font-semibold text-muted underline underline-offset-2 hover:text-ink">Clear</button>
        )}
      </div>
      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 leading-tight">
        <span className="text-[17px] font-extrabold tracking-[-0.02em]">{place ? place.city : 'Not set'}</span>
        <span className="text-[12px] text-muted">
          {place ? `${place.country !== edition.code && theirs && theirs.code !== 'INT' ? `${theirs.name}. ` : ''}${HOW[place.source]}` : towns[0] ? `Weather shows ${towns[0].city}` : 'Choose a country edition to see its towns'}
        </span>
      </p>
      {place && !current && !elsewhere && towns[0] && <p className="mt-1 text-[12px] text-muted">We have no forecast for {place.city}, so the weather shows {towns[0].city}.</p>}
      {elsewhere && (
        <p className="mt-1 text-[12px] text-muted">
          Outside the {edition.name} edition, whose weather stays on {towns[0]?.city ?? 'its city'}.{' '}
          {hasEdition && (
            <button type="button" onClick={() => setEdition(place!.country)} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-2">
              Switch to {theirs!.name}
            </button>
          )}
        </p>
      )}

      <button
        type="button"
        onClick={useDevice}
        disabled={busy}
        className="mt-2.5 flex h-10 w-full sm:h-9 items-center justify-center gap-2 border border-ink text-[13.5px] font-semibold transition-colors duration-150 hover:bg-ink hover:text-white disabled:opacity-60"
      >
        <LocateFixed aria-hidden="true" className={twMerge('size-[15px]', busy && 'animate-pulse')} strokeWidth={2.2} />
        {busy ? 'Finding your town…' : 'Use my location'}
      </button>
      <p role="status" className={twMerge('text-[12px] leading-snug', problem ? 'mt-1.5 text-signal-deep' : 'sr-only')}>{problem ? PROBLEM[problem] : ''}</p>

      {towns.length > 0 && (
        <>
          <p className="mt-3 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Towns in {edition.name}</p>
          <ul className="mt-1 grid grid-cols-2 gap-px border border-rule bg-rule">
            {towns.map((t) => {
              const on = current?.id === t.id
              return (
                <li key={t.id} className="bg-white last:odd:col-span-2">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setProblem(null)
                      pick({ city: t.city, country: t.country, lat: t.lat, lon: t.lon })
                      onDone?.()
                    }}
                    className="flex h-10 w-full items-center justify-between sm:h-8 gap-1.5 px-2.5 text-left text-[13.5px] transition-colors duration-100 hover:bg-paper aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-white"
                  >
                    <span className="truncate">{t.city}</span>
                    {on && <Check aria-hidden="true" className="size-3.5 flex-none text-signal" strokeWidth={3} />}
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <p className="mt-2 text-[11.5px] leading-snug text-muted">Kept on this device only. Your exact position is never stored or sent.</p>
    </div>
  )
}

/** "· Douala ▾" beside the edition in the top bar, opening the town panel under it. */
export function TownButton() {
  const { place } = usePlace()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <span ref={box} className="relative inline-flex items-center" translate="no">
      <span aria-hidden="true" className="mx-2 text-mirror/60">·</span>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={place ? `Your town: ${place.city}. Change town` : 'Set your town'}
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1 font-semibold text-mirror-light hover:text-white aria-expanded:text-white"
      >
        <MapPin aria-hidden="true" className="size-[13px] flex-none" strokeWidth={2.2} />
        {place ? place.city : 'Set town'} ▾
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Your town"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="absolute left-0 top-[calc(100%+9px)] z-[70] w-[300px] whitespace-normal border border-rule border-t-[3px] border-t-signal bg-white p-3.5 shadow-[0_24px_50px_-18px_rgba(14,20,36,.55)]"
          >
            <TownPanel onDone={() => setOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  )
}
