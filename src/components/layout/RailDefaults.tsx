import React, { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { TrendsRail } from '@/components/feed/WebTrends'
import { OutletIcon, isNew, shortAgo } from '@/components/feed/Headlines'
import { MostDiscussed } from '@/components/comments/Discussions'
import { MatchState } from '@/components/sport/live'
import { TeamBadge } from '@/components/sport/TeamBadge'
import { SUBSCRIBED, subscribe } from '@/components/layout/Footer'
import { Hl, LiveDot } from '@/components/ui'
import { useReader } from '@/lib/reader'
import { newsPath, useHeadlines } from '@/live/headlines'
import { hasScore, inPlay, useSport } from '@/live/sport'

/** The look every panel in the shell's right rail shares. */
export const PANEL = 'rounded-[12px] bg-white p-4 ring-1 ring-rule'
const TITLE = 'flex items-center gap-2 text-[15px] font-bold tracking-[-0.01em] text-ink'

/**
 * The right rail for routes without a side column of their own, and after an article's own
 * panels: live scores while a match is in play, what is trending, the newest headlines, where
 * readers are talking, and the morning email. Each panel is left out when it has nothing, and
 * when the page itself already shows it.
 */
export function RailDefaults() {
  const { pathname } = useLocation()
  const article = pathname.match(/^\/news\/([^/]+)/)?.[1]
  // A headline page already carries what is trending and the most discussed in its own column.
  const own = !!article
  return (
    <>
      {pathname !== '/live' && !pathname.startsWith('/sport') && <InPlay />}
      {pathname !== '/trends' && pathname !== '/live' && !own && <TrendsRail max={6} className={PANEL} />}
      {pathname !== '/' && pathname !== '/for-you' && <Newest exclude={article} />}
      {pathname !== '/community' && pathname !== '/' && !own && <MostDiscussed exclude={article} max={4} className={twMerge(PANEL, 'mb-0 [&>span:first-child]:hidden [&_h2]:text-[15px] [&_h2]:font-bold')} />}
      {/* The front page's own column ends with the morning email. */}
      {!pathname.startsWith('/newsletter') && pathname !== '/' && <MorningEmail />}
    </>
  )
}

/** Matches in play now, from every competition the API follows. Nothing when none is. */
function InPlay() {
  const { board } = useSport()
  if (!board || board.sample) return null
  const rows = board.competitions.flatMap((c) => c.matches.rows.filter(inPlay).map((m) => ({ ...m, compName: c.name }))).slice(0, 4)
  if (!rows.length) return null
  return (
    <section aria-labelledby="rail-inplay" className="rounded-[12px] bg-ink p-4 text-white">
      <div className="flex items-center justify-between gap-3">
        <h2 id="rail-inplay" className="flex items-center gap-2 text-[15px] font-bold"><LiveDot /> Playing now</h2>
        <Link to="/live" className="text-[12.5px] font-semibold text-mirror-light hover:text-white">All scores</Link>
      </div>
      <ul className="mt-2 divide-y divide-rule-dark">
        {rows.map((m) => (
          <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2">
            <span className="min-w-0 space-y-1 text-[13.5px] font-semibold">
              <span className="flex items-center gap-2"><TeamBadge team={m.home} logo={m.homeLogo} size={16} plate /><span className="truncate">{m.home}</span></span>
              <span className="flex items-center gap-2"><TeamBadge team={m.away} logo={m.awayLogo} size={16} plate /><span className="truncate">{m.away}</span></span>
            </span>
            <span className="flex flex-col items-end gap-0.5">
              {hasScore(m) && <span className="text-[17px] font-extrabold tabular-nums leading-none">{`${m.hs} – ${m.as}`}</span>}
              <MatchState m={m} className="text-[11.5px]" />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The newest headlines from other outlets for the reader's edition. */
function Newest({ exclude }: { exclude?: string }) {
  const list = useHeadlines(undefined, 8)
  const items = (list?.items ?? []).filter((h) => h.id !== exclude).slice(0, 5)
  if (!items.length) return null
  return (
    <section aria-labelledby="rail-newest" className={PANEL}>
      <h2 id="rail-newest" className={TITLE}><LiveDot live={!list?.stale} /> Just in</h2>
      <ol className="mt-1.5">
        {items.map((h) => (
          <li key={h.id} className="border-b border-rule py-2 last:border-b-0 last:pb-0">
            <Link to={newsPath(h.id)} className="group block" lang={h.lang ?? undefined}>
              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                <OutletIcon h={h} size={13} />
                <span className="truncate font-semibold text-ink-3" translate="no">{h.source.name ?? 'Another outlet'}</span>
                {h.publishedAt && <time dateTime={h.publishedAt} className={twMerge('ml-auto flex-none tabular-nums', isNew(h.publishedAt) && 'font-semibold text-signal-deep')}>{shortAgo(h.publishedAt)}</time>}
              </span>
              <span className="mt-0.5 line-clamp-3 block text-[14px] font-semibold leading-snug"><Hl>{h.title}</Hl></span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** The morning email sign-up, for readers who do not already have it. */
function MorningEmail() {
  const { reader } = useReader()
  const [email, setEmail] = useState('')
  const [said, setSaid] = useState('')
  const [busy, setBusy] = useState(false)
  if (reader?.isSubscriber) return null
  const done = said === SUBSCRIBED
  return (
    <section aria-labelledby="rail-email" className="rounded-[12px] bg-paper p-4">
      <h2 id="rail-email" className="font-serif text-[22px] font-normal leading-[1.05] tracking-[-0.01em] text-ink">The morning email</h2>
      <p className="mt-1 text-[13px] leading-snug text-muted">What happened overnight, what is confirmed and what is still open. Weekdays at 7am.</p>
      {done ? (
        <p role="status" className="mt-3 text-[13px] leading-snug text-ink">{said}</p>
      ) : (
        <form
          className="mt-3"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setSaid(await subscribe(email, 'rail'))
            setBusy(false)
          }}
        >
          <div className="flex rounded-full bg-white p-[3px] ring-1 ring-rule focus-within:ring-2 focus-within:ring-signal">
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email address" className="min-w-0 flex-1 bg-transparent px-3 text-[13.5px] text-ink outline-none" />
            <button type="submit" disabled={busy} className="rounded-full bg-signal px-3.5 py-1.5 text-[13px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover disabled:opacity-60">Sign up</button>
          </div>
          {said && <p role="alert" className="mt-2 text-[12.5px] text-signal-deep">{said}</p>}
        </form>
      )}
    </section>
  )
}
