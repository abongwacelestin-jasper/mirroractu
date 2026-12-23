import React, { useEffect, useState } from 'react'
import { twMerge } from 'tailwind-merge'

/**
 * "On this page" for the long text pages (legal, community guidelines): the section being read
 * is marked as the reader scrolls, with a signal bar that slides between the entries. In the
 * shell's right rail (from 1280px) it is one panel; below, it keeps the page's own look.
 */
export function OnThisPage({ items, className }: { items: [id: string, label: string][]; className?: string }) {
  const active = useActiveSection(items.map(([id]) => id))
  return (
    <nav aria-label="On this page" className={twMerge('mb-8 hidden lg:block', className)}>
      <h2 className="border-t-2 border-ink pt-3 text-base tracking-normal xl:border-t-0 xl:pt-0">On this page</h2>
      <ol className="mt-2 text-[15px]">
        {items.map(([id, label]) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={active === id ? 'location' : undefined}
              className="group flex items-center border-l-2 border-rule py-1.5 pl-3.5 text-muted transition-colors duration-200 hover:border-ink hover:text-ink aria-[current]:border-signal aria-[current]:font-semibold aria-[current]:text-ink"
            >
              <span className="motion-safe:transition-transform motion-safe:duration-200 group-hover:translate-x-0.5">{label}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** The id of the section under the top third of the window; the first until the reader scrolls. */
export function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0])
  const key = ids.join()
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (hit) setActive(hit.target.id)
      },
      { rootMargin: '-20% 0px -70% 0px' }
    )
    for (const id of key.split(',')) {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    }
    return () => io.disconnect()
  }, [key])
  return active
}
