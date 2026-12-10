/**
 * Where readers are talking: conversations with published comments this week, on our stories
 * and on other outlets' headlines alike (GET /api/v1/comments/discussions).
 *
 *   MostDiscussed       a short list for side columns (front page, headline pages): the most
 *                       comments this week first. Hidden while there are none.
 *   ActiveDiscussions   the community page: the newest activity first, with an invitation when
 *                       nothing is being discussed.
 */
import React, { useEffect, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OtherMark } from '@/components/feed/Headlines'
import { OursMark } from '@/components/story/StoryParts'
import { Hl } from '@/components/ui'
import { api } from '@/lib/api'
import { useReader } from '@/lib/reader'
import { timeAgo } from './Comments'

export type Discussion = { kind: 'story' | 'headline'; id: string; title: string; path: string; outlet: string | null; comments: number; recent: number; lastAt: string }

const memo = new Map<string, { at: number; list: Discussion[] }>()

export function useDiscussions(sort: 'active' | 'most', limit: number) {
  const key = `${sort}:${limit}`
  const [list, setList] = useState<Discussion[] | null>(() => memo.get(key)?.list ?? null)
  useEffect(() => {
    const hit = memo.get(key)
    if (hit && Date.now() - hit.at < 60000) return setList(hit.list)
    let live = true
    api<{ discussions: Discussion[] }>(`/comments/discussions?sort=${sort}&limit=${limit}`)
      .then((d) => {
        memo.set(key, { at: Date.now(), list: d.discussions })
        if (live) setList(d.discussions)
      })
      .catch(() => live && setList([]))
    return () => {
      live = false
    }
  }, [key])
  return list
}

const count = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'comment' : 'comments'}`

/** For side columns: the conversations with the most comments this week. */
export function MostDiscussed({ exclude, max = 5, className }: { exclude?: string; max?: number; className?: string }) {
  const { comments } = useReader()
  const list = (useDiscussions('most', 8) ?? []).filter((d) => d.id !== exclude).slice(0, max)
  if (!comments.enabled || !list.length) return null
  return (
    <section aria-labelledby="most-discussed" className={twMerge('mb-10', className)}>
      <span aria-hidden="true" className="mb-2.5 block h-[3px] w-8 bg-signal" />
      <h2 id="most-discussed" className="text-[17px] tracking-[-0.01em]">Most discussed</h2>
      <p className="mt-0.5 text-[12.5px] text-muted">Where MirrorActu readers are talking this week.</p>
      <ol className="mt-2">
        {list.map((d) => (
          <li key={`${d.kind}:${d.id}`} className="border-b border-rule py-2.5 last:border-b-0">
            <Link to={{ pathname: d.path, hash: '#comments' }} className="group block text-[15.5px] font-semibold leading-snug"><Hl>{d.title}</Hl></Link>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted">
              <span className="inline-flex flex-none items-center gap-1 font-semibold text-ink tabular-nums"><MessageSquare className="size-3.5 text-signal-deep" aria-hidden="true" />{count(d.comments)}</span>
              <span className="min-w-0">{d.kind === 'headline' ? <>On <span translate="no">{d.outlet ?? 'another outlet'}</span>’s report</> : 'On our story'}, last {timeAgo(d.lastAt)}</span>
            </p>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** For the community page: the newest activity across the site. */
export function ActiveDiscussions({ className }: { className?: string }) {
  const { comments } = useReader()
  const list = useDiscussions('active', 10)
  if (!comments.enabled) return null
  return (
    <section aria-labelledby="active-discussions" className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-t-2 border-ink pt-3">
        <h2 id="active-discussions" className="text-[26px]">Active discussions</h2>
        <p className="text-[13.5px] text-muted">Newest comments first, this week</p>
      </div>
      {!list ? (
        <div className="shimmer mt-4 h-40 rounded-[10px] bg-paper-2" />
      ) : list.length === 0 ? (
        <p className="mt-4 rounded-[12px] border border-dashed border-rule-strong px-5 py-5 text-[15.5px] text-muted">
          Nothing is being discussed this week yet. Every story, and every headline from other outlets, has a discussion under it: open one and start it.
        </p>
      ) : (
        <ol className="mt-1">
          {list.map((d) => (
            <li key={`${d.kind}:${d.id}`} className="border-b border-rule">
              <Link to={{ pathname: d.path, hash: '#comments' }} className="group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-5 py-3.5">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-[12.5px] text-muted">
                    {d.kind === 'story' ? <><OursMark /> MirrorActu story</> : <><OtherMark /> <span translate="no">{d.outlet ?? 'Another outlet'}</span></>}
                  </span>
                  <span className="mt-1 block text-[17px] font-semibold leading-snug tracking-[-0.01em]"><Hl>{d.title}</Hl></span>
                </span>
                <span className="pt-5 text-right text-[13px] leading-tight text-muted">
                  <span className="flex items-center justify-end gap-1 font-semibold tabular-nums text-ink"><MessageSquare className="size-3.5 text-signal-deep" aria-hidden="true" />{d.comments.toLocaleString('en-GB')}</span>
                  <span className="mt-0.5 block whitespace-nowrap">{timeAgo(d.lastAt)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
