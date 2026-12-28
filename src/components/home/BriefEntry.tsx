import React from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage } from '@/components/feed/Headlines'
import { PART_TITLE, newSince, useBrief, useLastBrief } from '@/live/brief'

/**
 * The way into The Brief, on a small ink card with a drawn dial: how many parts it has today and
 * how long it takes (counted exactly as the Brief's own page counts them), what those parts are,
 * and the headline it leads with, pictured. A reader who has finished today's is told how many
 * headlines are new since. Left out when the Brief has nothing yet.
 */
export function BriefEntry({ className }: { className?: string }) {
  const { parts, minutes, headlines, ours, asOf } = useBrief()
  const last = useLastBrief()
  if (!parts.length || (!headlines.length && !ours.length)) return null
  const lead = headlines[0]
  const fresh = newSince(headlines, last.at)
  const time = asOf ? new Date(asOf).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null
  return (
    <Link to="/brief" data-track="home:brief" className={twMerge('group block rounded-[10px] bg-ink p-5 text-white transition-colors duration-150 hover:bg-ink-2', className)}>
      <span className="flex items-center gap-4">
        <Dial n={parts.length} />
        <span className="min-w-0">
          <span className="block text-[19px] font-bold leading-tight tracking-[-0.02em]">The Brief</span>
          <span className="mt-0.5 block text-[14px] text-mirror-light">{`${parts.length} ${parts.length === 1 ? 'thing' : 'things'}, about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}</span>
          {time && asOf && <span className="mt-0.5 block text-[12.5px] text-mirror">As of <time dateTime={asOf} className="tabular-nums">{time}</time></span>}
        </span>
      </span>
      <span className="mt-3.5 flex flex-wrap border-t border-rule-dark pt-3 text-[13px] leading-[1.5] text-mirror-light lg:[@media(max-height:860px)]:hidden">
        {parts.map((p, i) => (
          <span key={p} className="whitespace-nowrap">
            <span aria-hidden="true" className="mr-1 font-mono text-[11.5px] tabular-nums text-signal">{String(i + 1).padStart(2, '0')}</span>
            {PART_TITLE[p]}
            {i < parts.length - 1 && <span aria-hidden="true" className="mx-2 text-mirror/50">·</span>}
            <span className="sr-only">{i < parts.length - 1 ? ', ' : ''}</span>
          </span>
        ))}
      </span>
      {lead && (
        <span className="mt-3 grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-3 lg:[@media(max-height:860px)]:hidden">
          <HeadlineImage h={lead} ratio="aspect-square" small dark credit={false} />
          <span className="min-w-0">
            <span className="line-clamp-2 block text-[14.5px] font-semibold leading-[1.28] text-white" lang={lead.lang ?? undefined}>{lead.title}</span>
            {lead.source.name && <span className="mt-0.5 block truncate text-[12px] text-mirror" translate="no">{lead.source.name}</span>}
          </span>
        </span>
      )}
      <span className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="inline-flex rounded-full bg-signal px-4 py-2 text-[14px] font-semibold text-ink transition-colors duration-150 group-hover:bg-signal-hover">{last.today && !fresh ? 'Read it again' : 'Read the Brief'}</span>
        {last.at && fresh > 0 && <span className="text-[13px] text-mirror-light"><b className="font-semibold text-white tabular-nums">{fresh}</b> new since you read it</span>}
        {last.today && !fresh && <span className="text-[13px] text-mirror-light">You are caught up</span>}
      </span>
    </Link>
  )
}

/** Drawn, not a picture file: a ring with a sixth of it lit, one dot per part, the count in the middle. */
function Dial({ n }: { n: number }) {
  const R = 22
  const C = 2 * Math.PI * R
  return (
    <svg viewBox="0 0 56 56" aria-hidden="true" className="size-14 flex-none">
      <circle cx="28" cy="28" r={R} fill="none" stroke="#aeb8c6" strokeOpacity=".28" strokeWidth="4" />
      <circle cx="28" cy="28" r={R} fill="none" stroke="#ff5a36" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${C / 6} ${C}`} transform="rotate(-90 28 28)" />
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 2 * Math.PI - Math.PI / 2
        return <circle key={i} cx={28 + Math.cos(a) * 14.5} cy={28 + Math.sin(a) * 14.5} r="1.3" fill="#c9d1dc" />
      })}
      <text x="28" y="33" textAnchor="middle" fontSize="15" fontWeight="800" fill="#ffffff">{n}</text>
    </svg>
  )
}
