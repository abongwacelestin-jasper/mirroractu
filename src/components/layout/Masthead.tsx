import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, m as motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Pin } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { CATEGORIES, CategoryId, EDITION_DATE, isFresh, resolveStory, sectionPath, storiesIn, storyDate, storyPath } from '@/data'
import { DeskTops, Headline, newsPath, useHeadlines } from '@/live/headlines'
import { Match, hasScore, inPlay, useSport } from '@/live/sport'
import { MatchState } from '@/components/sport/live'
import { apiOnline } from '@/lib/api'
import { ago } from '@/live/webTrends'
import { useVideoReady } from '@/live/video'
import { OtherMark } from '@/components/feed/Headlines'
import { OursMark } from '@/components/story/StoryParts'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
import { COUNT_MAX, countText, countWords } from '@/lib/deskNav'
import { DeskCount, DeskNav, useDeskNav } from '@/lib/useDeskNav'
import { useSavedStories } from '@/lib/store'
import { useReader } from '@/lib/reader'
import { OFFERS } from '@/lib/features'
import { Logo } from '@/components/brand/Logo'
import { LanguageMenu } from '@/components/layout/LanguageMenu'
import { TownButton } from '@/components/layout/TownPicker'
import { WeatherChip } from '@/components/layout/WeatherChip'
import { Container, Hl, LiveDot, MonoDate, TextLink, buttonClass } from '@/components/ui'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'

export function Masthead({ onSearch, onSubscribe }: { onSearch: () => void; onSubscribe: () => void }) {
  const [saved] = useSavedStories()
  const { reader } = useReader()
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
  const [menu, setMenu] = useState<CategoryId | null>(null)
  const timer = useRef<number>()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  // A story page lights up the nav item of its section.
  const storyMatch = pathname.match(/^\/story\/(.+)$/)
  const activeSection = storyMatch ? resolveStory(storyMatch[1]).story?.cats[0] : pathname.slice(1)

  const onDesk = CATEGORIES.some((c) => c.id === activeSection)
  // The Video desk is listed only while the API has videos for this edition (src/live/video.ts).
  const hasVideo = useVideoReady()
  const onVideo = hasVideo && pathname === '/video'

  // The desks in this reader's order, with how many headlines are new on each (src/lib/useDeskNav.ts).
  // Only a desk's own page counts as opening it: a story that belongs to the desk does not.
  const nav = useDeskNav(storyMatch ? undefined : activeSection)
  const desks = nav.order.map((id) => CATEGORIES.find((c) => c.id === id)).filter((c): c is (typeof CATEGORIES)[number] => !!c)
  const orderKey = desks.map((c) => c.id).join(',')
  const orderRef = useRef(desks)
  orderRef.current = desks

  useEffect(() => setMenu(null), [pathname])

  // Once the page has scrolled, the header tightens and casts a shadow over what passes under it.
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 48)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  // How many desks fit in the row (wide screens). Widths are remembered from when each was shown.
  const wrapRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLUListElement>(null)
  const widths = useRef<Record<string, number>>({})
  const [shown, setShown] = useState(CATEGORIES.length)
  const remeasure = useRef(() => {})
  useLayoutEffect(() => {
    const wrap = wrapRef.current
    const ul = navRef.current
    if (!wrap || !ul) return
    // Whether the desk names sit in a row (wide screens). Followed through the media query's change
    // event rather than read from window.innerWidth on every measure, which makes the browser lay
    // the whole page out first, and the live counts in the menu change many times a minute.
    const query = window.matchMedia('(min-width: 1024px)')
    let wide = query.matches
    const measure = () => {
      const all = orderRef.current
      if (!wide) return setShown(all.length)
      for (const li of ul.querySelectorAll<HTMLElement>('[data-nav]')) if (li.offsetWidth) widths.current[li.dataset.nav!] = li.offsetWidth
      const w = all.map((c) => widths.current[c.id] ?? 80)
      const room = wrap.clientWidth
      // With a Video desk to list, "More" is always there to hold it, so its room is always kept.
      if (!hasVideo && w.reduce((a, b) => a + b, 0) <= room) return setShown(all.length)
      let used = MORE_W
      let n = 0
      while (n < w.length && used + w[n] <= room) used += w[n++]
      setShown(Math.max(1, n))
      // (When every desk fits beside it, "More" holds the Video desk alone.)
    }
    measure()
    remeasure.current = measure
    const ro = new ResizeObserver(measure)
    ro.observe(wrap)
    // The names can change width after load: web fonts arriving, or a page translator rewriting them.
    const mo = new MutationObserver(() => window.requestAnimationFrame(measure))
    mo.observe(ul, { subtree: true, characterData: true, childList: true })
    document.fonts?.ready.then(measure).catch(() => {})
    const onQuery = (e: MediaQueryListEvent) => {
      wide = e.matches
      measure()
    }
    query.addEventListener('change', onQuery)
    return () => {
      ro.disconnect()
      mo.disconnect()
      query.removeEventListener('change', onQuery)
    }
  }, [hasVideo])

  // The reader pinned a desk or reset the order: the desks glide to their new places, once. Where
  // each one was is noted just before the change (never on an ordinary render), and nothing moves
  // for a reader who asked for reduced motion. The order changes at no other time while they look.
  const from = useRef<Record<string, number> | null>(null)
  const noteWhere = () => {
    const at: Record<string, number> = {}
    for (const li of navRef.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []) if (li.offsetWidth) at[li.dataset.nav!] = li.getBoundingClientRect().left
    from.current = at
  }
  useLayoutEffect(() => {
    remeasure.current()
    const was = from.current
    from.current = null
    if (!was || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return
    for (const li of navRef.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []) {
      if (!li.offsetWidth || typeof li.animate !== 'function') continue
      const old = was[li.dataset.nav!]
      const dx = old === undefined ? 0 : old - li.getBoundingClientRect().left
      // A desk that came out of "More" fades in where it lands; the others slide from where they were.
      if (old === undefined) li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: GLIDE })
      else if (Math.abs(dx) > 1) li.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 380, easing: GLIDE })
    }
  }, [orderKey])
  const pin = (id: string) => {
    noteWhere()
    nav.pin(id)
  }
  const reset = () => {
    noteWhere()
    nav.reset()
  }
  const hiddenDesks = desks.slice(shown)
  const newInAll = desks.reduce((n, c) => n + nav.count(c.id).n, 0)

  // Hover intent. Opening waits a moment so a pointer passing over the row does not flash panels;
  // once a panel is open, moving along the row switches desks quickly. Leaving closes after a
  // grace period, and entering the panel cancels whatever was pending (a diagonal move from a desk
  // down into its panel crosses its neighbours without switching to them).
  const open = useRef(menu)
  open.current = menu
  const hover = (id: CategoryId | null) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMenu(id), id ? (open.current ? 70 : 130) : 160)
  }
  const keep = () => window.clearTimeout(timer.current)
  const headerRef = useRef<HTMLElement>(null)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  // Escape closes the panel, keyboard focus leaving the header too.
  useEffect(() => {
    if (!menu) return
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      window.clearTimeout(timer.current)
      setMenu(null)
    }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [menu])

  return (
    <>
      <div className="hidden border-b border-rule-dark bg-ink text-[13px] text-mirror lg:block">
        <Container className="flex justify-between gap-6 whitespace-nowrap py-[9px]">
          <span className="hidden min-w-0 items-center sm:flex">
            {/* Below 1440px the reader's links, the town and the weather share this bar, so the date gives way. */}
            <span className="hidden min-[1440px]:inline">{EDITION_DATE}</span>
            <button type="button" onClick={openEdition} className="font-semibold text-mirror-light hover:text-white min-[1440px]:ml-4">
              {country.name} edition ▾
            </button>
            <TownButton />
            <WeatherChip country={country.code} />
          </span>
          <nav aria-label="Reader tools" className="flex flex-none gap-5 xl:gap-6">
            <NavLink to="/saved" className={({ isActive }) => `hover:text-white ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Saved stories{saved.length ? ` (${saved.length})` : ''}</NavLink>
            {hasVideo && <NavLink to="/watch" className="hidden items-center gap-1.5 font-semibold text-white hover:text-signal md:inline-flex"><span aria-hidden="true" className="size-1.5 rounded-full bg-signal" />Watch</NavLink>}
            <NavLink to="/for-you" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>For you</NavLink>
            <NavLink to="/trends" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Trends</NavLink>
            <NavLink to="/brief" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>The Brief</NavLink>
            <NavLink to="/coming-up" className={({ isActive }) => `hidden hover:text-white xl:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Coming up</NavLink>
            <NavLink to="/live" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Live data</NavLink>
            <NavLink to="/reviews" className={({ isActive }) => `hover:text-white ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Rate us</NavLink>
            <NavLink to="/how-we-work" className={({ isActive }) => `hidden hover:text-white xl:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>How we work</NavLink>
            {OFFERS && <NavLink to="/offers" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Offers <span className="ml-1 rounded-[3px] bg-mirror/20 px-1 py-px text-[10.5px] font-semibold">Ad</span></NavLink>}
            <NavLink to="/account" className={({ isActive }) => `hover:text-white ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>{reader ? (reader.displayName ?? 'Your account') : 'Sign in'}</NavLink>
          </nav>
        </Container>
      </div>

      <header
        className={twMerge('sticky top-[var(--safe-top)] z-30 bg-ink text-white transition-shadow duration-200', scrolled && 'shadow-[0_10px_30px_-12px_rgba(14,20,36,.55)]')}
        ref={headerRef}
        onMouseLeave={() => hover(null)}
        onBlur={(e) => {
          if (!headerRef.current?.contains(e.relatedTarget as Node | null)) {
            window.clearTimeout(timer.current)
            setMenu(null)
          }
        }}
      >
        <Container className={twMerge('flex flex-wrap items-center gap-x-4 pt-1.5 transition-[height] duration-200 ease-out lg:flex-nowrap lg:gap-[22px] lg:pt-0 xl:gap-9', scrolled ? 'lg:h-[58px]' : 'lg:h-[68px]', 'xl:h-[68px]')}>
          <Link to="/" aria-label="MirrorActu, home" onMouseEnter={() => hover(null)} className="mr-auto flex items-center gap-2 sm:gap-2.5 lg:mr-0">
            <Logo className="size-7 sm:size-8" />
            <span aria-hidden="true" className="whitespace-nowrap text-[21px] font-extrabold leading-[0.9] tracking-[-0.035em] sm:text-[26px]">
              <span translate="no">Mirror<b className="font-extrabold text-signal">Actu</b></span>
            </span>
          </Link>

          {/* The desks. On wide screens every desk that fits is shown and the rest go under "More", so
              the row never runs into the tools beside it, whatever the width, font or language. */}
          <div ref={wrapRef} className="order-last mt-1 flex h-10 min-w-0 basis-full md:-mx-6 lg:order-none lg:mx-0 lg:mt-0 lg:h-full lg:flex-1 lg:basis-auto">
            {/* Phones and small tablets: the desks are one menu the width of the bar, so nothing runs off the side. */}
            <ChoiceMenu
              tone="dark"
              label="Desks"
              value={onVideo ? VIDEO : onDesk ? (activeSection as string) : ''}
              options={[
                ...(onDesk || onVideo ? [] : [{ value: '', label: 'Choose a desk' }]),
                ...desks.map((c) => ({ value: c.id as string, label: c.name, note: countText(nav.count(c.id)) ? `${countText(nav.count(c.id))} new` : undefined })),
                ...(hasVideo ? [{ value: VIDEO, label: 'Video' }] : []),
                ...(nav.personal ? [{ value: RESET, label: 'Reset the order of the desks' }] : []),
              ]}
              onChange={(id) => (id === RESET ? reset() : id && navigate(id === VIDEO ? '/video' : sectionPath(id as CategoryId)))}
              mark={newInAll > 0 ? <NewDot cue={desks.reduce((n, c) => n + nav.cue(c.id), 0)} words=", new headlines on some desks" className="-ml-0.5 self-center" /> : undefined}
              className="h-10 rounded-none border-x-0 border-b-0 border-white/10 bg-transparent px-0 text-[14.5px] focus-within:ring-inset md:hidden"
            />
            <ul ref={navRef} className="no-scrollbar hidden min-w-0 overflow-x-auto px-[15px] md:flex lg:h-full lg:flex-none lg:overflow-visible lg:px-0">
              {desks.map((c, i) => (
                <li key={c.id} data-nav={c.id} className={twMerge('flex', i >= shown && 'lg:hidden')} onMouseEnter={() => hover(c.id)} onFocus={() => (keep(), setMenu(c.id))}>
                  <NavLink
                    to={sectionPath(c.id)}
                    aria-current={activeSection === c.id ? 'page' : undefined}
                    className={({ isActive }) =>
                      twMerge(
                        'relative flex items-center whitespace-nowrap px-[9px] text-[14.5px] font-medium text-mirror-light transition-colors duration-150 hover:text-white xl:px-[13px] xl:text-[15px]',
                        'after:absolute after:inset-x-[9px] after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:bg-signal after:transition-transform after:duration-200 after:ease-out hover:after:scale-x-100 xl:after:inset-x-[13px]',
                        (isActive || activeSection === c.id || menu === c.id) && 'text-white after:scale-x-100'
                      )
                    }
                  >
                    {/* The name and the count are separate elements, so a page translator rewriting one leaves the other alone. */}
                    <span className="relative flex items-center">
                      <span>{c.name}</span>
                      <NewCount count={nav.count(c.id)} cue={nav.cue(c.id)} className="absolute left-full top-1/2 ml-px -translate-y-[1.35em]" />
                      {nav.cue(c.id) > 0 && nav.count(c.id).n > 0 && <span key={nav.cue(c.id)} aria-hidden="true" className="desk-sweep pointer-events-none absolute inset-x-0 -bottom-1 h-px bg-signal" />}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
            {(shown < desks.length || hasVideo) && <MoreDesks ids={hiddenDesks.map((c) => c.id)} active={activeSection} video={hasVideo} onOpen={() => hover(null)} nav={nav} onPin={pin} onReset={reset} />}
          </div>

          {/* Keyboard focus moving on to the tools closes the desk panel too, so it is not left open
              under them with its links waiting as extra stops after Subscribe. */}
          <div className="flex items-center gap-1.5 sm:gap-3" onMouseEnter={() => hover(null)} onFocus={() => (keep(), setMenu(null))}>
            <NavLink
              to="/live"
              className={({ isActive }) => twMerge('hidden items-center gap-2 rounded-full px-3 py-2 text-[14px] font-semibold text-mirror-light transition-colors duration-150 hover:bg-white/[0.06] hover:text-white lg:flex', isActive && 'text-white')}
            >
              <LiveDot /> Live
            </NavLink>
            <button
              type="button"
              onClick={onSearch}
              aria-label="Search stories"
              className="flex items-center gap-2.5 rounded-full border border-transparent bg-mirror/12 px-2.5 py-2 text-sm max-lg:size-10 max-lg:justify-center max-lg:p-0 sm:px-3 text-mirror-light transition-colors duration-150 hover:border-mirror hover:text-white xl:min-w-[190px] xl:pl-3.5"
            >
              <SearchIcon className="size-[15px] flex-none" />
              <span className="hidden xl:inline">Search stories</span>
              <kbd className="ml-auto hidden rounded border border-rule-dark px-1.5 font-mono text-[11px] xl:inline">/</kbd>
            </button>
            <LanguageMenu />
            <button type="button" data-track="subscribe:masthead" onClick={onSubscribe} className={buttonClass({ size: 'sm', className: 'px-3 text-[13px] max-[389px]:hidden sm:px-[15px] sm:text-sm' })}>
              Subscribe
            </button>
          </div>
        </Container>

        <AnimatePresence>{menu && <MegaMenu key="mega" id={menu} onEnter={keep} pinned={nav.pins.includes(menu)} onPin={() => pin(menu)} />}</AnimatePresence>
        {menu && <WarmDesks ids={desks.slice(0, shown).map((c) => c.id)} />}
      </header>
    </>
  )
}

/** The Video desk's value in the phone menu of desks (it is not one of CATEGORIES). */
const VIDEO = 'video'

/** Room kept for the "More" button when some desks do not fit. */
const MORE_W = 84
/** The phone menu's last choice: back to the edition's order. */
const RESET = '~reset'
/** The site's strong ease-out (--ease-out-strong), for the desks changing places. */
const GLIDE = 'cubic-bezier(0.23, 1, 0.32, 1)'

/**
 * How many headlines are new on a desk since the reader last opened it: a small raised figure in
 * the signal colour beside the name, like a note mark, so the row keeps its width and nothing
 * moves when the counts arrive. Read out after the name ("Travel, 3 new headlines"); never
 * announced on its own. `cue` above zero: it has just gone up, and rises into place once.
 */
function NewCount({ count, cue, className }: { count: DeskCount; cue: number; className?: string }) {
  const text = countText(count)
  if (!text) return null
  return (
    <>
      <span key={`${cue}:${Math.min(count.n, COUNT_MAX + 1)}`} aria-hidden="true" translate="no" className={twMerge('pointer-events-none whitespace-nowrap text-[10.5px] font-bold leading-none tabular-nums text-signal', cue > 0 ? 'desk-count-new' : 'desk-count', className)}>{text}</span>
      <span className="sr-only">{`, ${countWords(count)}`}</span>
    </>
  )
}

/** A dot: something is new inside (the "More" menu, the phone's desk menu). It rises into place once when that happens while the reader is here. */
function NewDot({ cue, words, className }: { cue: number; words: string; className?: string }) {
  return (
    <>
      <span key={cue} aria-hidden="true" className={twMerge('pointer-events-none size-[5px] flex-none rounded-full bg-signal', cue > 0 ? 'desk-count-new' : 'desk-count', className)} />
      <span className="sr-only">{words}</span>
    </>
  )
}

/** "4 min ago", "2 h ago", "3 d ago": compact, for the More list. */
const agoShort = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (m < 2) return 'now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}

/** The desks that did not fit in the row, in a small menu. Lit when the page is one of them. */
function MoreDesks({ ids, active, video = false, onOpen, nav, onPin, onReset }: { ids: CategoryId[]; active?: string; /** The Video desk has videos to show: listed last. */ video?: boolean; onOpen: () => void; nav: DeskNav; onPin: (id: string) => void; onReset: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  // A pinned desk leaves this list for the row: the keyboard's place goes to "More", not nowhere.
  const keepFocus = () => window.requestAnimationFrame(() => !ref.current?.contains(document.activeElement) && button.current?.focus())
  const fresh = ids.reduce((n, id) => n + nav.count(id).n, 0)
  const freshCue = ids.reduce((n, id) => n + nav.cue(id), 0)
  const { pathname } = useLocation()
  useEffect(() => setOpen(false), [pathname])
  // Opens on hover, as the desks beside it do: after a moment's intent, and it closes a moment after
  // the pointer leaves (moving down into the list keeps it open). A mouse only: on a touch screen
  // there is no hover, and the button opens it by a press as before.
  const intent = useRef(0)
  const hoveredAt = useRef(0)
  useEffect(() => () => window.clearTimeout(intent.current), [])
  const over = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    window.clearTimeout(intent.current)
    intent.current = window.setTimeout(() => {
      hoveredAt.current = Date.now()
      setOpen(true)
    }, 130)
  }
  const out = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    window.clearTimeout(intent.current)
    intent.current = window.setTimeout(() => setOpen(false), 180)
  }
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  const onVideo = video && pathname === '/video'
  const lit = onVideo || (!!active && ids.includes(active as CategoryId))
  const still = useReducedMotion()
  // How recent each hidden desk's newest headline is, so the list reads as live rather than a bare index.
  const tops: DeskTops | null = nav.tops
  return (
    <div ref={ref} className="hidden h-full flex-none lg:flex" onMouseEnter={onOpen} onPointerEnter={over} onPointerLeave={out}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        // A press toggles it; a press just after hover has opened it leaves it open, so it does not blink shut.
        onClick={() => {
          window.clearTimeout(intent.current)
          setOpen(Date.now() - hoveredAt.current < 400 ? true : !open)
        }}
        className={twMerge(
          'relative flex items-center gap-1 whitespace-nowrap px-[9px] text-[14.5px] font-medium text-mirror-light transition-colors duration-150 hover:text-white xl:px-[13px] xl:text-[15px]',
          'after:absolute after:inset-x-[9px] after:bottom-0 after:h-0.5 after:bg-signal after:transition-transform after:duration-200 xl:after:inset-x-[13px]',
          lit || open ? 'text-white after:scale-x-100' : 'after:scale-x-0'
        )}
      >
        <span>{onVideo ? 'Video' : lit ? CATEGORIES.find((c) => c.id === active)!.name : 'More'}</span>
        {fresh > 0 && <NewDot cue={freshCue} words=", new headlines on these desks" className="absolute right-[5px] top-1/2 -translate-y-[11px] xl:right-[9px]" />}
        <svg viewBox="0 0 12 12" className={twMerge('size-3 transition-transform duration-150', open && 'rotate-180')} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
      <AnimatePresence>
        {open && (
          // The same sheet as a desk's own panel: the width of the header, on white, the desks side by side.
          <motion.div
            data-mega=""
            initial={{ opacity: 0, y: still ? 0 : -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: still ? 0 : -6, transition: { duration: 0.14, ease: EASE } }}
            transition={{ duration: 0.22, ease: EASE }}
            className="absolute inset-x-0 top-full z-10 border-b border-rule bg-white text-ink shadow-[0_28px_48px_-28px_rgba(14,20,36,.45)]"
          >
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-ink/10" />
            <Container className="py-5">
              <ul className="grid grid-cols-3 gap-x-7 gap-y-5 xl:grid-cols-4 min-[90rem]:grid-cols-6">
                {ids.map((id) => {
                  const c = CATEGORIES.find((x) => x.id === id)!
                  const top = tops?.desks[id]?.items[0]
                  const at = top?.publishedAt ?? null
                  const count = nav.count(id)
                  const pinned = nav.pins.includes(id)
                  return (
                    <li key={id} className="group relative min-w-0 border-t-2 border-ink pt-2.5">
                      <NavLink to={sectionPath(id)} aria-current={active === id ? 'page' : undefined} className="block min-w-0 pr-8">
                        <span className="flex items-baseline gap-2">
                          <span className="text-[17px] font-bold tracking-[-0.015em] text-ink decoration-signal decoration-2 underline-offset-4 group-hover:underline">{c.name}</span>
                          {active === id && <span aria-hidden="true" className="size-1.5 flex-none -translate-y-[2px] rounded-full bg-signal" />}
                          {count.n > 0 && (
                            <>
                              <span key={nav.cue(id)} aria-hidden="true" className={twMerge('whitespace-nowrap text-[11.5px] font-bold tabular-nums text-signal-deep', nav.cue(id) > 0 ? 'desk-count-new' : 'desk-count')}>{`${countText(count)} new`}</span>
                              <span className="sr-only">{`, ${countWords(count)}`}</span>
                            </>
                          )}
                        </span>
                        {top?.title && <span className="mt-1.5 line-clamp-3 text-[14px] leading-[1.32] text-muted transition-colors duration-150 group-hover:text-ink">{top.title}</span>}
                        {at && <span className="mt-1.5 block text-[12px] tabular-nums text-faint"><span className="sr-only">Newest headline </span>{agoShort(at)}</span>}
                      </NavLink>
                      <button
                        type="button"
                        aria-pressed={pinned}
                        aria-label={`Pin ${c.name} to the front of the desks`}
                        title="Pin to the front"
                        onClick={() => (onPin(id), keepFocus())}
                        className="absolute right-0 top-1.5 flex size-8 items-center justify-center rounded-full text-muted opacity-0 transition-[opacity,color,background-color] duration-150 hover:bg-paper hover:text-ink focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                      >
                        <Pin className="size-[15px]" strokeWidth={2} aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
                {/* Not a desk of ours: broadcasters' videos, played from YouTube. Only while there are some. */}
                {video && (
                  <li className="group min-w-0 border-t-2 border-ink pt-2.5">
                    <NavLink to="/video" aria-current={onVideo ? 'page' : undefined} className="block">
                      <span className="flex items-baseline gap-2">
                        <span className="text-[17px] font-bold tracking-[-0.015em] text-ink decoration-signal decoration-2 underline-offset-4 group-hover:underline">Video</span>
                        {onVideo && <span aria-hidden="true" className="size-1.5 flex-none -translate-y-[2px] rounded-full bg-signal" />}
                      </span>
                      <span className="mt-1.5 block text-[14px] leading-[1.32] text-muted transition-colors duration-150 group-hover:text-ink">The latest from news broadcasters, on YouTube</span>
                    </NavLink>
                  </li>
                )}
              </ul>
              {/* The order is the reader's own, kept in their browser: say so, and let them undo it. */}
              <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule pt-3 text-[12.5px] text-muted">
                <span>{nav.personal ? 'The desks you open, follow or pin come first.' : 'The desks you open most will move to the front.'}</span>
                {nav.personal && <button type="button" onClick={onReset} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] transition-colors duration-150 hover:decoration-current">Reset order</button>}
              </p>
            </Container>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Beside each desk's name in the panel, where to go next on the site for that desk. */
const DESK_LINKS: Partial<Record<CategoryId, { to: string; label: string }>> = {
  world: { to: '/coming-up', label: 'Coming up' },
  business: { to: '/live', label: 'Rates and markets' },
  climate: { to: '/live', label: 'Weather now' },
  sport: { to: '/live', label: 'Scores and tables' },
}

const EASE = [0.23, 1, 0.32, 1] as const

/** While a panel is open, the other desks in the row load their headlines too, so moving along it shows them at once. */
function WarmDesks({ ids }: { ids: CategoryId[] }) {
  return ids.map((id) => <WarmDesk key={id} id={id} />)
}
function WarmDesk({ id }: { id: CategoryId }) {
  useHeadlines(id, 8)
  return null
}

/**
 * The panel under the desks: one shell that slides in once, and inside it each desk's content
 * cross-fading into the last (both sit in the same grid cell while they swap, so there is no flash).
 */
function MegaMenu({ id, onEnter, pinned, onPin }: { id: CategoryId; onEnter: () => void; pinned: boolean; onPin: () => void }) {
  const still = useReducedMotion()
  return (
    <motion.div
      data-mega=""
      initial={{ opacity: 0, y: still ? 0 : -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: still ? 0 : -6, transition: { duration: 0.14, ease: EASE } }}
      transition={{ duration: 0.22, ease: EASE }}
      onMouseEnter={onEnter}
      className="absolute inset-x-0 top-full hidden border-b border-rule bg-white text-ink shadow-[0_28px_48px_-28px_rgba(14,20,36,.45)] lg:block"
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-ink/10" />
      <Container className="grid py-5">
        <AnimatePresence initial={false}>
          <DeskPanel key={id} id={id} pinned={pinned} onPin={onPin} />
        </AnimatePresence>
      </Container>
    </motion.div>
  )
}

function DeskPanel({ id, pinned, onPin }: { id: CategoryId; pinned: boolean; onPin: () => void }) {
  const cat = CATEGORIES.find((c) => c.id === id)!
  const still = useReducedMotion()
  // Our own stories only while they are current; the desk's newest headlines from other outlets fill the rest.
  const ours = storiesIn(id).filter((s) => isFresh(s)).slice(0, 2)
  const web = useHeadlines(id, 8)
  const [broken, setBroken] = useState<string[]>([])
  const items = web?.items ?? []
  const lead = items.find((h) => h.image && !broken.includes(h.id)) ?? items[0]
  const rest = items.filter((h) => h !== lead).slice(0, Math.max(0, 3 - ours.length))
  const also = items.filter((h) => h !== lead && !rest.includes(h)).slice(0, 2)
  // A short skeleton while the headlines load; if they never come, the panel says so instead of shimmering on.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setWaited(true), 6000)
    return () => window.clearTimeout(t)
  }, [])
  const loading = !web && apiOnline && !ours.length && !waited
  const present = useIsPresent()
  const extra = DESK_LINKS[id]

  const list = { show: { transition: { staggerChildren: still ? 0 : 0.045, delayChildren: still ? 0 : 0.04 } } }
  const row = { hidden: { opacity: 0, y: still ? 0 : 6 }, show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE } } }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.2, ease: EASE } }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      className={twMerge('grid min-h-[208px] grid-cols-[minmax(0,250px)_minmax(0,1fr)] gap-10 [grid-area:1/1] xl:grid-cols-[minmax(0,280px)_minmax(0,1fr)] xl:gap-12', !present && 'pointer-events-none')}
    >
      <div className="flex min-w-0 flex-col">
        <h3 className="text-[26px] font-extrabold leading-none tracking-[-0.035em]">{cat.name}</h3>
        {id === 'sport' ? <NextMatches /> : <p className="mt-2 max-w-[32ch] text-[13.5px] leading-[1.4] text-muted">{cat.blurb}</p>}
        {id !== 'sport' && also.length > 0 && (
          <motion.ul variants={list} initial="hidden" animate="show" className="mt-3 grid gap-1.5 border-t border-rule pt-2.5">
            <li className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Also now</li>
            {also.map((h) => (
              <motion.li key={h.id} variants={row}>
                <Link to={newsPath(h.id)} className="group block text-[13.5px] font-semibold leading-[1.3]">
                  <span className="line-clamp-1 transition-colors duration-150 group-hover:text-signal-deep">{h.title}</span>
                  <span className="block truncate text-[11.5px] font-normal text-muted">{h.source.name}{h.publishedAt ? ` · ${ago(h.publishedAt)}` : ''}</span>
                </Link>
              </motion.li>
            ))}
          </motion.ul>
        )}
        {web?.fetchedAt && (
          <p className="mt-auto flex items-center gap-2 pt-4 text-[12.5px] text-muted">
            <LiveDot /> Updated {ago(web.fetchedAt)}
          </p>
        )}
        <p className={twMerge('flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[14px]', web?.fetchedAt ? 'mt-2.5' : 'mt-auto pt-4')}>
          <TextLink to={sectionPath(id)}>All {cat.name} news</TextLink>
          {extra && <Link to={extra.to} className="font-medium text-muted transition-colors duration-150 hover:text-ink">{extra.label}</Link>}
          {/* Keep this desk at the front of the row, whatever else is read (kept in this browser). */}
          <button type="button" aria-pressed={pinned} onClick={onPin} className="inline-flex items-center gap-1.5 font-medium text-muted transition-colors duration-150 hover:text-ink">
            <Pin className={twMerge('size-[13px] self-center', pinned && 'fill-signal text-signal-deep')} strokeWidth={2} aria-hidden="true" />
            {pinned ? 'Pinned to the front' : 'Pin to the front'}
          </button>
        </p>
      </div>

      {loading ? (
        <PanelSkeleton />
      ) : !lead && !ours.length ? (
        <div className="flex flex-col justify-center border-t border-ink pt-3">
          {/* No answer (offline, or still none after the wait) is not the same as nothing new. */}
          <p className="max-w-[46ch] text-[15px] text-muted">{web ? 'Nothing new on this desk in the last few hours.' : 'These headlines did not load just now.'}</p>
          <TextLink to={sectionPath(id)} className="mt-2 self-start text-[14px]">Open the {cat.name} desk</TextLink>
        </div>
      ) : (
        <motion.div variants={list} initial="hidden" animate="show" className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-8 xl:gap-10">
          {lead ? (
            <motion.div variants={row} className="min-w-0 border-t border-ink pt-3">
              <Link to={newsPath(lead.id)} className="group grid h-full grid-cols-[auto_minmax(0,1fr)] gap-4">
                {lead.image && !broken.includes(lead.id) && (
                  <span className="relative block w-[200px] self-stretch overflow-hidden rounded-[var(--radius-media)] bg-paper xl:w-[232px]">
                    <img
                      src={lead.image}
                      alt=""
                      loading="eager"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => setBroken((b) => [...b, lead.id])}
                      onLoad={(e) => (e.currentTarget.dataset.loaded = '')}
                      className="absolute inset-0 size-full object-cover opacity-0 transition-[opacity,scale] duration-700 ease-[cubic-bezier(.23,1,.32,1)] group-hover:scale-[1.045] data-loaded:opacity-100 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                    />
                  </span>
                )}
                <span className="flex min-w-0 flex-col">
                  <Meta h={lead} strong />
                  <span className="mt-1.5 line-clamp-3 text-[18px] font-bold leading-[1.2] tracking-[-0.018em]"><Hl>{lead.title}</Hl></span>
                  {lead.description && !sameStart(lead.description, lead.title) && <span className="mt-2 line-clamp-2 text-[13.5px] leading-[1.45] text-muted">{lead.description}</span>}
                </span>
              </Link>
            </motion.div>
          ) : (
            <span />
          )}
          <ul className="min-w-0 border-t border-ink">
            {ours.map((s) => (
              <motion.li key={s.id} variants={row} className="border-b border-rule last:border-b-0">
                <Link to={storyPath(s.id)} className="group block py-2.5">
                  <span className="flex items-center gap-1.5 text-[12px] text-muted"><OursMark /> <span className="font-semibold text-ink">MirrorActu</span> <MonoDate className="text-[12px]">{storyDate(s)}</MonoDate></span>
                  <span className="mt-0.5 line-clamp-2 text-[14.5px] font-semibold leading-[1.28]"><Hl>{s.h}</Hl></span>
                </Link>
              </motion.li>
            ))}
            {rest.map((h) => (
              <motion.li key={h.id} variants={row} className="border-b border-rule last:border-b-0">
                <Link to={newsPath(h.id)} className="group block py-2.5">
                  <Meta h={h} />
                  <span className="mt-0.5 line-clamp-2 text-[14.5px] font-semibold leading-[1.28]"><Hl>{h.title}</Hl></span>
                </Link>
              </motion.li>
            ))}
          </ul>
        </motion.div>
      )}
    </motion.div>
  )
}

/** Whether an outlet's summary only repeats its headline (many do), so it is not shown twice. */
const sameStart = (a: string, b: string) => {
  const n = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 40)
  return n(a) === n(b)
}

/** Outlet and age, above a headline from another outlet. */
function Meta({ h, strong = false }: { h: Headline; strong?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
      <OtherMark />
      <span className={twMerge('truncate', strong && 'font-semibold text-ink')}>{h.source.name}</span>
      {h.publishedAt && <span className="flex-none whitespace-nowrap text-faint">{ago(h.publishedAt)}</span>}
    </span>
  )
}

/** While the desk's headlines load: the shape of what is coming, not a blank. */
function PanelSkeleton() {
  return (
    <div aria-hidden="true" className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-8 xl:gap-10">
      <div className="grid grid-cols-[200px_minmax(0,1fr)] gap-4 border-t border-ink pt-3 xl:grid-cols-[232px_minmax(0,1fr)]">
        <span className="shimmer h-full min-h-[150px] rounded-[var(--radius-media)] bg-paper" />
        <span className="flex flex-col gap-2.5">
          <span className="shimmer h-3 w-28 rounded bg-paper" />
          <span className="shimmer h-4 w-full rounded bg-paper" />
          <span className="shimmer h-4 w-11/12 rounded bg-paper" />
          <span className="shimmer h-4 w-2/3 rounded bg-paper" />
        </span>
      </div>
      <ul className="border-t border-ink">
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex flex-col gap-2 border-b border-rule py-3 last:border-b-0">
            <span className="shimmer h-2.5 w-24 rounded bg-paper" />
            <span className="shimmer h-3.5 w-full rounded bg-paper" />
            <span className="shimmer h-3.5 w-3/5 rounded bg-paper" />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Sport's panel: matches in play, else the next kick-off in each competition (three at most). */
function NextMatches() {
  const { board } = useSport()
  if (!board || board.sample) return <p className="mt-2.5 max-w-[30ch] text-[14px] leading-[1.45] text-muted">{CATEGORIES.find((c) => c.id === 'sport')!.blurb}</p>
  const now = Date.now()
  const picks: { comp: string; m: Match }[] = []
  for (const c of board.competitions) {
    const ms = c.matches.rows
    const live = ms.filter(inPlay)
    const next = ms.filter((m) => m.status === 'scheduled' && new Date(m.kickoff).getTime() > now - 300000 && new Date(m.kickoff).getTime() < now + 4 * 86400000).sort((a, b) => a.kickoff.localeCompare(b.kickoff))
    for (const m of live.length ? live : next.slice(0, 1)) picks.push({ comp: c.name, m })
  }
  picks.sort((a, b) => Number(inPlay(b.m)) - Number(inPlay(a.m)) || a.m.kickoff.localeCompare(b.m.kickoff))
  if (!picks.length) return <p className="mt-2.5 max-w-[30ch] text-[14px] leading-[1.45] text-muted">{CATEGORIES.find((c) => c.id === 'sport')!.blurb}</p>
  return (
    <ul className="mt-3 border-t border-rule">
      {picks.slice(0, 3).map(({ comp, m }) => (
        <li key={m.id} className="border-b border-rule py-1.5 last:border-b-0">
          <span className="flex items-center justify-between gap-3 text-[11.5px] text-muted">
            <span className="truncate">{comp}</span>
            <MatchState m={m} className="text-[11.5px]" />
          </span>
          <span className="flex items-baseline gap-1.5 text-[13.5px] font-semibold">
            <span className="truncate">{m.home}</span>
            <span className="flex-none tabular-nums font-medium text-muted">{hasScore(m) ? `${m.hs}–${m.as}` : 'v'}</span>
            <span className="truncate">{m.away}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function SearchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className={className} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </svg>
  )
}
