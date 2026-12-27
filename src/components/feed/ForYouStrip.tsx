import React from 'react'
import { Link } from 'react-router-dom'
import { Flame } from 'lucide-react'

import { OutletIcon } from '@/components/feed/Headlines'
import { lastSeen, useStreak } from '@/lib/affinity'
import type { Headline } from '@/live/headlines'

/**
 * The front page's way into For you: who is posting right now, how much is new since the reader's
 * last visit, and their streak. Drawn from headlines the front page has already loaded.
 */
export function ForYouStrip({ items }: { items: Headline[] }) {
  const [streak] = useStreak()
  if (items.length < 3) return null
  const seen = lastSeen()
  const hour = items.filter((h) => h.publishedAt && Date.now() - Date.parse(h.publishedAt) < 3600000).length
  const fresh = seen ? items.filter((h) => h.publishedAt && Date.parse(h.publishedAt) > seen).length : 0
  const faces = [...new Map(items.filter((h) => h.source.name).map((h) => [h.source.name, h])).values()].slice(0, 4)
  const line = fresh
    ? `${fresh}${fresh >= items.length ? '+' : ''} new since your last visit`
    : hour
      ? `${hour} ${hour === 1 ? 'headline' : 'headlines'} in the last hour`
      : 'Everything happening now, in one timeline'
  return (
    <Link to="/for-you" data-track="foryou:strip" className="group flex items-center gap-4 border-b border-rule bg-white px-[18px] py-3.5 transition-colors duration-150 hover:bg-paper sm:px-6 lg:rounded-[6px] lg:border">
      <span className="flex flex-none -space-x-2" aria-hidden="true">
        {/* Each a full circle with a white edge, so the overlapping row reads as a stack of faces. */}
        {faces.map((h) => <span key={h.id} className="flex overflow-hidden rounded-full ring-2 ring-white"><OutletIcon h={h} size={26} className="rounded-full ring-0" /></span>)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold leading-tight text-ink">For you</span>
        <span className="block truncate text-[14px] text-muted">{line}</span>
      </span>
      {streak.days > 1 && (
        <span className="hidden flex-none items-center gap-1 rounded-full bg-signal-wash px-2.5 py-1 text-[13px] font-semibold text-signal-deep sm:inline-flex">
          <Flame className="size-3.5" aria-hidden="true" /> {streak.days} days
        </span>
      )}
      <span className="flex-none rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-white transition-colors duration-150 group-hover:bg-ink-3">Open</span>
    </Link>
  )
}
