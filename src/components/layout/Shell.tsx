import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'
import { Bookmark, CalendarDays, ChevronRight, Flame, Home, MapPin, MessagesSquare, Newspaper, Radio, Rows3, TrendingUp, UserRound } from 'lucide-react'

import { Container } from '@/components/ui'
import { RailDefaults } from '@/components/layout/RailDefaults'
import { CATEGORIES, sectionPath } from '@/data'
import { useStreak } from '@/lib/affinity'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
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
        <div className="rail-scroll sticky top-[calc(var(--safe-top)+var(--head-h,58px)+20px)] max-h-[calc(100dvh-var(--safe-top)-var(--head-h,58px)-32px)] overflow-y-auto overscroll-contain">
          <SiteNav />
        </div>
        <div className="shell-main min-w-0">{children}</div>
        <aside aria-label="Alongside this page" className="rail-scroll sticky top-[calc(var(--safe-top)+var(--head-h,58px)+20px)] max-h-[calc(100dvh-var(--safe-top)-var(--head-h,58px)-32px)] overflow-y-auto">
          <div ref={setSlot} className="shell-right flex flex-col gap-3" />
          {!loading && claims === 0 && slot && createPortal(<RailDefaults />, slot)}
        </aside>
      </Container>
    </ShellContext.Provider>
  )
}

/* ---------- The left rail ---------- */

/*
 * Three panels in the right rail's own panel system (white, 12px corners, hairline edge), so the
 * two rails read as a pair and their tops and outer edges line up with the masthead:
 *   1. Where to go: one row each, the current page marked by a signal bar and a paper fill.
 *   2. The desks, as a two-column grid: half the height of a list, every desk in view.
 *   3. The reader's corner: their edition and their account.
 * Everything inside a panel sits on one 12px inset: icons, the Desks label, the desk names.
 */
const panel = 'rounded-[12px] border border-rule bg-white'
const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-signal'

function SiteNav() {
  const [saved] = useSavedStories()
  const [follows] = useFollowedSections()
  const [streak] = useStreak()
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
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
  const short = '[@media(max-height:780px)]:h-[30px]'

  return (
    <nav aria-label="Site" className="space-y-3">
      <ul className={twMerge(panel, 'overflow-hidden py-1.5')}>
        {MAIN.map(({ to, label, Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                twMerge(
                  'group relative flex h-[34px] items-center gap-3 px-3 text-[14px] font-semibold transition-colors duration-150',
                  short,
                  focus,
                  'focus-visible:ring-inset',
                  isActive ? 'bg-paper text-ink' : 'text-ink-3 hover:bg-paper/60 hover:text-ink'
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-signal" />}
                  <Icon className={twMerge('size-[17px] flex-none', isActive ? 'text-signal-deep' : 'text-muted group-hover:text-ink')} strokeWidth={isActive ? 2.3 : 1.9} aria-hidden="true" />
                  {label}
                  {label === 'Live' && playing > 0 && (
                    <span className="ml-auto flex items-center gap-1.5 text-[11.5px] font-bold tabular-nums text-signal-deep" title={`${playing} ${playing === 1 ? 'match' : 'matches'} in play`}>
                      <span aria-hidden="true" className="relative inline-flex size-1.5">
                        <span className="absolute inset-0 rounded-full bg-signal opacity-60 motion-safe:animate-ping" />
                        <span className="relative size-1.5 rounded-full bg-signal" />
                      </span>
                      {playing}
                      <span className="sr-only">{` ${playing === 1 ? 'match' : 'matches'} in play`}</span>
                    </span>
                  )}
                  {label === 'For you' && streak.days > 1 && (
                    <span className="ml-auto flex items-center gap-0.5 text-[11.5px] font-bold tabular-nums text-signal-deep" title={`${streak.days} days in a row`}>
                      <Flame className="size-3.5" aria-hidden="true" />
                      {streak.days}
                      <span className="sr-only">{` days in a row`}</span>
                    </span>
                  )}
                  {label === 'Saved' && saved.length > 0 && <span className="ml-auto min-w-5 rounded-full bg-paper-2 px-1.5 text-center text-[11.5px] font-bold leading-[18px] tabular-nums text-ink">{saved.length}</span>}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>

      <section aria-labelledby="rail-desks" className={twMerge(panel, 'p-3')}>
        <h2 id="rail-desks" className="text-[12.5px] font-semibold text-muted">Desks</h2>
        <ul className="mt-2 grid grid-cols-2 gap-1.5">
          {CATEGORIES.map((c) => {
            const followed = follows.includes(c.id)
            const fresh = freshIn(c.id)
            return (
              <li key={c.id} className="min-w-0">
                <NavLink
                  to={sectionPath(c.id)}
                  title={fresh > 0 ? `${fresh} new in the last hour` : undefined}
                  className={({ isActive }) =>
                    twMerge(
                      'flex h-8 items-center justify-between gap-1 rounded-[8px] px-2.5 text-[13.5px] font-semibold transition-colors duration-150',
                      '[@media(max-height:780px)]:h-7',
                      focus,
                      isActive ? 'bg-ink text-white' : 'bg-paper text-ink-3 hover:bg-paper-2 hover:text-ink'
                    )
                  }
                >
                  <span className="truncate">{c.name}</span>
                  {followed && <span className="sr-only">{` (following)`}</span>}
                  {/* A signal dot while the desk has headlines from the last hour. */}
                  {fresh > 0 && <span aria-hidden="true" className="size-1.5 flex-none rounded-full bg-signal" />}
                  {fresh > 0 && <span className="sr-only">{` ${fresh} new in the last hour`}</span>}
                </NavLink>
              </li>
            )
          })}
        </ul>
      </section>

      <div className={twMerge(panel, 'overflow-hidden py-1.5')}>
        <button type="button" onClick={openEdition} className={twMerge('group flex h-[34px] w-full items-center gap-3 px-3 text-left text-[14px] font-semibold text-ink-3 transition-colors duration-150 hover:bg-paper/60 hover:text-ink focus-visible:ring-inset', short, focus)}>
          <MapPin className="size-[17px] flex-none text-muted group-hover:text-ink" strokeWidth={1.9} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{country.name}</span>
          <span className="flex flex-none items-center text-[12px] font-semibold text-muted group-hover:text-ink">Change<ChevronRight className="size-3.5" aria-hidden="true" /></span>
        </button>
        <NavLink
          to="/account"
          className={({ isActive }) => twMerge('group relative flex h-[34px] items-center gap-3 px-3 text-[14px] font-semibold transition-colors duration-150 focus-visible:ring-inset', short, focus, isActive ? 'bg-paper text-ink' : 'text-ink-3 hover:bg-paper/60 hover:text-ink')}
        >
          {({ isActive }) => (
            <>
              {isActive && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-signal" />}
              <UserRound className={twMerge('size-[17px] flex-none', isActive ? 'text-signal-deep' : 'text-muted group-hover:text-ink')} strokeWidth={1.9} aria-hidden="true" />
              <span className="truncate">{reader ? (reader.displayName ?? 'Your account') : 'Sign in'}</span>
            </>
          )}
        </NavLink>
      </div>
    </nav>
  )
}
