/**
 * The Coming up page's agenda: one list of dated, forward-looking entries, built only from what the
 * site already holds with a real date on it:
 *
 *   sport      fixtures and matches in play, from the sport board (GET /api/v1/sport)
 *   tv         tonight's listings and today's streaming releases (GET /api/v1/tv)
 *   weather    the days ahead for the reader's town (GET /api/v1/weather)
 *   poll       when an open poll closes (GET /api/v1/polls/current)
 *   newsroom   the dates editors set on our own stories (the edition's agenda)
 *
 * Nothing is inferred, guessed or read out of headlines. A source with nothing gives no entries;
 * demo samples (marked `sample` by the live modules) are never used. Every entry carries its source.
 */
import type { AgendaItem, CategoryId } from '@/data'
import { categoryName, getStory, storyPath } from '@/data'
import type { Competition, Match, Sport, SportBoard } from '@/live/sport'
import { inPlay, startWord } from '@/live/sport'
import type { Poll } from '@/live/timelineApi'
import type { TvBoard } from '@/live/tv'
import type { Weather, WeatherDay } from '@/live/weather'
import { degrees, weatherIcon } from '@/live/weather'

export type Kind = 'sport' | 'tv' | 'weather' | 'poll' | 'newsroom'
export const KINDS: Kind[] = ['sport', 'tv', 'weather', 'poll', 'newsroom']
export const KIND_LABEL: Record<Kind, string> = { sport: 'Sport', tv: 'TV', weather: 'Weather', poll: 'Polls', newsroom: 'Newsroom' }

/**
 * upcoming: not started. due: its start time has just passed and no source says more.
 * now: the source itself says it is under way (a match in play). postponed: still listed, not happening then.
 */
export type EntryState = 'upcoming' | 'due' | 'now' | 'postponed'

export type Entry = {
  id: string
  kind: Kind
  /** The moment it starts (ms); for an all-day entry, the local midnight of its day. */
  at: number
  allDay: boolean
  /** The reader's local day it falls on, "2026-12-29". */
  day: string
  state: EntryState
  /** The small line above the title: "Premier League · Matchday 18". */
  label: string
  title: string
  note?: string
  /** A filter within the kind: the competition. */
  group?: { id: string; name: string }
  source: { name: string; url?: string }
  /** A page on this site. */
  to?: string
  /** A page elsewhere. */
  href?: string
  match?: { m: Match; comp: Competition }
  weather?: { day: WeatherDay; city: string }
  /** Present where a calendar entry is honest to offer. `minutes`: a typical length, said to be an estimate. */
  ics?: { minutes?: number; description: string }
}

/** How long an entry with no live status of its own stays on the list after its start time. */
export const DUE_MS = 15 * 60_000

const pad = (n: number) => String(n).padStart(2, '0')
/** The reader's local day of a moment, "2026-12-29". */
export const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** Local midnight of "2026-12-29". */
export const dayStart = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** A typical length of a match from its start, for a calendar entry. Unknown sports get none. */
const LENGTH: Partial<Record<Sport, number>> = { football: 115, basketball: 150, 'american-football': 195, baseball: 180, 'ice-hockey': 150, rugby: 110 }

export function sportEntries(board: SportBoard | null, now: number): Entry[] {
  if (!board || board.sample) return []
  const out: Entry[] = []
  for (const comp of board.competitions) {
    for (const m of comp.matches.rows) {
      const at = Date.parse(m.kickoff)
      if (!Number.isFinite(at)) continue
      let state: EntryState
      if (inPlay(m)) state = 'now'
      else if (m.status === 'scheduled') {
        if (at > now) state = 'upcoming'
        else if (now - at < DUE_MS) state = 'due'
        else continue
      } else if (m.status === 'postponed' && at > now) state = 'postponed'
      else continue
      const to = `/sport?match=${encodeURIComponent(`${comp.id}~${m.id}`)}`
      const minutes = LENGTH[comp.sport]
      out.push({
        id: `sport:${comp.id}:${m.id}`,
        kind: 'sport',
        at,
        allDay: false,
        day: dayKey(at),
        state,
        label: comp.sport === 'football' && m.round ? `${comp.name} · Matchday ${m.round}` : comp.name,
        title: `${m.home} v ${m.away}`,
        group: { id: comp.id, name: comp.name },
        source: { name: comp.credit?.name || comp.source, url: comp.credit?.url || undefined },
        to,
        match: { m, comp },
        ics: state === 'upcoming' ? { minutes, description: `${comp.name}. The ${startWord(comp.sport)} time is from ${comp.credit?.name || comp.source}${minutes ? '; the end time is an estimate' : ''}.` } : undefined,
      })
    }
  }
  return out
}

export function tvEntries(board: TvBoard | null, now: number): Entry[] {
  if (!board || board.sample) return []
  const source = { name: board.credit.name, url: board.credit.url }
  const out: Entry[] = []
  for (const l of board.tonight) {
    const at = l.at ? Date.parse(l.at) : NaN
    if (!Number.isFinite(at) || now - at >= DUE_MS) continue
    const se = l.season !== undefined && l.number !== undefined ? `S${l.season} E${l.number}` : ''
    out.push({
      id: `tv:${l.id}`,
      kind: 'tv',
      at,
      allDay: false,
      day: dayKey(at),
      state: at > now ? 'upcoming' : 'due',
      label: l.channel || 'Television',
      title: l.show,
      note: [se, l.episode].filter(Boolean).join(' · ') || undefined,
      source,
      href: l.showUrl,
      ics: at > now ? { description: `${l.channel}. Listing from ${source.name}.` } : undefined,
    })
  }
  // Streaming releases have a day and no hour: all day, on the listing's own date.
  if (isDay(board.date) && board.date >= dayKey(now)) {
    for (const l of board.streaming) {
      if (l.at) continue
      out.push({ id: `tv:s:${l.id}`, kind: 'tv', at: dayStart(board.date), allDay: true, day: board.date, state: 'upcoming', label: `Streaming · ${l.channel}`, title: l.show, note: l.episode, source, href: l.showUrl })
    }
  }
  return out
}

export function weatherEntries(w: Weather | null, now: number): Entry[] {
  if (!w || w.sample || !w.location) return []
  const today = dayKey(now)
  const city = w.location.city
  return w.days
    .filter((d) => isDay(d.date) && d.date >= today)
    .map((d) => ({
      id: `weather:${city}:${d.date}`,
      kind: 'weather' as const,
      at: dayStart(d.date),
      allDay: true,
      day: d.date,
      state: 'upcoming' as const,
      label: `Forecast for ${city}`,
      title: `${weatherIcon(d.symbol).label}, ${degrees(d.min)} to ${degrees(d.max)}`,
      source: { name: w.credit.name, url: w.credit.url || undefined },
      weather: { day: d, city },
    }))
}

export function pollEntries(polls: Poll[], now: number): Entry[] {
  return polls
    .filter((p) => !p.closed && Date.parse(p.closesAt) > now)
    .map((p) => {
      const at = Date.parse(p.closesAt)
      return {
        id: `poll:${p.id}`,
        kind: 'poll' as const,
        at,
        allDay: false,
        day: dayKey(at),
        state: 'upcoming' as const,
        label: p.kind === 'pulse' ? 'Today’s question closes' : 'Editors’ poll closes',
        title: p.question,
        note: p.about ? `About: ${p.about.title}` : undefined,
        source: { name: 'MirrorActu readers’ poll' },
        to: '/',
      }
    })
}

export function newsroomEntries(agenda: AgendaItem[]): Entry[] {
  return agenda.map(([date, , title, cats, id]) => {
    const cat = cats[0] as CategoryId | undefined
    return {
      id: `newsroom:${date}:${id || title}`,
      kind: 'newsroom' as const,
      at: dayStart(date),
      allDay: true,
      day: date,
      state: 'upcoming' as const,
      label: cat ? `From our ${categoryName(cat)} desk` : 'From our newsroom',
      title,
      source: { name: 'MirrorActu newsroom' },
      to: getStory(id) ? storyPath(id) : undefined,
      ics: { description: 'A date from a story MirrorActu is following.' },
    }
  })
}

export const ORDER: Record<Kind, number> = { newsroom: 0, weather: 1, tv: 2, poll: 3, sport: 4 }
export const sortEntries = (list: Entry[]) =>
  [...list].sort((a, b) => a.day.localeCompare(b.day) || Number(b.allDay) - Number(a.allDay) || a.at - b.at || ORDER[a.kind] - ORDER[b.kind] || a.label.localeCompare(b.label) || a.title.localeCompare(b.title))

/* ---------- Days and slots ---------- */

/** Entries that start at the same minute, shown under one time. `at` is null for the all-day slot. */
export type Slot = { key: string; at: number | null; entries: Entry[] }
export type Day = { key: string; slots: Slot[]; count: number }

export function groupDays(sorted: Entry[]): Day[] {
  const days: Day[] = []
  for (const e of sorted) {
    let day = days[days.length - 1]
    if (!day || day.key !== e.day) days.push((day = { key: e.day, slots: [], count: 0 }))
    const minute = e.allDay ? null : Math.floor(e.at / 60_000) * 60_000
    let slot = day.slots[day.slots.length - 1]
    if (!slot || slot.at !== minute) day.slots.push((slot = { key: `${e.day}:${minute ?? 'all'}`, at: minute, entries: [] }))
    slot.entries.push(e)
    day.count++
  }
  return days
}

/** "Today", "Tomorrow", else the weekday. */
export function dayName(key: string, now: number) {
  if (key === dayKey(now)) return 'Today'
  const t = new Date(now)
  if (key === dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1).getTime())) return 'Tomorrow'
  return new Date(dayStart(key)).toLocaleDateString(undefined, { weekday: 'long' })
}
/** "29 December", with the year only when it is not this one. */
export function dayDate(key: string, now: number) {
  const d = new Date(dayStart(key))
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) })
}
export const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
/** "Today, 19:30" or "Tuesday 29 December" for an all-day entry. */
export function whenOf(e: Entry, now: number) {
  const name = dayName(e.day, now)
  const day = name === 'Today' || name === 'Tomorrow' ? name : `${name} ${dayDate(e.day, now)}`
  return e.allDay ? day : `${day}, ${timeOf(e.at)}`
}

/** The reader's time zone as words, "Europe/London" → "Europe/London time"; empty when the device gives none. */
export function zoneName() {
  try {
    return (Intl.DateTimeFormat().resolvedOptions().timeZone ?? '').replace(/_/g, ' ')
  } catch {
    return ''
  }
}

/** The next moment the list changes by the clock alone (a start, a "due" entry dropping off, midnight). */
export function nextChange(entries: Entry[], now: number) {
  const t = new Date(now)
  let next = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1).getTime()
  for (const e of entries) {
    if (e.allDay) continue
    for (const at of [e.at, e.at + DUE_MS]) if (at > now && at < next) next = at
  }
  return next
}
