import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'
import { Bookmark, CalendarDays, ChevronDown, Flame, Home, LayoutGrid, MessagesSquare, Plane, Newspaper, Radio, Rows3, TrendingUp, UserRound } from 'lucide-react'

import { Container } from '@/components/ui'
import { RailDefaults } from '@/components/layout/RailDefaults'
import { CATEGORIES, sectionPath } from '@/data'
import { useStreak } from '@/lib/affinity'
import { useReader } from '@/lib/reader'
import { useFollowedSections, useSavedStories } from '@/lib/store'
import { useDeskTops } from '@/live/headlines'
import { inPlay, useSport, useTick } from '@/live/sport'

/*
 * The app shell for wide screens (from SHELL_PX): a navigation rail on the left, the page in the
 * middle, and a right rail that each page fills with its own side column through <RightRail>.
 * A page that has none gets RailDefaults, compiled from live data for the route. Below SHELL_PX
 * nothing changes: pages draw their side columns inline as before, and phones keep the TabBar.
 *
 * Why 1280: the two rails and their gaps take 572px, leaving the page 628px at 1280 (788px at
 * 1440). Pages lose their own side column at this width, so their main column is about as wide
 * as it was at 1024–1279, which every page already handles.
 */
export const SHELL_PX = 1280
const QUERY = `(min-width: ${SHELL_PX}px)`

const subscribeWide = (fn: () => void) => {
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', fn)
  return () => mq.removeEventListener('change', fn)
}
/** True from SHELL_PX up, kept in step with the window. */
export function useWide() {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(QUERY).matches, () => false)
}

type ShellState = { wide: boolean; slot: HTMLElement | null; claim: () => () => void }
const ShellContext = createContext<ShellState>({ wide: false, slot: null, claim: () => () => {} })

/**
 * A page's side column. From SHELL_PX it is drawn in the shell's right rail (followed by the
 * route's live panels when `defaults` is set, or led by them with 'first'); below, it renders where it stands, as an <aside>
 * with `className`, inside `wrap` if given (a page's StickyRail), exactly as the page drew it.
 */
export function RightRail({ children, wrap, defaults = false, ...aside }: { children: React.ReactNode; wrap?: (children: React.ReactNode) => React.ReactNode; defaults?: boolean | 'first' } & React.HTMLAttributes<HTMLElement>) {
  const { wide, slot, claim } = useContext(ShellContext)
  useLayoutEffect(() => claim(), [claim])
  if (wide) {
    if (!slot) return null
    return createPortal(
      <>
        {defaults === 'first' && <RailDefaults />}
        <div className="shell-page-rail">{children}</div>
        {defaults === true && <RailDefaults />}
      </>,
      slot
    )
  }
  return (
    <aside {...aside}>
      {wrap ? wrap(children) : children}
    </aside>
  )
}

/** Wraps the page area. Below SHELL_PX it renders the page alone. */
export function Shell({ children, loading }: { children: React.ReactNode; loading: boolean }) {
  const wide = useWide()
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [claims, setClaims] = useState(0)
  const claim = useCallback(() => {
    setClaims((n) => n + 1)
    return () => setClaims((n) => n - 1)
  }, [])
  const value = useMemo(() => ({ wide, slot, claim }), [wide, slot, claim])

  if (!wide) return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
  return (
    <ShellContext.Provider value={value}>
      <Container className="grid grid-cols-[200px_minmax(0,1fr)_300px] items-start gap-x-8 pb-14 pt-5 min-[1440px]:grid-cols-[212px_minmax(0,1fr)_300px] min-[1440px]:gap-x-10">
        <div className="rail-scroll sticky top-[calc(var(--safe-top)+var(--head-h,58px)+20px)] max-h-[calc(100dvh-var(--safe-top)-var(--head-h,58px)-24px)] overflow-y-auto overscroll-contain">
          <SiteNav />
        </div>
        <div className="shell-main min-w-0">{children}</div>
        <aside aria-label="Alongside this page" className="rail-scroll sticky top-[calc(var(--safe-top)+var(--head-h,58px)+20px)] max-h-[calc(100dvh-var(--safe-top)-var(--head-h,58px)-24px)] overflow-y-auto">
          <div ref={setSlot} className="shell-right flex flex-col gap-3" />
          {!loading && claims === 0 && slot && createPortal(<RailDefaults />, slot)}
        </aside>
      </Container>
    </ShellContext.Provider>
  )
}

/* ---------- The left rail ---------- */

/*
 * One sheet, the pair of the right rail's panels (white, 12px corners, hairline edge), ruled into
 * four groups: the news, the categories, things to plan and read, and what is the reader's own.
 *
 * One inset for everything: the sheet has 6px of padding and each row 10px, so every icon starts
 * 16px in (the right rail's own padding) and every label 42px in. The categories open in place
 * under their row: a hairline drops from the row's icon and the desk names sit on the label
 * inset, two to a line, so the open rail still fits a laptop window without scrolling.
 *
 * The current page is the one ink row; nothing else in the rail is dark.
 */
const CATS_KEY = 'ma-rail-cats'
const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-signal'
const row = 'group flex h-[var(--rr,28px)] w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13.5px] font-semibold transition-colors duration-150'
const rowIdle = 'text-ink-3 hover:bg-paper hover:text-ink'
const rowOn = 'bg-ink text-white'
const group = 'mt-1 border-t border-rule pt-1'
const iconCls = (on: boolean) => twMerge('size-4 flex-none', on ? 'text-signal' : 'text-muted group-hover:text-ink')

type RailLink = { to: string; label: string; Icon: typeof Home; end?: boolean }
const NEWS: RailLink[] = [
  { to: '/', label: 'Home', Icon: Home, end: true },
  { to: '/for-you', label: 'For you', Icon: Rows3 },
  { to: '/live', label: 'Live', Icon: Radio },
  { to: '/trends', label: 'Trends', Icon: TrendingUp },
]
const PLAN: RailLink[] = [
  { to: '/coming-up', label: 'Coming up', Icon: CalendarDays },
  { to: '/flights', label: 'Flights', Icon: Plane },
  { to: '/brief', label: 'The Brief', Icon: Newspaper },
]
const YOURS: RailLink[] = [
  { to: '/saved', label: 'Saved', Icon: Bookmark },
  { to: '/community', label: 'Community', Icon: MessagesSquare },
]

function readCats(): boolean | null {
  try {
    const v = localStorage.getItem(CATS_KEY)
    return v === '1' ? true : v === '0' ? false : null
  } catch {
    return null
  }
}

function SiteNav() {
  const [saved] = useSavedStories()
  const [follows] = useFollowedSections()
  const [streak] = useStreak()
  const { reader } = useReader()
  const tops = useDeskTops()
  useTick(60000)
  /** Headlines on a desk published in the last hour, from the desks' live lists. */
  const freshIn = (id: string) => (tops?.desks[id]?.items ?? []).filter((h) => h.publishedAt && Date.now() - Date.parse(h.publishedAt) < 3600_000).length
  const sport = useSport()
  const playing = (sport.board && !sport.board.sample ? sport.board.competitions : []).reduce((n, c) => n + c.matches.rows.filter(inPlay).length, 0)
  const { pathname } = useLocation()

  /** The desk this page belongs to, if any (the router strips the language prefix). */
  const desk = CATEGORIES.find((c) => pathname === sectionPath(c.id) || pathname.startsWith(`${sectionPath(c.id)}/`))
  // Open or closed is the reader's choice once they have made one; until then, open on a desk.
  const [choice, setChoice] = useState<boolean | null>(readCats)
  const open = choice ?? !!desk
  const toggle = () => {
    const next = !open
    setChoice(next)
    try {
      localStorage.setItem(CATS_KEY, next ? '1' : '0')
    } catch {
      /* private mode: the choice lasts for this visit */
    }
  }
  const anyFresh = CATEGORIES.some((c) => freshIn(c.id) > 0)

  const link = ({ to, label, Icon, end }: RailLink) => (
    <li key={to}>
      <NavLink to={to} end={end} className={({ isActive }) => twMerge(row, focus, isActive ? rowOn : rowIdle)}>
        {({ isActive }) => (
          <>
            <Icon className={iconCls(isActive)} strokeWidth={isActive ? 2.2 : 1.9} aria-hidden="true" />
            <span className="whitespace-nowrap">{label}</span>
            {label === 'Live' && playing > 0 && (
              <span className={twMerge('ml-auto flex items-center gap-1.5 text-[11.5px] font-bold tabular-nums', isActive ? 'text-white' : 'text-signal-deep')} title={`${playing} ${playing === 1 ? 'match' : 'matches'} in play`}>
                <span aria-hidden="true" className="relative inline-flex size-1.5">
                  <span className="absolute inset-0 rounded-full bg-signal opacity-60 motion-safe:animate-ping" />
                  <span className="relative size-1.5 rounded-full bg-signal" />
                </span>
                {playing}
                <span className="sr-only">{` ${playing === 1 ? 'match' : 'matches'} in play`}</span>
              </span>
            )}
            {label === 'For you' && streak.days > 1 && (
              <span className={twMerge('ml-auto flex items-center gap-0.5 text-[11.5px] font-bold tabular-nums', isActive ? 'text-white' : 'text-signal-deep')} title={`${streak.days} days in a row`}>
                <Flame className={twMerge('size-3.5', isActive && 'text-signal')} aria-hidden="true" />
                {streak.days}
                <span className="sr-only">{` days in a row`}</span>
              </span>
            )}
            {label === 'Saved' && saved.length > 0 && (
              <span className={twMerge('ml-auto text-[11.5px] font-bold tabular-nums', isActive ? 'text-white' : 'text-muted')}>
                {saved.length}
                <span className="sr-only">{` saved`}</span>
              </span>
            )}
          </>
        )}
      </NavLink>
    </li>
  )

  // Closed on a desk page, the Categories row is where the reader is, so it takes the ink.
  const catsOn = !!desk && !open
  return (
    <nav aria-label="Site" data-open={open} className="rail-nav flex flex-col rounded-[12px] border border-rule bg-white p-1.5">
      <ul>{NEWS.map(link)}</ul>

      <div className={group}>
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls="rail-cats" className={twMerge(row, focus, 'cursor-pointer', catsOn ? rowOn : desk ? 'text-ink hover:bg-paper' : rowIdle)}>
          <LayoutGrid className={twMerge('size-4 flex-none', catsOn ? 'text-signal' : desk ? 'text-signal-deep' : 'text-muted group-hover:text-ink')} strokeWidth={desk ? 2.2 : 1.9} aria-hidden="true" />
          <span className="whitespace-nowrap">Categories</span>
          <span className="ml-auto flex items-center gap-1.5">
            {catsOn && <span className="whitespace-nowrap text-[12px] font-medium text-white/75">{desk.name}</span>}
            {!open && !desk && anyFresh && (
              <>
                <span aria-hidden="true" className="size-1.5 rounded-full bg-signal" />
                <span className="sr-only">New headlines in the last hour</span>
              </>
            )}
            <ChevronDown className={twMerge('size-3.5 flex-none transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180', catsOn ? 'text-white/75' : 'text-faint group-hover:text-ink')} strokeWidth={2.2} aria-hidden="true" />
          </span>
        </button>
        <div id="rail-cats" className="rail-cats" data-open={open}>
          <div className="min-h-0 overflow-hidden">
            {/* The hairline drops from the centre of the row's icon; the names start on the label inset. */}
            <ul aria-label="Categories" className="ml-[17.5px] grid grid-cols-[1.25fr_1fr] gap-x-1 border-l border-rule py-1 pl-[13.5px]">
              {CATEGORIES.map((c) => {
                const fresh = freshIn(c.id)
                return (
                  <li key={c.id} className="min-w-0">
                    <NavLink
                      to={sectionPath(c.id)}
                      title={fresh > 0 ? `${fresh} new in the last hour` : undefined}
                      className={({ isActive }) =>
                        twMerge(
                          'flex h-[26px] items-center gap-0.5 rounded-[7px] px-1 text-[13px] font-medium transition-colors duration-150',
                          focus,
                          'focus-visible:ring-inset',
                          isActive ? 'bg-ink font-semibold text-white' : 'text-muted hover:bg-paper hover:text-ink'
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span className="whitespace-nowrap">{c.name}</span>
                          {follows.includes(c.id) && <span className="sr-only">{` (following)`}</span>}
                          {/* A signal dot and the count while the desk has headlines from the last hour. */}
                          {fresh > 0 && (
                            <span className={twMerge('ml-auto flex items-center gap-0.5 text-[10px] font-bold tabular-nums', isActive ? 'text-white' : 'text-signal-deep')}>
                              <span aria-hidden="true" className="size-1 rounded-full bg-signal" />
                              {fresh}
                              <span className="sr-only">{` new in the last hour`}</span>
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </div>

      <ul className={group}>{PLAN.map(link)}</ul>

      <ul className={twMerge(group, 'mt-auto')}>
        {YOURS.map(link)}
        <li>
          <NavLink to="/account" className={({ isActive }) => twMerge(row, focus, isActive ? rowOn : rowIdle)}>
            {({ isActive }) => (
              <>
                <UserRound className={iconCls(isActive)} strokeWidth={isActive ? 2.2 : 1.9} aria-hidden="true" />
                <span className="min-w-0 truncate">{reader ? (reader.displayName ?? 'Your account') : 'Sign in'}</span>
              </>
            )}
          </NavLink>
        </li>
      </ul>
    </nav>
  )
}
