import React, { createContext, useContext } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Entry, dayStart, timeOf } from './model'
import { CalendarButton, EntryLink, SourceLine, StateChip } from './parts'
import { Side, sideOf } from './stats'
import { FormChips } from '@/components/sport/live'
import { TeamBadge, crestOf, teamBrief } from '@/components/sport/TeamBadge'
import { Hl } from '@/components/ui'
import { hasScore } from '@/live/sport'
import type { Outcome } from '@/live/sportStats'
import { degrees, weatherIcon } from '@/live/weather'

/** Each competition's recent form by team (oldest first), from the sport analytics; empty until it answers. */
export const FormContext = createContext<Map<string, Map<string, Outcome[]>>>(new Map())

/* ---------- A fixture ---------- */

function SideCol({ side, logo, form, away }: { side: Side; logo?: string; form?: Outcome[]; away?: boolean }) {
  const brief = teamBrief(side.team)
  return (
    <span className={twMerge('flex min-w-0 items-start gap-2 lg:gap-2.5', away && 'flex-row-reverse text-right')}>
      {/* One badge, at the size the card has room for: only the one shown is drawn or read out. */}
      <TeamBadge team={side.team} logo={logo} size={30} className="mt-px lg:hidden" />
      <TeamBadge team={side.team} logo={logo} size={36} className="mt-px max-lg:hidden" />
      <span className={twMerge('grid min-w-0 gap-[5px]', away && 'justify-items-end')}>
        <span className="line-clamp-2 text-[14px] font-semibold min-[1400px]:text-[15px] leading-[1.2] tracking-[-0.005em] decoration-signal decoration-2 underline-offset-[0.2em] [overflow-wrap:anywhere] group-hover:underline group-focus-visible:underline">
          {/* An NBA side by its nickname (the badge carries the city's code); the link's label has the full name. */}
          <span title={brief === side.team ? undefined : side.team}>{brief}</span>
        </span>
        {side.place && (
          <span className={twMerge('flex flex-wrap gap-x-1.5 gap-y-[3px] text-[12.5px] leading-none tabular-nums text-muted', away && 'justify-end')}>
            <span className="whitespace-nowrap font-semibold text-ink">{side.place}</span>
            {side.record && <span className="whitespace-nowrap">{side.record}</span>}
          </span>
        )}
        {form && form.length > 0 && <FormChips form={form} tiny />}
      </span>
    </span>
  )
}

/**
 * One fixture as a card: crest, side, start time, side, crest. Under each side its place in the
 * table, its record and its last results, where the competition has them. The whole card opens
 * the match centre; the calendar action sits under the time.
 */
export function MatchCard({ e, pick }: { e: Entry; pick?: boolean }) {
  const { m, comp } = e.match!
  const forms = useContext(FormContext).get(comp.id)
  const home = sideOf(comp, m.home)
  const away = sideOf(comp, m.away)
  const live = e.state === 'now' && hasScore(m)
  const said = [
    `${m.home} v ${m.away}`,
    live ? `${m.hs} to ${m.as}` : timeOf(e.at),
    home.place && away.place ? `${home.place} v ${away.place} in the table` : '',
    pick ? 'pick of the day' : '',
  ].filter(Boolean).join(', ')
  const body = (
    <>
      <SideCol side={home} logo={m.homeLogo ?? crestOf(comp, m.home)} form={forms?.get(m.home)} />
      <span className={twMerge('grid min-w-[50px] justify-items-center gap-1 lg:min-w-[58px]', e.ics && 'pb-8')}>
        {live ? (
          <span className="whitespace-nowrap text-[19px] font-bold leading-none tabular-nums tracking-[-0.02em] text-signal-deep">{`${m.hs} – ${m.as}`}</span>
        ) : (
          <time dateTime={new Date(e.at).toISOString()} className={twMerge('text-[17px] font-bold leading-none tabular-nums tracking-[-0.02em] lg:text-[19px]', e.state === 'due' ? 'text-signal-deep' : 'text-ink', e.state === 'postponed' && 'line-through decoration-1')}>
            {timeOf(e.at)}
          </time>
        )}
        <StateChip e={e} className="text-[11.5px]" />
      </span>
      <SideCol side={away} logo={m.awayLogo ?? crestOf(comp, m.away)} form={forms?.get(m.away)} away />
    </>
  )
  const grid = 'group grid h-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-x-1.5 rounded-[6px] px-2.5 pb-3 pt-3.5 lg:gap-x-2 lg:px-3 transition-colors duration-150 hover:bg-paper/60'
  return (
    <li className={twMerge('relative min-w-0 rounded-[6px] border bg-white', pick ? 'border-ink' : 'border-rule-strong', e.state === 'postponed' && 'opacity-70')}>
      {pick && <span className="absolute -top-[9px] left-3 rounded-[3px] bg-ink px-1.5 text-[11px] font-semibold leading-[18px] text-white">Pick of the day</span>}
      {e.to ? <Link to={e.to} aria-label={said} className={grid}>{body}</Link> : <span className={grid}>{body}</span>}
      <CalendarButton e={e} small className="absolute bottom-2.5 left-1/2 -translate-x-1/2" />
    </li>
  )
}

/* ---------- Anything else with a time or a day ---------- */

/** A listing, a poll closing, a date from the newsroom: its time, what it is, and the calendar action. */
export function ItemCard({ e, wide }: { e: Entry; /** Alone in its group: across the row. */ wide?: boolean }) {
  return (
    <li className={twMerge('flex min-w-0 items-start gap-3 rounded-[6px] border border-rule-strong bg-white px-3 py-2.5', wide && 'col-span-full sm:px-4', e.state === 'postponed' && 'opacity-70')}>
      <p className={twMerge('w-[52px] flex-none pt-[3px] text-[17px] font-bold leading-none tabular-nums tracking-[-0.02em]', e.state === 'due' || e.state === 'now' ? 'text-signal-deep' : 'text-ink')}>
        {e.allDay ? <span className="text-[12.5px] font-semibold tracking-normal text-muted">All day</span> : <time dateTime={new Date(e.at).toISOString()}>{timeOf(e.at)}</time>}
      </p>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-[12.5px] font-semibold text-muted">
          <span className="truncate">{e.label}</span>
          <StateChip e={e} />
        </p>
        <EntryLink e={e} className="mt-0.5 block text-[15.5px] font-semibold leading-[1.25] tracking-[-0.005em]">
          <Hl>{e.title}</Hl>
        </EntryLink>
        {e.note && <p className="mt-0.5 line-clamp-1 text-[13px] leading-snug text-muted">{e.note}</p>}
      </div>
      <CalendarButton e={e} small />
    </li>
  )
}

/* ---------- The forecast ---------- */

/**
 * The day's forecast across the row: the sky, the range in words, and the range of every forecast
 * day on one shared scale, this day's bar in ink. The bars are the forecast's own minimum and
 * maximum; nothing is smoothed or filled in.
 */
export function WeatherStrip({ e, forecast }: { e: Entry; forecast: Entry[] }) {
  const w = e.weather!
  const { Icon, label } = weatherIcon(w.day.symbol)
  const days = forecast.filter((f) => f.weather && f.weather.city === w.city).map((f) => ({ key: f.day, min: f.weather!.day.min, max: f.weather!.day.max }))
  const lo = Math.min(...days.map((d) => d.min))
  const hi = Math.max(...days.map((d) => d.max))
  const span = Math.max(1, hi - lo)
  const short = (key: string) => new Date(dayStart(key)).toLocaleDateString(undefined, { weekday: 'short' })
  return (
    <div className="flex flex-wrap items-center gap-x-10 gap-y-3 rounded-[6px] border border-rule-strong bg-white px-3 py-3 sm:px-4">
      <div className="flex min-w-0 flex-1 basis-[260px] items-center gap-3.5">
        <span className="inline-flex size-12 flex-none items-center justify-center rounded-full bg-paper">
          <Icon aria-hidden="true" strokeWidth={1.6} className="size-7 text-ink" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[12.5px] font-semibold text-muted">{e.label}</h3>
          <p className="mt-0.5 text-[18px] font-bold leading-tight tracking-[-0.015em]">
            {label}
            <span className="font-normal text-muted">, </span>
            <span className="tabular-nums">{`${degrees(w.day.min)} to ${degrees(w.day.max)}`}</span>
          </p>
          <p className="mt-0.5"><SourceLine e={e} /></p>
        </div>
      </div>
      {days.length > 1 && (
        <div className="min-w-0 flex-1 basis-[280px] sm:max-w-[460px]">
          <ul aria-label={`Lowest and highest temperature, ${days.length} forecast days`} className="grid gap-[5px]">
            {days.map((d) => {
              const on = d.key === e.day
              return (
                <li key={d.key} className={twMerge('grid grid-cols-[34px_30px_minmax(0,1fr)_30px] items-center gap-x-2 text-[12.5px] leading-none tabular-nums', on ? 'font-bold text-ink' : 'text-muted')}>
                  <span>{short(d.key)}</span>
                  <span className="text-right">{degrees(d.min)}</span>
                  <span aria-hidden="true" className="relative h-[6px] rounded-full bg-paper">
                    <span
                      className={twMerge('absolute inset-y-0 rounded-full', on ? 'bg-ink' : 'bg-mirror')}
                      style={{ left: `${((d.min - lo) / span) * 100}%`, width: `${Math.max(3, ((d.max - d.min) / span) * 100)}%` }}
                    />
                  </span>
                  <span>{degrees(d.max)}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
