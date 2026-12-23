import React, { useEffect, useMemo, useRef, useState } from 'react'
import { m as motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Loader2, Search, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

import { OutletIcon } from '@/components/feed/Headlines'
import { OursMark } from '@/components/story/StoryParts'
import { ApiError, api, apiOnline } from '@/lib/api'
import { Headline, newsPath, withoutHidden } from '@/live/headlines'
import { useHiddenOutlets } from '@/lib/store'

import { groupResults } from './cluster'
import { Marked, Pic, Stack, When } from './SearchVisuals'

type Hit = Headline & { titleHl: string; snippet: string | null; desks: string[] }
type StoryHit = { id: string; path: string; title: string; titleHl: string; cat: string | null; date: string }
type Answer = { q: string; fuzzy: boolean; stories: StoryHit[]; items: Hit[]; total?: number | null; next: string | null }

const searchPath = (q: string) => `/search?q=${encodeURIComponent(q.trim())}`
const countText = (n: number) => (n >= 3000 ? '3,000+' : n.toLocaleString('en'))

/** The server search (GET /api/v1/search), as you type: the first page only. */
function useQuick(q: string) {
  const [state, setState] = useState<{ q: string; answer: Answer | null; loading: boolean; error: string | null }>({ q: '', answer: null, loading: false, error: null })
  useEffect(() => {
    const ask = q.trim()
    if (ask.length < 2) return setState({ q: ask, answer: null, loading: false, error: null })
    setState((s) => ({ ...s, q: ask, loading: true, error: null }))
    let gone = false
    const t = window.setTimeout(() => {
      ;(apiOnline ? api<Answer>(`/search?q=${encodeURIComponent(ask)}`) : Promise.reject(new ApiError('offline', 0)))
        .then((answer) => !gone && setState({ q: ask, answer, loading: false, error: null }))
        .catch(() => !gone && setState({ q: ask, answer: null, loading: false, error: 'Search is not answering just now. Try again in a moment.' }))
    }, 200)
    return () => {
      gone = true
      window.clearTimeout(t)
    }
  }, [q])
  return state
}

/** "Searched on MirrorActu now": only searches three or more people made today. */
function usePopular() {
  const [items, setItems] = useState<{ q: string }[]>([])
  useEffect(() => {
    if (apiOnline) api<{ items: { q: string }[] }>('/search/popular').then((d) => setItems((d.items ?? []).slice(0, 8))).catch(() => {})
  }, [])
  return items
}

/**
 * The search that drops from the masthead: the same search as the /search page (our stories and
 * every headline we keep), its first results with pictures, the true total, and a way to the full page.
 */
export function QuickSearch({ query, onQuery, onClose }: { query: string; onQuery: (q: string) => void; onClose: () => void }) {
  const navigate = useNavigate()
  const still = useReducedMotion()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [hidden] = useHiddenOutlets()
  const live = useQuick(query)
  const popular = usePopular()
  const typed = query.trim().length >= 2
  const a = live.q === query.trim() ? live.answer : null
  const items = useMemo(() => withoutHidden(a?.items ?? [], hidden), [a, hidden.join('|')])
  const groups = useMemo(() => groupResults(items, query).slice(0, 6), [items, query])
  const stories = (a?.stories ?? []).slice(0, 3)
  const total = a ? (a.total ?? items.length + (a.stories?.length ?? 0)) : 0

  useEffect(() => input.current?.focus(), [])

  const openAll = () => {
    if (!typed) return
    onClose()
    navigate(searchPath(query))
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const links = [...(list.current?.querySelectorAll<HTMLElement>('[data-quick]') ?? [])]
    const at = links.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown' && links.length) {
      e.preventDefault()
      links[Math.min(at + 1, links.length - 1)].focus()
    } else if (e.key === 'ArrowUp' && at >= 0) {
      e.preventDefault()
      if (at === 0) input.current?.focus()
      else links[at - 1].focus()
    } else if (e.key === 'Enter' && document.activeElement === input.current) {
      e.preventDefault()
      openAll()
    }
  }
  const rise = (i: number) => (still ? {} : { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.22, delay: i * 0.035, ease: [0.23, 1, 0.32, 1] as const } })

  return (
    <div onKeyDown={onKeyDown}>
      <div className="flex items-center gap-3 border-b-2 border-ink pb-3">
        {live.loading ? <Loader2 aria-hidden="true" className="size-6 flex-none text-signal motion-safe:animate-spin" /> : <Search aria-hidden="true" className="size-6 flex-none text-signal" />}
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search the news"
          aria-label="Search MirrorActu and headlines from other outlets"
          enterKeyHint="search"
          className="min-w-0 flex-1 bg-transparent text-[clamp(24px,3.4vw,36px)] font-extrabold tracking-[-0.03em] text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" onClick={() => (onQuery(''), input.current?.focus())} aria-label="Clear" className="grid size-10 flex-none place-items-center rounded-full text-muted hover:bg-paper hover:text-ink">
            <X className="size-5" />
          </button>
        )}
        {/* Phones have no Escape key, and with results the panel fills the screen: a plain way out. */}
        <button type="button" onClick={onClose} className="-mr-1.5 min-h-11 flex-none px-1.5 text-[15px] font-semibold text-ink sm:hidden">Cancel</button>
        <button type="button" onClick={onClose} className="hidden rounded-full border border-ink px-3.5 py-1.5 text-sm font-semibold hover:bg-ink hover:text-white sm:block">
          Close <kbd className="ml-1 font-mono text-[11px] font-normal text-muted">esc</kbd>
        </button>
      </div>

      <div ref={list} className="pt-4" aria-live="polite">
        {!typed ? (
          <div>
            <p className="text-[14px] text-muted">Our stories and every headline from the outlets we follow, newest first. Press Enter for the full results page.</p>
            {popular.length > 0 && (
              <>
                <p className="mb-2 mt-5 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">Searched on MirrorActu now</p>
                <div className="flex flex-wrap gap-2">
                  {popular.map((p) => (
                    <button key={p.q} data-quick type="button" onClick={() => onQuery(p.q)} className="min-h-10 rounded-full px-3.5 py-1.5 text-[14px] font-medium ring-1 ring-inset ring-rule transition-colors hover:ring-ink">
                      {p.q}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : live.error ? (
          <p className="border-l-[3px] border-signal bg-paper p-3 text-[15px]">{live.error}</p>
        ) : !a ? (
          <ul className="grid gap-3" aria-label="Searching">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex gap-4">
                <span className="aspect-[4/3] w-24 flex-none animate-pulse rounded-[6px] bg-paper sm:w-32" />
                <span className="flex-1 space-y-2 pt-1"><span className="block h-3 w-1/3 animate-pulse rounded bg-paper" /><span className="block h-4 w-4/5 animate-pulse rounded bg-paper" /><span className="block h-4 w-3/5 animate-pulse rounded bg-paper" /></span>
              </li>
            ))}
          </ul>
        ) : !total ? (
          <p className="text-[15px] text-muted">Nothing matches <b className="text-ink">“{query.trim()}”</b>. Try fewer or different words.</p>
        ) : (
          <>
            <p className="mb-3 text-[14px] text-muted">
              {a.fuzzy ? 'No exact matches. Close matches for ' : <><b className="tabular-nums text-ink">{countText(total)}</b> {total === 1 ? 'result' : 'results'} for </>}
              <b className="text-ink">“{query.trim()}”</b>
            </p>
            <ul className="divide-y divide-rule">
              {stories.map((s, i) => (
                <motion.li key={s.id} {...rise(i)}>
                  <Link data-quick to={s.path} onClick={onClose} className="group flex gap-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-signal">
                    <span className="min-w-0">
                      <span className="mb-1 flex items-center gap-1.5 text-[12.5px] text-muted"><OursMark /> MirrorActu</span>
                      <span className="block text-[17px] font-semibold leading-[1.25] group-hover:underline"><Marked text={s.titleHl} /></span>
                    </span>
                  </Link>
                </motion.li>
              ))}
              {groups.map((g, i) => (
                <motion.li key={g.lead.id} {...rise(i + stories.length)}>
                  <Link data-quick to={newsPath(g.lead.id)} onClick={onClose} className="group flex gap-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-signal">
                    <Pic h={g.lead} ratio="aspect-[4/3]" credit={false} mark="sm" className="w-24 flex-none rounded-[6px] sm:w-32" />
                    <span className="min-w-0 flex-1">
                      <span className="mb-1 flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted">
                        <OutletIcon h={g.lead} size={14} />
                        <span className="truncate font-semibold text-ink">{g.lead.source.name}</span>
                        <When iso={g.lead.publishedAt} className="whitespace-nowrap" />
                      </span>
                      <span className="line-clamp-2 text-[16.5px] font-semibold leading-[1.25] group-hover:underline sm:text-[17px]"><Marked text={g.lead.titleHl} /></span>
                      {g.more.length > 0 && (
                        <span className="mt-1.5 flex items-center gap-2 text-[12.5px] font-medium text-muted">
                          <Stack items={[g.lead, ...g.more]} max={4} size={16} /> Reported by {g.more.length + 1} outlets
                        </span>
                      )}
                    </span>
                  </Link>
                </motion.li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-muted">
              <b className="font-semibold text-ink">Not MirrorActu reporting.</b> Headlines from other outlets, as they published them.
            </p>
            <button data-quick type="button" onClick={openAll} className="group mt-4 flex w-full items-center justify-between rounded-full bg-ink px-5 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-ink/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal">
              See all {countText(total)} {total === 1 ? 'result' : 'results'}, with filters
              <ArrowRight aria-hidden="true" className="size-5 transition-transform group-hover:translate-x-1" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
