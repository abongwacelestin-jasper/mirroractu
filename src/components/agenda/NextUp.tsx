import React, { useContext, useEffect, useState } from 'react'

import { Entry, KIND_LABEL, timeOf, whenOf, dayName } from './model'
import { FormContext } from './cards'
import { CalendarButton, EntryLink, KindIcon, SourceLine, StateChip } from './parts'
import { sideOf } from './stats'
import { FormChips } from '@/components/sport/live'
import { TeamBadge, crestOf } from '@/components/sport/TeamBadge'
import { Container, Hl } from '@/components/ui'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

const two = (n: number) => String(n).padStart(2, '0')
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function useCalm() {
  const [calm, setCalm] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!q) return
    const on = () => setCalm(q.matches)
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  return calm
}

/**
 * The time left, ticking each second (each half minute, without seconds, for readers who asked
 * for less motion). The moving figures are hidden from screen readers, which get one plain
 * sentence instead that changes by the minute and is never announced by itself.
 */
function Countdown({ to }: { to: number }) {
  const calm = useCalm()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const t = window.setInterval(() => setNow(Date.now()), calm ? 30_000 : 1000)
    return () => window.clearInterval(t)
  }, [calm, to])
  const left = Math.max(0, to - now)
  const s = Math.floor(left / 1000)
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const secs = s % 60
  const units: [string, string][] = days > 0 ? [[String(days), days === 1 ? 'day' : 'days'], [two(hours), 'hours'], [two(mins), 'min']] : calm ? [[two(hours), 'hours'], [two(mins), 'min']] : [[two(hours), 'hours'], [two(mins), 'min'], [two(secs), 'sec']]
  const said = left <= 0 ? 'Starting now' : `Starts in ${[days && plural(days, 'day'), hours && plural(hours, 'hour'), (!days || !hours) && plural(mins, 'minute')].filter(Boolean).join(', ')}`
  return (
    <div>
      <div aria-hidden="true" className="flex items-start gap-2 sm:gap-2.5">
        {units.map(([n, word], i) => (
          <React.Fragment key={word}>
            {i > 0 && <span className="text-[clamp(26px,3vw,38px)] font-light leading-none text-mirror">:</span>}
            <span className="grid justify-items-start">
              <span className="text-[clamp(34px,3.6vw,48px)] font-bold tabular-nums leading-[0.9] tracking-[-0.045em] text-ink">{n}</span>
              <span className="mt-1 text-[12px] font-semibold text-muted">{word}</span>
            </span>
          </React.Fragment>
        ))}
      </div>
      <p className="sr-only">{said}</p>
    </div>
  )
}

/** One of what follows the lead: a single line on phones, a short cell in the row from 1024px. */
function Brief({ e, now }: { e: Entry; now: number }) {
  const day = dayName(e.day, now)
  return (
    <li className="grid min-w-0 grid-cols-[minmax(92px,auto)_minmax(0,1fr)] items-baseline gap-x-3 border-t border-rule py-1.5 first:border-t-0 lg:block lg:border-l lg:border-t-0 lg:py-0 lg:pl-4 lg:first:border-l-0 lg:first:pl-0">
      <span className="text-[12.5px] tabular-nums text-muted">
        {e.state === 'now' || e.state === 'due' ? <StateChip e={e} /> : <time dateTime={new Date(e.at).toISOString()}>{day === 'Today' ? timeOf(e.at) : `${day === 'Tomorrow' ? 'Tomorrow' : day.slice(0, 3)} ${timeOf(e.at)}`}</time>}
      </span>
      <EntryLink e={e} className="block min-w-0 text-[14.5px] font-semibold leading-[1.25] lg:mt-0.5">
        <span className="block truncate lg:line-clamp-2 lg:whitespace-normal"><Hl>{e.title}</Hl></span>
        <span className="block truncate text-[12px] font-normal text-muted max-lg:hidden">{e.group?.name ?? e.label}</span>
      </EntryLink>
    </li>
  )
}

/** One side of the lead fixture: badge, name, and under the name its place, record and last results. */
function LeadSide({ e, team, logo, away }: { e: Entry; team: string; logo?: string; away?: boolean }) {
  const comp = e.match!.comp
  const side = sideOf(comp, team)
  const form = useContext(FormContext).get(comp.id)?.get(team)
  return (
    <span className={twMerge('flex min-w-0 items-center gap-3', away && 'sm:flex-row-reverse sm:text-right')}>
      <TeamBadge team={team} logo={logo ?? crestOf(comp, team)} size={44} plate />
      <span className={twMerge('grid min-w-0 gap-1', away && 'sm:justify-items-end')}>
        <span className="text-[clamp(20px,1.9vw,27px)] font-bold leading-[1.08] tracking-[-0.025em] decoration-signal decoration-2 underline-offset-[0.16em] group-hover:underline group-focus-visible:underline">{team}</span>
        {(side.place || !!form?.length) && (
          <span className={twMerge('flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-normal leading-none tabular-nums text-muted', away && 'sm:justify-end')}>
            {side.place && <span className="whitespace-nowrap"><span className="font-semibold text-ink">{side.place}</span>{side.record ? ` · ${side.record}` : ''}</span>}
            {form && form.length > 0 && <FormChips form={form} tiny />}
          </span>
        )}
      </span>
    </span>
  )
}

/**
 * The head of the agenda, as one short band: the time left, the nearest timed entry beside it (a
 * fixture as one match line, each side with its place in the table and its form), the actions at
 * the end of the row, and under it what is on now and what follows, across the width. Absent when
 * nothing timed is ahead and nothing is on.
 */
export function NextUp({ entries, now, zone }: { entries: Entry[]; now: number; zone: string }) {
  const timed = entries.filter((e) => !e.allDay)
  const on = timed.filter((e) => e.state === 'now' || e.state === 'due')
  const ahead = timed.filter((e) => e.state === 'upcoming')
  const lead = ahead[0]
  if (!lead && !on.length) return null
  const onShown = on.slice(0, 5)
  const then = ahead.slice(1, 1 + Math.max(0, 5 - onShown.length))
  const m = lead?.match?.m

  return (
    <section aria-labelledby="next-up" className="border-b border-rule bg-paper">
      <Container className="py-5 lg:py-6">
        {lead ? (
          <div className="grid items-center gap-x-8 gap-y-4 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
            <div>
              <h2 id="next-up" className="mb-2.5 flex items-center gap-2 text-[13.5px] font-semibold text-signal-deep">
                <span aria-hidden="true" className="h-[3px] w-7 bg-signal" />
                Next up
                <span className="font-normal text-muted">· {KIND_LABEL[lead.kind]}</span>
              </h2>
              <Countdown key={lead.id} to={lead.at} />
            </div>

            <div className="min-w-0 lg:border-l lg:border-rule-strong lg:pl-8">
              <p className="flex flex-wrap items-center gap-x-1.5 text-[13.5px] text-muted">
                <KindIcon e={lead} />
                <span className="font-semibold">{lead.label}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={new Date(lead.at).toISOString()} className="font-semibold tabular-nums text-ink">{whenOf(lead, now)}</time>
                <span>{zone ? `${zone} time` : 'your time'}</span>
              </p>
              <EntryLink e={lead} className="mt-2 block">
                {m ? (
                  <span className="flex flex-col gap-x-5 gap-y-2 sm:flex-row sm:items-center">
                    <LeadSide e={lead} team={m.home} logo={m.homeLogo} />
                    <span className="text-[14px] font-normal text-muted max-sm:sr-only">v</span>
                    <LeadSide e={lead} team={m.away} logo={m.awayLogo} away />
                  </span>
                ) : (
                  <span className="text-[clamp(20px,1.9vw,27px)] font-bold leading-[1.12] tracking-[-0.025em]"><Hl>{lead.title}</Hl></span>
                )}
              </EntryLink>
              {lead.note && <p className="mt-1.5 line-clamp-2 font-serif text-[15.5px] leading-snug text-muted">{lead.note}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:flex-col lg:items-end lg:gap-y-1.5">
              <CalendarButton e={lead} words className="border-ink bg-ink text-white hover:bg-ink-3" />
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px]">
                {(lead.kind === 'sport' || lead.kind === 'poll') && lead.to && (
                  <Link to={lead.to} className="inline-flex min-h-8 items-center font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current">
                    {lead.kind === 'sport' ? 'Match centre' : 'Vote on the front page'}
                  </Link>
                )}
                <SourceLine e={lead} />
              </p>
            </div>
          </div>
        ) : (
          <h2 id="next-up" className="sr-only">On now</h2>
        )}

        {(onShown.length > 0 || then.length > 0) && (
          <div className={twMerge('grid gap-x-6 gap-y-1 lg:grid-cols-[auto_minmax(0,1fr)]', lead && 'mt-4 border-t-2 border-ink pt-3')}>
            <h3 className="text-[15px] font-bold leading-tight tracking-[-0.01em] lg:w-[72px]">{onShown.length ? (then.length ? 'On now, then' : 'On now') : 'Then'}</h3>
            <ol className="grid min-w-0 lg:grid-flow-col lg:auto-cols-fr lg:gap-x-4">
              {[...onShown, ...then].map((e) => <Brief key={e.id} e={e} now={now} />)}
            </ol>
          </div>
        )}
      </Container>
    </section>
  )
}
