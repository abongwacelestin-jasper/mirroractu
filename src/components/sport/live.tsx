/**
 * The small live pieces of the sport pages: the pulsing "live" dot, a score that flashes when it
 * changes, the match state ("67'", "HT", "FT"), the connection's own state, and form chips.
 */
import React from 'react'
import { twMerge } from 'tailwind-merge'

import { siteSocket } from '@/live/socket'
import { Match, hasScore, inPlay, momentOf, sportAnnouncement, useTick } from '@/live/sport'
import type { Outcome } from '@/live/sportStats'
import { useSocketStatus } from '@/lib/socket'

const dayKey = (d: Date) => d.toLocaleDateString('en-CA')
/** "Today 15:00", "Tomorrow 20:45", "Sat 29 Nov 16:30", in the reader's own time zone. */
export function kickoffLabel(iso: string) {
  const d = new Date(iso)
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const now = new Date()
  const tomorrow = new Date(now.getTime() + 86400000)
  const yesterday = new Date(now.getTime() - 86400000)
  if (dayKey(d) === dayKey(now)) return `Today ${time}`
  if (dayKey(d) === dayKey(tomorrow)) return `Tomorrow ${time}`
  if (dayKey(d) === dayKey(yesterday)) return `Yesterday ${time}`
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`
}

/** A small pulsing dot: something is happening now. Still for reduced motion. */
export function LiveDot({ className, dark = false }: { className?: string; dark?: boolean }) {
  return (
    <span aria-hidden="true" className={twMerge('relative inline-flex size-2 flex-none', className)}>
      <span className="absolute inset-0 rounded-full bg-signal opacity-70 motion-safe:animate-ping" />
      <span className={twMerge('relative inline-flex size-2 rounded-full bg-signal', dark && 'ring-1 ring-ink')} />
    </span>
  )
}

/** "67'", "HT", "FT", "Postponed", or the kick-off time. */
export function stateShort(m: Match) {
  if (m.status === 'live') return m.minute ?? 'Live'
  if (m.status === 'ht') return 'HT'
  if (m.status === 'ft') return 'FT'
  if (m.status === 'postponed') return 'Postponed'
  if (m.status === 'cancelled') return 'Called off'
  return kickoffLabel(m.kickoff)
}

/** The match state, with the live dot while in play. */
export function MatchState({ m, className }: { m: Match; className?: string }) {
  const live = inPlay(m)
  return (
    <span className={twMerge('inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] tabular-nums', live ? 'font-semibold text-signal' : 'text-muted', className)}>
      {live && <LiveDot />}
      {live && <span className="sr-only">In play, </span>}
      {stateShort(m)}
    </span>
  )
}

/**
 * One side's score. When it has just changed (pushed live) it flashes once; with reduced motion it
 * is underlined in signal for a few seconds instead. `compId` ties it to its competition's pushes.
 */
export function Score({ compId, m, side, className }: { compId: string; m: Match; side: 'home' | 'away'; className?: string }) {
  const moment = momentOf(compId, m.id, 10000)
  const scored = moment?.event?.kind === 'goal' && moment.event.side === side
  const value = side === 'home' ? m.hs : m.as
  return (
    <b
      key={scored ? moment!.at : 'still'}
      className={twMerge('inline-block min-w-[1.3ch] rounded-[3px] px-0.5 text-center tabular-nums', scored && 'score-flash underline decoration-signal decoration-2 underline-offset-4', className)}
    >
      {hasScore(m) ? value : '–'}
    </b>
  )
}

/** Whether this match changed live in the last few seconds: its row flashes once. */
export const justChanged = (compId: string, m: Match) => !!momentOf(compId, m.id, 2600)

/**
 * The live connection, in words: scores arrive as they happen, or (when it is down) the page is
 * checking every 30 seconds. A polite live region reads goals and full time to screen readers.
 */
export function LiveConnection({ playing, everyS, dark = false }: { playing: boolean; everyS?: number | null; dark?: boolean }) {
  useTick(5000)
  const status = useSocketStatus(siteSocket)
  const said = sportAnnouncement()
  const cadence = everyS ? ` Scores are checked every ${everyS >= 120 ? `${Math.round(everyS / 60)} minutes` : everyS >= 60 ? 'minute' : `${everyS} seconds`} while a match is on.` : ''
  return (
    <>
      <span className={twMerge('flex items-center gap-2 text-[13px]', dark ? 'text-mirror' : 'text-muted')}>
        {status === 'live' ? (
          <>
            {playing ? <LiveDot /> : <span aria-hidden="true" className="size-2 flex-none rounded-full bg-current" />}
            <span>Live updates on.{playing ? cadence : ''}</span>
          </>
        ) : (
          <>
            <span aria-hidden="true" className="size-2 flex-none rounded-full ring-[1.5px] ring-inset ring-current" />
            <span>{status === 'connecting' ? 'Connecting to live updates…' : `Live updates paused. Checking every ${playing ? '30 seconds' : '2 minutes'}.`}</span>
          </>
        )}
      </span>
      <span className="sr-only" role="status" aria-live="polite">{said}</span>
    </>
  )
}

const OUTCOME: Record<Outcome, { label: string; cls: string }> = {
  W: { label: 'Won', cls: 'bg-ink text-white' },
  D: { label: 'Drew', cls: 'bg-paper-2 text-ink' },
  L: { label: 'Lost', cls: 'bg-white text-ink ring-1 ring-inset ring-ink/40' },
}

const OUTCOME_DARK: Record<Outcome, string> = {
  W: 'bg-white text-ink',
  D: 'bg-white/15 text-white',
  L: 'bg-transparent text-mirror-light ring-1 ring-inset ring-white/35',
}

/** W, D, L chips, oldest first. The letters carry the meaning; the fill only helps the eye. */
export function FormChips({ form, className, small = false, tiny = false, dark = false }: { form: Outcome[]; className?: string; small?: boolean; /** For phones: 14px chips, or 12px ('xs') on the narrowest. */ tiny?: boolean | 'xs'; dark?: boolean }) {
  if (!form.length) return <span className="text-[12px] text-muted">No results yet</span>
  return (
    <span className={twMerge('inline-flex', tiny ? 'gap-[2px]' : 'gap-[3px]', className)} aria-label={`Form, oldest first: ${form.map((f) => OUTCOME[f].label).join(', ')}`}>
      {form.map((f, i) => (
        <span key={i} aria-hidden="true" className={twMerge('inline-flex items-center justify-center rounded-[3px] font-mono font-medium', tiny === 'xs' ? 'size-[12px] text-[8px]' : tiny ? 'size-[14px] text-[9px]' : small ? 'size-[18px] text-[10.5px]' : 'size-[22px] text-[12px]', dark ? OUTCOME_DARK[f] : OUTCOME[f].cls)}>
          {f}
        </span>
      ))}
    </span>
  )
}

/** A match as a button that opens the match centre. */
export function MatchButton({ onOpen, children, className, label }: { onOpen: () => void; children: React.ReactNode; className?: string; label: string }) {
  return (
    <button type="button" onClick={onOpen} aria-label={label} className={twMerge('block w-full text-left transition-colors duration-150 hover:bg-paper/70 focus-visible:bg-paper/70', className)}>
      {children}
    </button>
  )
}

export const matchLabel = (m: Match) =>
  `${m.home} ${hasScore(m) ? `${m.hs}, ${m.away} ${m.as}` : `v ${m.away}`}, ${inPlay(m) ? `in play${m.minute ? `, ${m.minute}` : ''}` : m.status === 'ft' ? 'full time' : stateShort(m)}. Open the match centre.`
