import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clock, Loader2, Mic, Search, SlidersHorizontal, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { AdSlot } from '@/components/ads/AdSlot'
import { NotOurs, OtherMark } from '@/components/feed/Headlines'
import { MoreToRead } from '@/components/feed/MoreToRead'
import { groupResults } from '@/components/search/cluster'
import { ReadOn, Related } from '@/components/search/ReadOn'
import { DeskTile, FacetBar, GroupCard, Marked, PicCard, PictureStrip, QueryChip, ResultsSkeleton, Rise, TopNow, TopResult } from '@/components/search/SearchVisuals'
import { OursMark } from '@/components/story/StoryParts'
import { Container, LiveDot } from '@/components/ui'
import { CATEGORIES, categoryName, CategoryId, sectionPath, storyPath } from '@/data'
import { ApiError, api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { DEFAULT_FILTERS, runSearch, termsOf } from '@/lib/search'
import { useHiddenOutlets, useStoredValue } from '@/lib/store'
import { useSearchTracking } from '@/lib/track'
import { Headline, useDeskTops, useHeadlines, withoutHidden } from '@/live/headlines'
import { ago, useWebTrends } from '@/live/webTrends'

/* ---------- The question, in the address ---------- */

type Sort = 'relevance' | 'newest'
type When = 'any' | 'day' | 'week' | 'month' | 'year'
type Ask = { q: string; desk: CategoryId | ''; when: When; outlet: string; sort: Sort }

const WHEN: [When, string][] = [['any', 'Any time'], ['day', 'Past day'], ['week', 'Past week'], ['month', 'Past month'], ['year', 'Past year']]
const DAYS: Record<When, number> = { any: 0, day: 1, week: 7, month: 31, year: 366 }
const isDesk = (s: string | null): s is CategoryId => CATEGORIES.some((c) => c.id === s)

function readAsk(p: URLSearchParams): Ask {
  const when = p.get('when') as When
  return {
    q: p.get('q') ?? '',
    desk: isDesk(p.get('desk')) ? (p.get('desk') as CategoryId) : '',
    when: when in DAYS ? when : 'any',
    outlet: (p.get('outlet') ?? '').slice(0, 120),
    sort: p.get('sort') === 'newest' ? 'newest' : 'relevance',
  }
}
function writeAsk(a: Ask) {
  const p = new URLSearchParams()
  if (a.q) p.set('q', a.q)
  if (a.desk) p.set('desk', a.desk)
  if (a.when !== 'any') p.set('when', a.when)
  if (a.outlet) p.set('outlet', a.outlet)
  if (a.sort !== 'relevance') p.set('sort', a.sort)
  return p
}
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/* ---------- The answer (GET /api/v1/search) ---------- */

type StoryHit = { id: string; path: string; title: string; titleHl: string; snippet: string; cat: string | null; date: string }
type ItemHit = Headline & { titleHl: string; snippet: string | null; desks: string[] }
/** "1,284", "3,000+" at the counting cap, or what is loaded with "+" when the server gave no total. */
const COUNT_CAP = 3000
function countText(total: number | null, loaded: number, more: boolean): string {
  if (total == null) return `${loaded.toLocaleString('en')}${more ? '+' : ''}`
  return total >= COUNT_CAP ? `${COUNT_CAP.toLocaleString('en')}+` : total.toLocaleString('en')
}

type Answer = { q: string; fuzzy: boolean; stories: StoryHit[]; items: ItemHit[]; outlets: { name: string; n: number }[]; total?: number | null; desks?: { id: string; n: number }[]; next: string | null; related?: Related | null }
/** Fewer results than this (ours and other outlets'), and headlines to read on follow them (the server's FEW). */
const FEW = 6
type State = { key: string; answer: Answer | null; loading: boolean; more: boolean; error: string | null }

function apiPath(a: Ask, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ q: a.q.trim() })
  if (a.desk) p.set('desk', a.desk)
  if (a.outlet) p.set('outlet', a.outlet)
  if (a.sort !== 'relevance') p.set('sort', a.sort)
  if (a.when !== 'any') p.set('from', isoDay(new Date(Date.now() - DAYS[a.when] * 86400000)))
  for (const [k, v] of Object.entries(extra)) p.set(k, v)
  return `/search?${p}`
}

/**
 * Before the search API is deployed (or if it fails): the week of headlines the older endpoint
 * keeps, and our own stories from the edition already loaded. Same shape, highlighted here.
 */
async function fallback(a: Ask): Promise<Answer> {
  const terms = termsOf(a.q)
  const mark = (t: string) => {
    const clean = terms.filter((x) => x.length > 1).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    return clean.length ? t.replace(new RegExp(`(${clean.join('|')})`, 'ig'), '⟦$1⟧') : t
  }
  const got = await api<{ items: Headline[] }>(`/headlines/search?${new URLSearchParams({ q: a.q.trim() })}`).catch(() => ({ items: [] as Headline[] }))
  const stories = runSearch(a.q, { ...DEFAULT_FILTERS, desk: a.desk || 'all' }).stories.slice(0, 6)
  return {
    q: a.q,
    fuzzy: false,
    stories: stories.map(({ story: s, snippet }) => ({ id: s.id, path: storyPath(s.id), title: s.h, titleHl: mark(s.h), snippet: mark(snippet), cat: s.cats[0] ?? null, date: s.d })),
    items: (got.items ?? []).filter((h) => !a.outlet || h.source.name === a.outlet).map((h) => ({ ...h, titleHl: mark(h.title), snippet: h.description ? mark(h.description) : null, desks: [] })),
    outlets: [],
    next: null,
  }
}

function useSiteSearch(a: Ask) {
  const key = apiPath(a)
  const ready = a.q.trim().length >= 2
  const [state, setState] = useState<State>({ key: '', answer: null, loading: false, more: false, error: null })
  const logged = useRef(new Set<string>())
  // A search opened from an address (a shared link, Back) counts at once.
  const firstLoad = useRef(a.q.trim().length >= 2)

  useEffect(() => {
    if (!ready) return setState({ key, answer: null, loading: false, more: false, error: null })
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    const logNow = firstLoad.current
    firstLoad.current = false
    const t = window.setTimeout(
      () => {
        const ask = logNow && !logged.current.has(a.q.trim().toLowerCase()) ? (logged.current.add(a.q.trim().toLowerCase()), { log: '1' } as Record<string, string>) : {}
        ;(apiOnline ? api<Answer>(apiPath(a, ask)) : Promise.reject(new ApiError('offline', 0)))
          .catch((e: ApiError) => (e.status === 400 ? Promise.reject(e) : fallback(a)))
          .then((answer) => alive && setState({ key, answer, loading: false, more: false, error: null }))
          .catch((e: ApiError) => alive && setState({ key, answer: null, loading: false, more: false, error: e.message }))
      },
      logNow ? 0 : 220
    )
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [key, ready])

  // Typed searches are counted once the words have stood still for a moment.
  useEffect(() => {
    const q = a.q.trim().toLowerCase()
    if (!ready || !apiOnline || logged.current.has(q) || !state.answer || state.key !== key) return
    if (!state.answer.items.length && !state.answer.stories.length) return
    const t = window.setTimeout(() => {
      logged.current.add(q)
      api(apiPath(a, { log: '1' })).catch(() => {})
    }, 1600)
    return () => window.clearTimeout(t)
  }, [state, key, ready])

  const loadMore = useCallback(() => {
    const cur = state.answer
    if (!cur?.next || state.more || state.key !== key) return
    setState((s) => ({ ...s, more: true }))
    api<Answer>(apiPath(a, { cursor: cur.next }))
      .then((page) => setState((s) => (s.key !== key || !s.answer ? s : { ...s, more: false, answer: { ...s.answer, next: page.next, items: [...s.answer.items, ...page.items.filter((i) => !s.answer!.items.some((x) => x.id === i.id))] } })))
      .catch(() => setState((s) => ({ ...s, more: false })))
  }, [state, key])

  // The last answer stays on screen (dimmed) while the next loads.
  return { answer: ready ? state.answer : null, loading: ready && (state.loading || state.key !== key), more: state.more, error: state.error, loadMore }
}

/** "Searched on MirrorActu now" (GET /api/v1/search/popular): only queries three or more people searched today. */
function usePopular() {
  const [items, setItems] = useState<{ q: string; people: number }[]>([])
  useEffect(() => {
    if (!apiOnline) return
    api<{ items: { q: string; people: number }[] }>('/search/popular').then((d) => setItems(d.items ?? [])).catch(() => {})
  }, [])
  return items
}

/**
 * Search the site: our own stories and every headline from other outlets we have kept, searched
 * in our database as you type. The address is the question (/search?q=kenya&when=week), so a
 * search can be shared, bookmarked and reloaded.
 */
export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const ask = readAsk(params)
  const [draft, setDraft] = useState(ask.q)
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [showFilters, setShowFilters] = useState(false)
  const [recentRaw, setRecentRaw] = useStoredValue('ma-searches', '[]')
  const recent: string[] = useMemo(() => {
    try {
      return (JSON.parse(recentRaw) as string[]).filter((r) => typeof r === 'string').slice(0, 6)
    } catch {
      return []
    }
  }, [recentRaw])
  const [hidden] = useHiddenOutlets()

  // The box leads; the address follows a moment later (and Back still works between searches).
  useEffect(() => setDraft(ask.q), [ask.q])
  useEffect(() => {
    if (draft === ask.q) return
    const t = window.setTimeout(() => setParams(writeAsk({ ...ask, q: draft }), { replace: true }), 180)
    return () => window.clearTimeout(t)
  }, [draft])
  useEffect(() => {
    if (!ask.q) input.current?.focus()
  }, [])

  const set = (patch: Partial<Ask>) => setParams(writeAsk({ ...ask, q: draft, ...patch }), { replace: true })
  const go = (q: string) => {
    setDraft(q)
    setParams(writeAsk({ ...ask, q }), { replace: false })
    input.current?.blur()
  }
  const remember = (q = draft.trim()) => {
    if (q.length < 2) return
    setRecentRaw(JSON.stringify([q, ...recent.filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 6)))
  }

  const live = useSiteSearch({ ...ask, q: ask.q })
  const items = useMemo(() => withoutHidden(live.answer?.items ?? [], hidden), [live.answer, hidden.join('|')])
  const stories = live.answer?.stories ?? []
  const found = items.length + stories.length
  useSearchTracking(ask.q, found)
  const filtersOn = !!ask.desk || ask.when !== 'any' || !!ask.outlet
  const typed = ask.q.trim().length >= 2

  // The edition's headlines: the top stories on the ink, the latest under them, and pictures for suggested searches.
  const edition = useHeadlines(undefined, 25)
  const [country] = useEdition()
  const tops = useDeskTops()
  const fresh = edition?.items ?? []
  const lead = useMemo(() => [...fresh.slice(0, 10).filter((h) => h.image), ...fresh.slice(0, 10).filter((h) => !h.image)].slice(0, 5), [fresh])
  const latest = useMemo(() => fresh.filter((h) => !lead.includes(h)), [fresh, lead])
  const pool = useMemo(() => [...fresh, ...Object.values(tops?.desks ?? {}).flatMap((d) => d.items)], [fresh, tops])

  // A short answer is followed by headlines to read on: the server's (same subjects, then the
  // closest desk), or, from an older or offline API, the edition's newest that are not results already.
  const readOn = useMemo<Related | null>(() => {
    const a = live.answer
    if (!a || found >= FEW) return null
    const given = withoutHidden(a.related?.items ?? [], hidden)
    if (given.length) return { ...a.related!, items: given }
    const shown = new Set(items.map((h) => h.id))
    const seen = new Set<string>()
    const rest = withoutHidden(pool, hidden).filter((h) => !shown.has(h.id) && !seen.has(h.id) && seen.add(h.id))
    const list = [...rest.filter((h) => h.image), ...rest.filter((h) => !h.image)].slice(0, 9)
    return list.length ? { subjects: [], desk: null, items: list.map((h) => ({ ...h, why: 'latest' as const })) } : null
  }, [live.answer, found, items, pool, hidden.join('|')])

  // Arrow keys walk the results; Enter in the box opens the first.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const links = [...(root.current?.querySelectorAll<HTMLElement>('[data-result]') ?? [])]
    if (!links.length) return
    const at = links.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      links[Math.min(at + 1, links.length - 1)].focus()
    } else if (e.key === 'ArrowUp' && at >= 0) {
      e.preventDefault()
      if (at === 0) input.current?.focus()
      else links[at - 1].focus()
    }
  }

  // Load more by itself when the foot of the list comes into view (the button stays for keyboards).
  const foot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = foot.current
    if (!el || !live.answer?.next) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && live.loadMore(), { rootMargin: '400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [live.answer?.next, live.loadMore])

  return (
    <div ref={root} onKeyDown={onKeyDown}>
      {/* The box, as the page's headline. The heading sits inside it, so the box is the page's first block. */}
      <section className="relative bg-ink text-white">
        <h1 className="sr-only">Search MirrorActu</h1>
        <Container className="max-w-[1180px] pb-5 pt-7 sm:pb-6 sm:pt-10">
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              remember()
              setParams(writeAsk({ ...ask, q: draft }), { replace: true })
              const first = root.current?.querySelector<HTMLElement>('[data-result]')
              if (first && draft === ask.q) first.focus()
            }}
            className="flex items-center gap-2 sm:gap-4"
          >
            <Search aria-hidden="true" className="size-7 flex-none text-signal sm:size-10" strokeWidth={2.4} />
            <input
              ref={input}
              type="search"
              enterKeyHint="search"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Search the news"
              aria-label="Search MirrorActu and headlines from other outlets"
              aria-describedby="search-status"
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              className="min-w-0 flex-1 bg-transparent py-1 text-[30px] font-bold leading-none tracking-[-0.035em] caret-signal outline-none placeholder:font-semibold placeholder:text-white/35 sm:text-[clamp(40px,4.6vw,64px)] [&::-webkit-search-cancel-button]:hidden"
            />
            {draft && (
              <HeroButton label="Clear search" onClick={() => { setDraft(''); setParams(writeAsk({ ...ask, q: '' }), { replace: true }); input.current?.focus() }}>
                <X className="size-5" />
              </HeroButton>
            )}
            <VoiceButton onText={setDraft} />
            <HeroButton label={showFilters ? 'Hide filters' : 'Show filters'} pressed={showFilters} onClick={() => setShowFilters(!showFilters)} badge={filtersOn}>
              <SlidersHorizontal className="size-5" />
            </HeroButton>
          </form>
        </Container>
        <div aria-hidden="true" className={twMerge('axis-x h-0.5', live.loading ? 'motion-safe:animate-[ma-search-run_0.9s_linear_infinite]' : 'draw-x')} />
        <style>{'@keyframes ma-search-run { from { background-position: 0 0 } to { background-position: 18px 0 } }'}</style>

        {showFilters && (
          <Container className="max-w-[1180px] py-4">
            <fieldset className="grid gap-4 text-[13.5px] lg:grid-cols-[auto_auto_1fr] lg:gap-8">
              <legend className="sr-only">Filters</legend>
              <FilterRow label="Desk">
                <Chip on={!ask.desk} onClick={() => set({ desk: '' })}>All</Chip>
                {CATEGORIES.map((c) => <Chip key={c.id} on={ask.desk === c.id} onClick={() => set({ desk: ask.desk === c.id ? '' : c.id })}>{c.name}</Chip>)}
              </FilterRow>
              <FilterRow label="When">
                {WHEN.map(([w, label]) => <Chip key={w} on={ask.when === w} onClick={() => set({ when: w })}>{label}</Chip>)}
              </FilterRow>
              {(ask.outlet || (live.answer?.outlets.length ?? 0) > 1) && (
                <FilterRow label="Outlet">
                  <Chip on={!ask.outlet} onClick={() => set({ outlet: '' })}>Any</Chip>
                  {ask.outlet && !live.answer?.outlets.some((o) => o.name === ask.outlet) && <Chip on onClick={() => set({ outlet: '' })}>{ask.outlet}</Chip>}
                  {live.answer?.outlets.slice(0, 8).map((o) => <Chip key={o.name} on={ask.outlet === o.name} onClick={() => set({ outlet: ask.outlet === o.name ? '' : o.name })}>{o.name} <span className="tabular-nums opacity-60">{o.n}</span></Chip>)}
                </FilterRow>
              )}
            </fieldset>
            {filtersOn && (
              <button type="button" onClick={() => set({ desk: '', when: 'any', outlet: '' })} className="mt-3 text-[13px] font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-4 hover:text-white">
                Clear filters
              </button>
            )}
          </Container>
        )}
      </section>

      {!typed && edition?.configured !== false && (
        <section aria-label="Top stories now" className="bg-ink pb-8 pt-5 sm:pb-9 sm:pt-6">
          <Container className="max-w-[1180px]">
            <TopNow items={lead} title={`Top stories now${country.code !== 'INT' ? ` for ${country.name}` : ''}`} />
            <NotOurs small dark className="mt-5" />
          </Container>
        </section>
      )}

      <Container className={twMerge('max-w-[1180px]', typed ? 'pb-14' : 'pb-10', typed ? 'pt-5 sm:pt-6' : 'pt-7 sm:pt-8')}>
        <p id="search-status" aria-live="polite" className="sr-only">
          {typed ? (live.loading ? 'Searching' : found ? `${countText(live.answer?.total ?? null, found, !!live.answer?.next)} results for ${ask.q}` : `Nothing matches ${ask.q}`) : ''}
        </p>
        {typed ? (
          <Results ask={ask} live={live} items={items} stories={stories} filtersOn={filtersOn} set={set} go={go} remember={remember} footRef={foot} pool={pool} readOn={readOn} />
        ) : (
          <Start recent={recent} clearRecent={() => setRecentRaw('[]')} go={go} latest={latest} pool={pool} />
        )}
        <AdSlot format="leaderboard" slot={0} placement="the foot of the search results page" className="mt-10" />
      </Container>
      {/* With nothing typed the page goes on: the newest headlines after the ones above, asked for only as the reader nears them. */}
      {!typed && <MoreToRead id="search" exclude={fresh.map((h) => h.id)} width="max-w-[1180px]" />}
    </div>
  )
}

/* ---------- Results ---------- */

function Results({ ask, live, items, stories, filtersOn, set, go, remember, footRef, pool, readOn }: {
  ask: Ask
  live: ReturnType<typeof useSiteSearch>
  items: ItemHit[]
  stories: StoryHit[]
  filtersOn: boolean
  set: (p: Partial<Ask>) => void
  go: (q: string) => void
  remember: () => void
  footRef: React.RefObject<HTMLDivElement>
  pool: Headline[]
  readOn: Related | null
}) {
  const a = live.answer
  const none = !!a && !live.loading && !items.length && !stories.length
  // The same event from many outlets is one result, "Reported by N outlets".
  const groups = useMemo(() => groupResults(items, ask.q), [items, ask.q])
  const [top, ...rest] = groups
  const pictures = useMemo(() => rest.map((g) => g.lead).filter((h) => !!h.image).slice(0, 14), [groups])
  const deskOf = (h: ItemHit) => h.desks.find(isDesk) ?? null
  const desks = useMemo(() => {
    // Counted by the server over every match, like the outlets, so the numbers agree with the total.
    const n = new Map<string, number>()
    if (a?.desks) for (const d of a.desks) if (isDesk(d.id)) n.set(d.id, d.n)
    else for (const h of items) for (const d of h.desks.filter(isDesk)) n.set(d, (n.get(d) ?? 0) + 1)
    if (ask.desk && !n.has(ask.desk)) n.set(ask.desk, a?.total ?? 0)
    return [...n.entries()].sort((x, y) => y[1] - x[1]).map(([id, c]) => ({ id, name: categoryName(id as CategoryId), n: c }))
  }, [a?.desks, a?.total, items, ask.desk])
  const outlets = useMemo(() => {
    const list = (a?.outlets ?? []).filter((o) => o.n > 0).slice(0, 10)
    return ask.outlet && !list.some((o) => o.name === ask.outlet) ? [{ name: ask.outlet, n: a?.total ?? items.length }, ...list] : list
  }, [a?.outlets, a?.total, ask.outlet, items.length])
  const iconFor = (name: string) => items.find((h) => h.source.name === name)
  const deskName = (h: ItemHit) => {
    const d = deskOf(h)
    return d ? categoryName(d) : null
  }
  const firstCards = rest.slice(0, 4)
  const moreCards = rest.slice(4)

  return (
    <div className="grid gap-x-12 gap-y-9 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-muted">
            {live.loading && !a ? (
              <span className="inline-flex items-center gap-2"><Loader2 className="size-4 motion-safe:animate-spin" /> Searching</span>
            ) : none ? (
              <>No results for <b className="text-ink">“{ask.q.trim()}”</b></>
            ) : a?.fuzzy ? (
              <>No exact matches. Close matches for <b className="text-ink">“{ask.q.trim()}”</b></>
            ) : (
              <>
                <b className="tabular-nums text-ink">{countText(a?.total ?? null, items.length + stories.length, !!a?.next)}</b> {(a?.total ?? items.length + stories.length) === 1 ? 'result' : 'results'} for <b className="text-ink">“{ask.q.trim()}”</b>
                {filtersOn && <span> with filters</span>}
              </>
            )}
          </p>
          <div role="radiogroup" aria-label="Order" className="flex rounded-full border border-rule p-0.5 text-[13px] font-semibold">
            {(['relevance', 'newest'] as Sort[]).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={ask.sort === s} onClick={() => set({ sort: s })} className="rounded-full px-3 py-1 text-muted pointer-coarse:min-h-9 pointer-coarse:px-3.5 transition-colors hover:text-ink aria-checked:bg-ink aria-checked:text-white">
                {s === 'relevance' ? 'Best match' : 'Newest'}
              </button>
            ))}
          </div>
        </div>
        <FacetBar outlets={outlets} desks={desks} outlet={ask.outlet} desk={ask.desk} setOutlet={(o) => set({ outlet: o })} setDesk={(d) => set({ desk: isDesk(d) ? d : '' })} iconFor={iconFor} />
        <div className="mt-3 border-b border-rule" />

        {live.error && <p className="mt-4 border-l-[3px] border-signal bg-paper p-4 text-[15px]">{live.error}</p>}
        {live.loading && !a && <ResultsSkeleton />}

        {none && (
          <div className="mt-8">
            <div className="max-w-[56ch]">
              <p className="text-[26px] font-bold leading-[1.1] tracking-[-0.025em]">Nothing matches “{ask.q.trim()}”.</p>
              <p className="mt-2 font-serif text-[17px] leading-[1.45] text-muted">
                Every word has to match. Try fewer or different words: a place, a person or an organisation usually works best.
                {filtersOn && ' Your filters may be hiding results.'}
              </p>
              {filtersOn && (
                <button type="button" onClick={() => set({ desk: '', when: 'any', outlet: '' })} className="mt-4 rounded-full border border-ink px-4 py-2 text-[14px] font-semibold hover:bg-ink hover:text-white">
                  Clear filters
                </button>
              )}
            </div>
            <TrendChips go={go} pool={pool} className="mt-7" />
            {!readOn && pool.length > 0 && (
              <section aria-labelledby="meanwhile" className="mt-10">
                <h2 id="meanwhile" className="text-[19px] font-bold tracking-[-0.02em]">In the news now</h2>
                <NotOurs small className="mt-1" />
                <ul className="mt-4 grid gap-x-6 gap-y-6 sm:grid-cols-3">
                  {pool.filter((h) => h.image).slice(0, 6).map((h, i) => <Rise key={h.id} i={i}><PicCard h={h} /></Rise>)}
                </ul>
              </section>
            )}
          </div>
        )}

        {stories.length > 0 && (
          <section aria-labelledby="our-results" className="mt-5">
            <h2 id="our-results" className="flex items-center gap-2 text-[13px] font-semibold"><OursMark /> MirrorActu reporting</h2>
            <ol className="mt-1">
              {stories.map((s) => (
                <li key={s.id} className="border-b border-rule">
                  <Link data-result to={s.path} onClick={remember} className="group block py-4 outline-none focus-visible:bg-paper">
                    <span className="flex items-center gap-2.5 text-[12.5px] font-semibold">
                      <OursMark />
                      {s.cat && isDesk(s.cat) && <span>{categoryName(s.cat)}</span>}
                      <span className="font-normal tabular-nums text-muted">{new Date(`${s.date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                    </span>
                    <Marked text={s.titleHl} className="mt-1 block text-[22px] font-bold leading-[1.15] tracking-[-0.02em] decoration-signal decoration-2 underline-offset-4 group-hover:underline" />
                    {s.snippet && <Marked text={s.snippet} className="mt-1.5 line-clamp-2 font-serif text-[16px] leading-[1.45] text-muted" />}
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}

        {top && (
          <section aria-labelledby="other-results" className={twMerge('mt-5 transition-opacity duration-200', live.loading && 'opacity-60')}>
            <h2 id="other-results" className="sr-only">From other outlets</h2>
            <NotOurs small />
            <div className="mt-4">
              <Rise as="div" i={0} key={top.lead.id}>
                <TopResult g={top} desk={deskName(top.lead)} onOpen={remember} />
              </Rise>
            </div>
            {firstCards.length > 0 && (
              <ol className="mt-7 grid gap-x-7 gap-y-5 border-t border-rule pt-5 sm:grid-cols-2 sm:gap-y-7">
                {firstCards.map((g, i) => <Rise key={g.lead.id} i={i + 1}><GroupCard g={g} desk={deskName(g.lead)} onOpen={remember} /></Rise>)}
              </ol>
            )}
            <PictureStrip items={pictures} onOpen={remember} />
            {moreCards.length > 0 && (
              <ol className="mt-7 grid gap-x-7 gap-y-5 border-t border-rule pt-5 sm:grid-cols-2 sm:gap-y-7">
                {moreCards.map((g, i) => <Rise key={g.lead.id} i={i}><GroupCard g={g} desk={deskName(g.lead)} onOpen={remember} /></Rise>)}
              </ol>
            )}
            <div ref={footRef} className="mt-8 flex items-center gap-4">
              {a?.next ? (
                <button type="button" onClick={live.loadMore} disabled={live.more} className="inline-flex items-center gap-2 rounded-full border border-ink px-5 py-2.5 text-[14.5px] font-semibold transition-colors hover:bg-ink hover:text-white disabled:opacity-60">
                  {live.more && <Loader2 className="size-4 motion-safe:animate-spin" />} {live.more ? 'Loading' : 'Load more'}
                </button>
              ) : (
                items.length > 6 && <p className="text-[13px] text-muted">That is everything we have kept that matches.</p>
              )}
            </div>
          </section>
        )}

        {readOn && <ReadOn related={readOn} go={go} onOpen={remember} pool={pool} className={twMerge(none ? 'mt-10' : 'mt-12', 'transition-opacity duration-200', live.loading && 'opacity-60')} />}
      </div>

      <aside aria-label="More to search" className="min-w-0 lg:pt-1">
        <Side go={go} pool={pool} short={!!readOn} />
      </aside>
    </div>
  )
}

/* ---------- Before anything is typed ---------- */

/** How many of the latest headlines show at first, and how many each further step adds (three rows of three). */
const LATEST_STEP = 9

function Start({ recent, clearRecent, go, latest, pool }: { recent: string[]; clearRecent: () => void; go: (q: string) => void; latest: Headline[]; pool: Headline[] }) {
  const tops = useDeskTops()
  const [country] = useEdition()
  // The latest headlines: three rows first, then the rest of what the edition sent, three rows at a time, by themselves.
  const [shown, setShown] = useState(LATEST_STEP)
  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = moreRef.current
    if (!el || shown >= latest.length || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setShown((n) => n + LATEST_STEP), { rootMargin: '500px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [shown, latest.length])
  return (
    <div className="grid gap-x-12 gap-y-9 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        {recent.length > 0 && (
          <section aria-labelledby="recent" className="mb-8">
            <div className="flex items-center justify-between">
              <h2 id="recent" className="flex items-center gap-2 text-[13px] font-semibold"><Clock className="size-4 text-muted" /> Your recent searches</h2>
              <button type="button" onClick={clearRecent} className="text-[12.5px] text-muted underline underline-offset-2 hover:text-ink">Clear</button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">{recent.map((r) => <QueryChip key={r} q={r} h={match(r, pool)} go={go} />)}</div>
          </section>
        )}

        <TrendChips go={go} pool={pool} className="mb-9 lg:hidden" />
        <section aria-labelledby="by-desk">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="by-desk" className="text-[22px] font-bold tracking-[-0.02em]">Browse a desk</h2>
            <p className="text-[13px] text-muted">Each desk’s newest headline from other outlets</p>
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            {CATEGORIES.map((c, i) => {
              const list = tops?.desks[c.id]?.items ?? []
              const top = list.find((h) => h.image) ?? list[0]
              return <Rise key={c.id} i={i}><DeskTile name={c.name} h={top} to={sectionPath(c.id)} /></Rise>
            })}
          </ul>
        </section>

        {latest.length > 0 && (
          <section aria-labelledby="latest" className="mt-9">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="latest" className="flex items-center gap-2.5 text-[22px] font-bold tracking-[-0.02em]"><LiveDot /> Latest {country.code !== 'INT' ? `for ${country.name}` : 'headlines'}</h2>
              <Link to="/live" className="text-[14px] font-semibold underline decoration-signal decoration-2 underline-offset-4">All live updates</Link>
            </div>
            <NotOurs small className="mt-1.5" />
            <ul className="mt-5 grid gap-x-6 gap-y-5 border-t border-rule pt-5 sm:grid-cols-3 sm:gap-y-8 sm:border-t-0 sm:pt-0">
              {latest.slice(0, shown).map((h, i) => <Rise key={h.id} i={i % LATEST_STEP} className="border-b border-rule pb-5 last:border-b-0 sm:border-b-0 sm:pb-0"><PicCard h={h} /></Rise>)}
            </ul>
            {/* The rest of what is loaded comes in rows as the reader nears the end of the list. */}
            {shown < latest.length && <div ref={moreRef} aria-hidden="true" className="h-px" />}
          </section>
        )}
      </div>
      <aside aria-label="What people search for" className="min-w-0">
        <Side go={go} pool={pool} />
      </aside>
    </div>
  )
}

/** The rail: what MirrorActu readers search for now, and what Google shows is rising. Each starts a search. */
function Side({ go, pool, short = false }: { go: (q: string) => void; pool: Headline[]; short?: boolean }) {
  // Beside a short answer the rail stays short too, so it never outweighs the results.
  const max = short ? 5 : 8
  const popular = usePopular()
  const google = useGoogleTrends()
  return (
    <div className="space-y-8 lg:sticky lg:top-28 xl:top-[calc(112px+var(--head-x))]">
      {popular.length > 0 && (
        <section aria-labelledby="popular">
          <h2 id="popular" className="flex items-center gap-2 text-[13px] font-semibold"><OursMark /> Searched on MirrorActu now</h2>
          <ol className="mt-2 border-t border-ink">
            {popular.slice(0, max).map((p, i) => (
              <li key={p.q} className="border-b border-rule">
                <RailRow n={i + 1} h={match(p.q, pool)} onClick={() => go(p.q)}>
                  <span className="block truncate text-[15.5px] font-semibold capitalize decoration-signal decoration-2 underline-offset-4 group-hover:underline">{p.q}</span>
                </RailRow>
              </li>
            ))}
          </ol>
        </section>
      )}
      {google.items.length > 0 && (
        <section aria-labelledby="rising">
          <h2 id="rising" className="flex items-center gap-2 text-[13px] font-semibold"><OtherMark /> Rising on Google {google.place ? `in ${google.place}` : ''}</h2>
          <ol className="mt-2 border-t border-ink">
            {google.items.slice(0, max).map((t, i) => (
              <li key={t.title} className="border-b border-rule">
                <RailRow n={i + 1} h={match(t.title, pool)} onClick={() => go(t.title)}>
                  <span className="block truncate text-[15.5px] font-semibold decoration-signal decoration-2 underline-offset-4 group-hover:underline" translate="no">{t.title}</span>
                  {t.note && <span className="block truncate text-[12px] text-muted">{t.note}</span>}
                </RailRow>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[12px] text-muted">From <a href={google.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-2">{google.credit.name}</a>{`${google.at ? ` (updated ${ago(google.at)})` : ''}. Tap one to search our headlines for it.`}</p>
        </section>
      )}
    </div>
  )
}

/** A ranked suggestion in the rail, with a small picture from a matching headline when there is one. */
function RailRow({ n, h, onClick, children }: { n: number; h?: Headline; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" data-result onClick={onClick} className="group grid w-full grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-2 py-2.5 text-left outline-none focus-visible:bg-paper">
      <span className="text-[12.5px] font-semibold tabular-nums text-muted">{n}</span>
      <span className="min-w-0">{children}</span>
      {h?.image ? (
        <span className="relative size-10 overflow-hidden rounded-[3px] bg-paper-2">
          <img src={h.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.parentElement!.style.display = 'none')} className="size-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-110" />
        </span>
      ) : <span />}
    </button>
  )
}

/** Google's trending searches for the reader's country, else their region, else the world. */
function useGoogleTrends() {
  const levels = useWebTrends()
  return useMemo(() => {
    for (const l of levels) {
      const list = l.lists.find((x) => x.source === 'google' && x.items.length)
      if (list) return { items: list.items, place: l.level === 'global' ? '' : l.name, credit: list.credit, at: list.fetchedAt }
    }
    return { items: [] as { title: string; note: string }[], place: '', credit: { name: '', url: '' }, at: null as string | null }
  }, [levels])
}

/** A headline with a picture whose title has every word of the query, for a small picture beside a suggested search. */
function match(q: string, pool: Headline[]): Headline | undefined {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)
  if (!words.length) return undefined
  return pool.find((h) => h.image && words.every((w) => h.title.toLowerCase().includes(w)))
}

function TrendChips({ go, pool, className }: { go: (q: string) => void; pool: Headline[]; className?: string }) {
  const google = useGoogleTrends()
  const popular = usePopular()
  const chips = [...popular.map((p) => p.q), ...google.items.map((t) => t.title)].filter((v, i, all) => all.indexOf(v) === i).slice(0, 10)
  if (!chips.length) return null
  return (
    <div className={className}>
      <p className="text-[13px] font-semibold">People are searching for</p>
      <div className="mt-2.5 flex flex-wrap gap-2">{chips.map((c) => <QueryChip key={c} q={c} h={match(c, pool)} go={go} />)}</div>
    </div>
  )
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="mr-1.5 w-14 flex-none font-semibold text-mirror lg:w-auto">{label}</span>
      {children}
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/20 px-3 py-1 text-[13px] text-mirror-light transition-colors hover:border-white hover:text-white aria-pressed:border-signal aria-pressed:bg-signal aria-pressed:font-semibold aria-pressed:text-ink">
      {children}
    </button>
  )
}

function HeroButton({ label, pressed, badge, className, children, ...rest }: { label: string; pressed?: boolean; badge?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={twMerge('relative flex size-11 flex-none items-center justify-center rounded-full text-mirror-light transition-colors duration-150 hover:bg-white/10 hover:text-white aria-pressed:bg-white aria-pressed:text-ink', className)}
      {...rest}
    >
      {children}
      {badge && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-signal ring-2 ring-ink" />}
    </button>
  )
}

/** Search by voice, where the browser supports it. Hidden elsewhere. */
function VoiceButton({ onText }: { onText: (text: string) => void }) {
  const [listening, setListening] = useState(false)
  const rec = useRef<any>(null)
  const Recognition = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null
  useEffect(() => () => rec.current?.abort?.(), [])
  if (!Recognition) return null
  const toggle = () => {
    if (listening) return rec.current?.stop()
    const r = new Recognition()
    rec.current = r
    r.lang = navigator.language || 'en-GB'
    r.interimResults = true
    r.onresult = (e: any) => onText([...e.results].map((x: any) => x[0].transcript).join(' '))
    r.onend = () => setListening(false)
    r.onerror = () => setListening(false)
    setListening(true)
    r.start()
  }
  return (
    <HeroButton label={listening ? 'Stop listening' : 'Search by voice'} pressed={listening} onClick={toggle} className="hidden sm:flex">
      <Mic className={twMerge('size-5', listening && 'motion-safe:animate-pulse')} />
    </HeroButton>
  )
}

