import { useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'

/** Space kept above the rail: the masthead once scrolled (58px) and a gap. */
const TOP = 82
const GAP = 24

/**
 * A right-hand column that stays in view while a longer main column scrolls on wide screens, so
 * the page never shows an empty column beside the feed. A rail shorter than the window sticks
 * under the masthead; a taller one scrolls with the page until its last block is in view, then
 * stays there (its top goes negative), so nothing in it is ever out of reach. Phones and tablets
 * stack the columns and see no change. `offset` keeps more room above it, under a page's own
 * sticky bar. From 1280px the whole top block is fixed, so the rail sits lower by --head-x.
 */
export function StickyRail({ children, className, offset = TOP }: { children: React.ReactNode; className?: string; offset?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(10000)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setRoom(window.innerHeight - el.offsetHeight - GAP)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [offset])

  return (
    <div ref={ref} style={{ ['--rail-top' as string]: `min(calc(${offset}px + var(--head-x, 0px)), ${room}px)` }} className={twMerge('lg:sticky lg:top-[var(--rail-top)]', className)}>
      {children}
    </div>
  )
}
