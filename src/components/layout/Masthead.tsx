import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { CATEGORIES, CategoryId, EDITION_DATE, resolveStory, sectionPath, storiesIn, storyDate, storyPath } from '@/data'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
import { useSavedStories } from '@/lib/store'
import { useReader } from '@/lib/reader'
import { OFFERS } from '@/lib/features'
import { Logo } from '@/components/brand/Logo'
import { LanguageMenu } from '@/components/layout/LanguageMenu'
import { WeatherChip } from '@/components/layout/WeatherChip'
import { Container, Hl, LiveDot, MonoDate, TextLink, buttonClass } from '@/components/ui'

export function Masthead({ onSearch, onSubscribe }: { onSearch: () => void; onSubscribe: () => void }) {
  const [saved] = useSavedStories()
  const { reader } = useReader()
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
  const [menu, setMenu] = useState<CategoryId | null>(null)
  const timer = useRef<number>()
  const { pathname } = useLocation()

  // A story page lights up the nav item of its section.
  const storyMatch = pathname.match(/^\/story\/(.+)$/)
  const activeSection = storyMatch ? resolveStory(storyMatch[1]).story?.cats[0] : pathname.slice(1)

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
  useLayoutEffect(() => {
    const wrap = wrapRef.current
    const ul = navRef.current
    if (!wrap || !ul) return
    const measure = () => {
      if (window.innerWidth < 1024) return setShown(CATEGORIES.length)
      for (const li of ul.querySelectorAll<HTMLElement>('[data-nav]')) if (li.offsetWidth) widths.current[li.dataset.nav!] = li.offsetWidth
      const w = CATEGORIES.map((c) => widths.current[c.id] ?? 80)
      const room = wrap.clientWidth
      if (w.reduce((a, b) => a + b, 0) <= room) return setShown(CATEGORIES.length)
      let used = MORE_W
      let n = 0
      while (n < w.length && used + w[n] <= room) used += w[n++]
      setShown(Math.max(1, n))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(wrap)
    // The names can change width after load: web fonts arriving, or a page translator rewriting them.
    const mo = new MutationObserver(() => window.requestAnimationFrame(measure))
    mo.observe(ul, { subtree: true, characterData: true, childList: true })
    document.fonts?.ready.then(measure).catch(() => {})
    return () => {
      ro.disconnect()
      mo.disconnect()
    }
  }, [])

  const hover = (id: CategoryId | null) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMenu(id), id ? 80 : 120)
  }

  return (
    <>
      <div className="hidden border-b border-rule-dark bg-ink text-[13px] text-mirror lg:block">
        <Container className="flex justify-between gap-6 whitespace-nowrap py-[9px]">
          <span className="hidden min-w-0 items-center sm:flex">
            {EDITION_DATE}
            <button type="button" onClick={openEdition} className="ml-4 font-semibold text-mirror-light hover:text-white">
              {country.name} edition ▾
            </button>
            <WeatherChip country={country.code} />
          </span>
          <nav aria-label="Reader tools" className="flex flex-none gap-5 xl:gap-6">
            <NavLink to="/saved" className={({ isActive }) => `hover:text-white ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Saved stories{saved.length ? ` (${saved.length})` : ''}</NavLink>
            <NavLink to="/trends" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Trends</NavLink>
            <NavLink to="/brief" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>The Brief</NavLink>
            <NavLink to="/coming-up" className={({ isActive }) => `hidden hover:text-white xl:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Coming up</NavLink>
            <NavLink to="/live" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Live data</NavLink>
            <NavLink to="/how-we-work" className={({ isActive }) => `hidden hover:text-white xl:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>How we work</NavLink>
            {OFFERS && <NavLink to="/offers" className={({ isActive }) => `hidden hover:text-white md:inline ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>Offers <span className="ml-1 rounded-[3px] bg-mirror/20 px-1 py-px text-[10.5px] font-semibold">Ad</span></NavLink>}
            <NavLink to="/account" className={({ isActive }) => `hover:text-white ${isActive ? 'font-semibold text-white underline decoration-signal decoration-2 underline-offset-[5px]' : ''}`}>{reader ? (reader.displayName ?? 'Your account') : 'Sign in'}</NavLink>
          </nav>
        </Container>
      </div>

      <header
        className={twMerge('sticky top-[var(--safe-top)] z-30 bg-ink text-white transition-shadow duration-200', scrolled && 'shadow-[0_10px_30px_-12px_rgba(14,20,36,.55)]')}
        onMouseLeave={() => hover(null)}
      >
        <Container className={twMerge('flex flex-wrap items-center gap-x-4 pt-2.5 transition-[height] duration-200 ease-out lg:flex-nowrap lg:gap-[22px] lg:pt-0 xl:gap-9', scrolled ? 'lg:h-[58px]' : 'lg:h-[68px]')}>
          <Link to="/" aria-label="MirrorActu, home" className="mr-auto flex items-center gap-2 sm:gap-2.5 lg:mr-0">
            <Logo className="size-7 sm:size-8" />
            <span aria-hidden="true" className="whitespace-nowrap text-[21px] font-extrabold leading-[0.9] tracking-[-0.035em] sm:text-[26px]">
              <span translate="no">Mirror<b className="font-extrabold text-signal">Actu</b></span>
            </span>
          </Link>

          {/* The desks. On wide screens every desk that fits is shown and the rest go under "More", so
              the row never runs into the tools beside it, whatever the width, font or language. */}
          <div ref={wrapRef} className="order-last -mx-[18px] mt-1 flex h-10 min-w-0 basis-full sm:-mx-6 lg:order-none lg:mx-0 lg:mt-0 lg:h-full lg:flex-1 lg:basis-auto">
            <ul ref={navRef} className="no-scrollbar flex min-w-0 overflow-x-auto px-[9px] sm:px-[15px] lg:h-full lg:flex-none lg:overflow-visible lg:px-0">
              {CATEGORIES.map((c, i) => (
                <li key={c.id} data-nav={c.id} className={twMerge('flex', i >= shown && 'lg:hidden')} onMouseEnter={() => hover(c.id)} onFocus={() => setMenu(c.id)}>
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
                    {c.name}
                  </NavLink>
                </li>
              ))}
            </ul>
            {shown < CATEGORIES.length && <MoreDesks ids={CATEGORIES.slice(shown).map((c) => c.id)} active={activeSection} onOpen={() => hover(null)} />}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3">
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
              className="flex items-center gap-2.5 rounded-full border border-transparent bg-mirror/12 px-2.5 py-2 text-sm sm:px-3 text-mirror-light transition-colors duration-150 hover:border-mirror hover:text-white xl:min-w-[190px] xl:pl-3.5"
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

        <AnimatePresence>
          {menu && <MegaMenu key={menu} id={menu} onEnter={() => hover(menu)} />}
        </AnimatePresence>
      </header>
    </>
  )
}

/** Room kept for the "More" button when some desks do not fit. */
const MORE_W = 84

/** The desks that did not fit in the row, in a small menu. Lit when the page is one of them. */
function MoreDesks({ ids, active, onOpen }: { ids: CategoryId[]; active?: string; onOpen: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  useEffect(() => setOpen(false), [pathname])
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
  const lit = !!active && ids.includes(active as CategoryId)
  return (
    <div ref={ref} className="relative hidden h-full flex-none lg:flex" onMouseEnter={onOpen}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        className={twMerge(
          'relative flex items-center gap-1 whitespace-nowrap px-[9px] text-[14.5px] font-medium text-mirror-light transition-colors duration-150 hover:text-white xl:px-[13px] xl:text-[15px]',
          'after:absolute after:inset-x-[9px] after:bottom-0 after:h-0.5 after:bg-signal after:transition-transform after:duration-200 xl:after:inset-x-[13px]',
          lit || open ? 'text-white after:scale-x-100' : 'after:scale-x-0'
        )}
      >
        {lit ? CATEGORIES.find((c) => c.id === active)!.name : 'More'}
        <svg viewBox="0 0 12 12" className={twMerge('size-3 transition-transform duration-150', open && 'rotate-180')} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
      {open && (
        <ul className="absolute left-0 top-full z-10 min-w-[180px] rounded-b-[var(--radius-media)] border border-t-0 border-rule-dark bg-ink py-1.5 shadow-[0_24px_48px_-24px_rgba(14,20,36,.6)]">
          {ids.map((id) => {
            const c = CATEGORIES.find((x) => x.id === id)!
            return (
              <li key={id}>
                <NavLink to={sectionPath(id)} aria-current={active === id ? 'page' : undefined} className={twMerge('flex items-center justify-between gap-4 px-4 py-2 text-[14.5px] font-medium text-mirror-light hover:bg-white/[0.06] hover:text-white', active === id && 'text-white')}>
                  {c.name}
                  {active === id && <span aria-hidden="true" className="size-1.5 rounded-full bg-signal" />}
                </NavLink>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function MegaMenu({ id, onEnter }: { id: CategoryId; onEnter: () => void }) {
  const cat = CATEGORIES.find((c) => c.id === id)!
  const top = storiesIn(id).slice(0, 3)
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
      onMouseEnter={onEnter}
      className="absolute inset-x-0 top-full hidden border-b border-rule bg-white text-ink shadow-[0_24px_48px_-24px_rgba(14,20,36,.35)] lg:block"
    >
      <Container className="grid grid-cols-[3fr_9fr] gap-12 pb-10 pt-9">
        <div>
          <h3 className="mb-2.5 text-[34px] font-extrabold tracking-[-0.035em]">{cat.name}</h3>
          <p className="mb-4 max-w-[30ch] text-muted">{cat.blurb}</p>
          <TextLink to={sectionPath(id)}>All {cat.name} stories</TextLink>
        </div>
        <ul className="grid grid-cols-3 gap-8">
          {top.map((s) => (
            <li key={s.id} className="border-t border-ink pt-3">
              <Link to={storyPath(s.id)} className="group block text-lg font-semibold leading-[1.22] tracking-[-0.015em]">
                <MonoDate className="mb-2 block font-normal text-muted">{storyDate(s)}</MonoDate>
                <Hl>{s.h}</Hl>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </motion.div>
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
