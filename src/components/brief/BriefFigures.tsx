import React, { useState } from 'react'
import { ArrowUpRight, CalendarClock, Vote } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { useToast } from '@/components/overlays/Toast'
import { MatchState, kickoffLabel } from '@/components/sport/live'
import { Hl } from '@/components/ui'
import { numberFormat } from '@/lib/intl'
import { BriefFigures, LeagueLine, NextItem } from '@/live/brief'
import { Match } from '@/live/sport'
import { Poll, votePoll } from '@/live/timeline'
import { degrees, weatherIcon } from '@/live/weather'
import { ago } from '@/live/webTrends'

/*
 * The Brief's figures: what is being searched for, the day's numbers and what is dated next. Every
 * one is the source's own figure, named under it with its age. Nothing here is written by us.
 */

const titleCase = (t: string) => t.replace(/(^|[\s–-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
const searchHere = (t: string) => `/search?q=${encodeURIComponent(t)}`
const compact = (n: number) => numberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const fmtRate = (v: number) => numberFormat('en', { maximumFractionDigits: v < 10 ? 4 : v < 100 ? 2 : 0, minimumFractionDigits: v < 10 ? 4 : 0 }).format(v)
const sourceLink = 'font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]'

function Source({ credit, at, className }: { credit: { name: string; url: string }; at?: string | null; className?: string }) {
  return (
    <span className={className}>
      <a href={credit.url} target="_blank" rel="noopener noreferrer nofollow" className={sourceLink}>{credit.name}</a>
      {at ? `, updated ${ago(at)}` : ''}
    </span>
  )
}

/* ---------- Searched today ---------- */

/** What is rising on Google for the reader's country (or region): the term, how much, where, and the headline Google lists with it. */
export function Searches({ searches }: { searches: NonNullable<BriefFigures['searches']> }) {
  const { items } = searches
  return (
    <ol className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item, i) => (
        <li key={item.url + i} className="grid grid-cols-[34px_minmax(0,1fr)] gap-x-2 border-b border-rule py-3 sm:[&:nth-last-child(-n+2)]:border-b-0 xl:[&:nth-last-child(-n+3)]:border-b-0 max-sm:last:border-b-0">
          <span aria-hidden="true" className="font-display text-[26px] font-extrabold leading-[1.05] tracking-[-0.04em] tabular-nums text-signal-deep">{i + 1}</span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-baseline gap-x-2.5">
              <Link to={searchHere(item.title)} data-track="brief:search" className="text-[17px] font-bold leading-[1.2] tracking-[-0.012em] text-ink decoration-signal decoration-2 underline-offset-4 hover:underline" translate="no">{titleCase(item.title)}</Link>
              {item.weight && !/search/i.test(item.note ?? '') ? <span className="text-[12.5px] tabular-nums text-muted"><b className="font-semibold text-ink">{`${compact(item.weight)}+`}</b> searches</span> : null}
            </p>
            {item.note && <p className="mt-0.5 truncate text-[12.5px] text-muted">{item.note}</p>}
            {item.headline && (
              <a href={item.headline.url} target="_blank" rel="noopener noreferrer nofollow" data-track="brief:search:out" className="group mt-1.5 flex items-start gap-1.5 text-[14px] leading-[1.32] text-muted hover:text-ink">
                <span className="line-clamp-2 min-w-0">
                  <b className="font-semibold text-ink" translate="no">{item.headline.publisher}</b>
                  {`: ${item.headline.title}`}
                </span>
                <ArrowUpRight aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                <span className="sr-only">(another site)</span>
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function SearchesNote({ searches }: { searches: NonNullable<BriefFigures['searches']> }) {
  const { level, list } = searches
  return (
    <>
      {level.level === 'global' ? 'Worldwide' : level.level === 'region' ? `Across ${level.name}` : `In ${level.name}`}
      {', from '}
      <Source credit={list.credit} at={list.fetchedAt} />
      . Not MirrorActu reporting.
    </>
  )
}

/* ---------- The numbers ---------- */

/** A figure's cell: what it is, the figure, where it comes from. Opens the page that has more. */
function Tile({ label, to, source, children, className }: { label: string; to: string; source: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <li className={twMerge('-ml-px -mt-px flex min-w-0 flex-col border-l border-t border-rule p-4 sm:p-5', className)}>
      <h3 className="text-[12.5px] font-semibold text-muted">
        <Link to={to} data-track="brief:number" className="decoration-signal decoration-2 underline-offset-4 hover:text-ink hover:underline">{label}</Link>
      </h3>
      <div className="mt-2 min-w-0 flex-1">{children}</div>
      <p className="mt-3 text-[11.5px] leading-snug text-muted">{source}</p>
    </li>
  )
}

const Crest = ({ src }: { src?: string }) => (src ? <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-[22px] flex-none object-contain" /> : null)

function ResultLine({ m }: { m: Match }) {
  return (
    <p className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-[14.5px] leading-tight">
      <span className="flex min-w-0 items-center gap-2"><Crest src={m.homeLogo} /><span className="truncate">{m.home}</span></span>
      <b className="font-semibold tabular-nums">{m.hs}</b>
      <span className="flex min-w-0 items-center gap-2"><Crest src={m.awayLogo} /><span className="truncate">{m.away}</span></span>
      <b className="font-semibold tabular-nums">{m.as}</b>
    </p>
  )
}

function League({ line }: { line: LeagueLine }) {
  const { comp, leader, second, live, last } = line
  const shown = live ?? last
  return (
    <Tile label={comp.name} to="/sport" source={<Source credit={comp.credit} at={comp.fetchedAt} />} className="max-sm:col-span-2">
      {leader && (
        <p className="flex items-center gap-2.5">
          {leader.logo && <img src={leader.logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-9 flex-none object-contain" />}
          <span className="min-w-0">
            <b className="block truncate text-[19px] font-bold leading-tight tracking-[-0.02em]">{leader.team}</b>
            <span className="block text-[13px] text-muted">
              {`Top on ${leader.pts} pts after ${leader.p}`}
              {second && leader.pts > second.pts ? `, ${leader.pts - second.pts} clear of ${second.team}` : second ? `, level with ${second.team}` : ''}
            </span>
          </span>
        </p>
      )}
      {shown && (
        <div className={twMerge(leader && 'mt-3 border-t border-rule pt-3')}>
          <p className="mb-1.5 flex items-center gap-2 text-[12px] text-muted">{live ? <MatchState m={live} /> : `Latest result, ${kickoffLabel(shown.kickoff).replace(/\s\d{1,2}[:.]\d{2}.*$/, '')}`}</p>
          <ResultLine m={shown} />
        </div>
      )}
    </Tile>
  )
}

/** The day's figures as a ruled grid, and today's poll beside it where there is one. */
export function Numbers({ figures }: { figures: BriefFigures }) {
  const { fx, weather: w, leagues, poll, replacePoll } = figures
  const tiles = !!(fx || w || leagues.length)
  const now = w?.now ? weatherIcon(w.now.symbol) : null
  const today = w?.days[0]
  return (
    <div className={twMerge('grid gap-x-8 gap-y-6', tiles && poll && 'lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]')}>
      {tiles && (
        <ul className={twMerge('grid grid-cols-2 content-start overflow-hidden border-b border-r border-rule', poll ? 'xl:grid-cols-4' : 'lg:grid-cols-4')}>
          {fx && (
            <Tile label="Exchange rates" to="/live" source={<>Daily rates{fx.asOf ? `, ${new Date(fx.asOf).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}` : ''}</>}>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 tabular-nums">
                {fx.pairs.map((p) => (
                  <React.Fragment key={p.from + p.to}>
                    <dt className="text-[13px] text-muted">{`${p.from}/${p.to}`}</dt>
                    <dd className="text-right text-[19px] font-semibold tracking-[-0.02em]">{fmtRate(p.value)}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </Tile>
          )}
          {w?.now && w.location && now && (
            <Tile label={`Weather, ${w.location.city}`} to="/live" source={<>{w.stale ? 'May be out of date. ' : ''}<Source credit={w.credit} at={w.fetchedAt} /></>}>
              <p className="flex items-center gap-3">
                <now.Icon aria-hidden="true" className="size-9 flex-none text-ink" strokeWidth={1.6} />
                <b className="text-[34px] font-bold leading-none tracking-[-0.04em] tabular-nums">{degrees(w.now.temp)}</b>
              </p>
              <p className="mt-1.5 text-[13.5px] leading-snug text-muted">
                {now.label}
                {today ? `. Tomorrow ${degrees(today.min)} to ${degrees(today.max)}` : ''}
                {w.now.wind != null ? `. Wind ${Math.round(w.now.wind)} m/s` : ''}
              </p>
            </Tile>
          )}
          {leagues.map((l) => <League key={l.comp.id} line={l} />)}
        </ul>
      )}
      {poll && <PollBlock poll={poll} onVoted={replacePoll} />}
    </div>
  )
}

/** Today's poll, answered here: the answers become the readers' shares once this reader has voted. */
function PollBlock({ poll, onVoted }: { poll: Poll; onVoted: (p: Poll) => void }) {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const voted = poll.mine !== null
  const vote = async (i: number) => {
    if (busy) return
    setBusy(true)
    try {
      onVoted(await votePoll(poll.id, i))
    } catch {
      toast('Your vote did not save. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const pct = (n: number) => (poll.total ? Math.round((n / poll.total) * 100) : 0)
  const leading = Math.max(...poll.counts)
  return (
    <div className="min-w-0 rounded-[10px] border-2 border-ink bg-white p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-[12.5px] font-semibold text-muted"><Vote aria-hidden="true" className="size-4 text-signal-deep" />Today’s question</h3>
      <p className="mt-2 font-serif text-[23px] leading-[1.14] tracking-[-0.01em] text-ink">{poll.question}</p>
      {poll.about && (
        <p className="mt-1.5 text-[13.5px] leading-snug text-muted">
          About: <Link to={poll.about.path} data-track="brief:poll:about" className="font-semibold text-ink"><Hl>{poll.about.title}</Hl></Link>
        </p>
      )}
      <ul className="mt-3.5 grid grid-cols-2 gap-2">
        {poll.options.map((o, i) => (
          <li key={i}>
            {voted ? (
              <div className={twMerge('relative overflow-hidden rounded-[6px] border px-3 py-2', poll.mine === i ? 'border-ink' : 'border-rule')}>
                <span aria-hidden="true" className={twMerge('absolute inset-y-0 left-0 motion-safe:transition-[width] motion-safe:duration-700', poll.counts[i] === leading && leading > 0 ? 'bg-signal/30' : 'bg-paper-2')} style={{ width: `${pct(poll.counts[i])}%` }} />
                <span className="relative flex items-center justify-between gap-2 text-[14.5px]">
                  <span className={poll.mine === i ? 'font-bold' : ''}>{o}{poll.mine === i && <span className="sr-only"> (your vote)</span>}</span>
                  <span className="font-semibold tabular-nums">{`${pct(poll.counts[i])}%`}</span>
                </span>
              </div>
            ) : (
              <button type="button" disabled={busy} onClick={() => vote(i)} data-track="brief:poll:vote" className="w-full rounded-[6px] border border-rule-strong px-3 py-2 text-left text-[14.5px] font-semibold text-ink transition-colors duration-150 hover:border-ink hover:bg-paper disabled:opacity-60">
                {o}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted" aria-live="polite">
        <span className="tabular-nums">{poll.total === 0 ? 'No votes yet: yours would be the first' : `${poll.total.toLocaleString('en-GB')} ${poll.total === 1 ? 'vote' : 'votes'}`}</span>
        <span>One vote per device</span>
        {voted && <button type="button" className="font-semibold text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink" onClick={() => onVoted({ ...poll, mine: null })}>Change my vote</button>}
      </p>
    </div>
  )
}

/* ---------- Coming up ---------- */

const dayAndTime = (iso: string) => kickoffLabel(iso)
const dayOnly = (iso: string) => kickoffLabel(iso).replace(/\s\d{1,2}[:.]\d{2}.*$/, '')

/** The nearest dated things, soonest first: fixtures, tomorrow's forecast, the poll closing. */
export function ComingUp({ items }: { items: NextItem[] }) {
  return (
    <ol className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => (
        <li key={item.key} className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-3.5 border-b border-rule py-3 sm:grid-cols-[104px_minmax(0,1fr)]">
          <time dateTime={item.at} className="pt-px text-[13px] font-semibold leading-snug tabular-nums text-signal-deep">{item.kind === 'weather' ? dayOnly(item.at) : dayAndTime(item.at)}</time>
          {item.kind === 'match' && (
            <Link to="/sport" data-track="brief:next:match" className="group min-w-0">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[16px] font-semibold leading-tight tracking-[-0.008em] text-ink">
                <Crest src={item.match.homeLogo} />
                <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{item.match.home}</span>
                <span className="text-[13px] font-normal text-muted">v</span>
                <Crest src={item.match.awayLogo} />
                <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{item.match.away}</span>
              </span>
              <span className="mt-1 block text-[12.5px] text-muted">{`${item.comp.name}${item.match.round ? `, round ${item.match.round}` : ''} · ${item.comp.credit.name}`}</span>
            </Link>
          )}
          {item.kind === 'weather' && (() => {
            const { Icon, label } = weatherIcon(item.symbol)
            return (
              <Link to="/live" data-track="brief:next:weather" className="group min-w-0">
                <span className="flex items-center gap-2 text-[16px] font-semibold leading-tight text-ink">
                  <Icon aria-hidden="true" className="size-5 flex-none" strokeWidth={1.8} />
                  <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">{`${item.city}: ${label.toLowerCase()}, ${degrees(item.min)} to ${degrees(item.max)}`}</span>
                </span>
                <span className="mt-1 block text-[12.5px] text-muted">{`Forecast · ${item.credit.name}`}</span>
              </Link>
            )
          })()}
          {item.kind === 'poll' && (
            <a
              href="#brief-numbers"
              data-track="brief:next:poll"
              className="group min-w-0"
              onClick={(e) => {
                const el = document.getElementById('brief-numbers')
                if (!el) return
                e.preventDefault()
                el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
                document.getElementById('brief-numbers-h')?.focus({ preventScroll: true })
              }}
            >
              <span className="flex items-center gap-2 text-[16px] font-semibold leading-tight text-ink">
                <CalendarClock aria-hidden="true" className="size-5 flex-none" strokeWidth={1.8} />
                <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline">Today’s question closes</span>
              </span>
              <span className="mt-1 line-clamp-1 block text-[12.5px] text-muted">{item.poll.mine === null ? `Not answered yet: ${item.poll.question}` : `You have answered: ${item.poll.question}`}</span>
            </a>
          )}
        </li>
      ))}
    </ol>
  )
}
