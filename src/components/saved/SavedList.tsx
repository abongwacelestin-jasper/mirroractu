import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { OtherMark } from '@/components/feed/Headlines'
import { HeadlineCard, useCounts, useMinute } from '@/components/feed/PostCard'
import { useToast } from '@/components/overlays/Toast'
import { CATEGORIES, localIso } from '@/data'
import { read, writeStored } from '@/lib/store'
import type { SavedHeadline } from '@/lib/store'
import type { Headline } from '@/live/headlines'

import { gridClass } from './BecauseYouSaved'
import { useLearned } from './suggest'

/*
 * The reader's saved headlines on /saved: the same picture cards as the feeds (read more and
 * discuss in place), newest saved first, under "Saved today", "This week" and "Earlier". They can
 * be narrowed to one outlet or searched by a word. Pressing "Saved" on a card takes it off the
 * list, with an Undo that puts it back exactly where it was.
 */

const KEY = 'ma-saved-headlines'
/** Cards shown before "Show more": the suggestions below stay within reach of a long list. */
const STEP = 12
/** The like and comment counts are asked for this many cards at a time (the API's limit is 20). */
const CHUNK = 12
const DESK = new Map(CATEGORIES.map((c) => [c.id as string, c.name]))
const TRACK = 'saved'

type When = 'today' | 'week' | 'earlier'
const WHEN: Record<When, string> = { today: 'Saved today', week: 'Saved this week', earlier: 'Saved earlier' }
function whenOf(savedAt: string, today: string): When {
  const t = new Date(savedAt)
  if (Number.isNaN(t.getTime())) return 'earlier'
  if (localIso(t) === today) return 'today'
  return Date.now() - t.getTime() < 7 * 864e5 ? 'week' : 'earlier'
}

const stored = (): SavedHeadline[] => {
  try {
    return JSON.parse(read(KEY, '[]'))
  } catch {
    return []
  }
}
const bySaved = (a: SavedHeadline, b: SavedHeadline) => (b.savedAt ?? '').localeCompare(a.savedAt ?? '')

export function SavedList({ headlines }: { headlines: SavedHeadline[] }) {
  const toast = useToast()
  const learned = useLearned()
  useMinute()
  const [outlet, setOutlet] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(STEP)
  const [said, setSaid] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLHeadingElement>(null)
  const searchId = useId()

  const all = useMemo(() => [...headlines].sort(bySaved), [headlines])
  const outlets = useMemo(() => {
    const by = new Map<string, number>()
    for (const h of all) if (h.source.name) by.set(h.source.name, (by.get(h.source.name) ?? 0) + 1)
    return [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [all])
  // An outlet whose last saved headline was removed: back to all of them.
  const picked = outlet && outlets.some(([n]) => n === outlet) ? outlet : null
  const q = query.trim().toLowerCase()
  const matching = all.filter((h) => (!picked || h.source.name === picked) && (!q || h.title.toLowerCase().includes(q) || (h.source.name ?? '').toLowerCase().includes(q)))
  const visible = matching.slice(0, shown)
  const today = localIso()
  const groups = (['today', 'week', 'earlier'] as When[]).map((w) => ({ when: w, items: visible.filter((h) => whenOf(h.savedAt, today) === w), total: matching.filter((h) => whenOf(h.savedAt, today) === w).length })).filter((g) => g.items.length)
  const filtered = !!picked || !!q

  // A new filter starts again from the first cards.
  useEffect(() => setShown(STEP), [picked, q])

  const remove = (h: SavedHeadline, card: Element | null) => {
    // Where the keyboard goes once the card is gone: the next card's headline, or the one before, or the heading.
    const li = card?.closest('li')
    const cards = [...(listRef.current?.querySelectorAll<HTMLElement>('li[data-card]') ?? [])]
    const at = li ? cards.indexOf(li as HTMLElement) : -1
    const nextId = (cards[at + 1] ?? cards[at - 1])?.getAttribute('data-card')
    writeStored(KEY, JSON.stringify(stored().filter((x) => x.id !== h.id)))
    setSaid(`Removed from Saved: ${h.title}`)
    toast('Removed from Saved', {
      label: 'Undo',
      // Back where it was, with the time it was first saved.
      onClick: () => {
        const now = stored()
        if (!now.some((x) => x.id === h.id)) writeStored(KEY, JSON.stringify([...now, h].sort(bySaved).slice(0, 200)))
        setSaid(`Saved again: ${h.title}`)
      },
    })
    window.requestAnimationFrame(() => {
      const to = nextId ? listRef.current?.querySelector<HTMLElement>(`li[data-card="${nextId}"] h4 a`) : null
      ;(to ?? headRef.current)?.focus({ preventScroll: true })
    })
  }

  return (
    <section aria-labelledby="saved-headlines">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b-2 border-ink pb-3">
        <div className="min-w-0">
          <span aria-hidden="true" className="mb-2 block h-[3px] w-10 bg-ink" />
          <h2 id="saved-headlines" ref={headRef} tabIndex={-1} className="text-[clamp(26px,2.6vw,36px)] font-bold leading-[1.05] tracking-[-0.03em] focus:outline-none">
            Your saved headlines
            <span className="ml-2.5 align-[0.2em] text-[15px] font-semibold tabular-nums tracking-normal text-muted">{filtered ? `${matching.length} of ${all.length}` : all.length}</span>
          </h2>
          <p className="mt-1.5 flex max-w-[72ch] items-start gap-2 text-[13px] leading-snug text-muted">
            <OtherMark className="mt-[3px]" />
            <span><b className="font-semibold text-ink">Not MirrorActu reporting.</b> Headlines from other outlets, as they published them. A headline’s page here lasts about two weeks; the arrow to the outlet keeps working as long as theirs does.</span>
          </p>
        </div>
        {all.length >= 8 && (
          <div className="relative w-full sm:w-[280px]">
            <label htmlFor={searchId} className="sr-only">Find in your saved headlines</label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find in Saved"
              autoComplete="off"
              className="h-11 w-full rounded-full border border-rule-strong bg-white pl-10 pr-10 text-[15px] text-ink placeholder:text-muted hover:border-ink focus:border-ink [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear the search" className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {outlets.length > 1 && (
        <div role="group" aria-label="Show saved headlines from one outlet" className="-mx-[18px] mt-3 flex gap-1.5 overflow-x-auto px-[18px] pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
          <Chip on={!picked} onClick={() => setOutlet(null)} n={all.length}>All outlets</Chip>
          {outlets.slice(0, 10).map(([name, n]) => (
            <Chip key={name} on={picked === name} onClick={() => setOutlet(picked === name ? null : name)} n={n}><span translate="no">{name}</span></Chip>
          ))}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="mt-6 border-l-2 border-signal pl-4">
          <p className="text-[18px] font-bold text-ink">Nothing in Saved matches{q ? <> “{query.trim()}”</> : ''}{picked ? <> from <span translate="no">{picked}</span></> : ''}.</p>
          <p className="mt-1 text-[15px] text-muted">The search looks at headlines and outlet names.</p>
          <button type="button" onClick={() => { setQuery(''); setOutlet(null) }} className="mt-3 rounded-full border border-rule-strong px-4 py-2 text-[14.5px] font-semibold transition-colors duration-150 hover:border-ink hover:bg-ink hover:text-white">Show all {all.length}</button>
        </div>
      ) : (
        <div
          ref={listRef}
          // "Saved" on a card here takes it off the list: done by the page, so it can be undone and put back in its place.
          onClickCapture={(e) => {
            const button = (e.target as Element).closest?.(`button[data-track="${TRACK}:save"]`)
            const id = button?.closest('li[data-card]')?.getAttribute('data-card')
            const h = id ? all.find((x) => x.id === id) : null
            if (!button || !h) return
            e.stopPropagation()
            remove(h, button)
          }}
        >
          {groups.map((g, i) => {
            const id = `saved-${g.when}`
            return (
              <section key={g.when} aria-labelledby={id} className={i === 0 ? 'mt-5' : 'mt-8 lg:mt-10'}>
                <h3 id={id} className="flex items-baseline gap-2.5 text-[17px] font-bold tracking-[-0.01em] text-ink">
                  <span aria-hidden="true" className={twMerge('size-2 flex-none self-center rounded-full', g.when === 'today' ? 'bg-signal' : 'bg-ink')} />
                  {WHEN[g.when]}
                  <span className="text-[13px] font-medium tabular-nums text-muted">{g.total}</span>
                </h3>
                <ul className={twMerge(gridClass, 'mt-2 border-t border-rule')}>
                  {chunks(g.items, CHUNK).map((part, n) => <Cards key={n} items={part} learned={learned} />)}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      {matching.length > visible.length && (
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
          <button type="button" onClick={() => setShown((n) => n + STEP)} data-track="saved:more" className="rounded-full bg-ink px-6 py-3 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3">
            Show {Math.min(STEP, matching.length - visible.length)} more
          </button>
          <p className="text-[13.5px] tabular-nums text-muted">{visible.length} of {matching.length} shown</p>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </section>
  )
}

const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))

/** A run of saved cards, with their like and comment counts asked for together. */
function Cards({ items, learned }: { items: SavedHeadline[]; learned: Map<string, { description: string | null; desks: string[] }> }) {
  // A saved copy keeps no summary: the outlet's own is shown where this visit has learned it; "More" on the card fetches the rest.
  const cards: Headline[] = items.map((h) => ({ ...h, description: learned.get(h.id)?.description ?? null }))
  const counts = useCounts(cards)
  return (
    <>
      {cards.map((h) => {
        const desk = learned.get(h.id)?.desks.find((d) => DESK.has(d))
        return (
          <li key={h.id} data-card={h.id} className="min-w-0">
            <HeadlineCard h={h} as="h4" dense inPlace likes={counts.likes[h.id]} comments={counts.comments[h.id] ?? 0} desk={desk ? { id: desk, name: DESK.get(desk)! } : undefined} track={TRACK} />
          </li>
        )
      })}
    </>
  )
}

function Chip({ on, onClick, n, children }: { on: boolean; onClick: () => void; n: number; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={twMerge('inline-flex h-9 flex-none items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150', on ? 'border-ink bg-ink text-white' : 'border-rule-strong bg-white text-ink hover:border-ink')}
    >
      {children}
      <span className={twMerge('text-[12.5px] font-medium tabular-nums', on ? 'text-mirror-light' : 'text-muted')}>{n}</span>
    </button>
  )
}
