import React from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { useSiteActions } from '@/lib/actions'

/**
 * The foot of the site, as one quiet line. A feed that keeps loading pushes the footer away each
 * time the reader nears it, and some destinations live only there (privacy, cookie settings,
 * corrections, contact). This line carries them inside the feed, so they are always a short scroll
 * away. Set small and muted: it is there when looked for, and never competes with the headlines.
 */
export function FootLinks({ className }: { className?: string }) {
  const { openCookieSettings, openCorrection } = useSiteActions()
  const link = 'rounded-sm underline decoration-rule-strong decoration-1 underline-offset-[3px] transition-colors duration-150 hover:text-ink hover:decoration-signal'
  return (
    <nav aria-label="Site information" className={twMerge('flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted', className)}>
      <span className="font-semibold text-ink">MirrorActu</span>
      <Link to="/how-we-work" className={link}>How we work</Link>
      <Link to="/legal" className={link}>Privacy and terms</Link>
      <button type="button" onClick={openCookieSettings} className={link}>Cookie settings</button>
      <button type="button" onClick={() => openCorrection()} className={link}>Report a correction</button>
      <Link to="/legal" className={link}>Contact</Link>
      <Link to="/account" className={link}>Sign in</Link>
    </nav>
  )
}
