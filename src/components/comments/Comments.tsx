/**
 * The discussion under a page: one of our stories (/story/:slug) or a headline from another
 * outlet (/news/:id). The same component, the same rules, the same moderation.
 *
 *  - Real threads: replies to replies, drawn as a tree. Each level hangs off a thread line that
 *    collapses its branch when clicked. Up to 5 levels show on wide screens and 3 on phones;
 *    deeper replies open in a thread view ("Continue this thread").
 *  - Every comment has a permalink: the page's address with ?c=<id>#c<id>. Opened, it shows that
 *    comment highlighted, with the comments it answers above it and its replies below, and a
 *    way back to the full discussion. Those addresses are never indexed (lib/meta.ts, server seo.ts).
 *  - Sort: Top (likes, then replies), Newest, Oldest. Likes are one per signed-in reader.
 *  - A comment the API's automatic filter lets through is published at once. One it flags (or
 *    one enough readers report) waits for a moderator: until then only its author sees it, in
 *    place, marked "Pending review". One it rejects is refused as it is posted.
 *  - Live: when a comment is published or taken down the API says so (its id only). Replies
 *    arrive in their branch, washed once in the signal tint; new top comments wait behind an
 *    "N new comments" bar, so the page never jumps.
 * Everything readers typed is shown as plain text, never as HTML.
 */
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowRight, BadgeCheck, ChevronsDownUp, ChevronsUpDown, CornerDownRight, Flag, Link2, LoaderCircle, MessageSquare, Pencil, ThumbsUp, Trash2, UserX } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Modal } from '@/components/overlays/Modal'
import { useToast } from '@/components/overlays/Toast'
import { ActionMenu, MenuItem } from '@/components/news/NewsActions'
import { Button, buttonClass } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { Reader, refreshReader, setBlocked, updateReader, useReader } from '@/lib/reader'
import { useWatchStory } from '@/live/socket'
import { SignInDialog } from './SignInDialog'
import { timeAgo } from './timeAgo'

export { timeAgo }

type Author = { id: number; name: string; subscriber: boolean }
export type PublicComment = {
  id: number
  parentId: number | null
  rootId: number | null
  body: string
  /** held: back with a moderator after reports, while replies under it stay */
  status: 'published' | 'removed' | 'deleted' | 'held'
  createdAt: string
  editedAt: string | null
  author: Author | null
  replyTo: string | null
  likes: number
  /** Top comments only: every visible reply under it, at any depth (the tree is built from parentId) */
  replies?: PublicComment[]
  replyCount?: number
}
type Sort = 'top' | 'newest' | 'oldest'
type Page = { mode: 'open' | 'closed' | 'off'; posting?: 'readers' | 'subscribers'; comments: PublicComment[]; total: number; nextCursor: number | null }
export type OwnComment = { id: number; parentId: number | null; rootId: number | null; body: string; status: 'pending' | 'published' | 'rejected' | 'removed'; createdAt: string; editedAt: string | null; reason: string | null; appealed: boolean; canEdit: boolean }
type Mine = { comments: OwnComment[]; liked: number[] }
type Context = { target: { kind: 'story' | 'headline'; id: string; title: string; path: string; outlet: string | null }; focus: number; thread: PublicComment }
/** The page the discussion is on. For a headline, `outlet` is the outlet's name. */
export type CommentTarget = { kind: 'story'; id: string } | { kind: 'headline'; id: string; outlet?: string | null }

const MAX = 2000
const EDIT_MS = 10 * 60000
const SORTS: [Sort, string][] = [['top', 'Top'], ['newest', 'Newest'], ['oldest', 'Oldest']]

const fullDate = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`

function useMedia(query: string) {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

/* ---------- The tree ---------- */

type Node = { c: PublicComment; pending?: OwnComment; children: Node[]; /** Visible replies under it, at any depth */ size: number }

const ownAsPublic = (o: OwnComment, me: Reader | null): PublicComment => ({
  id: o.id,
  parentId: o.parentId,
  rootId: o.rootId,
  body: o.body,
  status: 'published',
  createdAt: o.createdAt,
  editedAt: o.editedAt,
  author: me ? { id: me.id, name: me.displayName ?? 'You', subscriber: me.isSubscriber } : null,
  replyTo: null,
  likes: 0,
})

/** One thread as a tree, with the reader's own waiting replies put where they belong. */
function buildTree(root: PublicComment, pending: OwnComment[], me: Reader | null, grafted: Set<number>): Node {
  const nodes = new Map<number, Node>()
  for (const c of [root, ...(root.replies ?? [])]) nodes.set(c.id, { c, children: [], size: 0 })
  // Waiting replies may hang under other waiting replies: keep placing until nothing changes.
  let placed = true
  while (placed) {
    placed = false
    for (const o of pending) {
      if (nodes.has(o.id) || !o.parentId || !nodes.has(o.parentId)) continue
      nodes.set(o.id, { c: ownAsPublic(o, me), pending: o, children: [], size: 0 })
      grafted.add(o.id)
      placed = true
    }
  }
  for (const n of nodes.values()) {
    if (n.c.id === root.id) continue
    ;(nodes.get(n.c.parentId ?? root.id) ?? nodes.get(root.id)!).children.push(n)
  }
  const top = nodes.get(root.id)!
  // Sizes, deepest first, without recursion.
  const order: Node[] = []
  const stack = [top]
  while (stack.length) {
    const n = stack.pop()!
    n.children.sort((a, b) => a.c.id - b.c.id)
    order.push(n)
    stack.push(...n.children)
  }
  for (let i = order.length - 1; i >= 0; i--) order[i].size = order[i].children.reduce((s, k) => s + 1 + k.size, 0)
  return top
}

/** The comments from the top of the thread down to `id`, not counting it. Null if it is not in the tree. */
function pathTo(root: Node, id: number): Node[] | null {
  const stack: [Node, Node[]][] = [[root, []]]
  while (stack.length) {
    const [n, above] = stack.pop()!
    if (n.c.id === id) return above
    for (const k of n.children) stack.push([k, [...above, n]])
  }
  return null
}

/* ---------- The discussion ---------- */

type Thread = {
  me: Reader | null
  canReply: boolean
  blocked: number[]
  maxDepth: number
  /** The author of the top comment of the thread being drawn */
  opId: number | null
  focusId: number | null
  newIds: Set<number>
  collapsed: Set<number>
  expanded: Set<number>
  expandAll: boolean
  replyingTo: number | null
  base: string
  /** The discussion's own page, where it is shown somewhere else (a card in a feed); null on that page. */
  path: string | null
  ownLive: Map<number, OwnComment>
  likeOf: (c: PublicComment) => { liked: boolean; likes: number }
  toggle: (id: number) => void
  expand: (id: number) => void
  reply: (id: number) => void
  cancelReply: () => void
  like: (c: PublicComment) => void
  report: (c: PublicComment) => void
  posted: (c?: OwnComment) => void
  copyLink: (id: number) => void
}

/**
 * `inline`: the discussion opened in place under a card in a feed, away from its own page. `path` is
 * that page (/news/:id): links to a comment, "Continue this thread" and the way back after signing
 * in all go there. Set smaller, without the page's anchor, and it never scrolls the feed to itself.
 */
export function Comments({ target, onTotal, inline }: { target: CommentTarget; onTotal?: (n: number | null) => void; inline?: { path: string } }) {
  const { loaded, reader, blocked, comments: settings } = useReader()
  const location = useLocation()
  const toast = useToast()
  const base = target.kind === 'story' ? `/stories/${encodeURIComponent(target.id)}` : `/headlines/item/${target.id}`
  const live = target.kind === 'story' ? target.id : `h:${target.id}`
  const outlet = target.kind === 'headline' ? (target.outlet ?? 'the outlet') : null
  const home = inline?.path ?? location.pathname
  const titleId = useId()
  const focusParam = inline ? null : Number(new URLSearchParams(location.search).get('c')) || null
  const wide = useMedia('(min-width: 640px)')

  const sectionRef = useRef<HTMLElement>(null)
  const [sort, setSort] = useState<Sort>('newest')
  const [page, setPage] = useState<Page | null>(null)
  const [extra, setExtra] = useState<PublicComment[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  /** A fresher first page holding new top comments, shown when the reader asks */
  const [incoming, setIncoming] = useState<Page | null>(null)
  const [newIds, setNewIds] = useState<Set<number>>(new Set())
  const [mine, setMine] = useState<Mine>({ comments: [], liked: [] })
  const [likeAdj, setLikeAdj] = useState<Record<number, { liked: boolean; likes: number }>>({})
  const [context, setContext] = useState<Context | 'missing' | null>(null)
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [expandAll, setExpandAll] = useState(false)
  const [replyingTo, setReplyingTo] = useState<number | null>(null)
  const [reporting, setReporting] = useState<PublicComment | null>(null)
  const [signIn, setSignIn] = useState(false)
  const [error, setError] = useState('')
  const pageRef = useRef(page)
  pageRef.current = page
  const extraRef = useRef(extra)
  extraRef.current = extra
  const focusAfter = useRef<number | null>(null)

  // After a change (live, or the reader's own), `fresh` skips the browser's 10-second copy of the list.
  const fetchPage = useCallback((cur?: number | null, fresh = false) => api<Page>(`${base}/comments?sort=${sort}${cur != null ? `&cursor=${cur}` : ''}${fresh ? `&at=${Date.now()}` : ''}`), [base, sort])

  const load = useCallback((fresh = false) => {
    fetchPage(null, fresh)
      .then((p) => {
        setPage(p)
        setExtra([])
        setCursor(p.nextCursor)
        setIncoming(null)
        setError('')
      })
      .catch((e) => {
        // No API, or a page the API does not hold (a sample story): no discussion block at all.
        if (e instanceof ApiError && (e.status === 0 || e.status === 404)) setPage({ mode: 'off', comments: [], total: 0, nextCursor: null })
        else setError(e instanceof ApiError ? e.message : 'The discussion could not be loaded.')
      })
  }, [fetchPage])

  /** After a live signal: replies go straight into their branch; new top comments wait behind the bar. */
  const refresh = useCallback(() => {
    fetchPage(null, true)
      .then((fresh) => {
        const cur = pageRef.current
        if (!cur || cur.mode !== fresh.mode) return setPage(fresh)
        const shown = [...cur.comments, ...extraRef.current]
        const knownRoots = new Set(shown.map((r) => r.id))
        const known = new Set(shown.flatMap((r) => [r.id, ...(r.replies ?? []).map((x) => x.id)]))
        const arrived = new Set<number>()
        const open = new Set<number>()
        for (const r of fresh.comments) {
          if (!knownRoots.has(r.id)) continue
          for (const x of r.replies ?? []) if (!known.has(x.id)) {
            arrived.add(x.id)
            if (x.parentId) open.add(x.parentId)
          }
        }
        const newRoots = fresh.comments.filter((r) => !knownRoots.has(r.id))
        if (newRoots.length && sort !== 'oldest') {
          setIncoming(fresh)
          setPage({ ...fresh, comments: fresh.comments.filter((r) => knownRoots.has(r.id)) })
        } else {
          newRoots.forEach((r) => arrived.add(r.id))
          setPage(fresh)
        }
        if (arrived.size) setNewIds((s) => new Set([...s, ...arrived]))
        if (open.size) setExpanded((s) => new Set([...s, ...open]))
      })
      .catch(() => {})
  }, [fetchPage, sort])

  const loadMine = useCallback(() => {
    if (!reader) return setMine({ comments: [], liked: [] })
    api<Mine>(`${base}/comments/mine`).then(setMine).catch(() => {})
  }, [base, reader?.id])

  const loadContext = useCallback(() => {
    if (!focusParam) return setContext(null)
    api<Context>(`/comments/${focusParam}/context?at=${Date.now()}`)
      .then((c) => setContext(c.target.kind === target.kind && c.target.id === target.id ? c : 'missing'))
      .catch(() => setContext('missing'))
  }, [focusParam, target.kind, target.id])

  useEffect(() => load(), [load])
  useEffect(loadMine, [loadMine])
  useEffect(loadContext, [loadContext])
  useWatchStory(live, () => {
    refresh()
    loadMine()
    if (focusParam) loadContext()
  })
  useEffect(() => onTotal?.(page && page.mode !== 'off' ? page.total : null), [page?.total, page?.mode])

  // Arriving at #comments (the sign-in email, the action bar), or back from a single thread.
  const wasFocused = useRef(!!focusParam)
  useEffect(() => {
    if (!page || !loaded) return
    if (!inline && (location.hash === '#comments' || (wasFocused.current && !focusParam))) window.setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120)
    wasFocused.current = !!focusParam
  }, [!!page, loaded, focusParam, location.hash])
  // A permalink, or a comment just posted: bring it into view and give it focus.
  useEffect(() => {
    const id = focusAfter.current ?? (context && context !== 'missing' ? context.focus : null)
    if (!id) return
    const el = document.getElementById(`c${id}`)?.querySelector<HTMLElement>('article')
    if (!el) return
    focusAfter.current = null
    window.setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: focusParam ? 'center' : 'nearest' })
      el.focus({ preventScroll: true })
    }, 80)
  }, [page, mine, context])

  const posted = useCallback(
    (c?: OwnComment) => {
      if (c) {
        focusAfter.current = c.id
        setNewIds((s) => new Set([...s, c.id]))
        if (c.parentId) setExpanded((s) => new Set([...s, c.parentId!]))
      }
      load(true)
      loadMine()
      if (focusParam) loadContext()
    },
    [load, loadMine, loadContext, focusParam]
  )

  const likeOf = (c: PublicComment) => likeAdj[c.id] ?? { liked: mine.liked.includes(c.id), likes: c.likes }
  const like = async (c: PublicComment) => {
    if (!reader) return setSignIn(true)
    const was = likeOf(c)
    const next = { liked: !was.liked, likes: Math.max(0, was.likes + (was.liked ? -1 : 1)) }
    setLikeAdj((a) => ({ ...a, [c.id]: next }))
    try {
      const r = await api<{ likes: number }>(`/comments/${c.id}/like`, { body: { on: next.liked } })
      setLikeAdj((a) => ({ ...a, [c.id]: { liked: next.liked, likes: r.likes } }))
    } catch (e) {
      setLikeAdj((a) => ({ ...a, [c.id]: was }))
      toast(e instanceof ApiError ? e.message : 'Could not save your like. Try again.')
      if (e instanceof ApiError && e.status === 401) void refreshReader()
    }
  }

  const showIncoming = () => {
    if (!incoming) return
    const known = new Set((page?.comments ?? []).map((r) => r.id))
    const fresh = incoming.comments.filter((r) => !known.has(r.id)).map((r) => r.id)
    setNewIds((s) => new Set([...s, ...fresh]))
    setPage(incoming)
    setIncoming(null)
    if (fresh[0]) focusAfter.current = fresh[0]
  }

  const more = async () => {
    if (cursor == null) return
    setLoadingMore(true)
    const p = await fetchPage(cursor).catch(() => null)
    setLoadingMore(false)
    if (!p) return
    setExtra((x) => [...x, ...p.comments])
    setCursor(p.nextCursor)
  }

  // The trees, with the reader's own waiting comments in place.
  const pendingOwn = mine.comments.filter((c) => c.status === 'pending')
  const { forest, waiting } = useMemo(() => {
    const grafted = new Set<number>()
    const ids = new Set<number>()
    const roots = [...(page?.comments ?? []), ...extra].filter((r) => !ids.has(r.id) && ids.add(r.id))
    const trees = roots.map((r) => buildTree(r, pendingOwn, reader, grafted))
    const ownTop = pendingOwn.filter((o) => !o.parentId && !ids.has(o.id)).map((o): Node => {
      grafted.add(o.id)
      return { c: ownAsPublic(o, reader), pending: o, children: [], size: 0 }
    })
    return {
      forest: sort === 'oldest' ? [...trees, ...ownTop] : [...ownTop, ...trees],
      waiting: mine.comments.filter((c) => (c.status === 'pending' && !grafted.has(c.id)) || c.status === 'rejected' || c.status === 'removed'),
    }
  }, [page, extra, mine, reader, sort])
  const focusTree = useMemo(() => {
    if (!context || context === 'missing') return null
    const tree = buildTree(context.thread, pendingOwn, reader, new Set())
    const above = pathTo(tree, context.focus)
    if (!above) return null
    const node = above.length ? above[above.length - 1].children.find((k) => k.c.id === context.focus)! : tree
    return { tree, above, node }
  }, [context, mine, reader])

  if (!settings.enabled || page?.mode === 'off') return null
  const open = page?.mode === 'open'
  const canReply = !!open
  const anyCollapsed = collapsed.size > 0
  const threaded = forest.some((n) => n.children.length > 0)
  const ownLive = new Map(mine.comments.filter((c) => c.status === 'published').map((c) => [c.id, c]))

  const t: Omit<Thread, 'opId'> = {
    me: reader,
    canReply,
    blocked,
    maxDepth: wide ? 5 : 3,
    focusId: focusParam,
    newIds,
    collapsed,
    expanded,
    expandAll,
    replyingTo,
    base,
    path: inline?.path ?? null,
    ownLive,
    likeOf,
    toggle: (id) => setCollapsed((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    }),
    expand: (id) => setExpanded((s) => new Set([...s, id])),
    reply: (id) => (reader ? setReplyingTo(id) : setSignIn(true)),
    cancelReply: () => {
      const id = replyingTo
      setReplyingTo(null)
      if (id) window.setTimeout(() => document.getElementById(`reply-${id}`)?.focus(), 0)
    },
    like,
    report: setReporting,
    posted: (c) => {
      setReplyingTo(null)
      posted(c)
    },
    copyLink: (id) => {
      const url = `${window.location.origin}${home}?c=${id}#c${id}`
      navigator.clipboard?.writeText(url).then(() => toast('Link to the comment copied'), () => toast('Copying is blocked here.'))
    },
  }
  const prompt = target.kind === 'headline' ? `What do you make of ${outlet}’s report?` : 'What do you know about this that others should?'
  const fullPath = { pathname: home, hash: '#comments' }

  return (
    <section ref={sectionRef} id={inline ? undefined : 'comments'} aria-labelledby={titleId} className={inline ? 'min-w-0' : 'mt-12 scroll-mt-28 border-t-2 border-ink pt-4 lg:scroll-mt-36'}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <h2 id={titleId} className={twMerge('flex items-baseline gap-3 leading-none tracking-[-0.03em]', inline ? 'text-[19px]' : 'text-[28px] sm:text-[32px]')}>
          Discussion
          {page && page.total > 0 && <span className="text-[17px] font-semibold tracking-normal text-signal-deep tabular-nums">{plural(page.total, 'comment', 'comments')}</span>}
        </h2>
      </div>
      {target.kind === 'headline' ? (
        <p className="mt-2 max-w-[60ch] text-[14px] leading-[1.5] text-muted">
          {`MirrorActu readers discussing ${outlet}’s report. ${outlet} does not host or moderate this discussion, and we have not checked the report. Our moderators apply the `}<Link to="/community" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">house rules</Link>.
        </p>
      ) : (
        <p className="mt-2 max-w-[60ch] text-[14px] leading-[1.5] text-muted">
          Comments are from readers and are not verified by MirrorActu. Our moderators apply the <Link to="/community" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">community guidelines</Link>.
        </p>
      )}

      {/* Writing */}
      <div className="mt-5">
        {!open ? (
          page && <p className="rounded-[10px] bg-paper px-4 py-3 text-[15px]">{target.kind === 'headline' ? 'This discussion is closed. The comments stay up; no new ones can be added.' : 'Comments on this story are closed.'}</p>
        ) : !loaded ? (
          <div className="shimmer h-[104px] rounded-[12px] bg-paper-2" />
        ) : !reader ? (
          <SignedOut prompt={prompt} onSignIn={() => setSignIn(true)} />
        ) : (
          <Gate reader={reader} posting={settings.posting}>
            <Composer base={base} me={reader} prompt={prompt} onPosted={(c) => posted(c)} />
          </Gate>
        )}
      </div>

      {/* Only the author sees these */}
      {waiting.length > 0 && <Waiting comments={waiting} onChanged={() => posted()} />}

      {error && <p role="alert" className="mt-6 text-[15px] text-muted">{error}</p>}

      {focusParam ? (
        /* One comment in its thread (a permalink, or "Continue this thread") */
        <div className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[10px] bg-ink px-4 py-3 text-white">
            <p className="text-[14px]">{context === 'missing' ? 'That comment is not available any more. It may have been deleted or removed.' : 'You are reading one thread from this discussion.'}</p>
            <Link to={fullPath} className="inline-flex items-center gap-1.5 text-[14px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px]">
              View full discussion{page && page.total > 0 ? ` (${page.total.toLocaleString('en-GB')})` : ''}
            </Link>
          </div>
          {context === null && <div className="shimmer mt-5 h-32 rounded-[10px] bg-paper-2" />}
          {focusTree && (
            <div className="mt-4">
              {focusTree.above.length > 0 && (
                <ol aria-label="The comments it answers" className="relative">
                  {focusTree.above.map((n) => (
                    <li key={n.c.id} className="relative pb-1 before:absolute before:bottom-0 before:left-[13.5px] before:top-11 before:w-px before:bg-rule-strong sm:before:left-[15.5px]">
                      <Card n={n} depth={0} t={{ ...t, opId: focusTree.tree.c.author?.id ?? null }} quiet />
                    </li>
                  ))}
                </ol>
              )}
              <ol>
                <Branch node={focusTree.node} depth={0} t={{ ...t, opId: focusTree.tree.c.author?.id ?? null }} />
              </ol>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Sorting, and opening or closing every thread */}
          {page && forest.length > 0 && (
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
              <div role="group" aria-label="Sort comments" className="inline-flex rounded-full bg-paper p-[3px] text-[13.5px] font-semibold">
                {SORTS.map(([s, label]) => (
                  <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={twMerge('rounded-full px-3.5 py-1.5 text-muted transition-colors duration-150 hover:text-ink', sort === s && 'bg-white text-ink shadow-[0_1px_3px_rgba(14,20,36,.16)]')}>
                    {label}
                  </button>
                ))}
              </div>
              {threaded && (
                <button
                  type="button"
                  onClick={() => {
                    if (anyCollapsed) {
                      setCollapsed(new Set())
                      setExpandAll(true)
                    } else {
                      setCollapsed(new Set(forest.filter((n) => n.children.length).map((n) => n.c.id)))
                      setExpandAll(false)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13.5px] font-semibold text-muted hover:bg-paper hover:text-ink"
                >
                  {anyCollapsed ? <ChevronsUpDown className="size-4" aria-hidden="true" /> : <ChevronsDownUp className="size-4" aria-hidden="true" />}
                  {anyCollapsed ? 'Expand all' : 'Collapse all'}
                </button>
              )}
            </div>
          )}

          {/* New top comments wait here, so what is being read does not move */}
          {incoming && (
            <div className="sticky top-[68px] z-10 mt-3 flex justify-center lg:top-[124px] xl:top-[calc(124px+var(--head-x))]">
              <button type="button" onClick={showIncoming} className="inline-flex items-center gap-2 rounded-full bg-ink py-2 pl-3.5 pr-4 text-[13.5px] font-semibold text-white shadow-[0_10px_24px_-10px_rgba(14,20,36,.6)] hover:bg-ink-2">
                <span className="size-2 rounded-full bg-signal" aria-hidden="true" />
                {(() => {
                  const known = new Set((page?.comments ?? []).map((r) => r.id))
                  const n = incoming.comments.filter((r) => !known.has(r.id)).length
                  return `Show ${plural(n, 'new comment', 'new comments')}`
                })()}
              </button>
            </div>
          )}
          <p className="sr-only" aria-live="polite">{incoming ? 'New comments have been posted. Use the button above the comments to show them.' : ''}</p>

          {!page && !error && <div className="shimmer mt-6 h-40 rounded-[10px] bg-paper-2" />}
          {page && forest.length === 0 && open && (
            <div className="mt-6 flex gap-3 rounded-[12px] border border-dashed border-rule-strong px-4 py-4 sm:gap-4 sm:px-5 sm:py-5">
              <MessageSquare className="mt-0.5 size-6 flex-none text-signal" aria-hidden="true" />
              <div>
                <p className="text-[18px] font-semibold tracking-[-0.01em]">Start the discussion</p>
                <p className="mt-1 max-w-[52ch] text-[15px] text-muted">
                  {`No one has commented ${target.kind === 'headline' ? `on ${outlet}’s report ` : ''}yet.`} Add context, ask a question, or say where you disagree: the first comment sets the tone.
                </p>
              </div>
            </div>
          )}
          <ol className="mt-1">
            {forest.map((n) => (
              <li key={n.c.id} className="border-b border-rule py-2 last:border-b-0">
                <ol>
                  <Branch node={n} depth={0} t={{ ...t, opId: n.c.author?.id ?? null }} />
                </ol>
              </li>
            ))}
          </ol>
          {cursor != null && (
            <Button variant="line" size="sm" onClick={more} disabled={loadingMore} className="mt-4">
              {loadingMore ? 'Loading…' : 'Show more comments'}
            </Button>
          )}
        </>
      )}

      <SignInDialog open={signIn} onClose={() => setSignIn(false)} next={inline ? `${home}#comments` : `${location.pathname}${location.search}#comments`} reason="Sign in to join the discussion." />
      <ReportDialog comment={reporting} onClose={() => setReporting(null)} />
    </section>
  )
}

/** Only the author sees these: replies still waiting whose thread is not on screen, and comments not published. */
function Waiting({ comments, onChanged }: { comments: OwnComment[]; onChanged: () => void }) {
  return (
    <ul className="mt-5 grid gap-3" aria-label="Your comments that others cannot see">
      {comments.map((c) => (
        <li key={c.id} className={twMerge('rounded-[10px] border-l-[3px] bg-paper px-4 py-3', c.status === 'pending' ? 'border-dew' : 'border-signal')}>
          <p className="text-[13px] font-semibold">
            {c.status === 'pending' ? 'Pending review. The automatic filter flagged this comment, or readers reported it, so a moderator will read it. Only you can see it until then.' : c.status === 'rejected' ? 'Not published.' : 'Removed by a moderator.'}
            <span className="ml-2 font-normal text-muted">{timeAgo(c.createdAt)}</span>
          </p>
          <p className="mt-1.5 whitespace-pre-wrap break-words font-serif text-[16.5px] leading-[1.55]">{c.body}</p>
          {c.reason && <p className="mt-2 text-[13.5px] text-muted"><b className="text-ink">Reason:</b> {c.reason}</p>}
          {(c.status === 'rejected' || c.status === 'removed') && (
            <p className="mt-1.5 text-[13.5px]">{c.appealed ? 'You appealed this decision. A moderator will look again.' : <Link to={`/account?appeal=${c.id}`} className="font-semibold underline decoration-signal underline-offset-2">Appeal this decision</Link>}</p>
          )}
          <OwnActions comment={c} onChanged={onChanged} />
        </li>
      ))}
    </ul>
  )
}

/* ---------- A branch of the tree ---------- */

function Branch({ node, depth, t }: { node: Node; depth: number; t: Thread }) {
  const kids = node.children
  const id = node.c.id
  const collapsed = t.collapsed.has(id)
  const limit = t.expandAll || t.expanded.has(id) ? kids.length : depth === 0 ? 3 : 2
  const name = node.c.author?.name ?? 'this comment'
  const indent = 'pl-[30px] sm:pl-[40px]'
  return (
    <li id={`c${id}`} className="scroll-mt-32">
      <Card n={node} depth={depth} t={t} />
      {t.replyingTo === id && (
        <div className={twMerge(indent, 'pb-3')}>
          <ReplyComposer parent={node.c} t={t} />
        </div>
      )}
      {kids.length > 0 &&
        (collapsed ? (
          <div className={twMerge(indent, 'pb-2')}>
            <button type="button" aria-expanded="false" onClick={() => t.toggle(id)} className="inline-flex items-center gap-2 rounded-full border border-rule-strong px-3 py-1 text-[13px] font-semibold text-muted hover:border-ink hover:text-ink">
              <ChevronsUpDown className="size-3.5" aria-hidden="true" /> Show {plural(node.size, 'reply', 'replies')}
            </button>
          </div>
        ) : depth >= t.maxDepth ? (
          <div className={twMerge(indent, 'pb-2')}>
            <Link to={{ ...(t.path ? { pathname: t.path } : {}), search: `?c=${id}`, hash: `#c${id}` }} className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px]">
              Continue this thread ({plural(node.size, 'reply', 'replies')}) <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className={twMerge('relative', indent)}>
            {/* The thread line: click it to fold this branch away. */}
            <button
              type="button"
              aria-expanded="true"
              aria-label={`Collapse the ${plural(node.size, 'reply', 'replies')} to ${name}`}
              title="Collapse this thread"
              onClick={() => t.toggle(id)}
              className="group absolute bottom-3 left-[6px] top-0 w-4 rounded-full outline-none sm:left-[8px]"
            >
              <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-rule-strong transition-[background-color,width] duration-150 group-hover:w-[3px] group-hover:bg-ink group-focus-visible:w-[3px] group-focus-visible:bg-signal" />
            </button>
            <ol>
              {kids.slice(0, limit).map((k) => <Branch key={k.c.id} node={k} depth={depth + 1} t={t} />)}
            </ol>
            {kids.length > limit && (
              <button type="button" onClick={() => t.expand(id)} className="mb-2 ml-[38px] inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-ink underline decoration-rule-strong decoration-2 underline-offset-[4px] hover:decoration-signal sm:ml-[44px]">
                {plural(kids.slice(limit).reduce((s, k) => s + 1 + k.size, 0), 'more reply', 'more replies')}
              </button>
            )}
          </div>
        ))}
    </li>
  )
}

/* ---------- One comment ---------- */

const TONES = ['#182036', '#36506e', '#5b4a72', '#2e6358', '#7a4f3a', '#4a5166', '#6b3f55']
function Avatar({ name, className }: { name: string; className?: string }) {
  const clean = name.trim() || '?'
  const initials = clean.split(/\s+/).map((w) => [...w][0] ?? '').slice(0, 2).join('').toUpperCase()
  let h = 0
  for (const ch of clean.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (
    <span aria-hidden="true" style={{ backgroundColor: TONES[h % TONES.length] }} className={twMerge('flex size-7 flex-none select-none items-center justify-center rounded-full text-[11px] font-semibold tracking-[0.02em] text-white sm:size-8 sm:text-[12px]', className)} translate="no">
      {initials}
    </span>
  )
}

function Card({ n, depth, t, quiet = false }: { n: Node; depth: number; t: Thread; quiet?: boolean }) {
  const c = n.c
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const grid = 'grid grid-cols-[28px_minmax(0,1fr)] gap-x-2.5 sm:grid-cols-[32px_minmax(0,1fr)] sm:gap-x-3'

  if (c.status !== 'published' || !c.author) {
    return (
      <article tabIndex={-1} className={twMerge(grid, 'py-3 outline-none')}>
        <span aria-hidden="true" className="size-7 rounded-full border border-dashed border-rule-strong sm:size-8" />
        <p className="self-center text-[14px] italic text-muted">
          {c.status === 'removed' ? 'Removed by a moderator.' : c.status === 'held' ? 'Hidden while a moderator reviews it.' : 'Deleted by its author.'}
          {n.size > 0 && <span className="not-italic"> The replies stay.</span>}
        </p>
      </article>
    )
  }
  const author = c.author
  if (t.blocked.includes(author.id)) {
    return (
      <article tabIndex={-1} className={twMerge(grid, 'py-3 outline-none')}>
        <span aria-hidden="true" className="size-7 rounded-full bg-paper-2 sm:size-8" />
        <p className="self-center text-[14px] text-muted">
          A comment from a reader you blocked.{' '}
          <button type="button" disabled={busy} onClick={() => { setBusy(true); setBlocked(author.id, false).catch(() => {}).finally(() => setBusy(false)) }} className="font-semibold underline underline-offset-2 hover:text-ink">Unblock</button>
        </p>
      </article>
    )
  }

  const mine = t.me?.id === author.id
  const own = n.pending ?? (mine ? t.ownLive.get(c.id) : undefined)
  const canEdit = !!own && own.canEdit && Date.now() - new Date(own.createdAt).getTime() < EDIT_MS
  const op = depth > 0 && t.opId === author.id
  const isNew = t.newIds.has(c.id)
  const focused = t.focusId === c.id
  const pending = !!n.pending
  const { liked, likes } = t.likeOf(c)
  const items: MenuItem[] = [
    ...(pending ? [] : [{ label: 'Copy link to comment', icon: <Link2 className="size-4" />, onSelect: () => t.copyLink(c.id) }]),
    ...(canEdit ? [{ label: 'Edit', hint: 'For 10 minutes after posting', icon: <Pencil className="size-4" />, onSelect: () => setEditing(true) }] : []),
    ...(mine && own ? [{ label: 'Delete', hint: n.size ? 'Replies to it stay' : undefined, icon: <Trash2 className="size-4" />, danger: true, onSelect: () => setAsking(true) }] : []),
    ...(!mine ? [{ label: 'Report', hint: 'Breaks the house rules', icon: <Flag className="size-4" />, danger: true, onSelect: () => t.report(c) }] : []),
    ...(!mine && t.me ? [{ label: `Block ${author.name}`, hint: 'Hide their comments from you', icon: <UserX className="size-4" />, onSelect: () => void setBlocked(author.id, true).catch(() => {}) }] : []),
  ]
  // Who it answers, where the indent alone does not make it plain.
  const showReplyTo = !!c.replyTo && (depth >= 2 || quiet || (depth >= 1 && t.focusId === c.id))
  const remove = async () => {
    setBusy(true)
    await api(`/comments/${c.id}`, { method: 'DELETE', body: {} }).catch(() => {})
    setBusy(false)
    setAsking(false)
    t.posted()
  }

  return (
    <article
      tabIndex={-1}
      aria-label={`Comment by ${author.name}`}
      className={twMerge(
        grid,
        'rounded-[10px] py-3 outline-none focus-visible:ring-2 focus-visible:ring-signal',
        focused && '-mx-2 bg-signal-wash px-2 ring-1 ring-signal/35 sm:-mx-3 sm:px-3',
        isNew && !focused && 'comment-arrive',
        quiet && 'py-2'
      )}
    >
      <Avatar name={author.name} />
      <div className="min-w-0">
        <header className="flex min-h-7 items-start gap-2 text-[13.5px] leading-5 sm:min-h-8">
          <div className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 sm:min-h-8">
          <b className="font-semibold" translate="no">{author.name}</b>
          {op && <span title="Started this thread" className="rounded-[4px] bg-ink px-1.5 py-px text-[11px] font-semibold text-white">OP</span>}
          {author.subscriber && <span title="Subscribes to the morning email" className="inline-flex items-center gap-1 text-[12px] font-semibold text-muted"><BadgeCheck className="size-3.5 text-signal-deep" aria-hidden="true" />Subscriber</span>}
          {mine && <span className="rounded-[4px] bg-paper-2 px-1.5 py-px text-[11px] font-semibold">You</span>}
          {pending ? (
            <span className="text-muted"><time dateTime={c.createdAt} title={fullDate(c.createdAt)}>{timeAgo(c.createdAt)}</time></span>
          ) : (
            <Link to={{ ...(t.path ? { pathname: t.path } : {}), search: `?c=${c.id}`, hash: `#c${c.id}` }} className="text-muted hover:text-ink hover:underline" aria-label={`${timeAgo(c.createdAt)}, link to this comment`}>
              <time dateTime={c.createdAt} title={fullDate(c.createdAt)}>{timeAgo(c.createdAt)}</time>
            </Link>
          )}
          {c.editedAt && <span className="text-muted" title={`Edited ${fullDate(c.editedAt)}`}>(edited)</span>}
          {isNew && <span className="text-[12px] font-semibold text-signal-deep">New</span>}
          {pending && <span className="rounded-full bg-dew/25 px-2 py-px text-[11.5px] font-semibold text-ink">Pending review</span>}
          </div>
          {items.length > 0 && <ActionMenu label={`More actions for the comment by ${author.name}`} items={items} compact className="flex-none" />}
        </header>
        {showReplyTo && (
          <p className="mt-0.5 flex items-center gap-1 text-[12.5px] text-muted">
            <CornerDownRight className="size-3.5" aria-hidden="true" /> Replying to <span className="font-semibold text-ink" translate="no">@{c.replyTo}</span>
          </p>
        )}

        {editing && own ? (
          <EditForm comment={own} onDone={(changed) => { setEditing(false); if (changed) t.posted() }} />
        ) : (
          /* Plain text only: what a reader typed is never read as HTML. */
          <p className={twMerge('mt-1 max-w-[68ch] whitespace-pre-wrap break-words font-serif leading-[1.55] text-ink', quiet ? 'line-clamp-3 text-[15.5px] text-ink/80' : 'text-[17px]')}>{c.body}</p>
        )}
        {pending && <p className="mt-1.5 text-[12.5px] text-muted">Flagged by the automatic filter, or reported, and waiting for a moderator. Only you can see it until then.</p>}

        {asking && (
          <div role="alertdialog" aria-label="Delete this comment?" className="mt-2 flex flex-wrap items-center gap-2 rounded-[8px] bg-paper px-3 py-2 text-[13.5px]">
            <span className="font-semibold">Delete this comment?{n.size > 0 ? ' Replies to it stay.' : ''}</span>
            <button type="button" disabled={busy} onClick={remove} className="ml-auto font-semibold text-signal-deep underline underline-offset-2">Delete</button>
            <button type="button" autoFocus onClick={() => setAsking(false)} className="font-semibold underline underline-offset-2">Keep it</button>
          </div>
        )}

        {!pending && !quiet && !editing && (
          <div className="-ml-2 mt-1 flex flex-wrap items-center gap-x-1 text-[13px] font-semibold text-muted">
            <button
              type="button"
              aria-pressed={liked}
              disabled={mine}
              onClick={() => t.like(c)}
              title={mine ? 'Your comment' : liked ? 'Remove your like' : 'Like'}
              className={twMerge('inline-flex h-8 items-center gap-1.5 rounded-full px-2 transition-colors duration-150 hover:bg-paper hover:text-ink disabled:hover:bg-transparent disabled:hover:text-muted', liked && 'text-signal-deep hover:text-signal-deep')}
            >
              <ThumbsUp className="size-[15px]" fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
              <span className="tabular-nums">{likes > 0 ? likes : ''}</span>
              <span className="sr-only">{liked ? 'Liked' : 'Like'}{likes ? `, ${plural(likes, 'like', 'likes')}` : ''}</span>
            </button>
            {t.canReply && (
              <button id={`reply-${c.id}`} type="button" onClick={() => t.reply(c.id)} aria-expanded={t.replyingTo === c.id} className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 hover:bg-paper hover:text-ink">
                <MessageSquare className="size-[15px]" aria-hidden="true" /> Reply
              </button>
            )}
            {n.children.length > 0 && t.collapsed.has(c.id) === false && depth < t.maxDepth && (
              <button type="button" onClick={() => t.toggle(c.id)} className="inline-flex h-8 items-center rounded-full px-2 font-normal hover:bg-paper hover:text-ink">
                Hide {plural(n.size, 'reply', 'replies')}
              </button>
            )}
          </div>
        )}
        {pending && own && <OwnActions comment={own} onChanged={() => t.posted()} />}
      </div>
    </article>
  )
}

function EditForm({ comment, onDone }: { comment: OwnComment; onDone: (changed: boolean) => void }) {
  const [text, setText] = useState(comment.body)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await api(`/comments/${comment.id}`, { method: 'PATCH', body: { body: text } })
      onDone(true)
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-2">
      <textarea rows={3} maxLength={MAX} value={text} autoFocus onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onDone(false)} aria-label="Edit your comment" className="w-full rounded-[10px] border border-rule-strong bg-white px-3 py-2.5 font-serif text-[16.5px] leading-[1.5] text-ink focus:border-ink focus:outline-none" />
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" variant="ink" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button size="sm" variant="line" onClick={() => onDone(false)}>Cancel</Button>
        <span className="ml-auto text-[12px] tabular-nums text-muted">{text.length.toLocaleString('en-GB')} / {MAX.toLocaleString('en-GB')}</span>
      </div>
      <p role="status" className="mt-1 min-h-5 text-sm text-signal-deep">{message}</p>
    </div>
  )
}

/** Edit (within 10 minutes) and delete, for the author, on comments others cannot see. */
function OwnActions({ comment, onChanged }: { comment: OwnComment; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const canEdit = comment.canEdit && Date.now() - new Date(comment.createdAt).getTime() < EDIT_MS && (comment.status === 'pending' || comment.status === 'published')
  if (editing) return <EditForm comment={comment} onDone={(changed) => { setEditing(false); if (changed) onChanged() }} />
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-x-4 text-[13px] font-semibold text-muted">
      {canEdit && <button type="button" onClick={() => setEditing(true)} className="hover:text-ink">Edit</button>}
      {asking ? (
        <span className="inline-flex items-center gap-2 text-ink">
          Delete this comment?
          <button type="button" onClick={() => api(`/comments/${comment.id}`, { method: 'DELETE', body: {} }).catch(() => {}).then(onChanged)} className="text-signal-deep underline underline-offset-2">Yes, delete</button>
          <button type="button" autoFocus onClick={() => setAsking(false)} className="underline underline-offset-2">No</button>
        </span>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="hover:text-ink">Delete</button>
      )}
    </span>
  )
}

/* ---------- Writing ---------- */

/** What stops a signed-in reader posting, if anything; otherwise the composer. */
function Gate({ reader, posting, children }: { reader: Reader; posting: 'readers' | 'subscribers'; children: React.ReactNode }) {
  const box = 'rounded-[10px] border-l-[3px] bg-paper px-4 py-3 text-[15px]'
  if (reader.status === 'banned') return <p className={twMerge(box, 'border-rule-strong')}>Your account can no longer post comments.</p>
  if (reader.status === 'muted')
    return <p className={twMerge(box, 'border-rule-strong')}>Your account cannot post comments {reader.mutedUntil ? `until ${new Date(reader.mutedUntil).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : 'at the moment'}.</p>
  if (posting === 'subscribers' && !reader.isSubscriber)
    return <p className={twMerge(box, 'border-signal')}>Comments are open to morning email subscribers. Subscribe with <b>{reader.email}</b> from the foot of any page and confirm, then come back.</p>
  if (!reader.displayName) return <div className="rounded-[12px] border border-rule-strong bg-white p-4"><NameForm /></div>
  return <>{children}</>
}

/** For readers who are not signed in: the composer, as an invitation. */
function SignedOut({ prompt, onSignIn }: { prompt: string; onSignIn: () => void }) {
  return (
    <div className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-2.5 sm:grid-cols-[32px_minmax(0,1fr)] sm:gap-x-3">
      <span aria-hidden="true" className="mt-1 flex size-7 items-center justify-center rounded-full border border-dashed border-rule-strong text-muted sm:size-8"><MessageSquare className="size-3.5" /></span>
      <div className="overflow-hidden rounded-[12px] border border-rule-strong bg-white">
        <button type="button" onClick={onSignIn} className="block w-full px-3.5 pb-5 pt-3 text-left font-serif text-[17px] text-muted hover:text-ink" aria-label="Sign in to write a comment">
          {prompt}
        </button>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule bg-paper/60 px-3.5 py-2.5">
          <p className="min-w-[11rem] flex-1 text-[13.5px] leading-snug text-muted">Sign in to join. We email you a link: no password.</p>
          <Button size="sm" variant="ink" onClick={onSignIn}>Sign in to comment</Button>
        </div>
      </div>
    </div>
  )
}

function ReplyComposer({ parent, t }: { parent: PublicComment; t: Thread }) {
  const { comments: settings } = useReader()
  if (!t.me) return null
  return (
    <Gate reader={t.me} posting={settings.posting}>
      <Composer base={t.base} me={t.me} parent={parent} onPosted={t.posted} onCancel={t.cancelReply} />
    </Gate>
  )
}

function Composer({ base, me, parent, prompt, onPosted, onCancel }: { base: string; me: Reader; parent?: PublicComment; prompt?: string; onPosted: (c: OwnComment) => void; onCancel?: () => void }) {
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending'>('idle')
  const [message, setMessage] = useState<{ kind: 'error' | 'pending'; text: string } | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const id = `ma-compose-${parent?.id ?? 'top'}`
  const left = MAX - text.length
  const ready = text.trim().length >= 2 && state === 'idle'
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

  // Grows with what is written, up to a point.
  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 360)}px`
  }, [text])

  const send = async () => {
    if (text.trim().length < 2) return setMessage({ kind: 'error', text: 'Write at least two characters.' })
    setState('sending')
    setMessage(null)
    try {
      const r = await api<{ comment: OwnComment }>(`${base}/comments`, { body: { body: text, parentId: parent?.id } })
      setText('')
      if (r.comment.status === 'pending') setMessage({ kind: 'pending', text: 'Thanks. The automatic filter flagged this comment, so a moderator will read it before others see it. Until then it shows here for you, marked Pending review.' })
      onPosted(r.comment)
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Something went wrong. Try again.' })
      if (err instanceof ApiError && err.status === 401) void refreshReader()
    } finally {
      setState('idle')
    }
  }

  return (
    <form
      noValidate
      className={twMerge('grid grid-cols-[28px_minmax(0,1fr)] gap-x-2.5 sm:grid-cols-[32px_minmax(0,1fr)] sm:gap-x-3', parent && 'pt-1')}
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <Avatar name={me.displayName ?? '?'} className="mt-1" />
      <div className="min-w-0">
        <div className="overflow-hidden rounded-[12px] border border-rule-strong bg-white transition-[border-color,box-shadow] duration-150 focus-within:border-ink focus-within:shadow-[0_0_0_3px_rgb(14_20_36/0.08)]">
          <label htmlFor={id} className={parent ? 'block px-3.5 pt-2.5 text-[12.5px] font-semibold text-muted' : 'sr-only'}>
            {parent ? <>Replying to<span className="text-ink" translate="no">{` @${parent.author?.name ?? 'this comment'}`}</span></> : 'Your comment'}
          </label>
          <textarea
            ref={area}
            id={id}
            rows={parent ? 2 : 3}
            maxLength={MAX}
            value={text}
            placeholder={parent ? 'Write a reply' : prompt}
            autoFocus={!!parent}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                if (ready) void send()
              } else if (e.key === 'Escape' && onCancel) onCancel()
            }}
            aria-describedby={`${id}-help`}
            className={twMerge('block w-full resize-none bg-transparent px-3.5 font-serif text-[17px] leading-[1.5] text-ink outline-none placeholder:text-muted/80', parent ? 'pb-2 pt-1' : 'pb-2 pt-3')}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule bg-paper/60 px-3 py-2">
            <span id={`${id}-help`} className="hidden text-[12.5px] text-muted sm:inline">Plain text. {mac ? '⌘' : 'Ctrl'}+Enter to post.</span>
            <span className={twMerge('ml-auto text-[12.5px] tabular-nums', left < 200 ? 'font-semibold text-signal-deep' : 'text-muted')}>
              {text.length.toLocaleString('en-GB')} / {MAX.toLocaleString('en-GB')}
            </span>
            <span className="sr-only" aria-live="polite">{left < 200 ? `${left} characters left` : ''}</span>
            {onCancel && <Button size="sm" variant="line" onClick={onCancel}>Cancel</Button>}
            <button type="submit" disabled={!ready} aria-disabled={!ready} className={buttonClass({ size: 'sm', variant: 'ink', className: 'min-w-[84px] disabled:cursor-not-allowed disabled:opacity-45' })}>
              {state === 'sending' ? <><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Posting</> : parent ? 'Reply' : 'Post'}
            </button>
          </div>
        </div>
        <p role="status" className={twMerge('text-[13.5px]', message ? 'mt-2' : 'sr-only', message?.kind === 'pending' ? 'rounded-[8px] border-l-[3px] border-dew bg-paper px-3 py-2 text-ink' : 'text-signal-deep')}>
          {message?.text}
        </p>
      </div>
    </form>
  )
}

/** A reader without a display name chooses one before their first comment. */
export function NameForm({ onDone }: { onDone?: () => void }) {
  const { reader } = useReader()
  const [name, setName] = useState(reader?.displayName ?? '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setMessage('')
        try {
          const r = await api<{ displayName: string }>('/account/me', { method: 'PATCH', body: { displayName: name } })
          if (reader) updateReader({ ...reader, displayName: r.displayName })
          setMessage('Saved.')
          onDone?.()
        } catch (err) {
          setMessage(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <label htmlFor="ma-display-name" className="block text-sm font-semibold">{reader?.displayName ? 'Display name' : 'Choose the name shown with your comments'}</label>
      <span className="mt-0.5 block text-[13px] text-muted">3 to 30 characters. It is public; your email address never is.</span>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <input id="ma-display-name" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 border border-ink/35 bg-white px-3 py-2 text-[15px]" />
        <button type="submit" disabled={busy} className={buttonClass({ size: 'sm', className: 'disabled:opacity-60' })}>Save name</button>
      </div>
      <p role="status" className="mt-2 min-h-5 text-sm text-signal">{message}</p>
    </form>
  )
}

/* ---------- Reporting ---------- */

const REASONS: [string, string][] = [
  ['spam', 'Spam or advertising'],
  ['abuse', 'Abuse or insults'],
  ['hate', 'Hate against a group of people'],
  ['harassment', 'Harassment, threats or personal details'],
  ['misinformation', 'False or misleading information'],
  ['illegal', 'Illegal content'],
  ['other', 'Something else'],
]

function ReportDialog({ comment, onClose }: { comment: PublicComment | null; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!comment) return
    setReason('')
    setNote('')
    setState('idle')
    setMessage('')
  }, [comment?.id])

  return (
    <Modal open={!!comment} onClose={onClose} title="Report a comment">
      {state === 'sent' ? (
        <div>
          <h2 className="pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Thank you</h2>
          <p className="mt-2 text-[16px] text-muted">A moderator will read the comment against our community guidelines. If several readers report it, it is hidden until then.</p>
          <button type="button" onClick={onClose} className={buttonClass({ size: 'sm', className: 'mt-5' })}>Done</button>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault()
            if (!reason || !comment) return setMessage('Choose a reason.')
            setState('sending')
            try {
              await api(`/comments/${comment.id}/report`, { body: { reason, note: note.trim() || undefined } })
              setState('sent')
            } catch (err) {
              setState('idle')
              setMessage(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
            }
          }}
        >
          <h2 className="pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Report a comment</h2>
          {comment?.body && <p className="mt-3 line-clamp-3 border-l-[3px] border-rule-strong pl-3 font-serif text-[15px] text-muted">{comment.body}</p>}
          <p className="mt-3 text-[15px] text-muted">What is wrong with it?</p>
          <fieldset className="mt-3 grid gap-2">
            <legend className="sr-only">Reason</legend>
            {REASONS.map(([id, label]) => (
              <label key={id} className="flex items-center gap-3 text-[15px]">
                <input type="radio" name="report-reason" value={id} checked={reason === id} onChange={() => setReason(id)} className="size-4 accent-ink" />
                {label}
              </label>
            ))}
          </fieldset>
          <label htmlFor="ma-report-note" className="mt-4 block text-sm font-semibold">Anything we should know? (optional)</label>
          <textarea id="ma-report-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1.5 w-full border border-ink/35 bg-white px-3 py-2.5 text-[15px]" />
          <p className="mt-2 text-[13px] text-muted">For illegal content, say which law you think it breaks if you can.</p>
          <button type="submit" disabled={state === 'sending'} className={buttonClass({ size: 'sm', className: 'mt-4 disabled:opacity-60' })}>{state === 'sending' ? 'Sending…' : 'Send report'}</button>
          <p role="status" className="mt-2 min-h-5 text-sm text-signal">{message}</p>
        </form>
      )}
    </Modal>
  )
}
