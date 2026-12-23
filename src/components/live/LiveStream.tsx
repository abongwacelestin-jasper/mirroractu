import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { CATEGORIES, CategoryId, storyPath } from '@/data'
import { HeadlineImage, HeadlineMenu, NotOurs, OutLink, OutletIcon, isNew } from '@/components/feed/Headlines'
import { OursMark } from '@/components/story/StoryParts'
import { Hl, LiveDot } from '@/components/ui'
import { Bone } from '@/components/loading/Loading'
import { useEdition } from '@/lib/edition'
import { WIRE_KIND_LABEL, WireItem, useWire } from '@/live/feed'
import { Headline, HeadlineList, newsPath, useHeadlines } from '@/live/headlines'
import { useTick } from '@/live/sport'
import { ago } from '@/live/webTrends'

/** A headline in the stream, with the desk it was filed under (null: the edition's own list). */
export type StreamItem = { h: Headline; desk: CategoryId | null }

const HOUR = 3600000
const DAY = 24 * HOUR
/** Older than this, a headline is not "happening now" and stays out of the stream. */
const MAX_AGE = 7 * DAY
/** The newsroom wire leads only while its newest update is this fresh; after that it steps aside to one line. */
export const WIRE_FRESH_MS = DAY

/** A challenge or error page's title read instead of the article's ("One moment, please..."): not news. The API drops most; this catches what it lets through. */
const NOT_AN_ARTICLE = /^(checking your browser|just a moment|one moment,? please|attention required|access denied|are you a robot|security check|please wait|one more step|403 forbidden|404 not found|page not found|forbidden|not found)[\s.!…]*([|·:–—-].{0,60})?$/i

const ts = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0)
const dayKey = (d: Date) => d.toLocaleDateString('en-CA')
const isToday = (iso: string) => dayKey(new Date(iso)) === dayKey(new Date())
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
/** "09:12" today, "9 Dec" any other day: a time alone always means today. */
export const stamp = (iso: string) => (isToday(iso) ? clock(iso) : shortDate(iso))

/**
 * Every live headline list on the page, merged: the edition's own and each desk's, newest first,
 * each headline once. Hooks run in a fixed order (one per desk), so this is safe to call.
 */
export function useLiveStream(): { items: StreamItem[]; lists: HeadlineList[]; ready: boolean; configured: boolean } {
  const edition = useHeadlines(undefined, 25)
  const world = useHeadlines('world', 15)
  const africa = useHeadlines('africa', 15)
  const business = useHeadlines('business', 15)
  const tech = useHeadlines('tech', 15)
  const climate = useHeadlines('climate', 15)
  const health = useHeadlines('health', 15)
  const culture = useHeadlines('culture', 15)
  const sport = useHeadlines('sport', 15)
  const desks: [CategoryId, HeadlineList | null][] = [['world', world], ['africa', africa], ['business', business], ['tech', tech], ['climate', climate], ['health', health], ['culture', culture], ['sport', sport]]
  return useMemo(() => {
    const seen = new Map<string, StreamItem>()
    // Desk lists first, so a headline both lists carry keeps its desk.
    for (const [desk, list] of desks) for (const h of list?.configured ? list.items : []) if (!seen.has(h.id)) seen.set(h.id, { h, desk })
    for (const h of edition?.configured ? edition.items : []) if (!seen.has(h.id)) seen.set(h.id, { h, desk: null })
    const now = Date.now()
    const items = [...seen.values()].filter((i) => i.h.publishedAt && now - ts(i.h.publishedAt) < MAX_AGE && !NOT_AN_ARTICLE.test(i.h.title.trim())).sort((a, b) => ts(b.h.publishedAt) - ts(a.h.publishedAt))
    const lists = [edition, ...desks.map(([, l]) => l)].filter((l): l is HeadlineList => !!l?.configured)
    return { items, lists, ready: edition !== null || desks.some(([, l]) => l !== null), configured: lists.length > 0 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edition, world, africa, business, tech, climate, health, culture, sport])
}

/** Which period a headline falls in, for the stream's markers. */
function periodOf(iso: string) {
  const age = Date.now() - ts(iso)
  if (age < HOUR) return 'Last hour'
  if (isToday(iso)) return 'Earlier today'
  if (dayKey(new Date(iso)) === dayKey(new Date(Date.now() - DAY))) return 'Yesterday'
  return 'Earlier this week'
}

const PAGE = 24

/**
 * The live stream: every desk's newest headlines from other outlets, newest first, along the
 * signal axis. Filter chips narrow it to one desk. Each headline opens its page here (/news/:id);
 * the arrow goes to the outlet. The block says plainly that this is not our reporting.
 */
export function LiveStream({ stream }: { stream: ReturnType<typeof useLiveStream> }) {
  useTick(30000)
  const [edition] = useEdition()
  const [filter, setFilter] = useState<CategoryId | 'all' | 'edition'>('all')
  const [shown, setShown] = useState(PAGE)
  const { items, ready } = stream
  const deskName = (d: CategoryId | null) => (d ? CATEGORIES.find((c) => c.id === d)?.name ?? '' : edition.code === 'INT' ? '' : edition.name)

  const chips = useMemo(() => {
    const now = Date.now()
    const fresh = (list: StreamItem[]) => list.filter((i) => now - ts(i.h.publishedAt) < HOUR).length
    const out: { id: CategoryId | 'all' | 'edition'; label: string; fresh: number; count: number }[] = [{ id: 'all', label: 'All', fresh: fresh(items), count: items.length }]
    const ed = items.filter((i) => i.desk === null)
    if (ed.length && edition.code !== 'INT') out.push({ id: 'edition', label: edition.name, fresh: fresh(ed), count: ed.length })
    for (const c of CATEGORIES) {
      const list = items.filter((i) => i.desk === c.id)
      if (list.length) out.push({ id: c.id, label: c.name, fresh: fresh(list), count: list.length })
    }
    return out
  }, [items, edition])

  const list = filter === 'all' ? items : filter === 'edition' ? items.filter((i) => i.desk === null) : items.filter((i) => i.desk === filter)
  const visible = list.slice(0, shown)

  if (ready && !items.length) return null

  return (
    <section aria-labelledby="live-stream">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="live-stream" className="flex items-center gap-2.5 text-[22px] font-bold tracking-[-0.025em]">
          <LiveDot /> Latest headlines
        </h2>
        <NotOurs small className="max-w-[46ch] text-[12px]" />
      </div>

      <ChoiceMenu
        className="mt-3 sm:hidden"
        label="Show"
        value={filter}
        options={chips.map((c) => ({ value: c.id, label: c.label, note: c.count }))}
        onChange={(v) => {
          setFilter(v as typeof filter)
          setShown(PAGE)
        }}
      />
      <div role="toolbar" aria-label="Filter by desk" className="relative mt-3 hidden flex-wrap gap-1.5 pb-1 sm:flex">
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filter === c.id}
            onClick={() => {
              setFilter(c.id)
              setShown(PAGE)
            }}
            className={twMerge(
              'flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-[3px] text-[12.5px] font-semibold transition-colors duration-150 pointer-coarse:min-h-10 pointer-coarse:px-3.5',
              filter === c.id ? 'border-ink bg-ink text-white' : 'border-rule-strong bg-white text-ink hover:border-ink'
            )}
          >
            <span translate={c.id === 'edition' ? 'no' : undefined}>{c.label}</span>
            {c.fresh > 0 && (
              <span className={twMerge('tabular-nums text-[11px] font-bold', filter === c.id ? 'text-signal' : 'text-signal-deep')} title={`${c.fresh} in the last hour`}>
                {c.fresh}
                <span className="sr-only"> in the last hour</span>
              </span>
            )}
          </button>
        ))}
      </div>

      {!ready ? (
        <ul role="status" aria-label="Loading headlines" className="mt-3">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 border-b border-rule py-3">
              <Bone className="h-3 w-10" />
              <span className="space-y-2">
                <Bone className={twMerge('h-4', i % 2 ? 'w-2/3' : 'w-11/12')} />
                <Bone className="h-3 w-32" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ol className="relative mt-2" aria-live="polite">
          {/* The signal axis: the stream's spine, from now downwards. */}
          <span aria-hidden="true" className="axis-y-wide absolute bottom-3 left-[5px] top-3 w-[1px] bg-repeat-y" />
          {visible.map((it, i) => {
            const period = periodOf(it.h.publishedAt!)
            const first = i === 0 || periodOf(visible[i - 1].h.publishedAt!) !== period
            return (
              <React.Fragment key={it.h.id}>
                {first && (
                  <li aria-hidden="true" className="relative flex items-center gap-3 pb-0.5 pt-3.5 first:pt-1.5">
                    <span className="relative z-[1] size-[11px] flex-none rounded-[2px] bg-ink" />
                    <span className="text-[12.5px] font-semibold text-ink">{period}</span>
                  </li>
                )}
                <StreamRow item={it} desk={filter === 'all' ? deskName(it.desk) : ''} />
              </React.Fragment>
            )
          })}
        </ol>
      )}

      {list.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-3 ml-[23px] rounded-full border border-rule-strong bg-white px-4 py-1.5 text-[13.5px] font-semibold hover:border-ink pointer-coarse:min-h-10">
          Show {Math.min(PAGE, list.length - shown)} more
        </button>
      )}
    </section>
  )
}

function StreamRow({ item, desk }: { item: StreamItem; desk: string }) {
  const { h } = item
  const fresh = isNew(h.publishedAt)
  return (
    <li className="group/row relative grid grid-cols-[11px_38px_minmax(0,1fr)_auto] items-start gap-x-3 py-2 after:absolute after:bottom-0 after:left-[64px] after:right-0 after:h-px after:bg-rule last:after:hidden sm:grid-cols-[11px_40px_minmax(0,1fr)_auto]">
      <span aria-hidden="true" className={twMerge('relative z-[1] mt-[6px] size-[11px] rounded-full border-2', fresh ? 'border-signal bg-signal' : 'border-faint bg-white')} />
      <time dateTime={h.publishedAt!} className={twMerge('pt-[2px] text-[12.5px] font-semibold tabular-nums', fresh ? 'text-signal-deep' : 'text-muted')}>
        {stamp(h.publishedAt!)}
      </time>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold leading-[1.3] tracking-[-0.006em] text-ink">
          <Link to={newsPath(h.id)} className="group" data-track="headline:open" lang={h.lang ?? undefined} translate="no">
            <Hl>{h.title}</Hl>
            <span className="sr-only"> (from {h.source.name ?? 'another outlet'})</span>
          </Link>
        </h3>
        {/* The link out is a small arrow: a wider invisible hit area makes it easy to tap. */}
        <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted [&_a]:relative [&_a]:after:absolute [&_a]:after:-inset-2">
          <span className="flex min-w-0 items-center gap-1.5 font-medium text-ink">
            <OutletIcon h={h} size={14} />
            <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
          </span>
          {desk && <span>{desk}</span>}
          <span className={twMerge('tabular-nums', fresh && 'font-semibold text-signal-deep')}>{ago(h.publishedAt)}</span>
          <OutLink h={h} />
        </p>
      </div>
      <div className="flex items-start gap-1">
        {h.image && (
          <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="hidden w-[60px] sm:block">
            <HeadlineImage h={h} ratio="aspect-[4/3]" small />
          </Link>
        )}
        <span className="-mr-1 hidden opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 sm:inline"><HeadlineMenu h={h} /></span>
      </div>
    </li>
  )
}

/**
 * The newsroom's own wire. While its newest update is under a day old it leads the column with
 * its latest updates, each dated when not today. Older than that, it is not live: one quiet line
 * says when it last filed, so an old update is never read as today's.
 */
export function NewsroomWire() {
  const { items, status } = useWire({ max: 4 })
  useTick(30000)
  const newest = items[0]
  if (status === 'connecting' || !newest) return null
  const at = newest.at
  const fresh = !at || Date.now() - ts(at) < WIRE_FRESH_MS
  const when = (w: WireItem) => (w.at ? stamp(w.at) : w.time)

  if (!fresh) {
    return (
      <Link to={newest.storyId ? storyPath(newest.storyId) : '/live'} className="group mb-4 flex min-w-0 items-center gap-2.5 rounded-[var(--radius-media)] border border-rule bg-paper px-3 py-2 text-[12.5px] text-muted">
        <OursMark />
        <span className="flex-none font-semibold text-ink">Newsroom wire</span>
        <span className="flex-none">last update {shortDate(at!)}</span>
        <span className="hidden min-w-0 truncate sm:inline">
          <Hl>{newest.text}</Hl>
        </span>
      </Link>
    )
  }

  return (
    <section aria-labelledby="newsroom-wire" className="mb-5 rounded-[var(--radius-media)] border-l-[3px] border-signal bg-white px-4 py-3">
      <h2 id="newsroom-wire" className="flex items-center gap-2 text-[14px] font-bold">
        <OursMark /> From our newsroom
      </h2>
      <ol className="mt-1">
        {items.map((w) => (
          <li key={w.id} className="border-t border-rule first:border-t-0">
            <Link to={w.storyId ? storyPath(w.storyId) : '/live'} className="group grid grid-cols-[48px_minmax(0,1fr)] gap-3 py-2">
              <span className="pt-0.5 text-[12.5px] font-semibold tabular-nums text-muted">{when(w)}</span>
              <span className="min-w-0">
                <span className={twMerge('text-[12px] font-semibold', w.kind === 'confirmed' ? 'text-signal-deep' : 'text-muted')}>
                  {w.desk}, {WIRE_KIND_LABEL[w.kind].toLowerCase()}
                </span>
                <span className="block text-[15px] leading-[1.35] text-ink"><Hl>{w.text}</Hl></span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
