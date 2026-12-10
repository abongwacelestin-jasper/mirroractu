import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clock, Loader2, Mic, Search, SlidersHorizontal, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { AdSlot } from '@/components/ads/AdSlot'
import { HeadlineImage, NotOurs, OutLink, OutletIcon, OtherMark, shortAgo } from '@/components/feed/Headlines'
import { OursMark } from '@/components/story/StoryParts'
import { Container, LiveDot } from '@/components/ui'
import { CATEGORIES, categoryName, CategoryId, sectionPath, storyPath } from '@/data'
import { getCountry } from '@/data/countries'
import { ApiError, api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { DEFAULT_FILTERS, runSearch, termsOf } from '@/lib/search'
import { useHiddenOutlets, useStoredValue } from '@/lib/store'
import { useSearchTracking } from '@/lib/track'
import { Headline, newsPath, useDeskTops, useHeadlines, withoutHidden } from '@/live/headlines'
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
type Answer = { q: string; fuzzy: boolean; stories: StoryHit[]; items: ItemHit[]; outlets: { name: string; n: number }[]; next: string | null }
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

/* ---------- Pieces ---------- */

/** Many outlets start their summary with the headline again: leave that out of the snippet. */
function withoutTitle(snippet: string | null, title: string) {
  if (!snippet) return null
  const plain = snippet.replace(/[\u27e6\u27e7]/g, '')
  const t = title.trim()
  if (!plain.toLowerCase().startsWith(t.toLowerCase())) return snippet
  // Walk the marked text past as many plain characters as the title has.
  let seen = 0
  let i = 0
  while (i < snippet.length && seen < t.length) {
    if (snippet[i] !== '\u27e6' && snippet[i] !== '\u27e7') seen++
    i++
  }
  const open = (snippet.slice(0, i).match(/\u27e6/g) ?? []).length > (snippet.slice(0, i).match(/\u27e7/g) ?? []).length
  let tail = snippet.slice(i)
  if (open && tail.startsWith('\u27e7')) tail = tail.slice(1)
  else if (open) tail = '\u27e6' + tail
  const rest = tail.replace(/^[\s\-–—:|.]+/, '')
  return rest.replace(/[\u27e6\u27e7]/g, '').trim().length > 20 ? rest.trim() : null
}

/** Text with ⟦matched⟧ words, as a highlighter would mark them. */
function Marked({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/[⟦⟧]/)
  return (
    <span className={className}>
      {parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded-[2px] bg-transparent bg-[linear-gradient(transparent_58%,rgb(255_90_54/0.28)_58%)] text-inherit">{p}</mark> : <React.Fragment key={i}>{p}</React.Fragment>))}
    </span>
  )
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
  const navigate = useNavigate()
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
      <h1 className="sr-only">Search MirrorActu</h1>
      {/* The box, as the page's headline */}
      <section className="relative bg-ink text-white">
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

      <Container className="max-w-[1180px] pb-14 pt-5 sm:pt-6">
        <p id="search-status" aria-live="polite" className="sr-only">
          {typed ? (live.loading ? 'Searching' : found ? `${found}${live.answer?.next ? ' or more' : ''} results for ${ask.q}` : `Nothing matches ${ask.q}`) : ''}
        </p>
        {typed ? (
          <Results ask={ask} live={live} items={items} stories={stories} filtersOn={filtersOn} set={set} go={go} remember={remember} footRef={foot} />
        ) : (
          <Start recent={recent} clearRecent={() => setRecentRaw('[]')} go={go} openDesk={(id) => navigate(sectionPath(id))} />
        )}
        <AdSlot format="leaderboard" slot={0} placement="the foot of the search results page" className="mt-12" />
      </Container>
    </div>
  )
}

/* ---------- Results ---------- */

function Results({ ask, live, items, stories, filtersOn, set, go, remember, footRef }: {
  ask: Ask
  live: ReturnType<typeof useSiteSearch>
  items: ItemHit[]
  stories: StoryHit[]
  filtersOn: boolean
  set: (p: Partial<Ask>) => void
  go: (q: string) => void
  remember: () => void
  footRef: React.RefObject<HTMLDivElement>
}) {
  const a = live.answer
  const none = !!a && !live.loading && !items.length && !stories.length
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
          <p className="text-[14px] text-muted">
            {live.loading && !a ? (
              <span className="inline-flex items-center gap-2"><Loader2 className="size-4 motion-safe:animate-spin" /> Searching</span>
            ) : none ? (
              <>No results for <b className="text-ink">“{ask.q.trim()}”</b></>
            ) : a?.fuzzy ? (
              <>No exact matches. Close matches for <b className="text-ink">“{ask.q.trim()}”</b></>
            ) : (
              <>
                <b className="tabular-nums text-ink">{items.length + stories.length}{a?.next ? '+' : ''}</b> results for <b className="text-ink">“{ask.q.trim()}”</b>
                {filtersOn && <span> with filters</span>}
              </>
            )}
          </p>
          <div role="radiogroup" aria-label="Order" className="flex rounded-full border border-rule p-0.5 text-[13px] font-semibold">
            {(['relevance', 'newest'] as Sort[]).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={ask.sort === s} onClick={() => set({ sort: s })} className="rounded-full px-3 py-1 text-muted transition-colors hover:text-ink aria-checked:bg-ink aria-checked:text-white">
                {s === 'relevance' ? 'Best match' : 'Newest'}
              </button>
            ))}
          </div>
        </div>

        {live.error && <p className="mt-4 border-l-[3px] border-signal bg-paper p-4 text-[15px]">{live.error}</p>}

        {none && (
          <div className="mt-6 max-w-[56ch]">
            <p className="text-[22px] font-bold tracking-[-0.02em]">Try fewer or different words.</p>
            <p className="mt-2 font-serif text-[17px] leading-[1.45] text-muted">
              Every word has to match. A place, a person or an organisation usually works best.
              {filtersOn && ' Your filters may be hiding results.'}
            </p>
            {filtersOn && (
              <button type="button" onClick={() => set({ desk: '', when: 'any', outlet: '' })} className="mt-4 rounded-full border border-ink px-4 py-2 text-[14px] font-semibold hover:bg-ink hover:text-white">
                Clear filters
              </button>
            )}
            <TrendChips go={go} className="mt-6 lg:hidden" />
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

        {items.length > 0 && (
          <section aria-labelledby="other-results" className="mt-5">
            <h2 id="other-results" className="sr-only">From other outlets</h2>
            <NotOurs small />
            <ol className={twMerge('mt-1 transition-opacity duration-200', live.loading && 'opacity-60')}>
              {items.map((h, i) => <ResultRow key={h.id} h={h} first={i === 0 && ask.sort === 'relevance' && !a?.fuzzy} onOpen={remember} />)}
            </ol>
            <div ref={footRef} className="mt-6 flex items-center gap-4">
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
      </div>

      <aside aria-label="More to search" className="min-w-0 lg:pt-1">
        <Side go={go} />
      </aside>
    </div>
  )
}

/** One headline from another outlet: when, the headline with its matches marked, the outlet's own summary, the outlet. */
function ResultRow({ h, first, onOpen }: { h: ItemHit; first: boolean; onOpen: () => void }) {
  const place = h.country && h.country !== 'INT' ? getCountry(h.country) : null
  const desk = h.desks.find(isDesk)
  const pic = !!h.image
  const snippet = withoutTitle(h.snippet, h.title)
  return (
    <li className="border-b border-rule">
      <div className={twMerge('grid gap-x-4 py-4 sm:gap-x-5', pic ? (first ? 'grid-cols-[minmax(0,1fr)_112px] sm:grid-cols-[minmax(0,1fr)_200px]' : 'grid-cols-[minmax(0,1fr)_84px] sm:grid-cols-[minmax(0,1fr)_120px]') : '')}>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted">
            <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
              <OutletIcon h={h} size={15} />
              <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
            </span>
            {desk && <span>{categoryName(desk)}</span>}
            {place && <span>{place.name}</span>}
            {h.publishedAt && <time dateTime={h.publishedAt} className="tabular-nums" title={new Date(h.publishedAt).toLocaleString('en-GB')}>{Date.now() - new Date(h.publishedAt).getTime() < 7 * 86400000 ? ago(h.publishedAt) : new Date(h.publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</time>}
            <OutLink h={h} />
          </p>
          <Link data-result to={newsPath(h.id)} onClick={onOpen} className="group mt-1 block outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-4" lang={h.lang ?? undefined}>
            <Marked text={h.titleHl} className={twMerge('block font-semibold tracking-[-0.015em] decoration-signal decoration-2 underline-offset-4 group-hover:underline', first ? 'text-[24px] font-bold leading-[1.12] sm:text-[28px]' : 'text-[18px] leading-[1.25] sm:text-[19px]')} />
          </Link>
          {snippet && <Marked text={snippet} className={twMerge('mt-1.5 font-serif leading-[1.45] text-muted', first ? 'line-clamp-3 text-[17px]' : 'line-clamp-2 text-[15.5px]')} />}
        </div>
        {pic && (
          <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="block self-start">
            <HeadlineImage h={h} ratio={first ? 'aspect-[4/3]' : 'aspect-square'} small credit={false} />
          </Link>
        )}
      </div>
    </li>
  )
}

/* ---------- Before anything is typed ---------- */

function Start({ recent, clearRecent, go, openDesk }: { recent: string[]; clearRecent: () => void; go: (q: string) => void; openDesk: (id: CategoryId) => void }) {
  const latest = useHeadlines(undefined, 12)
  const tops = useDeskTops()
  const [country] = useEdition()
  const fresh = (latest?.items ?? []).slice(0, 8)
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        {recent.length > 0 && (
          <section aria-labelledby="recent" className="mb-8">
            <div className="flex items-center justify-between">
              <h2 id="recent" className="flex items-center gap-2 text-[13px] font-semibold"><Clock className="size-4 text-muted" /> Your recent searches</h2>
              <button type="button" onClick={clearRecent} className="text-[12.5px] text-muted underline underline-offset-2 hover:text-ink">Clear</button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">{recent.map((r) => <QueryChip key={r} q={r} go={go} />)}</div>
          </section>
        )}

        <TrendChips go={go} className="mb-8 lg:hidden" />
        <section aria-labelledby="by-desk">
          <h2 id="by-desk" className="text-[22px] font-bold tracking-[-0.02em]">Browse a desk</h2>
          <p className="mt-1 text-[14px] text-muted">Each desk’s newest headline from the outlets we follow.</p>
          <ul className="mt-4 grid border-t border-ink sm:grid-cols-2">
            {CATEGORIES.map((c) => {
              const top = tops?.desks[c.id]?.items[0]
              return (
                <li key={c.id} className="border-b border-rule sm:odd:border-r sm:odd:pr-5 sm:even:pl-5">
                  <button type="button" onClick={() => openDesk(c.id)} className="group block w-full py-3.5 text-left outline-none focus-visible:bg-paper">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-[17px] font-bold tracking-[-0.015em] decoration-signal decoration-2 underline-offset-4 group-hover:underline">{c.name}</span>
                      {top?.publishedAt && <span className="text-[12px] tabular-nums text-muted">{shortAgo(top.publishedAt)}</span>}
                    </span>
                    <span className="mt-0.5 line-clamp-1 text-[14px] text-muted" lang={top?.lang ?? undefined}>{top ? top.title : c.blurb}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        {fresh.length > 0 && (
          <section aria-labelledby="latest" className="mt-10">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="latest" className="flex items-center gap-2.5 text-[22px] font-bold tracking-[-0.02em]"><LiveDot /> Latest {country.code !== 'INT' ? `for ${country.name}` : 'headlines'}</h2>
              <Link to="/live" className="text-[14px] font-semibold underline decoration-signal decoration-2 underline-offset-4">All live updates</Link>
            </div>
            <NotOurs small className="mt-1.5" />
            <ol className="mt-2 grid gap-x-8 sm:grid-cols-2">
              {fresh.map((h) => (
                <li key={h.id} className="grid grid-cols-[38px_minmax(0,1fr)] gap-x-2 border-b border-rule py-3">
                  <time dateTime={h.publishedAt ?? undefined} className="pt-[3px] text-[12.5px] font-semibold tabular-nums text-muted">{h.publishedAt ? shortAgo(h.publishedAt) : ''}</time>
                  <span className="min-w-0">
                    <Link data-result to={newsPath(h.id)} className="text-[15.5px] font-semibold leading-[1.28] tracking-[-0.008em] decoration-signal decoration-2 underline-offset-4 outline-none hover:underline focus-visible:underline" lang={h.lang ?? undefined}>{h.title}</Link>
                    <span className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted"><OutletIcon h={h} size={13} /><span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span></span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      <aside aria-label="What people search for" className="min-w-0">
        <Side go={go} />
      </aside>
    </div>
  )
}

/** The rail: what MirrorActu readers search for now, and what Google shows is rising. Each starts a search. */
function Side({ go }: { go: (q: string) => void }) {
  const popular = usePopular()
  const google = useGoogleTrends()
  return (
    <div className="space-y-8 lg:sticky lg:top-28">
      {popular.length > 0 && (
        <section aria-labelledby="popular">
          <h2 id="popular" className="flex items-center gap-2 text-[13px] font-semibold"><OursMark /> Searched on MirrorActu now</h2>
          <ol className="mt-2 border-t border-ink">
            {popular.slice(0, 8).map((p, i) => (
              <li key={p.q} className="border-b border-rule">
                <button type="button" data-result onClick={() => go(p.q)} className="group grid w-full grid-cols-[22px_minmax(0,1fr)] items-baseline gap-2 py-2.5 text-left outline-none focus-visible:bg-paper">
                  <span className="text-[12.5px] font-semibold tabular-nums text-muted">{i + 1}</span>
                  <span className="truncate text-[15.5px] font-semibold capitalize decoration-signal decoration-2 underline-offset-4 group-hover:underline">{p.q}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {google.items.length > 0 && (
        <section aria-labelledby="rising">
          <h2 id="rising" className="flex items-center gap-2 text-[13px] font-semibold"><OtherMark /> Rising on Google {google.place ? `in ${google.place}` : ''}</h2>
          <ol className="mt-2 border-t border-ink">
            {google.items.slice(0, 8).map((t, i) => (
              <li key={t.title} className="border-b border-rule">
                <button type="button" data-result onClick={() => go(t.title)} className="group grid w-full grid-cols-[22px_minmax(0,1fr)] items-baseline gap-2 py-2.5 text-left outline-none focus-visible:bg-paper">
                  <span className="text-[12.5px] font-semibold tabular-nums text-muted">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15.5px] font-semibold decoration-signal decoration-2 underline-offset-4 group-hover:underline" translate="no">{t.title}</span>
                    {t.note && <span className="block truncate text-[12px] text-muted">{t.note}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[12px] text-muted">From <a href={google.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-2">{google.credit.name}</a>{google.at ? `, updated ${ago(google.at)}` : ''}. Tap one to search our headlines for it.</p>
        </section>
      )}
    </div>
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

function TrendChips({ go, className }: { go: (q: string) => void; className?: string }) {
  const google = useGoogleTrends()
  const popular = usePopular()
  const chips = [...popular.map((p) => p.q), ...google.items.map((t) => t.title)].filter((v, i, all) => all.indexOf(v) === i).slice(0, 8)
  if (!chips.length) return null
  return (
    <div className={className}>
      <p className="text-[13px] font-semibold">People are searching for</p>
      <div className="mt-2 flex flex-wrap gap-2">{chips.map((c) => <QueryChip key={c} q={c} go={go} />)}</div>
    </div>
  )
}

function QueryChip({ q, go }: { q: string; go: (q: string) => void }) {
  return (
    <button type="button" onClick={() => go(q)} title={q} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-rule-strong px-3.5 py-1.5 text-[14px] transition-colors hover:border-ink">
      <Search aria-hidden="true" className="size-3.5 flex-none text-muted" /> <span className="truncate">{q}</span>
    </button>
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

