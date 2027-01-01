import React, { useEffect, useState } from 'react'
import { BarChart3, Languages, Megaphone, Play, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { m as motion, useReducedMotion } from 'framer-motion'

import { Logo } from '@/components/brand/Logo'
import { Modal } from '@/components/overlays/Modal'
import { useToast } from '@/components/overlays/Toast'
import { PURPOSES as ALL_PURPOSES, Purpose, hasGlobalPrivacyControl, useConsent } from '@/lib/consent'
import { useVideoReady } from '@/live/video'

const ICONS: Record<Purpose, typeof Play> = { measurement: BarChart3, ads: Megaphone, translation: Languages, video: Play }

/**
 * The privacy choice. Small on first sight: one line for each service, with the whole of each one
 * press away ("Choose one by one"), and its parts arrive one after another. Centred on first visit and it stays until the reader chooses, because
 * nothing optional may run before then. Accept and Deny are the same size and colour; every
 * optional purpose starts switched off; and the same dialog reopens from "Cookie settings"
 * with the reader's current choice, where it can be closed without changing anything.
 */
export function ConsentModal({ settingsOpen, onSettings }: { settingsOpen: boolean; onSettings: (open: boolean) => void }) {
  const { decided, consent, save, denyAll } = useConsent()
  // YouTube is asked about only while the site has videos to play; otherwise it stays off and unmentioned.
  const hasVideo = useVideoReady()
  const PURPOSES = ALL_PURPOSES.filter((p) => p.id !== 'video' || hasVideo)
  const acceptAll = () => save({ measurement: true, ads: true, translation: true, video: hasVideo || !!consent?.video })
  const toast = useToast()
  const open = !decided || settingsOpen
  const blank: Record<Purpose, boolean> = { measurement: false, ads: false, translation: false, video: false }
  const [choice, setChoice] = useState(blank)
  const [details, setDetails] = useState(false)
  const gpc = hasGlobalPrivacyControl()

  // Each time it opens, start from what is stored (or everything off).
  useEffect(() => {
    if (!open) return
    setChoice(consent ? { measurement: consent.measurement, ads: consent.ads, translation: consent.translation, video: !!consent.video } : blank)
    setDetails(settingsOpen)
  }, [open])

  const finish = (action: () => void, message: string) => {
    action()
    onSettings(false)
    toast(message)
  }

  const button = 'min-h-11 flex-1 rounded-full border-2 border-ink px-4 py-2 text-[15px] font-semibold transition-[background-color,scale] duration-150 active:scale-[0.97] motion-reduce:active:scale-100'
  // Each part arrives a moment after the one above it, timed with the dialog itself (the same
  // animation library moves both, so they start together); nothing moves for reduced motion.
  const still = useReducedMotion()
  const rise = (n: number) => (still ? {} : { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.1 + n * 0.055, duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } })
  const pop = (n: number) => (still ? {} : { initial: { scale: 0.3, opacity: 0 }, animate: { scale: 1, opacity: 1 }, transition: { delay: 0.2 + n * 0.055, type: 'spring' as const, stiffness: 520, damping: 18 } })

  return (
    <Modal open={open} onClose={() => onSettings(false)} title="Your privacy choices" center lively dismissible={decided} className={details ? 'sm:max-w-[500px] sm:p-7' : 'sm:max-w-[420px] sm:p-7'}>
      <motion.p className="flex items-center gap-2.5 text-[12.5px] font-semibold text-muted" {...rise(0)}>
        <span className="flex size-8 items-center justify-center rounded-full bg-ink"><Logo className="size-[18px]" /></span>
        <ShieldCheck className="size-4 text-signal-deep" aria-hidden="true" /> Your privacy
      </motion.p>
      <motion.h2 className="mt-3 pr-6 font-serif text-[27px] font-normal leading-[1.05] sm:text-[30px]" {...rise(1)}>Your data, your choice.</motion.h2>
      <motion.p className="mt-2 text-[14.5px] leading-snug text-muted" {...rise(2)}>
        {details
          ? 'MirrorActu works without tracking you. Saved stories, your edition and your likes stay in this browser; if you sign in, what you saved and follow is also kept with your account. With your permission we would also use the services below. Say no and the site still works in full.'
          : 'MirrorActu works without tracking you. With your permission we would also use these services. Say no and the site still works in full.'}
      </motion.p>

      {gpc && (
        <motion.p className="mt-3 border-l-[3px] border-signal bg-paper px-3 py-2 text-[13.5px] leading-snug" {...rise(3)}>
          Your browser sends a <b className="font-semibold">Global Privacy Control</b> signal. We read that as “do not track me”, so advertising by Google stays off unless you switch it on here.
        </motion.p>
      )}

      {details ? (
        <ul key="details" className="mt-3.5 border-b border-rule">
          <motion.li className="flex items-start justify-between gap-5 border-t border-rule py-2.5" {...rise(0)}>
            <div>
              <p className="text-[15px] font-semibold">Essential</p>
              <p className="mt-0.5 text-[13px] leading-snug text-muted">Remembers this choice and your reader settings, on your device only.</p>
            </div>
            <span className="mt-0.5 whitespace-nowrap text-[12.5px] font-semibold text-muted">Always on</span>
          </motion.li>
          {PURPOSES.map((p, i) => (
            <motion.li key={p.id} className="flex items-start justify-between gap-5 border-t border-rule py-2.5" {...rise(i + 1)}>
              <div>
                <p className="text-[15px] font-semibold">{p.name}</p>
                <p className="mt-0.5 text-[13px] leading-snug text-muted">{p.about}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={choice[p.id]}
                aria-label={p.name}
                onClick={() => setChoice((c) => ({ ...c, [p.id]: !c[p.id] }))}
                className={`relative mt-0.5 h-7 w-12 flex-none rounded-full transition-colors duration-200 before:absolute before:-inset-2 before:content-[''] ${choice[p.id] ? 'bg-ink' : 'bg-paper-2'}`}
              >
                <span className={`absolute left-0 top-0.5 size-6 rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none ${choice[p.id] ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
              </button>
            </motion.li>
          ))}
        </ul>
      ) : (
        <ul key="summary" className="mt-3.5 grid gap-2">
          {PURPOSES.map((p, i) => {
            const Icon = ICONS[p.id]
            return (
              <motion.li key={p.id} className="flex items-center gap-3 rounded-[10px] bg-paper px-3 py-2.5" {...rise(i + 3)}>
                <motion.span aria-hidden="true" {...pop(i + 3)} className="flex size-8 flex-none items-center justify-center rounded-full bg-white text-ink shadow-[0_1px_2px_rgba(14,20,36,.12)]"><Icon className="size-4" /></motion.span>
                <span className="min-w-0 text-[13px] leading-snug text-muted"><b className="block text-[14px] font-semibold text-ink">{p.name}</b>{p.short}</span>
              </motion.li>
            )
          })}
        </ul>
      )}

      {/* Deny and Accept are deliberately identical in size and weight. On a phone the pair stays
          pinned to the foot of the dialog, so the choice is in reach without scrolling. */}
      <motion.div className="sticky -bottom-6 z-[1] -mx-6 mt-4 flex gap-2.5 border-t border-rule bg-white px-6 pb-6 pt-3 sm:static sm:mx-0 sm:border-0 sm:p-0" {...rise(details ? 4 : 7)}>
        <button type="button" onClick={() => finish(denyAll, 'Only essential storage is on')} className={`${button} bg-white text-ink hover:bg-paper`}>Deny all</button>
        <button type="button" onClick={() => finish(acceptAll, 'All services allowed')} className={`${button} bg-white text-ink hover:bg-paper`}>Accept all</button>
      </motion.div>
      <motion.div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-[13.5px]" {...rise(details ? 5 : 8)}>
        {details ? (
          <button type="button" onClick={() => finish(() => save(choice), 'Privacy choices saved')} className="rounded-full bg-ink px-5 py-2 font-semibold text-white transition-colors hover:bg-ink-2">
            Save my choices
          </button>
        ) : (
          <button type="button" onClick={() => setDetails(true)} className="min-h-10 font-semibold underline decoration-signal decoration-2 underline-offset-4">Choose one by one</button>
        )}
        <span className="text-[12.5px] text-muted">
          Change it any time in Cookie settings. <Link to="/legal#your-data" onClick={() => decided && onSettings(false)} className="inline-block py-2 underline underline-offset-2 hover:text-ink">Your data</Link>
        </span>
      </motion.div>
    </Modal>
  )
}
