import React, { useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'

/**
 * A side column that stays in view while the page scrolls, without a scrollbar of its own.
 *
 * If the column fits on screen it sticks to the top, under the header. If it is taller than
 * the screen it scrolls with the page until its foot reaches the bottom of the screen and
 * rests there, so every part of it can be reached with the one page scrollbar.
 *
 * From 1280px the whole top block is fixed, so "under the header" is lower by --head-x.
 *
 * `from` is the width at which it starts sticking; below that it is an ordinary block.
 */
export function StickyRail({ offset = 92, from = 0, className, children }: { offset?: number; from?: number; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<number | null>(10000)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const place = () => {
      if (window.innerWidth < from) return setRoom(null)
      setRoom(window.innerHeight - el.offsetHeight - 16)
    }
    place()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null
    ro?.observe(el)
    window.addEventListener('resize', place)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [offset, from])

  return (
    <div ref={ref} className={twMerge(room !== null && 'sticky', className)} style={room !== null ? { top: `min(calc(${offset}px + var(--head-x, 0px)), ${room}px)` } : undefined}>
      {children}
    </div>
  )
}
