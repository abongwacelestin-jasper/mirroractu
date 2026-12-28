import React, { useEffect, useState } from 'react'
import { CalendarPlus, LucideIcon, Newspaper, Trophy, Tv, Vote } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { downloadIcs } from './ics'
import { Entry, Kind } from './model'
import { TeamBadge } from '@/components/sport/TeamBadge'
import { LiveDot } from '@/components/ui'
import { hasScore } from '@/live/sport'
import { weatherIcon } from '@/live/weather'

const ICON: Record<Exclude<Kind, 'weather'>, LucideIcon> = { sport: Trophy, tv: Tv, poll: Vote, newsroom: Newspaper }
/** The small mark of what kind of entry this is; a forecast shows its own sky. */
export function KindIcon({ e, className }: { e: Entry; className?: string }) {
  const Icon = e.kind === 'weather' ? weatherIcon(e.weather?.day.symbol).Icon : ICON[e.kind]
  return <Icon aria-hidden="true" strokeWidth={2} className={twMerge('size-3.5 flex-none', className)} />
}

/** "On now" only where the source says so; "Due now" for the minutes after a start with no word yet. */
export function StateChip({ e, dark, className }: { e: Entry; dark?: boolean; className?: string }) {
  if (e.state === 'upcoming') return null
  const m = e.match?.m
  const words = e.state === 'postponed' ? 'Postponed' : e.state === 'due' ? 'Due now' : m?.status === 'ht' ? 'Half time' : m?.minute ? `On now · ${m.minute}` : 'On now'
  return (
    <span className={twMerge('inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-semibold', e.state === 'postponed' ? (dark ? 'text-mirror-light' : 'text-muted') : dark ? 'text-signal' : 'text-signal-deep', className)}>
      {e.state !== 'postponed' && <LiveDot live={e.state === 'now'} className={e.state === 'due' ? '[&>span]:bg-signal' : undefined} />}
      {words}
    </span>
  )
}

/** The two sides of a match, one to a line, with the score once the source has one. */
export function Teams({ e, size = 22, className, nameClass }: { e: Entry; size?: number; className?: string; nameClass?: string }) {
  const m = e.match!.m
  const live = e.state === 'now' && hasScore(m)
  const side = (team: string, logo: string | undefined, score: number | undefined) => (
    <span className="flex min-w-0 items-center gap-2.5">
      <TeamBadge team={team} logo={logo} size={size} plate />
      <span className={twMerge('min-w-0 flex-1 truncate', nameClass)}>{team}</span>
      {live && <span className="flex-none tabular-nums">{score}</span>}
    </span>
  )
  return (
    <span className={twMerge('grid min-w-0 gap-1.5', className)}>
      {side(m.home, m.homeLogo, m.hs)}
      {side(m.away, m.awayLogo, m.as)}
    </span>
  )
}

/** The entry's own page: on this site, or the source's page in a new tab; plain text when it has neither. */
export function EntryLink({ e, className, children }: { e: Entry; className?: string; children: React.ReactNode }) {
  if (e.to) return <Link to={e.to} className={twMerge('group', className)}>{children}</Link>
  if (e.href)
    return (
      <a href={e.href} target="_blank" rel="noopener noreferrer" className={twMerge('group', className)}>
        {children}
        <span className="sr-only"> ({e.source.name}, opens in a new tab)</span>
      </a>
    )
  return <span className={className}>{children}</span>
}

export function SourceLine({ e, dark, className }: { e: Entry; dark?: boolean; className?: string }) {
  return (
    <span className={twMerge('text-[12.5px]', dark ? 'text-mirror-light' : 'text-muted', className)}>
      Source:{' '}
      {e.source.url ? (
        <a href={e.source.url} target="_blank" rel="noopener noreferrer" className="underline decoration-current/40 underline-offset-2 hover:decoration-current">
          {e.source.name}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        e.source.name
      )}
    </span>
  )
}

/** Downloads the entry as a calendar file. With words in the lead; the icon alone in the list. */
export function CalendarButton({ e, words, small, dark, className }: { e: Entry; words?: boolean; /** On a compact card. */ small?: boolean; dark?: boolean; className?: string }) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const t = window.setTimeout(() => setDone(false), 4000)
    return () => window.clearTimeout(t)
  }, [done])
  if (!e.ics) return null
  const label = `Add ${e.title} to your calendar`
  return (
    <>
      <button
        type="button"
        onClick={() => setDone(downloadIcs(e))}
        data-track="agenda:calendar"
        aria-label={label}
        title={words ? undefined : 'Add to calendar'}
        className={twMerge(
          'inline-flex flex-none items-center justify-center gap-2 rounded-full border font-semibold transition-colors duration-150',
          words ? 'px-4 py-2.5 text-[14.5px]' : small ? 'size-8 bg-white sm:size-7' : 'size-10 sm:size-9',
          dark ? 'border-rule-dark text-white hover:border-white' : 'border-rule-strong text-ink hover:border-ink hover:bg-ink hover:text-white',
          className
        )}
      >
        <CalendarPlus aria-hidden="true" className={small ? 'size-3.5' : 'size-4'} />
        {words && <span>Add to calendar</span>}
      </button>
      <span className="sr-only" role="status">{done ? 'Calendar file downloaded.' : ''}</span>
    </>
  )
}
