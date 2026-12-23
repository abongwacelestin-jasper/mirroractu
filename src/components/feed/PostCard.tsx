import React, { useEffect, useRef, useState } from 'react'
import { Bookmark, MessageCircle, Share2, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, OtherMark, OutLink, OutletIcon, isNew } from '@/components/feed/Headlines'
import { useToast } from '@/components/overlays/Toast'
import { StoryImage, hasPhoto } from '@/components/story/StoryImage'
import { OursMark } from '@/components/story/StoryParts'
import { Hl, LiveDot } from '@/components/ui'
import { Story, storyDate, storyPath } from '@/data'
import { Headline, newsPath, sendReaction } from '@/live/headlines'
import { ago } from '@/live/webTrends'
import { api, apiOnline } from '@/lib/api'
import { useShare } from '@/lib/share'
import { useHeadlineReaction, useLikedStories, useSavedHeadlines, useSavedStories } from '@/lib/store'

/*
 * The post card, as the owner drew it: a wide picture, the outlet and the age, the headline with
 * its details below, then Like, Comment, Share, Save. One card for the front page's "Every desk"
 * and for the For you timeline, so the two read as the same thing.
 */

/** A card in a feed: a ruled row. Other kinds of post (a poll, the scores) sit in the same frame. */
export const cardClass = 'border-b border-rule py-5 md:py-6'
const titleClass = 'mt-2 text-[20px] font-bold leading-[1.2] tracking-[-0.02em] text-ink sm:text-[22px]'
const detailsClass = 'mt-1.5 line-clamp-4 max-w-[72ch] font-serif text-[16px] leading-[1.5] text-muted'
/** The picture: the full width of the card and tall, so it is the first thing seen. */
const ratioClass = 'aspect-[16/9]'

/** What a reader did with a card, for a feed that learns from it. */
export type CardSignal = 'open' | 'like' | 'dislike' | 'comment' | 'share' | 'save'

/** Another outlet's headline: its picture, the outlet and the age, the headline and its summary, the four actions. */
export function HeadlineCard({ h, first = false, likes, comments, as: Title = 'h4', images = true, desk, onSignal, lessOfThis = false, eager = false, track = 'everydesk', className }: {
  h: Headline
  /** The first card of a feed: no space above it where the feed starts beside a column. */
  first?: boolean
  likes?: number
  comments: number
  as?: 'h2' | 'h3' | 'h4'
  /** False where pictures are switched off for the feed. */
  images?: boolean
  /** The desk it was listed under, where the feed mixes desks. */
  desk?: { id: string; name: string }
  onSignal?: (kind: CardSignal) => void
  /** Adds "Less like this" at the end of the actions, for a feed the reader can tune. */
  lessOfThis?: boolean
  eager?: boolean
  /** Prefix for the click names in measurement. */
  track?: string
  className?: string
}) {
  const [noPic, setNoPic] = useState(false)
  const [saved, toggleSaved] = useSavedHeadlines()
  const isSaved = saved.some((x) => x.id === h.id)
  const toast = useToast()
  const share = useShare()
  const like = useLike(h.id, likes)
  const fresh = isNew(h.publishedAt)
  const pic = images && !!h.image && !noPic
  return (
    <article className={twMerge(cardClass, first && 'pt-4 xl:pt-0', className)}>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" onClick={() => onSignal?.('open')} className="group mb-3.5 block">
          <HeadlineImage h={h} ratio={ratioClass} eager={eager} onFail={() => setNoPic(true)} />
        </Link>
      )}
      <div className="flex min-w-0 items-center gap-2.5 text-[13px] leading-none">
        <OtherMark />
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
          <OutletIcon h={h} size={16} />
          <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
        </span>
        {h.publishedAt && (
          <time dateTime={h.publishedAt} className={twMerge('flex flex-none items-center gap-1.5 tabular-nums', fresh ? 'font-semibold text-signal-deep' : 'text-muted')}>
            {fresh ? <LiveDot live={false} className="[&>span]:bg-signal" /> : <span aria-hidden="true" className="text-faint">·</span>}
            {ago(h.publishedAt)}
          </time>
        )}
        {desk && <Link to={`/${desk.id}`} className="flex-none border-l border-rule-strong pl-2.5 text-muted hover:text-ink hover:underline max-[379px]:hidden">{desk.name}</Link>}
        <span className="-my-2 ml-auto flex-none"><OutLink h={h} /></span>
      </div>
      <Title className={titleClass}>
        <Link to={newsPath(h.id)} className="group" onClick={() => onSignal?.('open')} data-track={track === 'everydesk' ? 'headline:open' : `${track}:open`} lang={h.lang ?? undefined}>
          <Hl>{h.title}</Hl>
          <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'})`}</span>
        </Link>
      </Title>
      {h.description && <p className={detailsClass} lang={h.lang ?? undefined}>{h.description}</p>}
      <Actions>
        <Act
          label={countLabel(like.count, 'Like', 'like', 'likes')}
          pressed={like.mine === 1}
          tone="signal"
          onClick={() => {
            if (like.mine !== 1) onSignal?.('like')
            like.press(1)
          }}
          track="news:like"
          icon={<ThumbsUp key={String(like.mine === 1)} className={twMerge(iconClass, like.mine === 1 && 'pop')} fill={like.mine === 1 ? 'currentColor' : 'none'} aria-hidden="true" />}
        />
        <Act label={countLabel(comments, 'Comment', 'comment', 'comments')} to={`${newsPath(h.id)}#comments`} onClick={() => onSignal?.('comment')} track={`${track}:comment`} icon={<MessageCircle className={iconClass} aria-hidden="true" />} />
        <Act
          label="Share"
          iconOnly
          onClick={() => {
            share(h.title, newsPath(h.id))
            onSignal?.('share')
          }}
          track={`${track}:share`}
          icon={<Share2 className={iconClass} aria-hidden="true" />}
        />
        <Act
          label={isSaved ? 'Saved' : 'Save'}
          pressed={isSaved}
          onClick={() => {
            const now = toggleSaved(h)
            if (now) onSignal?.('save')
            toast(now ? 'Saved. Find it under Saved.' : 'Removed from Saved')
          }}
          track={`${track}:save`}
          icon={<Bookmark key={String(isSaved)} className={twMerge(iconClass, isSaved && 'pop')} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />}
        />
        {lessOfThis && (
          <button
            type="button"
            aria-pressed={like.mine === -1}
            title="Less like this"
            onClick={() => {
              if (like.mine !== -1) onSignal?.('dislike')
              like.press(-1)
            }}
            data-track={`${track}:less`}
            className={twMerge('ml-auto inline-flex size-9 flex-none items-center justify-center rounded-full transition-colors duration-150 hover:bg-paper max-[379px]:hidden', like.mine === -1 ? 'text-ink' : 'text-faint hover:text-ink')}
          >
            <ThumbsDown className="size-4" fill={like.mine === -1 ? 'currentColor' : 'none'} aria-hidden="true" />
            <span className="sr-only">Less like this</span>
          </button>
        )}
      </Actions>
    </article>
  )
}

/** Our own story, while it is current: under the MirrorActu sign, the same card. */
export function OurCard({ story, comments, as: Title = 'h4', first = true, track }: { story: Story; comments: number; as?: 'h2' | 'h3' | 'h4'; first?: boolean; track?: string }) {
  const [saved, toggleSaved] = useSavedStories()
  const [liked, toggleLiked] = useLikedStories()
  const toast = useToast()
  const share = useShare()
  const isSaved = saved.includes(story.id)
  const isLiked = liked.includes(story.id)
  return (
    <article className={twMerge(cardClass, first && 'pt-4 xl:pt-0')}>
      {hasPhoto(story) && (
        <Link to={storyPath(story.id)} tabIndex={-1} aria-hidden="true" className="group mb-3.5 block overflow-hidden rounded-[var(--radius-media)]">
          <StoryImage story={story} caption={false} ratio={ratioClass} />
        </Link>
      )}
      <div className="flex min-w-0 items-center gap-2.5 text-[13px] leading-none">
        <OursMark label className="font-semibold text-ink" />
        <span className="text-muted">{storyDate(story)}</span>
      </div>
      <Title className={titleClass}>
        <Link to={storyPath(story.id)} className="group" data-track={track}><Hl>{story.h}</Hl></Link>
      </Title>
      {story.st && <p className={detailsClass}>{story.st}</p>}
      <Actions>
        <Act
          label={isLiked ? 'Liked' : 'Like'}
          pressed={isLiked}
          tone="signal"
          onClick={() => {
            toggleLiked(story.id)
            if (!isLiked) toast('Liked. We will show you more like this.')
          }}
          icon={<ThumbsUp key={String(isLiked)} className={twMerge(iconClass, isLiked && 'pop')} fill={isLiked ? 'currentColor' : 'none'} aria-hidden="true" />}
        />
        <Act label={countLabel(comments, 'Comment', 'comment', 'comments')} to={`${storyPath(story.id)}#comments`} icon={<MessageCircle className={iconClass} aria-hidden="true" />} />
        <Act label="Share" iconOnly onClick={() => share(story.h, storyPath(story.id))} icon={<Share2 className={iconClass} aria-hidden="true" />} />
        <Act
          label={isSaved ? 'Saved' : 'Save'}
          pressed={isSaved}
          onClick={() => {
            toggleSaved(story.id)
            toast(isSaved ? 'Removed from saved stories' : 'Story saved. Find it under Saved.')
          }}
          icon={<Bookmark key={String(isSaved)} className={twMerge(iconClass, isSaved && 'pop')} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />}
        />
      </Actions>
    </article>
  )
}

/* ---------- The four actions ---------- */

const iconClass = 'size-[17px] flex-none'
/** "Like", "1 like", "12 likes": one string, so a translator sees the whole label. */
const countLabel = (n: number, none: string, one: string, many: string) => (n > 0 ? `${new Intl.NumberFormat('en', { notation: 'compact' }).format(n)} ${n === 1 ? one : many}` : none)

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="-mx-2 mt-3 flex items-center justify-between gap-x-1 max-[379px]:-mx-1 max-[379px]:gap-x-0 sm:-mx-2.5 sm:justify-start sm:gap-x-2">{children}</div>
}

/** `iconOnly`: on the narrowest phones the four do not fit with every word, so this one keeps its icon and a spoken label. */
function Act({ label, icon, pressed, tone, onClick, to, track, iconOnly }: { label: string; icon: React.ReactNode; pressed?: boolean; tone?: 'signal'; onClick?: () => void; to?: string; track?: string; iconOnly?: boolean }) {
  const text = <span className={iconOnly ? 'max-[379px]:sr-only' : undefined}>{label}</span>
  const cls = twMerge(
    'inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2 max-[379px]:gap-1 max-[379px]:px-1 text-[13.5px] font-semibold tabular-nums transition-colors duration-150 hover:bg-paper sm:px-2.5',
    pressed ? (tone === 'signal' ? 'text-signal-deep' : 'text-ink') : 'text-muted hover:text-ink'
  )
  if (to) return <Link to={to} onClick={onClick} className={cls} data-track={track}>{icon}{text}</Link>
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={cls} data-track={track}>
      {icon}
      {text}
    </button>
  )
}

/**
 * A like on another outlet's headline: the same one per reader as everywhere else on the site
 * (the reader's own choice is kept in this browser, the count by the API). Shown at once; taken
 * back if the API does not accept it. Pressing the choice already made takes it back.
 */
function useLike(id: string, initial?: number) {
  const [mine, setMine] = useHeadlineReaction(id)
  const [count, setCount] = useState(initial ?? 0)
  const busy = useRef(false)
  const toast = useToast()
  useEffect(() => {
    if (initial !== undefined) setCount(initial)
  }, [initial])
  const press = async (v: 1 | -1) => {
    if (busy.current) return
    const next = mine === v ? 0 : v
    const before = { mine, count }
    setMine(next)
    setCount(Math.max(0, count - (mine === 1 ? 1 : 0) + (next === 1 ? 1 : 0)))
    busy.current = true
    try {
      const r = await sendReaction(id, next)
      setCount(r.up)
      setMine(r.mine)
    } catch {
      setMine(before.mine)
      setCount(before.count)
      toast('That did not save. Try again.')
    } finally {
      busy.current = false
    }
  }
  // A like made here before the count arrives is still counted.
  return { mine, count: Math.max(count, mine === 1 ? 1 : 0), press }
}

/** Likes and published comments for the cards on show, asked once for the whole set. */
export function useCounts(items: Headline[], storyId?: string) {
  const [counts, setCounts] = useState<{ likes: Record<string, number>; comments: Record<string, number> }>({ likes: {}, comments: {} })
  const ids = items.map((h) => h.id).join(',')
  useEffect(() => {
    if (!apiOnline || (!ids && !storyId)) return
    let alive = true
    if (ids)
      api<{ counts: Record<string, { up: number; down: number }> }>(`/headlines/reactions?ids=${ids}`)
        .then((d) => alive && setCounts((c) => ({ ...c, likes: { ...c.likes, ...Object.fromEntries(Object.entries(d.counts ?? {}).map(([k, v]) => [k, v.up])) } })))
        .catch(() => {})
    api<{ counts: Record<string, number> }>(`/comments/counts?ids=${[ids, storyId].filter(Boolean).join(',')}`)
      .then((d) => alive && setCounts((c) => ({ ...c, comments: { ...c.comments, ...(d.counts ?? {}) } })))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [ids, storyId])
  return counts
}

/** Re-render once a minute, so ages and "new in the last hour" stay true. */
export function useMinute() {
  const [, set] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), 60_000)
    return () => window.clearInterval(t)
  }, [])
}
