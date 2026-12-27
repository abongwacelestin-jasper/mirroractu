import React, { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, Bookmark, EyeOff, Flag, Globe2, Link2, MessageSquare, MoreHorizontal, Pause, Play, ListPlus, Plus, Quote, Share2, ThumbsDown, ThumbsUp, Type, Volume2 } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { Modal } from '@/components/overlays/Modal'
import { useToast } from '@/components/overlays/Toast'
import { apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { useFollowedSections, useHeadlineReaction, useHiddenOutlets, useSavedHeadlines, useTextSize } from '@/lib/store'
import { Headline, fetchReaction, sendReaction, sendReport } from '@/live/headlines'
import { numberFormat } from '@/lib/intl'
import { ListenTrack, enqueue, play as playTrack, secondsTotal, toggle as toggleListen, useListen } from '@/live/listen'

/* ---------- Like and dislike ---------- */

/**
 * Like and dislike, with counts. One per reader (their account, or this browser): pressing the
 * same again takes it back, the other one switches. Shown at once, then confirmed by the API.
 */
/**
 * Like and dislike. `quiet`: the counts came with the list (the For you timeline), so do not ask for
 * them per card; the reader's own choice is already in their browser.
 */
export function Reactions({ id, initial, dark = false, quiet = false, onReact, className }: { id: string; initial?: { up: number; down: number }; dark?: boolean; quiet?: boolean; onReact?: (v: -1 | 0 | 1) => void; className?: string }) {
  const [mine, setMine] = useHeadlineReaction(id)
  const [counts, setCounts] = useState(initial ?? null)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  useEffect(() => {
    if (initial) setCounts(initial)
  }, [initial?.up, initial?.down])
  useEffect(() => {
    if (!apiOnline || quiet) return
    let alive = true
    fetchReaction(id)
      .then((r) => {
        if (!alive) return
        setCounts({ up: r.up, down: r.down })
        setMine(r.mine)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [id])

  const press = async (v: 1 | -1) => {
    if (busy) return
    const next = mine === v ? 0 : v
    const before = { mine, counts }
    // Optimistic: move the counts now.
    const c = counts ?? { up: 0, down: 0 }
    const up = c.up - (mine === 1 ? 1 : 0) + (next === 1 ? 1 : 0)
    const down = c.down - (mine === -1 ? 1 : 0) + (next === -1 ? 1 : 0)
    setMine(next)
    setCounts({ up, down })
    onReact?.(next)
    setBusy(true)
    try {
      const r = await sendReaction(id, next)
      setCounts({ up: r.up, down: r.down })
      setMine(r.mine)
    } catch (e) {
      setMine(before.mine)
      setCounts(before.counts)
      toast((e as Error).message || 'That did not save. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const n = (x: number | undefined) => (!x ? '' : numberFormat('en', { notation: 'compact' }).format(x))
  const base = twMerge('flex h-10 items-center gap-2 px-3.5 max-[379px]:gap-1.5 max-[379px]:px-3 text-[14px] lg:h-9 lg:px-3 lg:text-[13.5px] font-semibold tabular-nums transition-colors duration-150', dark ? 'text-mirror-light hover:text-white' : 'text-ink hover:bg-paper')
  return (
    <div role="group" aria-label="Your reaction" className={twMerge('inline-flex flex-none items-stretch overflow-hidden rounded-full border', dark ? 'border-rule-dark' : 'border-rule-strong', className)}>
      <button type="button" aria-pressed={mine === 1} aria-label={`Like${counts ? `, ${counts.up} so far` : ''}`} onClick={() => press(1)} data-track="news:like" className={twMerge(base, 'pl-4 max-[379px]:pl-3', mine === 1 && 'bg-ink text-white hover:bg-ink-3')}>
        <ThumbsUp key={String(mine === 1)} className={twMerge('size-[17px]', mine === 1 && 'pop')} fill={mine === 1 ? 'currentColor' : 'none'} aria-hidden="true" />
        <span aria-hidden="true">{n(counts?.up)}</span>
      </button>
      <span aria-hidden="true" className={twMerge('w-px', dark ? 'bg-rule-dark' : 'bg-rule-strong')} />
      <button type="button" aria-pressed={mine === -1} aria-label={`Dislike${counts ? `, ${counts.down} so far` : ''}`} onClick={() => press(-1)} data-track="news:dislike" className={twMerge(base, 'pr-4 max-[379px]:pr-3', mine === -1 && 'bg-ink text-white hover:bg-ink-3')}>
        <ThumbsDown key={String(mine === -1)} className={twMerge('size-[17px]', mine === -1 && 'pop')} fill={mine === -1 ? 'currentColor' : 'none'} aria-hidden="true" />
        <span aria-hidden="true">{n(counts?.down)}</span>
      </button>
    </div>
  )
}

/* ---------- Listen ---------- */

/**
 * Listening to a headline's page, through the site's one player (live/listen.ts, and the bar in
 * components/listen/ListenPlayer). Null when the browser has no voice, or there is nothing to read.
 *   state    this page's own: 'idle' when the player is reading something else, or nothing.
 *   press    start this page, or pause and resume it.
 *   other    something else is being listened to, so this page can be lined up after it.
 */
export function usePageListen(track: ListenTrack | null) {
  const s = useListen()
  const toast = useToast()
  if (!s.supported || !track || !track.parts.length) return null
  const mine = s.track?.id === track.id
  const queued = s.queue.some((q) => q.id === track.id)
  return {
    state: (mine ? (s.status === 'loading' ? 'idle' : s.status) : 'idle') as 'idle' | 'playing' | 'paused',
    full: track.full,
    minutes: Math.max(1, Math.round(secondsTotal(track, s.rate) / 60)),
    press: () => (mine && s.status !== 'idle' ? toggleListen() : playTrack(track)),
    other: !mine && !!s.track,
    queued,
    listenNext: () => {
      if (queued) return toast('Already in your listening queue')
      toast(enqueue({ id: track.id, title: track.title, outlet: track.outlet }) ? 'Added: it plays after what you are listening to' : 'Your listening queue is full')
    },
  }
}

/* ---------- Save ---------- */

export function useSaveHeadline(h: Headline) {
  const [saved, toggle] = useSavedHeadlines()
  const toast = useToast()
  const isSaved = saved.some((x) => x.id === h.id)
  return {
    isSaved,
    toggle: () => {
      const now = toggle(h)
      toast(now ? 'Saved. Find it under Saved.' : 'Removed from Saved')
    },
  }
}

/** Hide an outlet everywhere, with an undo. */
export function useHideOutlet() {
  const [, hide, unhide] = useHiddenOutlets()
  const toast = useToast()
  return (name: string) => {
    hide(name)
    toast(`${name} hidden from your headlines`, { label: 'Undo', onClick: () => unhide(name) })
  }
}

/* ---------- A menu ---------- */

export type MenuItem = { label: string; hint?: string; icon?: React.ReactNode; onSelect?: () => void; href?: string; external?: boolean; danger?: boolean; pressed?: boolean } | 'divider'

/** A button that opens a list of actions. Arrow keys move, Escape closes, focus returns to the button. */
export function ActionMenu({ label, items, dark = false, compact = false, className, align = 'right' }: { label: string; items: MenuItem[]; dark?: boolean; compact?: boolean; className?: string; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onDown = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])
  const onKey = (e: React.KeyboardEvent) => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const i = all.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false)
      if (e.key === 'Escape') button.current?.focus()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      all[(i + 1) % all.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      all[(i - 1 + all.length) % all.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      all[e.key === 'Home' ? 0 : all.length - 1]?.focus()
    }
  }
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  return (
    <div className={twMerge('relative', className)}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className={twMerge(
          'flex items-center justify-center rounded-full transition-colors duration-150',
          compact ? 'size-8' : 'h-10 min-w-10 gap-2 px-3 max-[379px]:px-2.5 text-[14px] font-semibold lg:h-9 lg:text-[13.5px]',
          dark ? 'text-mirror hover:bg-white/10 hover:text-white' : 'text-muted hover:bg-paper hover:text-ink',
          open && (dark ? 'bg-white/10 text-white' : 'bg-paper text-ink')
        )}
      >
        <MoreHorizontal className="size-[18px]" aria-hidden="true" />
        {!compact && <span className="max-sm:hidden">More</span>}
      </button>
      {open && (
        <ul
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onKey}
          className={twMerge('absolute top-[calc(100%+6px)] z-30 w-[min(300px,calc(100vw-36px))] rounded-[10px] bg-white p-1.5 text-ink shadow-[0_24px_48px_-16px_rgba(14,20,36,.35)] ring-1 ring-rule', align === 'right' ? 'right-0' : 'left-0')}
        >
          {items.map((it, i) =>
            it === 'divider' ? (
              <li key={`d${i}`} role="separator" className="my-1 h-px bg-rule" />
            ) : (
              <li key={it.label} role="none">
                {it.href ? (
                  <a role="menuitem" href={it.href} target={it.external ? '_blank' : undefined} rel={it.external ? 'noopener noreferrer nofollow' : undefined} onClick={() => setOpen(false)} className="flex items-start gap-3 rounded-[6px] px-3 py-2.5 outline-none hover:bg-paper focus-visible:bg-paper">
                    <span className="mt-[2px] flex-none text-muted">{it.icon}</span>
                    <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-semibold">{it.label}</span>{it.hint && <span className="block text-[12.5px] text-muted">{it.hint}</span>}</span>
                    {it.external && <ArrowUpRight className="mt-[3px] size-4 flex-none text-muted" aria-hidden="true" />}
                  </a>
                ) : (
                  <button
                    type="button"
                    role={it.pressed === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={it.pressed}
                    onClick={() => {
                      close()
                      it.onSelect?.()
                    }}
                    className={twMerge('flex w-full items-start gap-3 rounded-[6px] px-3 py-2.5 text-left outline-none hover:bg-paper focus-visible:bg-paper', it.danger && 'text-signal-deep')}
                  >
                    <span className={twMerge('mt-[2px] flex-none', it.danger ? 'text-signal-deep' : 'text-muted')}>{it.icon}</span>
                    <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-semibold">{it.label}</span>{it.hint && <span className={twMerge('block text-[12.5px]', it.danger ? 'text-signal-deep/80' : 'text-muted')}>{it.hint}</span>}</span>
                  </button>
                )}
              </li>
            )
          )}
        </ul>
      )}
    </div>
  )
}

/* ---------- Report a problem ---------- */

const REASONS: [string, string, string][] = [
  ['wrong_country', 'Wrong country', 'It is not about the country it is listed under.'],
  ['wrong_desk', 'Wrong desk', 'It is filed under the wrong subject.'],
  ['offensive', 'Offensive', 'Hateful, graphic or otherwise unacceptable.'],
  ['broken_link', 'Broken link', 'The outlet’s page does not open, or is a different story.'],
  ['duplicate', 'Duplicate', 'The same story is shown more than once.'],
  ['other', 'Something else', 'Tell us below.'],
]

export function ReportDialog({ open, onClose, id, title }: { open: boolean; onClose: () => void; id: string; title: string }) {
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) {
      setState('idle')
      setError('')
    }
  }, [open])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reason) return setError('Choose what is wrong.')
    if (reason === 'other' && note.trim().length < 3) return setError('Say what is wrong in a few words.')
    setState('sending')
    try {
      await sendReport(id, reason, note.trim())
      setState('sent')
    } catch (err) {
      setState('error')
      setError((err as Error).message)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Report a problem">
      <h2 className="pr-8 text-[26px] font-bold tracking-[-0.03em]">Report a problem</h2>
      {state === 'sent' ? (
        <div className="mt-4">
          <p className="text-[16px]">Thanks. Our editors will look at it. We do not reply to each report.</p>
          <button type="button" onClick={onClose} className="mt-6 rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-white">Close</button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-2">
          <p className="line-clamp-2 text-[14.5px] text-muted">{title}</p>
          <fieldset className="mt-5">
            <legend className="text-[14px] font-semibold">What is wrong?</legend>
            <div className="mt-2 grid gap-1.5">
              {REASONS.map(([v, l, hint]) => (
                <label key={v} className={twMerge('flex cursor-pointer items-start gap-3 rounded-[8px] border px-3.5 py-2.5 transition-colors', reason === v ? 'border-ink bg-paper' : 'border-rule hover:border-rule-strong')}>
                  <input type="radio" name="reason" value={v} checked={reason === v} onChange={() => setReason(v)} className="mt-[5px] accent-[var(--color-ink)]" />
                  <span><span className="block text-[15px] font-semibold">{l}</span><span className="block text-[13px] text-muted">{hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="mt-4 block text-[14px] font-semibold">
            Anything to add <span className="font-normal text-muted">(optional)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="mt-1.5 block w-full rounded-[8px] border border-rule-strong px-3 py-2 text-[15px] font-normal outline-none focus:border-ink" />
          </label>
          {error && <p role="alert" className="mt-3 text-[14px] font-semibold text-signal-deep">{error}</p>}
          <div className="mt-5 flex items-center gap-4">
            <button type="submit" disabled={state === 'sending'} className="rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-white disabled:opacity-60">{state === 'sending' ? 'Sending…' : 'Send report'}</button>
            <p className="text-[12.5px] text-muted">Sent to our editors. No name or email is attached.</p>
          </div>
        </form>
      )}
    </Modal>
  )
}

/* ---------- The bar ---------- */

function BarButton({ label, icon, pressed, onClick, className, hideLabel = false, title, track }: { label: string; icon: React.ReactNode; pressed?: boolean; onClick: () => void; className?: string; hideLabel?: boolean; title?: string; track?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      title={title}
      data-track={track ?? `news:${label.toLowerCase().split(' ')[0]}`}
      className={twMerge('flex h-10 min-w-10 flex-none items-center justify-center gap-2 rounded-full px-3 max-[379px]:px-2.5 text-[14px] font-semibold lg:h-9 lg:text-[13.5px] text-muted transition-colors duration-150 hover:bg-paper hover:text-ink', pressed && 'text-ink', className)}
    >
      {icon}
      <span className={hideLabel ? 'sr-only' : 'max-sm:sr-only'}>{label}</span>
    </button>
  )
}

export type NewsBarProps = {
  item: Headline
  /** The discussion under the page: how many comments (null while unknown or when switched off), and how to go to it */
  discussion?: { count: number | null; onOpen: () => void }
  reactions?: { up: number; down: number }
  speech: ReturnType<typeof usePageListen>
  onShare: () => void
  onCite: () => void
  onReport: () => void
  desk: { id: string; name: string } | null
  place: { code: string; name: string } | null
  /** Shown between the actions and the More menu, such as the headline once the bar is pinned. */
  middle?: React.ReactNode
}

/** Everything a reader can do with a headline's page, in one bar under the headline. */
export function NewsActionBar({ item, reactions, speech, onShare, onCite, onReport, desk, place, middle, discussion }: NewsBarProps) {
  const save = useSaveHeadline(item)
  const hideOutlet = useHideOutlet()
  const [follows, toggleFollow] = useFollowedSections()
  const [edition, setEdition] = useEdition()
  const [size, setSize] = useTextSize()
  const toast = useToast()
  const outlet = item.source.name
  const following = !!desk && follows.includes(desk.id)
  const items: MenuItem[] = [
    ...(desk ? [{ label: following ? `Following ${desk.name}` : `Follow ${desk.name}`, hint: following ? 'Choose to stop following' : 'Its stories rise in your feed', icon: <Plus className="size-4" />, pressed: following, onSelect: () => { toggleFollow(desk.id); toast(following ? `Stopped following ${desk.name}` : `Following ${desk.name}`) } }] : []),
    ...(place && place.code !== edition.code ? [{ label: `Read the ${place.name} edition`, hint: `Make ${place.name} your edition`, icon: <Globe2 className="size-4" />, onSelect: () => { setEdition(place.code); toast(`Edition: ${place.name}`) } }] : []),
    ...(outlet && item.source.url ? [{ label: `More from ${outlet}`, hint: 'Opens their front page', icon: <ArrowUpRight className="size-4" />, href: item.source.url, external: true }] : []),
    ...(speech?.other ? [{ label: speech.queued ? 'In your listening queue' : 'Listen next', hint: speech.queued ? 'It plays after what you are listening to' : 'Line it up after what you are listening to', icon: <ListPlus className="size-4" />, pressed: speech.queued, onSelect: speech.listenNext }] : []),
    'divider',
    { label: size === 'l' ? 'Standard text size' : 'Larger text', icon: <Type className="size-4" />, pressed: size === 'l', onSelect: () => setSize(size === 'l' ? 'm' : 'l') },
    {
      label: 'Copy link',
      icon: <Link2 className="size-4" />,
      onSelect: () => navigator.clipboard.writeText(`https://mirroractu.net/news/${item.id}`).then(() => toast('Link copied'), () => toast('Copying is blocked here.')),
    },
    { label: 'Cite', hint: 'APA, MLA, Chicago, BibTeX and more', icon: <Quote className="size-4" />, onSelect: onCite },
    'divider',
    ...(outlet ? [{ label: `Hide ${outlet}`, hint: 'Leave this outlet out of your headlines', icon: <EyeOff className="size-4" />, onSelect: () => hideOutlet(outlet) }] : []),
    { label: 'Report a problem', hint: 'Wrong country or desk, offensive, broken link, duplicate', icon: <Flag className="size-4" />, danger: true, onSelect: onReport },
  ]
  return (
    <div className="flex items-center justify-between gap-1 sm:justify-start sm:gap-1.5">
      <Reactions id={item.id} initial={reactions} />
      <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-rule-strong sm:block" />
      {discussion && discussion.count !== null && (
        <button
          type="button"
          onClick={discussion.onOpen}
          data-track="news:discussion"
          aria-label={discussion.count ? `Discussion: ${discussion.count} ${discussion.count === 1 ? 'comment' : 'comments'}` : 'Discussion: start it'}
          className="flex h-10 flex-none items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-muted transition-colors duration-150 hover:bg-paper hover:text-ink lg:h-9 lg:text-[13.5px]"
        >
          <MessageSquare className="size-[18px]" aria-hidden="true" />
          {discussion.count > 0 ? <span className="tabular-nums text-ink">{discussion.count.toLocaleString('en-GB')}</span> : <span className="max-sm:sr-only">Comment</span>}
          {discussion.count > 0 && <span className="max-sm:sr-only">{discussion.count === 1 ? 'comment' : 'comments'}</span>}
        </button>
      )}
      <BarButton label={save.isSaved ? 'Saved' : 'Save'} pressed={save.isSaved} onClick={save.toggle} icon={<Bookmark key={String(save.isSaved)} className={twMerge('size-[18px]', save.isSaved && 'pop')} fill={save.isSaved ? 'currentColor' : 'none'} aria-hidden="true" />} />
      <BarButton label="Share" onClick={onShare} icon={<Share2 className="size-[18px]" aria-hidden="true" />} />
      {speech && (
        <BarButton
          label={speech.state === 'playing' ? 'Pause' : speech.state === 'paused' ? 'Resume' : 'Listen'}
          title={speech.state === 'idle' ? `Listen to ${speech.full ? 'the full article' : 'the headline and summary'}, about ${speech.minutes} min` : undefined}
          pressed={speech.state !== 'idle'}
          onClick={speech.press}
          track={speech.state === 'playing' ? 'news:listen:pause' : 'news:listen'}
          icon={speech.state === 'playing' ? <Pause className="size-[18px]" aria-hidden="true" /> : speech.state === 'paused' ? <Play className="size-[18px]" aria-hidden="true" /> : <Volume2 className="size-[18px]" aria-hidden="true" />}
        />
      )}
      <BarButton label="Cite" onClick={onCite} icon={<Quote className="size-[18px]" aria-hidden="true" />} className="max-lg:hidden" />
      {middle !== undefined ? <div className="hidden min-w-0 flex-1 px-3 lg:block">{middle}</div> : null}
      <ActionMenu label="More actions" items={items} className="sm:ml-auto" />
    </div>
  )
}
