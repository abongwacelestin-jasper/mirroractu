import React from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { BRIEF_IDS, BRIEF_MIN, Story, getStory } from '@/data'
import { useWebBrief } from '@/live/brief'

/**
 * The way into The Brief: how many it holds today and how long it takes, on a small ink card
 * with a drawn dial. Counted exactly as the Brief's own page counts it (our stories
 * when there are enough, otherwise other outlets' headlines); left out when there is no brief.
 */
export function BriefEntry({ className }: { className?: string }) {
  const ours = (BRIEF_IDS.map(getStory).filter(Boolean) as Story[]).length
  const web = useWebBrief(ours < BRIEF_MIN)
  const n = ours >= BRIEF_MIN ? ours : web.items.length
  if (n < BRIEF_MIN) return null
  const fromWeb = ours < BRIEF_MIN
  const first = fromWeb ? web.items[0]?.title : undefined
  return (
    <Link to="/brief" data-track="home:brief" className={twMerge('group block rounded-[10px] bg-ink p-5 text-white transition-colors duration-150 hover:bg-ink-2', className)}>
      <span className="flex items-center gap-4">
        <Dial n={n} />
        <span className="min-w-0">
          <span className="block text-[19px] font-bold leading-tight tracking-[-0.02em]">The Brief</span>
          <span className="mt-0.5 block text-[14px] text-mirror-light">{`${n} ${fromWeb ? 'headlines' : 'stories'}, about two minutes`}</span>
        </span>
      </span>
      {first && <span className="mt-3.5 line-clamp-2 block lg:[@media(max-height:860px)]:hidden border-t border-rule-dark pt-3 font-serif text-[15.5px] leading-[1.35] text-mirror-light">{`Starts with: ${first}`}</span>}
      <span className="mt-3.5 inline-flex rounded-full bg-signal px-4 py-2 text-[14px] font-semibold text-ink transition-colors duration-150 group-hover:bg-signal-hover">Read the Brief</span>
    </Link>
  )
}

/** Drawn, not a picture file: a ring with a sixth of it lit, one dot per item, the count in the middle. */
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
