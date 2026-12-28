import { RefObject, useEffect, useMemo, useState } from 'react'

import { useRates } from '@/components/live/LiveHub'
import { BRIEF_IDS, BRIEF_MIN, Story, getStory } from '@/data'
import { currencyOf } from '@/data/currency'
import { useEdition } from '@/lib/edition'
import { read, useHiddenOutlets, writeStored } from '@/lib/store'
import { Headline, useDeskTops, useHeadlinesState, withoutHidden } from './headlines'
import { Competition, Match, byWinRate, hasScore, inPlay, useSport } from './sport'
import { Poll, usePolls } from './timeline'
import { Weather, useWeather } from './weather'
import { WebLevel, WebList, useWebTrends } from './webTrends'

/*
 * The Brief: a daily briefing put together from what the site already has, nothing written for it.
 *
 *   1. The top of the news: the edition's leading headlines, as their outlets published them (filled out
 *      with the newest from the desks where the edition's own list is short).
 *   2. Desk by desk: the newest headline on each desk, one story each, newest first.
 *   3. Searched today: what is rising on Google for the reader's country (or its region).
 *   4. The numbers: exchange rates, the weather, each league's leader and latest result, today's poll.
 *   5. Coming up: the nearest dated things (fixtures, tomorrow's forecast, the poll closing).
 *
 * Editors' own stories (BRIEF_IDS) lead it on days there are enough of them. A part with nothing
 * to show is left out, and the count ("5 things, about 2 minutes") is of the parts that are there.
 * The Brief selects and arranges; it never summarises in words of its own.
 */

export type BriefHeadline = Headline & { desk?: string }
export type BriefPart = 'ours' | 'top' | 'desks' | 'searches' | 'numbers' | 'next'
export const PART_TITLE: Record<BriefPart, string> = {
  ours: 'From MirrorActu',
  top: 'The top of the news',
  desks: 'Desk by desk',
  searches: 'Searched today',
  numbers: 'The numbers',
  next: 'Coming up',
}

/** How many headlines lead the Brief, and how many desks follow as picture cards and then as rows. */
const TOP = 8
export const DESK_CARDS = 8
const DESK_MAX = 14
const SEARCHES = 6
const NEXT_MAX = 6

const words = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w.length > 3))
/** Two headlines on the same story: three or more words of substance in common. */
const alike = (a: string, b: string) => {
  const x = words(a)
  const y = words(b)
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n >= 3
}
const byNewest = (a: Headline, b: Headline) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')
const count = (t: string | null | undefined) => (t ? t.trim().split(/\s+/).length : 0)

export type BriefNews = {
  /** False until the edition's list has answered (or failed): the page holds its loading shape until then. */
  settled: boolean
  top: Headline[]
  desks: BriefHeadline[]
  images: boolean
  fetchedAt: string | null
  stale: boolean
  credit: { name: string; url: string } | null
}

/** The Brief's headlines: the edition's first few, then the newest on every desk, no story twice. */
export function useBriefNews(): BriefNews {
  const { list: edition, settled } = useHeadlinesState(undefined, 25)
  const tops = useDeskTops()
  const [hidden] = useHiddenOutlets()
  return useMemo(() => {
    const picked: Headline[] = []
    const fits = (h: Headline) => !picked.some((p) => p.id === h.id || alike(p.title, h.title))
    const top: Headline[] = []
    for (const h of withoutHidden(edition?.items ?? [], hidden)) {
      if (top.length >= TOP) break
      if (!fits(h)) continue
      top.push(h)
      picked.push(h)
    }
    const desks: BriefHeadline[] = []
    for (const [desk, d] of Object.entries(tops?.desks ?? {})) {
      const h = withoutHidden(d.items, hidden).find(fits)
      if (!h) continue
      desks.push({ ...h, desk })
      picked.push(h)
    }
    desks.sort(byNewest)
    // An edition with a short list of its own (or none) is filled out with the newest of what else the desks carry.
    if (top.length < TOP && (settled || top.length)) {
      const spare = Object.values(tops?.desks ?? {}).flatMap((d) => withoutHidden(d.items, hidden)).sort(byNewest)
      for (const h of spare) {
        if (top.length >= TOP) break
        if (!fits(h)) continue
        top.push(h)
        picked.push(h)
      }
    }
    // The lead is the first with a picture among the leading three.
    const lead = top.slice(0, 3).findIndex((h) => !!h.image)
    if (lead > 0) top.unshift(...top.splice(lead, 1))
    const lists = [edition, ...Object.values(tops?.desks ?? {})]
    const times = lists.map((l) => l?.fetchedAt).filter((t): t is string => !!t).sort()
    return {
      settled: settled && (!!tops || !edition?.configured),
      top,
      desks: desks.slice(0, DESK_MAX),
      images: (edition?.images ?? true) && (tops?.images ?? true),
      fetchedAt: times[times.length - 1] ?? null,
      stale: !!edition?.stale,
      credit: edition?.credit ?? tops?.credit ?? null,
    }
  }, [edition, tops, hidden, settled])
}

export type FxPair = { from: string; to: string; value: number }
export type LeagueLine = { comp: Competition; leader: Competition['table']['rows'][number] | null; second: Competition['table']['rows'][number] | null; live: Match | null; last: Match | null }
export type NextItem =
  | { kind: 'match'; at: string; key: string; comp: Competition; match: Match }
  | { kind: 'poll'; at: string; key: string; poll: Poll }
  | { kind: 'weather'; at: string; key: string; city: string; min: number; max: number; symbol: string | null; credit: Weather['credit'] }

export type BriefFigures = {
  fx: { pairs: FxPair[]; asOf: string | null } | null
  weather: Weather | null
  leagues: LeagueLine[]
  poll: Poll | null
  replacePoll: (p: Poll) => void
  searches: { level: WebLevel; list: WebList; items: WebList['items'] } | null
  next: NextItem[]
  /** The newest moment any of it was fetched. */
  fetchedAt: string | null
}

/** The Brief's live figures, each from the hook its own page uses. Sample data is never used here. */
export function useBriefFigures(): BriefFigures {
  const [edition] = useEdition()
  const { rates, asOf, source } = useRates()
  const weatherState = useWeather(edition.code)
  const sport = useSport()
  const [polls, replacePoll] = usePolls(edition.code)
  const levels = useWebTrends()

  const cur = currencyOf(edition.code)
  const fx = useMemo(() => {
    if (source !== 'live') return null
    const per = (from: string, to: string) => (rates[to] ?? 0) / (rates[from] || 1)
    const pairs: [string, string][] = cur === 'USD' || !rates[cur] ? [['EUR', 'USD'], ['GBP', 'USD'], ['USD', 'JPY']] : [['USD', cur], ['EUR', cur], ['GBP', cur]]
    return { pairs: pairs.filter(([a, b]) => rates[a] && rates[b]).map(([from, to]) => ({ from, to, value: per(from, to) })), asOf }
  }, [rates, asOf, source, cur])

  const w = weatherState.status === 'ready' && weatherState.weather && !weatherState.weather.sample && weatherState.weather.now && weatherState.weather.location ? weatherState.weather : null
  const board = sport.status === 'ready' && sport.board && !sport.board.sample ? sport.board : null
  const poll = polls.find((p) => !p.closed) ?? null

  const leagues = useMemo<LeagueLine[]>(() => {
    const out: LeagueLine[] = []
    for (const comp of board?.competitions ?? []) {
      const done = comp.matches.rows.filter((m) => m.status === 'ft' && hasScore(m)).sort((a, b) => a.kickoff.localeCompare(b.kickoff))
      const line: LeagueLine = {
        comp,
        leader: byWinRate(comp.sport) ? null : comp.table.rows[0] ?? null,
        second: byWinRate(comp.sport) ? null : comp.table.rows[1] ?? null,
        live: comp.matches.rows.find(inPlay) ?? null,
        last: done.at(-1) ?? null,
      }
      if (line.leader || line.live || line.last) out.push(line)
    }
    return out.slice(0, 4)
  }, [board])

  const level = levels.find((l) => l.lists.some((x) => x.source === 'google' && x.items.length))
  const list = level?.lists.find((x) => x.source === 'google')
  const searches = useMemo(() => (level && list ? { level, list, items: list.items.slice(0, SEARCHES) } : null), [level, list])

  const next = useMemo<NextItem[]>(() => {
    const now = Date.now()
    const items: NextItem[] = []
    for (const comp of board?.competitions ?? []) {
      for (const match of comp.matches.rows) {
        if (match.status !== 'scheduled' || Date.parse(match.kickoff) <= now) continue
        items.push({ kind: 'match', at: match.kickoff, key: `${comp.id}~${match.id}`, comp, match })
      }
    }
    items.sort((a, b) => a.at.localeCompare(b.at))
    // The nearest fixtures, but not one league's whole weekend: at most three from a competition.
    const perComp = new Map<string, number>()
    const fixtures = items.filter((i) => {
      if (i.kind !== 'match') return false
      const n = (perComp.get(i.comp.id) ?? 0) + 1
      perComp.set(i.comp.id, n)
      return n <= 3
    })
    const rest: NextItem[] = []
    if (poll && Date.parse(poll.closesAt) > now) rest.push({ kind: 'poll', at: poll.closesAt, key: `poll-${poll.id}`, poll })
    const tomorrow = w?.days.find((d) => Date.parse(`${d.date}T12:00:00`) > now)
    if (w && tomorrow) rest.push({ kind: 'weather', at: `${tomorrow.date}T06:00:00`, key: `weather-${tomorrow.date}`, city: w.location!.city, min: tomorrow.min, max: tomorrow.max, symbol: tomorrow.symbol, credit: w.credit })
    return [...fixtures.slice(0, NEXT_MAX - rest.length), ...rest].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }, [board, poll, w])

  const times = [w?.fetchedAt, list?.fetchedAt, ...(board?.competitions.map((c) => c.fetchedAt) ?? [])].filter((t): t is string => !!t).sort()
  return { fx: fx && fx.pairs.length ? fx : null, weather: w, leagues, poll, replacePoll, searches, next, fetchedAt: times[times.length - 1] ?? null }
}

export type Brief = {
  news: BriefNews
  figures: BriefFigures
  ours: Story[]
  /** The parts that have something today, in reading order. */
  parts: BriefPart[]
  /** Every headline in it, in reading order. */
  headlines: BriefHeadline[]
  /** An estimate from the words on the page, at an unhurried reading pace. */
  minutes: number
  /** The newest moment any of it was fetched: the Brief's "as of". */
  asOf: string | null
}

/** The whole Brief, as its page and the front page's entry card both count it. */
export function useBrief(): Brief {
  const news = useBriefNews()
  const figures = useBriefFigures()
  const stories = BRIEF_IDS.map(getStory).filter(Boolean) as Story[]
  const ours = stories.length >= BRIEF_MIN ? stories : []
  const hasNumbers = !!(figures.fx || figures.weather || figures.leagues.length || figures.poll)
  const parts: BriefPart[] = []
  if (ours.length) parts.push('ours')
  if (news.top.length) parts.push('top')
  if (news.desks.length) parts.push('desks')
  if (figures.searches) parts.push('searches')
  if (hasNumbers) parts.push('numbers')
  if (figures.next.length) parts.push('next')

  const headlines = [...news.top, ...news.desks]
  // Headlines are read in full; a card shows about two lines of the outlet's summary, the lead about four.
  const read =
    ours.reduce((n, s) => n + count(s.h) + Math.min(count(s.why), 40), 0) +
    headlines.reduce((n, h, i) => n + count(h.title) + Math.min(count(h.description), i === 0 ? 45 : i < news.top.length ? 0 : 18), 0) +
    (figures.searches ? figures.searches.items.length * 12 : 0) +
    (hasNumbers ? 60 : 0) +
    figures.next.length * 10
  const asOf = [news.fetchedAt, figures.fetchedAt].filter((t): t is string => !!t).sort().at(-1) ?? null
  return { news, figures, ours, parts, headlines, minutes: Math.max(1, Math.round(read / 200)), asOf }
}

/* ---------- Coming back: what is new since the last visit ---------- */

const SEEN_KEY = 'ma-brief-seen'
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA')

/** When this reader last read the Brief to its end (an ISO time), or null. Does not change while the page is open. */
export function useLastBrief(): { at: string | null; today: boolean } {
  const [at] = useState(() => {
    const v = read(SEEN_KEY, '')
    return v && !Number.isNaN(Date.parse(v)) ? v : null
  })
  return { at, today: !!at && dayOf(at) === dayOf(new Date().toISOString()) }
}

/** Call once the reader reaches the end of the Brief. */
export const markBriefRead = () => writeStored(SEEN_KEY, new Date().toISOString())

/** How many of these headlines were published after `since`. */
export const newSince = (items: Headline[], since: string | null) => (since ? items.filter((h) => h.publishedAt && Date.parse(h.publishedAt) > Date.parse(since)).length : 0)

/** True once `ref`'s element has come on screen. */
export function useSeen(ref: RefObject<Element | null>, on = true): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!on || seen || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setSeen(true))
    io.observe(el)
    return () => io.disconnect()
  }, [on, seen])
  return seen
}
