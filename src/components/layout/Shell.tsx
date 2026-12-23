import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'
import { Bookmark, CalendarDays, Flame, Home, MessagesSquare, Newspaper, Radio, Rows3, TrendingUp, UserRound } from 'lucide-react'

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
        <div className="rail-scroll sticky top-[calc(var(--safe-top)+74px)] max-h-[calc(100dvh-var(--safe-top)-82px)] overflow-y-auto overscroll-contain">
          <SiteNav />
        </div>
        <div className="shell-main min-w-0">{children}</div>
        <aside aria-label="Alongside this page" className="rail-scroll sticky top-[calc(var(--safe-top)+74px)] max-h-[calc(100dvh-var(--safe-top)-90px)] overflow-y-auto">
          <div ref={setSlot} className="shell-right flex flex-col gap-3" />
          {!loading && claims === 0 && slot && createPortal(<RailDefaults />, slot)}
        </aside>
      </Container>
    </ShellContext.Provider>
  )
}

/* ---------- The left rail ---------- */

const row = 'group relative flex h-[30px] items-center gap-2.5 rounded-full px-2.5 text-[14px] [@media(max-height:760px)]:h-7 [@media(max-height:760px)]:text-[13.5px] font-semibold outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-signal'
const rowState = ({ isActive }: { isActive: boolean }) => twMerge(row, isActive ? 'bg-ink text-white' : 'text-ink-3 hover:bg-paper hover:text-ink')
const icon = 'size-[17px] flex-none'

function Badge({ children, on }: { children: React.ReactNode; on: boolean }) {
  return <span className={twMerge('ml-auto min-w-5 rounded-full px-1.5 text-center text-[11.5px] font-bold leading-[18px] tabular-nums', on ? 'bg-white/15 text-white' : 'bg-paper-2 text-ink')}>{children}</span>
}

/** Global navigation for wide screens: where to go, the desks, and the reader's own corner. */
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

  const MAIN = [
    { to: '/', label: 'Home', Icon: Home, end: true },
    { to: '/for-you', label: 'For you', Icon: Rows3 },
    { to: '/live', label: 'Live', Icon: Radio },
    { to: '/trends', label: 'Trends', Icon: TrendingUp },
    { to: '/coming-up', label: 'Coming up', Icon: CalendarDays },
    { to: '/brief', label: 'The Brief', Icon: Newspaper },
    { to: '/saved', label: 'Saved', Icon: Bookmark },
    { to: '/community', label: 'Community', Icon: MessagesSquare },
  ]

  return (
    <nav aria-label="Site" className="pb-2">
      <ul className="space-y-px">
        {MAIN.map(({ to, label, Icon, end }) => {
          const active = end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`)
          return (
            <li key={to}>
              <NavLink to={to} end={end} className={rowState}>
                <Icon className={twMerge(icon, active ? 'text-signal' : 'text-muted group-hover:text-ink')} strokeWidth={active ? 2.3 : 1.9} aria-hidden="true" />
                {label}
                {label === 'Live' && playing > 0 && (
                  <span className="ml-auto flex items-center gap-1.5 text-[11.5px] font-bold tabular-nums text-signal-deep" title={`${playing} ${playing === 1 ? 'match' : 'matches'} in play`}>
                    <span aria-hidden="true" className="relative inline-flex size-1.5">
                      <span className="absolute inset-0 rounded-full bg-signal opacity-60 motion-safe:animate-ping" />
                      <span className="relative size-1.5 rounded-full bg-signal" />
                    </span>
                    <span className={active ? 'text-white' : ''}>{playing}</span>
                    <span className="sr-only">{` ${playing === 1 ? 'match' : 'matches'} in play`}</span>
                  </span>
                )}
                {label === 'For you' && streak.days > 1 && (
                  <span className={twMerge('ml-auto flex items-center gap-0.5 text-[11.5px] font-bold tabular-nums', active ? 'text-white' : 'text-signal-deep')} title={`${streak.days} days in a row`}>
                    <Flame className="size-3.5" aria-hidden="true" />
                    {streak.days}
                    <span className="sr-only">{` days in a row`}</span>
                  </span>
                )}
                {label === 'Saved' && saved.length > 0 && <Badge on={active}>{saved.length}</Badge>}
              </NavLink>
            </li>
          )
        })}
      </ul>

      <h2 className="mb-1 mt-3 border-t border-rule pl-2.5 pt-3 text-[12.5px] font-semibold text-faint [@media(max-height:760px)]:mt-2 [@media(max-height:760px)]:pt-2">Desks</h2>
      <ul className="space-y-px">
        {CATEGORIES.map((c) => {
          const followed = follows.includes(c.id)
          const fresh = freshIn(c.id)
          return (
            <li key={c.id}>
              <NavLink to={sectionPath(c.id)} className={rowState}>
                {({ isActive }) => (
                  <>
                    <span className={twMerge(followed && !isActive && 'text-ink')}>{c.name}</span>
                    {followed && <span className="sr-only">{` (following)`}</span>}
                    {fresh > 0 && (
                      <span className={twMerge('ml-auto flex items-center gap-1.5 text-[11.5px] font-semibold tabular-nums', isActive ? 'text-mirror-light' : 'text-muted')} title={`${fresh} new in the last hour`}>
                        {/* A signal dot while the desk has headlines from the last hour. */}
                        <span aria-hidden="true" className="size-1.5 rounded-full bg-signal" />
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

      <div className="mt-3 border-t border-rule pt-3 [@media(max-height:760px)]:mt-2 [@media(max-height:760px)]:pt-2">
        <NavLink to="/account" className={rowState}>
          {({ isActive }) => (
            <>
              <UserRound className={twMerge(icon, isActive ? 'text-signal' : 'text-muted')} strokeWidth={1.9} aria-hidden="true" />
              <span className="truncate">{reader ? (reader.displayName ?? 'Your account') : 'Sign in'}</span>
            </>
          )}
        </NavLink>
      </div>
    </nav>
  )
}
