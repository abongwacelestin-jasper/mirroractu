/**
 * The conversation under a story. Two levels: comments and replies (a reply to a reply joins
 * the same thread and names who it answers). Everything readers typed is shown as plain text.
 *
 * New readers' comments, and all comments on high-risk stories, wait for a moderator. Until
 * then only their author sees them, marked "Pending review". When a comment is published or
 * taken down the API says so over the live connection, and the list loads again.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BadgeCheck, CornerDownRight, Flag, MessageSquare } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Modal } from '@/components/overlays/Modal'
import { Button, buttonClass } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { refreshReader, setBlocked, updateReader, useReader } from '@/lib/reader'
import { useWatchStory } from '@/live/socket'
import { SignInDialog } from './SignInDialog'

type Author = { id: number; name: string; subscriber: boolean }
export type PublicComment = {
  id: number
  parentId: number | null
  rootId: number | null
  body: string
  status: 'published' | 'removed' | 'deleted'
  createdAt: string
  editedAt: string | null
  author: Author | null
  replyTo: string | null
  replies?: PublicComment[]
}
type Page = { mode: 'open' | 'closed' | 'off'; posting?: 'readers' | 'subscribers'; comments: PublicComment[]; total: number; nextCursor: number | null }
export type OwnComment = { id: number; parentId: number | null; body: string; status: 'pending' | 'published' | 'rejected' | 'removed'; createdAt: string; editedAt: string | null; reason: string | null; appealed: boolean; canEdit: boolean }

const MAX = 2000
const EDIT_MS = 10 * 60000

export const timeAgo = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function Comments({ storyId }: { storyId: string }) {
  const { loaded, reader, blocked, comments: settings } = useReader()
  // Arriving from the sign-in email (…#comments): bring the comments into view once they are loaded.
  const sectionRef = useRef<HTMLElement>(null)
  const scrolled = useRef(false)
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest')
  const [page, setPage] = useState<Page | null>(null)
  const [extra, setExtra] = useState<PublicComment[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [mine, setMine] = useState<OwnComment[]>([])
  useEffect(() => {
    if (scrolled.current || !loaded || location.hash !== '#comments') return
    scrolled.current = true
    window.setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300)
  }, [loaded])
  const [error, setError] = useState('')
  const [signIn, setSignIn] = useState(false)
  const [replyTo, setReplyTo] = useState<number | null>(null)
  const [reporting, setReporting] = useState<PublicComment | null>(null)

  const load = useCallback(() => {
    api<Page>(`/stories/${encodeURIComponent(storyId)}/comments?sort=${sort}`)
      .then((p) => {
        setPage(p)
        setExtra([])
        setCursor(p.nextCursor)
        setError('')
      })
      .catch((e) => {
        // No API, or a story the API does not hold (a sample one): no comments block at all.
        if (e instanceof ApiError && (e.status === 0 || e.status === 404)) setPage({ mode: 'off', comments: [], total: 0, nextCursor: null })
        else setError(e instanceof ApiError ? e.message : 'Comments could not be loaded.')
      })
  }, [storyId, sort])
  const loadMine = useCallback(() => {
    if (!reader) return setMine([])
    api<{ comments: OwnComment[] }>(`/stories/${encodeURIComponent(storyId)}/comments/mine`).then((d) => setMine(d.comments)).catch(() => {})
  }, [storyId, reader?.id])

  useEffect(load, [load])
  useEffect(loadMine, [loadMine])
  useWatchStory(storyId, () => {
    load()
    loadMine()
  })

  const more = async () => {
    if (!cursor) return
    const p = await api<Page>(`/stories/${encodeURIComponent(storyId)}/comments?sort=${sort}&cursor=${cursor}`).catch(() => null)
    if (!p) return
    setExtra((x) => [...x, ...p.comments])
    setCursor(p.nextCursor)
  }

  if (!settings.enabled || page?.mode === 'off') return null
  const open = page?.mode === 'open'
  const all = [...(page?.comments ?? []), ...extra]
  const waiting = mine.filter((c) => c.status === 'pending' || c.status === 'rejected' || c.status === 'removed')
  const ownLive = new Map(mine.filter((c) => c.status === 'published').map((c) => [c.id, c]))
  const posted = () => {
    load()
    loadMine()
  }

  return (
    <section ref={sectionRef} id="comments" data-reveal aria-labelledby="comments-title" className="mt-[52px] scroll-mt-28 border-t-2 border-ink pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="comments-title" className="text-[22px]">
          Comments{page && page.total > 0 && <span className="ml-2 font-normal tabular-nums text-muted">{page.total}</span>}
        </h2>
        {all.length > 1 && (
          <span role="group" aria-label="Sort comments" className="inline-flex overflow-hidden rounded-full border border-ink text-[13px]">
            {(['newest', 'oldest'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={twMerge('px-3 py-1 font-semibold capitalize', s === 'oldest' && 'border-l border-ink', sort === s && 'bg-ink text-white')}>
                {s}
              </button>
            ))}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-[13.5px] text-muted">
        Comments are from readers and are not verified by MirrorActu. <Link to="/community" className="underline decoration-signal underline-offset-2 hover:text-ink">Community guidelines</Link>
      </p>

      {/* Writing */}
      <div className="mt-5">
        {!open ? (
          page && <p className="border-l-[3px] border-rule bg-paper px-4 py-3 text-[15px]">Comments on this story are closed.</p>
        ) : !loaded ? null : !reader ? (
          <div className="flex flex-wrap items-center gap-3 border border-rule bg-paper px-4 py-3.5">
            <MessageSquare className="size-5 flex-none text-signal" />
            <p className="min-w-0 flex-1 text-[15px]">Sign in to join the conversation. We email you a link: there is no password.</p>
            <Button size="sm" onClick={() => setSignIn(true)}>Sign in to comment</Button>
          </div>
        ) : reader.status === 'banned' ? (
          <p className="border-l-[3px] border-rule bg-paper px-4 py-3 text-[15px]">Your account can no longer post comments.</p>
        ) : reader.status === 'muted' ? (
          <p className="border-l-[3px] border-rule bg-paper px-4 py-3 text-[15px]">Your account cannot post comments {reader.mutedUntil ? `until ${new Date(reader.mutedUntil).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : 'at the moment'}.</p>
        ) : settings.posting === 'subscribers' && !reader.isSubscriber ? (
          <p className="border-l-[3px] border-signal bg-paper px-4 py-3 text-[15px]">Comments are open to morning email subscribers. Subscribe with <b translate="no">{reader.email}</b> from the foot of any page and confirm, then come back.</p>
        ) : !reader.displayName ? (
          <NameForm />
        ) : (
          <Composer storyId={storyId} onPosted={posted} />
        )}
      </div>

      {/* Only the author sees these */}
      {waiting.length > 0 && (
        <ul className="mt-6 grid gap-3" aria-label="Your comments that others cannot see">
          {waiting.map((c) => (
            <li key={c.id} className="border-l-[3px] border-dew bg-paper px-4 py-3">
              <p className="text-[12.5px] font-semibold">
                {c.status === 'pending' ? 'Pending review. Only you can see this until a moderator approves it.' : c.status === 'rejected' ? 'Not published.' : 'Removed by a moderator.'}
                <span className="ml-2 font-normal text-muted">{timeAgo(c.createdAt)}</span>
              </p>
              <p className="mt-1.5 whitespace-pre-wrap break-words text-[15.5px] leading-relaxed">{c.body}</p>
              {c.reason && <p className="mt-2 text-[13.5px] text-muted"><b className="text-ink">Reason:</b> {c.reason}</p>}
              {(c.status === 'rejected' || c.status === 'removed') && (
                <p className="mt-1.5 text-[13.5px]">{c.appealed ? 'You appealed this decision. A moderator will look again.' : <Link to={`/account?appeal=${c.id}`} className="font-semibold underline decoration-signal underline-offset-2">Appeal this decision</Link>}</p>
              )}
              <OwnActions comment={c} onChanged={posted} />
            </li>
          ))}
        </ul>
      )}

      {/* The conversation */}
      {error && <p role="alert" className="mt-6 text-[15px] text-muted">{error}</p>}
      {!page && !error && <div className="shimmer mt-6 h-24 bg-paper-2" />}
      {page && all.length === 0 && open && <p className="mt-6 text-[15px] text-muted">No comments yet.</p>}
      <ol className="mt-6">
        {all.map((c) => (
          <li key={c.id} className="border-t border-rule py-4">
            <CommentView comment={c} own={reader?.id === c.author?.id ? ownLive.get(c.id) : undefined} me={reader?.id} blocked={blocked} onReply={open && reader?.displayName ? () => setReplyTo(c.id) : undefined} onReport={() => setReporting(c)} onChanged={posted} />
            {(c.replies?.length ?? 0) > 0 && (
              <ol className="ml-4 mt-3 border-l-2 border-rule pl-4 sm:ml-6 sm:pl-5">
                {c.replies!.map((r) => (
                  <li key={r.id} className="py-3 first:pt-0">
                    <CommentView comment={r} own={reader?.id === r.author?.id ? ownLive.get(r.id) : undefined} me={reader?.id} blocked={blocked} onReply={open && reader?.displayName ? () => setReplyTo(r.id) : undefined} onReport={() => setReporting(r)} onChanged={posted} />
                    {replyTo === r.id && <Composer storyId={storyId} parent={r} onPosted={() => { setReplyTo(null); posted() }} onCancel={() => setReplyTo(null)} />}
                  </li>
                ))}
              </ol>
            )}
            {replyTo === c.id && (
              <div className="ml-4 mt-3 border-l-2 border-rule pl-4 sm:ml-6 sm:pl-5">
                <Composer storyId={storyId} parent={c} onPosted={() => { setReplyTo(null); posted() }} onCancel={() => setReplyTo(null)} />
              </div>
            )}
          </li>
        ))}
      </ol>
      {cursor && (
        <Button variant="line" size="sm" onClick={more} className="mt-2">Show more comments</Button>
      )}

      <SignInDialog open={signIn} onClose={() => setSignIn(false)} />
      <ReportDialog comment={reporting} onClose={() => setReporting(null)} />
    </section>
  )
}

/* ---------- One comment ---------- */

function CommentView({ comment: c, own, me, blocked, onReply, onReport, onChanged }: { comment: PublicComment; own?: OwnComment; me?: number; blocked: number[]; onReply?: () => void; onReport: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  if (c.status !== 'published' || !c.author) {
    return <p className="text-[14.5px] italic text-muted">{c.status === 'removed' ? 'This comment was removed by a moderator.' : 'This comment was deleted.'}</p>
  }
  if (blocked.includes(c.author.id)) {
    return (
      <p className="text-[14px] text-muted">
        A comment from a reader you blocked.{' '}
        <button type="button" disabled={busy} onClick={() => { setBusy(true); setBlocked(c.author!.id, false).catch(() => {}).finally(() => setBusy(false)) }} className="font-semibold underline underline-offset-2 hover:text-ink">Unblock</button>
      </p>
    )
  }
  const mine = me === c.author.id
  return (
    <article>
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px]">
        <b className="font-semibold" translate="no">{c.author.name}</b>
        {c.author.subscriber && <span className="inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-[2px] text-[11.5px] font-semibold"><BadgeCheck className="size-3.5 text-signal" />Subscriber</span>}
        {mine && <span className="text-[12px] text-muted">You</span>}
        <time dateTime={c.createdAt} className="text-muted">{timeAgo(c.createdAt)}</time>
        {c.editedAt && <span className="text-muted">· edited</span>}
      </p>
      {c.replyTo && <p className="mt-1 flex items-center gap-1 text-[12.5px] text-muted"><CornerDownRight className="size-3.5" />Replying to <span translate="no">{c.replyTo}</span></p>}
      {/* Plain text only: what a reader typed is never read as HTML. */}
      <p className="mt-1.5 whitespace-pre-wrap break-words text-[16px] leading-relaxed">{c.body}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-semibold text-muted">
        {onReply && <button type="button" onClick={onReply} className="hover:text-ink">Reply</button>}
        {!mine && <button type="button" onClick={onReport} className="inline-flex items-center gap-1 hover:text-ink"><Flag className="size-3.5" />Report</button>}
        {!mine && me && <button type="button" disabled={busy} onClick={() => { setBusy(true); setBlocked(c.author!.id, true).catch(() => {}).finally(() => setBusy(false)) }} className="hover:text-ink">Block</button>}
        {mine && own && <OwnActions comment={own} onChanged={onChanged} inline />}
      </div>
    </article>
  )
}

/** Edit (within 10 minutes) and delete, for the author. */
function OwnActions({ comment, onChanged, inline = false }: { comment: OwnComment; onChanged: () => void; inline?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(comment.body)
  const [message, setMessage] = useState('')
  const [asking, setAsking] = useState(false)
  const canEdit = comment.canEdit && Date.now() - new Date(comment.createdAt).getTime() < EDIT_MS && (comment.status === 'pending' || comment.status === 'published')

  const save = async () => {
    try {
      await api(`/comments/${comment.id}`, { method: 'PATCH', body: { body: text } })
      setEditing(false)
      onChanged()
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'Something went wrong. Try again.')
    }
  }
  const remove = async () => {
    await api(`/comments/${comment.id}`, { method: 'DELETE', body: {} }).catch(() => {})
    onChanged()
  }

  if (editing) {
    return (
      <div className={inline ? 'basis-full' : 'mt-2'}>
        <textarea rows={3} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} aria-label="Edit your comment" className="w-full border border-ink/35 bg-white px-3 py-2.5 text-[15px] font-normal text-ink" />
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" onClick={save}>Save</Button>
          <Button size="sm" variant="line" onClick={() => setEditing(false)}>Cancel</Button>
          <span className="ml-auto text-[12px] font-normal tabular-nums text-muted">{text.length}/{MAX}</span>
        </div>
        <p role="status" className="mt-1 min-h-5 text-sm font-normal text-signal">{message}</p>
      </div>
    )
  }
  return (
    <span className={twMerge('flex flex-wrap items-center gap-x-4 text-[13px] font-semibold text-muted', !inline && 'mt-2')}>
      {canEdit && <button type="button" onClick={() => { setText(comment.body); setEditing(true) }} className="hover:text-ink">Edit</button>}
      {asking ? (
        <span className="inline-flex items-center gap-2 text-ink">
          Delete this comment?
          <button type="button" onClick={remove} className="text-signal underline underline-offset-2">Yes, delete</button>
          <button type="button" onClick={() => setAsking(false)} className="underline underline-offset-2">No</button>
        </span>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="hover:text-ink">Delete</button>
      )}
    </span>
  )
}

/* ---------- Writing ---------- */

function Composer({ storyId, parent, onPosted, onCancel }: { storyId: string; parent?: PublicComment; onPosted: () => void; onCancel?: () => void }) {
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending'>('idle')
  const [message, setMessage] = useState('')
  const id = `ma-compose-${parent?.id ?? 'top'}`
  const left = MAX - text.length

  return (
    <form
      noValidate
      className={parent ? 'mt-3' : ''}
      onSubmit={async (e) => {
        e.preventDefault()
        if (text.trim().length < 2) return setMessage('Write your comment first.')
        setState('sending')
        setMessage('')
        try {
          const r = await api<{ comment: OwnComment }>(`/stories/${encodeURIComponent(storyId)}/comments`, { body: { body: text, parentId: parent?.id } })
          setText('')
          setMessage(r.comment.status === 'pending' ? 'Thank you. Your comment is waiting for a moderator; until then only you can see it.' : '')
          onPosted()
        } catch (err) {
          setMessage(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
          if (err instanceof ApiError && err.status === 401) void refreshReader()
        } finally {
          setState('idle')
        }
      }}
    >
      <label htmlFor={id} className="block text-sm font-semibold">{parent ? <>Reply to <span translate="no">{parent.author?.name ?? 'this comment'}</span></> : 'Add a comment'}</label>
      <textarea id={id} rows={parent ? 3 : 4} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} autoFocus={!!parent} className="mt-1.5 w-full border border-ink/35 bg-white px-3 py-2.5 text-[15.5px]" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={state === 'sending'} className={buttonClass({ size: 'sm', className: 'disabled:opacity-60' })}>{state === 'sending' ? 'Posting…' : parent ? 'Post reply' : 'Post comment'}</button>
        {onCancel && <Button size="sm" variant="line" onClick={onCancel}>Cancel</Button>}
        <span className={twMerge('ml-auto text-[12.5px] tabular-nums', left < 100 ? 'text-signal' : 'text-muted')} aria-live="polite">{left.toLocaleString('en-GB')} characters left</span>
      </div>
      <p role="status" className="mt-2 min-h-5 text-sm text-signal">{message}</p>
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
          <p className="mt-2 text-[15px] text-muted">What is wrong with it?</p>
          <fieldset className="mt-4 grid gap-2">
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
