import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigationType } from 'react-router-dom'

import type { TimelineHeadline } from '@/live/timelineApi'

/*
 * The front page is long and most of it is mounted only as the reader nears it. Coming back from
 * a story (Back) must land where the reader was, so the page keeps, per history entry and for
 * this tab only: how far down the reader was, how tall each late section had grown, and the feed
 * as it stood. On the way back every section mounts at once at its remembered height, the feed is
 * put back without asking the API again, and the page is scrolled to the remembered place.
 */

export type FeedSaved = { country: string; batches: TimelineHeadline[][]; cursor: string | null; more: boolean }
type Saved = { at: number; y: number; heights: Record<string, number>; feed?: FeedSaved }

/** Kept for half an hour: after that the headlines are old and the page starts from its top. */
const KEEP_MS = 30 * 60_000
const key = () => `ma-home:${(window.history.state as { idx?: number } | null)?.idx ?? 0}`

function read(): Saved | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(key()) ?? 'null') as Saved | null
    return s && Date.now() - s.at < KEEP_MS ? s : null
  } catch {
    return null
  }
}
let current: Saved = { at: 0, y: 0, heights: {} }
function write(part: Partial<Saved>) {
  current = { ...current, ...part, at: Date.now() }
  try {
    sessionStorage.setItem(key(), JSON.stringify(current))
  } catch {
    // Storage full or switched off: the page simply starts from its top next time.
  }
}
/** The feed as it stands, kept for the way back. */
export const saveFeed = (feed: FeedSaved) => write({ feed })

const Ctx = createContext<Saved | null>(null)
/** What was kept for this history entry, on the way back to it; null on an ordinary visit. */
export const useSaved = () => useContext(Ctx)

export function HomeRestore({ children }: { children: React.ReactNode }) {
  const back = useNavigationType() === 'POP'
  const saved = useMemo(() => (back ? read() : null), [])
  useEffect(() => {
    current = saved ?? { at: Date.now(), y: 0, heights: {} }
    let armed = false
    let stop = false
    const timers: number[] = []
    // Put the reader back, again as pictures and late answers settle, unless they have started scrolling themselves.
    if (saved && saved.y > 0) {
      const go = () => !stop && Math.abs(window.scrollY - saved.y) > 2 && window.scrollTo(0, saved.y)
      const cancel = () => (stop = true)
      window.addEventListener('wheel', cancel, { passive: true, once: true })
      window.addEventListener('touchstart', cancel, { passive: true, once: true })
      window.addEventListener('keydown', cancel, { once: true })
      for (const ms of [0, 60, 200, 500, 1000]) timers.push(window.setTimeout(go, ms))
      timers.push(window.setTimeout(() => (armed = true), 1100))
    } else {
      // The site scrolls to the top on every navigation; nothing is kept until that has happened.
      timers.push(window.setTimeout(() => (armed = true), 700))
    }
    let t = 0
    const keep = () => {
      if (!armed || t) return
      t = window.setTimeout(() => {
        t = 0
        const heights: Record<string, number> = {}
        document.querySelectorAll<HTMLElement>('[data-late]').forEach((el) => el.dataset.on && (heights[el.dataset.late!] = el.offsetHeight))
        write({ y: Math.round(window.scrollY), heights })
      }, 180)
    }
    window.addEventListener('scroll', keep, { passive: true })
    return () => {
      window.removeEventListener('scroll', keep)
      window.clearTimeout(t)
      timers.forEach((x) => window.clearTimeout(x))
    }
  }, [])
  return <Ctx.Provider value={saved}>{children}</Ctx.Provider>
}

/**
 * A section mounted only once the reader is near it, so the first load asks only for what is on
 * screen. Until then it holds a little room (so the sections after it are not all "near" at once);
 * once mounted it is exactly as tall as what it shows, and nothing at all when it has nothing.
 */
export function Late({ id, children, near = 700 }: { id: string; children: React.ReactNode; near?: number }) {
  const saved = useSaved()
  const kept = saved?.heights[id]
  const [on, setOn] = useState(kept !== undefined)
  const [hold, setHold] = useState(kept ?? 0)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (on || !el) return
    if (typeof IntersectionObserver === 'undefined') return setOn(true)
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setOn(true), { rootMargin: `${near}px 0px` })
    io.observe(el)
    return () => io.disconnect()
  }, [on, near])
  // On the way back the remembered height is held while the section fills, then let go.
  useEffect(() => {
    if (!hold) return
    const t = window.setTimeout(() => setHold(0), 4000)
    return () => window.clearTimeout(t)
  }, [hold])
  return (
    <div ref={ref} data-late={id} data-on={on ? '1' : undefined} style={on ? (hold ? { minHeight: hold } : undefined) : { minHeight: 320 }}>
      {on && children}
    </div>
  )
}
