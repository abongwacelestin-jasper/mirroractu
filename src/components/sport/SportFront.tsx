/**
 * The sport desk as a sports front: the match that matters most right now (in play, or the next
 * big one, with both crests and a countdown) beside the top sport headline; a strip of what is on
 * today and next across every competition; and the sport news as a magazine grid. Everything is
 * live from the board (pushed as it changes) and from the desk's headlines; nothing new is fetched.
 */
import React, { useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { FormChips, LiveDot, Score, justChanged, kickoffLabel, matchLabel } from './live'
import { TeamBadge, crestOf, teamShort } from './TeamBadge'
import { Credit, HeadlineCard, HeadlineDays, LoadMore, NotOurs } from '@/components/feed/Headlines'
import { TopHeadline } from '@/components/layout/DeskHeader'
import { SportCredit, SportFreshness } from '@/components/live/LiveHub'
import { Container } from '@/components/ui'
import { Headline, HeadlineList, withoutHidden } from '@/live/headlines'
import { useDeskMore } from '@/live/timeline'
import { useEdition } from '@/lib/edition'
import { useHiddenOutlets } from '@/lib/store'
import { Competition, Match, byWinRate, hasScore, inPlay, useSport, useTick, startWord } from '@/live/sport'
import { Outcome, useSportAnalytics } from '@/live/sportStats'
import { ago } from '@/live/webTrends'

/** Open a match centre from anywhere on the page: it lives in the address (?match=comp~id). */
export function useOpenMatch() {
  const [, setParams] = useSearchParams()
  return useCallback(
    (comp: Competition, id: string) =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.delete('team')
          next.set('match', `${comp.id}~${id}`)
          return next
        },
        { preventScrollReset: true }
      ),
    [setParams]
  )
}

type Pick = { c: Competition; m: Match }

const posOf = (c: Competition, team: string) => c.table.rows.find((r) => r.team === team)

/**
 * The match to lead with. In play first; otherwise the next few days' fixtures, ranked by how high
 * both teams stand (a top-of-the-table game beats an earlier one between strugglers); otherwise
 * the latest result.
 */
export function bigMatch(comps: Competition[]): Pick | null {
  const all = comps.flatMap((c, ci) => c.matches.rows.map((m) => ({ c, m, ci })))
  const rank = ({ c, m, ci }: { c: Competition; m: Match; ci: number }) => {
    const size = Math.max(10, c.table.rows.length)
    const a = posOf(c, m.home)?.pos ?? size
    const b = posOf(c, m.away)?.pos ?? size
    return (a + b) / size + ci * 0.35
  }
  const live = all.filter(({ m }) => inPlay(m))
  if (live.length) return [...live].sort((x, y) => rank(x) - rank(y))[0]
  const now = Date.now()
  const soon = all.filter(({ m }) => m.status === 'scheduled' && new Date(m.kickoff).getTime() > now - 300000)
  if (soon.length) {
    const first = Math.min(...soon.map(({ m }) => new Date(m.kickoff).getTime()))
    const window = soon.filter(({ m }) => new Date(m.kickoff).getTime() < first + 3 * 86400000)
    return [...window].sort((x, y) => rank(x) - rank(y) || x.m.kickoff.localeCompare(y.m.kickoff))[0]
  }
  const done = all.filter(({ m }) => m.status === 'ft' && hasScore(m)).sort((x, y) => y.m.kickoff.localeCompare(x.m.kickoff))
  return done[0] ?? null
}

/** "2d 9h", "3h 12m", "12m", "Kick-off soon". */
function countdown(iso: string) {
  const ms = new Date(iso).getTime() - Date.now()
  if (ms <= 60000) return null
  const m = Math.floor(ms / 60000)
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  if (d) return [[d, 'd'], [h, 'h']] as const
  if (h) return [[h, 'h'], [m % 60, 'm']] as const
  return [[m, 'm']] as const
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}

/* ---------- The hero ---------- */

/** The big match, with the top sport headline beside it. */
export function SportHero({ top }: { top?: Headline }) {
  const sport = useSport()
  const comps = sport.status === 'ready' ? sport.board!.competitions : []
  const pick = bigMatch(comps)
  if (!pick && !top) return null
  return (
    <div className={twMerge('mt-5 grid gap-6 lg:mt-6 lg:gap-8', pick && top && 'lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]')}>
      {pick && <MatchHero pick={pick} sample={!!sport.board?.sample} />}
      {top && <TopHeadline h={top} compact={!!pick} />}
    </div>
  )
}

function MatchHero({ pick, sample }: { pick: Pick; sample: boolean }) {
  useTick(30000)
  const { c, m } = pick
  const analytics = useSportAnalytics(sample ? undefined : c.id)
  const openMatch = useOpenMatch()
  const live = inPlay(m)
  const scored = hasScore(m) && m.status !== 'scheduled'
  const cd = m.status === 'scheduled' ? countdown(m.kickoff) : null
  const h2h = analytics.data?.upcoming.find((u) => u.match.id === m.id)?.h2h
  const rate = byWinRate(c.sport)
  const formOf = (team: string): Outcome[] => analytics.data?.teams.find((t) => t.team === team)?.form ?? ((posOf(c, team)?.form ?? '').slice(-5).split('').filter((x) => x === 'W' || x === 'D' || x === 'L') as Outcome[])
  const when = new Date(m.kickoff)
  // The rest of the round (or what else is on), to fill the card with something worth a tap.
  const sameDay = (x: Match) => Math.abs(new Date(x.kickoff).getTime() - new Date(m.kickoff).getTime()) < 4 * 86400000
  const others = [
    ...c.matches.rows.filter((x) => x.id !== m.id && inPlay(x)),
    ...c.matches.rows
      .filter((x) => x.id !== m.id && (m.status === 'ft' ? x.status === 'ft' : x.status === 'scheduled') && sameDay(x))
      .sort((a, b) => (m.status === 'ft' ? b.kickoff.localeCompare(a.kickoff) : a.kickoff.localeCompare(b.kickoff))),
  ].slice(0, 8)
  const label = live ? 'In play now' : m.status === 'ft' ? 'Latest result' : 'Next big match'

  const side = (team: string, logo: string | undefined, align: 'start' | 'end') => {
    const row = posOf(c, team)
    const form = formOf(team)
    return (
      <div className={twMerge('flex min-w-0 flex-col gap-2.5', align === 'end' ? 'items-end text-right' : 'items-start')}>
        {/* Two sizes, not one scaled by CSS: the lettered badge sizes its letters from `size`. */}
        <TeamBadge team={team} logo={logo ?? crestOf(c, team)} size={76} plate className="max-sm:!hidden" />
        <TeamBadge team={team} logo={logo ?? crestOf(c, team)} size={56} plate className="sm:!hidden" />
        <p className="max-w-full hyphens-auto break-words text-[clamp(18px,1.9vw,26px)] font-bold leading-[1.05] tracking-[-0.03em] max-[359px]:text-[16px]">{team}</p>
        {row && (
          <p className="text-[12.5px] tabular-nums text-mirror-light">
            {row.group ? `${row.group.replace(/ Conference$/, '')}, ` : ''}{ordinal(row.pos)}, {rate ? `${row.w}–${row.l}` : `${row.pts} pts`}
          </p>
        )}
        {form.length > 0 && <FormChips form={form} small dark className="max-sm:hidden" />}
      </div>
    )
  }

  return (
    <article aria-label={`${label}: ${m.home} v ${m.away}`} className="relative isolate flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-media)] bg-ink-2 px-4 pb-4 pt-4 sm:px-6 sm:pt-5">
      <Pitch sport={c.sport} />
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12.5px]">
        <span className="flex items-center gap-2 font-semibold text-white">
          {live && <LiveDot />}
          {label}
          <span className="font-normal text-mirror">
            {c.name}
            {m.round && m.round < 100 ? `, ${c.sport === 'football' ? 'matchday' : 'round'} ${m.round}` : ''}
          </span>
        </span>
        <span className="text-mirror tabular-nums">
          {when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, {when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} your time
        </span>
      </header>

      <div className={twMerge('mt-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 min-[360px]:gap-3 sm:gap-6', justChanged(c.id, m) && 'score-flash')}>
        {side(m.home, m.homeLogo, 'start')}
        <div className="flex flex-col items-center pt-3 text-center sm:pt-4">
          {scored ? (
            <>
              <span className={twMerge('flex items-baseline gap-2 text-[clamp(44px,5vw,68px)] font-extrabold leading-none tracking-[-0.04em] max-[359px]:text-[36px]', `${m.hs}${m.as}`.length > 4 && 'max-sm:gap-1.5 max-sm:text-[34px] max-[359px]:text-[27px]')} aria-live="polite">
                <Score compId={c.id} m={m} side="home" />
                <span className="text-[0.5em] font-normal text-mirror">–</span>
                <Score compId={c.id} m={m} side="away" />
              </span>
              <span className={twMerge('mt-2 text-[13px] font-semibold tabular-nums', live ? 'text-signal' : 'text-mirror')}>
                {m.status === 'ht' ? 'Half time' : live ? (m.minute ?? 'In play') : 'Full time'}
              </span>
            </>
          ) : cd ? (
            <>
              <span className="flex items-baseline gap-3 text-[clamp(34px,4vw,54px)] font-extrabold leading-none tracking-[-0.04em] tabular-nums">
                {cd.map(([v, u]) => (
                  <span key={u}>
                    {v}
                    <span className="ml-1 text-[0.4em] font-semibold tracking-normal text-mirror">{u === 'd' ? (v === 1 ? 'day' : 'days') : u === 'h' ? 'hr' : 'min'}</span>
                  </span>
                ))}
              </span>
              <span className="mt-2 text-[13px] text-mirror">{`to ${c.sport === 'cricket' || c.sport === 'other' ? 'the ' : ''}${startWord(c.sport)}`}</span>
            </>
          ) : (
            <span className="text-[22px] font-bold">{kickoffLabel(m.kickoff)}</span>
          )}
        </div>
        {side(m.away, m.awayLogo, 'end')}
      </div>

      {others.length > 0 && (
        <div className="mt-5">
          <p className="mb-1 text-[12px] font-semibold text-mirror">{m.status === 'ft' ? 'Other results' : !live && c.sport === 'football' && m.round && m.round < 100 ? `Also on matchday ${m.round}` : `More in ${c.name}`}</p>
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {others.map((x, i) => (
              <li key={x.id} className={twMerge('border-t border-rule-dark', i >= 3 && 'max-sm:hidden')}>
                <button type="button" onClick={() => openMatch(c, x.id)} aria-label={matchLabel(x)} className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 py-2 text-left text-[13.5px] transition-colors duration-150 hover:bg-white/[0.04]">
                  <span className="flex min-w-0 items-center gap-2"><TeamBadge team={x.home} logo={x.homeLogo ?? crestOf(c, x.home)} size={18} plate /><span className="truncate">{teamShort(x.home)}</span></span>
                  <span className={twMerge('text-[12px] font-semibold tabular-nums', inPlay(x) ? 'text-signal' : 'text-mirror-light')}>
                    {hasScore(x) && x.status !== 'scheduled' ? `${x.hs}–${x.as}` : new Date(x.kickoff).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="flex min-w-0 items-center justify-end gap-2 text-right"><span className="truncate">{teamShort(x.away)}</span><TeamBadge team={x.away} logo={x.awayLogo ?? crestOf(c, x.away)} size={18} plate /></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div aria-hidden="true" className="min-h-5 flex-1" />
      <footer className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-rule-dark pt-3.5">
        
        <button
          type="button"
          onClick={() => openMatch(c, m.id)}
          aria-label={matchLabel(m)}
          className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-[7px] text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-signal"
        >
          Match centre
        </button>
        <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-mirror [&_*]:text-mirror">
          {h2h && h2h.meetings > 0 && (
            <span className="!text-mirror-light">
              Last {h2h.meetings} {h2h.meetings === 1 ? 'meeting' : 'meetings'}: {teamShort(m.home)} {h2h.homeWins}, {c.sport === 'football' ? `draws ${h2h.draws}, ` : ''}{teamShort(m.away)} {h2h.awayWins}
            </span>
          )}
          <SportFreshness comp={c} sample={sample} />
          <SportCredit comp={c} sample={sample} />
        </span>
      </footer>
    </article>
  )
}

/** Faint markings of the playing surface behind the hero: a centre circle and halfway line, or a court's. */
function Pitch({ sport }: { sport: Competition['sport'] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 -z-10 size-full text-white/[0.06]" fill="none" stroke="currentColor" strokeWidth="1.5">
      <line x1="300" y1="0" x2="300" y2="300" />
      <circle cx="300" cy="150" r={sport === 'basketball' ? 34 : 62} />
      <circle cx="300" cy="150" r="2.5" fill="currentColor" />
      {sport === 'basketball' ? (
        <>
          <path d="M0 90h90v120H0M600 90h-90v120h90" />
          <path d="M0 22a170 128 0 0 1 0 256M600 22a170 128 0 0 0 0 256" />
        </>
      ) : (
        <>
          <path d="M0 70h70v160H0M600 70h-70v160h70" />
          <path d="M0 115h24v70H0M600 115h-24v70h24" />
        </>
      )}
    </svg>
  )
}

/* ---------- Today and next ---------- */

/** In play first, then today's, then the next ones, then yesterday's results. Every competition. */
export function stripMatches(comps: Competition[], max = 18) {
  const all = comps.flatMap((c) => c.matches.rows.map((m) => ({ c, m })))
  const now = Date.now()
  const live = all.filter(({ m }) => inPlay(m))
  const next = all.filter(({ m }) => m.status === 'scheduled' && new Date(m.kickoff).getTime() > now - 3 * 3600000).sort((a, b) => a.m.kickoff.localeCompare(b.m.kickoff))
  const done = all.filter(({ m }) => m.status === 'ft' && new Date(m.kickoff).getTime() > now - 36 * 3600000).sort((a, b) => b.m.kickoff.localeCompare(a.m.kickoff))
  return { live, rows: [...live, ...next, ...done].slice(0, max) }
}

export function MatchStrip() {
  const sport = useSport()
  useTick(30000)
  const openMatch = useOpenMatch()
  const comps = sport.status === 'ready' ? sport.board!.competitions : []
  const { live, rows } = stripMatches(comps)
  if (!rows.length) return null
  const multi = comps.length > 1
  return (
    <section aria-labelledby="match-strip" className="border-t border-rule-dark bg-ink-2/60">
      <Container className="flex items-stretch gap-0 py-0 max-lg:flex-col">
        <h2 id="match-strip" className="flex flex-none items-center gap-2 pb-1 pt-3 text-[13px] font-semibold tracking-normal text-white lg:w-[112px] lg:flex-col lg:items-start lg:justify-center lg:border-r lg:border-rule-dark lg:py-3 lg:pr-4">
          <span className="flex items-center gap-2">{live.length > 0 && <LiveDot />}{live.length ? 'Live now' : 'Today and next'}</span>
          <span className={twMerge('text-[12px] font-normal text-mirror', !live.length && 'max-lg:hidden')}>{live.length ? `${live.length} in play` : `${rows.length} matches`}</span>
        </h2>
        {/* Phones and tablets: the first matches as a grid of whole cards; the scoreboard below has them all. */}
        <ul className="no-scrollbar grid min-w-0 flex-1 grid-cols-2 border-rule-dark max-lg:mb-4 max-lg:mt-1 max-lg:border-l max-lg:border-t max-sm:[&>li:nth-child(n+5)]:hidden sm:grid-cols-3 max-md:[&>li:nth-child(n+7)]:hidden md:grid-cols-4 max-lg:[&>li:nth-child(n+9)]:hidden lg:flex lg:snap-x lg:overflow-x-auto lg:[mask-image:linear-gradient(to_right,black_calc(100%-40px),transparent)]">
          {rows.map(({ c, m }) => {
            const scored = hasScore(m) && m.status !== 'scheduled'
            const homeWon = m.status === 'ft' && scored && m.hs! > m.as!
            const awayWon = m.status === 'ft' && scored && m.as! > m.hs!
            return (
              <li key={`${c.id}:${m.id}`} className="min-w-0 snap-start border-r border-rule-dark max-lg:border-b lg:flex-none">
                <button
                  type="button"
                  onClick={() => openMatch(c, m.id)}
                  aria-label={matchLabel(m)}
                  className={twMerge('block w-full px-3 py-3 text-left sm:px-4 lg:w-[208px] transition-colors duration-150 hover:bg-white/[0.05]', justChanged(c.id, m) && 'score-flash')}
                >
                  <span className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="truncate text-mirror">{multi ? c.name : m.round && m.round < 100 ? `Matchday ${m.round}` : c.name}</span>
                    <b className={twMerge('flex flex-none items-center gap-1.5 font-semibold tabular-nums', inPlay(m) ? 'text-signal' : 'text-mirror-light')}>
                      {inPlay(m) && <LiveDot />}
                      {m.status === 'ht' ? 'HT' : inPlay(m) ? (m.minute ?? 'Live') : m.status === 'ft' ? 'FT' : m.status === 'postponed' ? 'Postponed' : kickoffLabel(m.kickoff).replace(/^(\w{3}) \d+ \w{3} /, '$1 ')}
                    </b>
                  </span>
                  {([['home', m.home, m.homeLogo, homeWon, awayWon], ['away', m.away, m.awayLogo, awayWon, homeWon]] as const).map(([s, team, logo, won, lost]) => (
                    <span key={s} className="mt-1.5 grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-2 text-[14px]">
                      <TeamBadge team={team} logo={logo ?? crestOf(c, team)} size={20} plate />
                      <span className={twMerge('truncate', won ? 'font-semibold text-white' : lost ? 'text-mirror' : 'text-white')}>{team}</span>
                      {scored ? <Score compId={c.id} m={m} side={s} className={twMerge('font-semibold', lost && 'font-normal text-mirror')} /> : <span />}
                    </span>
                  ))}
                </button>
              </li>
            )
          })}
        </ul>
      </Container>
    </section>
  )
}

/* ---------- Sport news ---------- */

/**
 * Other outlets' sport headlines as a magazine: a feature, four cards, then a dense list. The
 * newest is in the hero above, so this starts from the second. Labelled as not our reporting.
 */
const SPORT_COLS = 'md:grid-cols-2 md:gap-x-8 xl:grid-cols-3'

export function SportNews({ list, skip = 1 }: { list: HeadlineList; skip?: number }) {
  const [edition] = useEdition()
  const [hidden] = useHiddenOutlets()
  // Past the list the page opened with, the desk's older headlines, a page at a time (as on the other desks).
  const further = useDeskMore('sport', edition.code, list.items)
  const hiddenKey = hidden.join('|')
  const items = useMemo(() => [...list.items.slice(skip), ...withoutHidden(further.items, hidden)], [list.items, skip, further.items, hiddenKey])
  // The tables and fixtures follow this block, so it fills by itself only twice; after that the reader asks.
  const asked = useRef(0)
  const more = useCallback(() => {
    asked.current++
    further.load()
  }, [further.load])
  if (!items.length) return null
  const [feature, ...rest] = items
  const cards = rest.slice(0, 4)
  const rows = rest.slice(4)
  return (
    <section id="desk-feed" aria-labelledby="sport-news" className="-mx-[18px] my-6 bg-white px-[18px] py-7 sm:-mx-6 sm:px-6 lg:-mx-10 lg:my-8 lg:px-10 lg:py-9">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <span aria-hidden="true" className="mb-3 block h-[3px] w-10 bg-ink" />
          <h2 id="sport-news" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Sport news</h2>
          <p className="mt-1.5 text-[12.5px] text-muted tabular-nums">
            {items.length + skip} headlines, newest first{list.fetchedAt ? `. Updated ${ago(list.fetchedAt)}` : ''}
            {list.stale && <b className="ml-1 text-ink">May be out of date</b>}
          </p>
        </div>
        <NotOurs small className="max-w-[52ch]" />
      </div>

      <div className="mt-6 grid gap-x-7 gap-y-7 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-6">
          <HeadlineCard h={feature} size="feature" />
        </div>
        {cards.length > 0 && (
          <div className="grid min-w-0 gap-x-6 gap-y-6 sm:grid-cols-2 lg:col-span-6">
            {cards.map((h) => <HeadlineCard key={h.id} h={h} />)}
          </div>
        )}
      </div>

      <HeadlineDays items={rows} cols={SPORT_COLS} className="mt-2" />
      <LoadMore more={further.more} loading={further.loading} auto={asked.current < 2 && !further.failed} onMore={more} cols={SPORT_COLS} label={further.failed ? 'Try again' : 'Show more sport headlines'}>
        {rows.length > 0 && <p className="mt-5 border-t-2 border-ink pt-3 text-[15px] font-semibold text-ink">That is every Sport headline we hold, back to the oldest.</p>}
      </LoadMore>
      <Credit list={list} />
    </section>
  )
}
