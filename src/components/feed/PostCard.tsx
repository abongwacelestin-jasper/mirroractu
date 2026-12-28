import React, { Suspense, lazy, useEffect, useId, useRef, useState } from 'react'
import { Bookmark, ChevronDown, MessageCircle, Share2, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, OtherMark, OutLink, OutletIcon, isNew } from '@/components/feed/Headlines'
import type { CommentTarget } from '@/components/comments/Comments'
import { useToast } from '@/components/overlays/Toast'
import { StoryImage, hasPhoto } from '@/components/story/StoryImage'
import { OursMark } from '@/components/story/StoryParts'
import { Hl, LiveDot } from '@/components/ui'
import { Story, storyDate, storyPath } from '@/data'
import { Headline, newsPath, sendReaction, useHeadlineItem } from '@/live/headlines'
import type { Folded } from '@/live/timeline'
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

// The discussion is a large component: loaded only when a reader opens one on a card.
const Comments = lazy(() => import('@/components/comments/Comments').then((m) => ({ default: m.Comments })))

/** What a reader did with a card, for a feed that learns from it. */
export type CardSignal = 'open' | 'like' | 'dislike' | 'comment' | 'share' | 'save'

/** Another outlet's headline: its picture, the outlet and the age, the headline and its summary, the four actions. */
export function HeadlineCard({ h, first = false, likes, comments, as: Title = 'h4', images = true, desk, onSignal, lessOfThis = false, eager = false, dense = false, inPlace = false, track = 'everydesk', folded, className }: {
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
  /** For a feed set two cards to a row: tighter type, a shorter summary, the actions at the foot so rows line up. */
  dense?: boolean
  /**
   * Read and discuss without leaving the feed: "More" opens the rest of what the outlet published
   * under the summary, and Comment opens the discussion beside the card (under it on phones). The
   * card is marked `data-open` while its discussion is open, so a feed set two to a row can give it
   * the whole row. Without it, both go to the headline's own page.
   */
  inPlace?: boolean
  /** Prefix for the click names in measurement. */
  track?: string
  /**
   * The other outlets' reports of the same event, folded under this card (foldedOf in
   * live/timeline.ts): "Reported by N outlets", which opens the list in place. Without it, a plain card.
   */
  folded?: Folded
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
  const [more, setMore] = useState(false)
  const [talk, setTalk] = useState(false)
  // The opened text starts with the summary: the summary is not shown twice.
  const [covered, setCovered] = useState(false)
  // The discussion's own count once it is open (it changes as comments arrive); the feed's count before.
  const [total, setTotal] = useState<number | null>(null)
  const said = total ?? comments
  const moreId = useId()
  const talkId = useId()
  const cardRef = useRef<HTMLElement>(null)
  const talkRef = useRef<HTMLDivElement>(null)
  const openTalk = () => {
    setTalk((on) => !on)
    if (!talk) {
      onSignal?.('comment')
      // The card takes the whole row as it opens: keep it where the reader was looking.
      window.requestAnimationFrame(() => {
        const top = cardRef.current?.getBoundingClientRect().top ?? 0
        if (top < 70 || top > window.innerHeight * 0.6) cardRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
        talkRef.current?.focus({ preventScroll: true })
      })
    }
  }
  return (
    <article ref={cardRef} data-open={talk ? '' : undefined} className={twMerge(cardClass, 'scroll-mt-28', dense && 'h-full py-4 md:py-[18px]', talk && 'grid gap-x-8 gap-y-4 sm:grid-cols-2 sm:items-start', first && 'pt-4 xl:pt-0', className)}>
      <div className={twMerge('min-w-0', dense && 'flex h-full flex-col')}>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" onClick={() => onSignal?.('open')} className={twMerge('group block', dense ? 'mb-3' : 'mb-3.5')}>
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
      <Title className={twMerge(titleClass, dense && 'mt-1.5 text-[18px] leading-[1.22] sm:text-[18.5px]')}>
        <Link to={newsPath(h.id)} className="group" onClick={() => onSignal?.('open')} data-track={track === 'everydesk' ? 'headline:open' : `${track}:open`} lang={h.lang ?? undefined}>
          <Hl>{h.title}</Hl>
          <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'})`}</span>
        </Link>
      </Title>
      {h.description && <p className={twMerge(detailsClass, dense && 'mt-1 line-clamp-2 text-[14.5px] leading-[1.45]', more && 'line-clamp-none', more && covered && 'hidden')} lang={h.lang ?? undefined}>{h.description}</p>}
      {inPlace && (
        <>
          {more && <FullText h={h} id={moreId} onCovers={setCovered} />}
          <button
            type="button"
            aria-expanded={more}
            aria-controls={more ? moreId : undefined}
            onClick={() => {
              if (!more) onSignal?.('open')
              setMore(!more)
            }}
            data-track={`${track}:more`}
            className="mt-1.5 inline-flex items-center gap-1 self-start text-[13.5px] font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current"
          >
            {more ? 'Less' : 'More'}
            <ChevronDown className={twMerge('size-4 transition-transform duration-150', more && 'rotate-180')} aria-hidden="true" />
            <span className="sr-only">{` of “${h.title.slice(0, 60)}”`}</span>
          </button>
        </>
      )}
      {folded && <ReportedBy folded={folded} track={track} className={dense ? 'mt-2.5' : 'mt-3'} />}
      <Actions className={dense ? 'mt-auto pt-2' : undefined}>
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
        {inPlace ? (
          <Act label={countLabel(said, 'Comment', 'comment', 'comments')} pressed={talk} expanded={talk} controls={talk ? talkId : undefined} onClick={openTalk} track={`${track}:comment`} icon={<MessageCircle className={iconClass} fill={talk ? 'currentColor' : 'none'} aria-hidden="true" />} />
        ) : (
          <Act label={countLabel(comments, 'Comment', 'comment', 'comments')} to={`${newsPath(h.id)}#comments`} onClick={() => onSignal?.('comment')} track={`${track}:comment`} icon={<MessageCircle className={iconClass} aria-hidden="true" />} />
        )}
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
      </div>
      {talk && <Talk panelRef={talkRef} id={talkId} target={{ kind: 'headline', id: h.id, outlet: h.source.name }} path={newsPath(h.id)} title={h.title} track={track} onClose={() => setTalk(false)} onTotal={setTotal} />}
    </article>
  )
}

/**
 * The discussion opened beside a card (under it on phones): comment here without leaving the feed,
 * or go to the page's full discussion; Close puts the card back as it was.
 */
function Talk({ panelRef, id, target, path, title, track, onClose, onTotal }: { panelRef: React.RefObject<HTMLDivElement>; id: string; target: CommentTarget; /** The page the discussion belongs to. */ path: string; title: string; track?: string; onClose: () => void; onTotal: (n: number | null) => void }) {
  return (
    <div ref={panelRef} id={id} tabIndex={-1} className="min-w-0 rounded-[10px] bg-paper/60 px-4 pb-4 pt-3.5 ring-1 ring-inset ring-rule focus:outline-none sm:px-5">
      <div className="-mr-1.5 -mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Link to={`${path}#comments`} data-track={track ? `${track}:discussion` : undefined} className="text-[13px] font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">
          Open full discussion<span className="sr-only">{` of “${title.slice(0, 80)}”`}</span>
        </Link>
        <button type="button" onClick={onClose} className="ml-auto inline-flex h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-muted transition-colors duration-150 hover:bg-white hover:text-ink">
          <X className="size-4" aria-hidden="true" />
          Close<span className="sr-only"> the discussion</span>
        </button>
      </div>
      <Suspense fallback={<div className="shimmer h-[120px] rounded-[10px] bg-paper-2" role="status" aria-label="Loading the discussion" />}>
        <Comments target={target} inline={{ path }} onTotal={onTotal} />
      </Suspense>
    </div>
  )
}

/**
 * "Reported by N outlets": a count of the separate outlets carrying the same event, and, opened in
 * place, their reports (outlet, age, headline), each linking to its own page here. The grouping is
 * by the wording of the headlines and can be wrong, so the list is always there to check and the
 * line says how it was made. A count, never a judgement of the story.
 */
export function ReportedBy({ folded, track = 'everydesk', className, startOpen = false }: { folded: Folded; track?: string; className?: string; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const id = useId()
  const { also, outlets, more } = folded
  const label = outlets >= 2 ? `Reported by ${outlets} outlets` : also.length === 1 ? '1 more report' : `${also.length} more reports`
  // One icon per outlet, the first three: who else, at a glance.
  const faces = also.filter((r, i) => also.findIndex((x) => x.source.name === r.source.name) === i).slice(0, 3)
  return (
    <div className={twMerge('min-w-0', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        data-track={`${track}:outlets`}
        className={twMerge('inline-flex h-8 max-w-full items-center gap-2 rounded-full pl-2 pr-2 text-[13px] font-semibold text-ink ring-1 ring-inset transition-colors duration-150', open ? 'bg-paper ring-rule-strong' : 'ring-rule hover:bg-paper hover:ring-rule-strong')}
      >
        <span aria-hidden="true" className="flex flex-none items-center -space-x-1">
          {faces.map((r) => <OutletIcon key={r.id} h={{ source: r.source, url: r.source.url ?? '' }} size={16} className="rounded-full ring-2 ring-white" />)}
        </span>
        <span className="truncate tabular-nums">{label}</span>
        <ChevronDown className={twMerge('size-4 flex-none text-muted transition-transform duration-150', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className="mt-2.5 border-l-2 border-rule-strong pl-3.5">
          <ol className="space-y-2.5">
            {also.map((r) => (
              <li key={r.id} className="min-w-0">
                <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] leading-none text-muted">
                  <OutletIcon h={{ source: r.source, url: r.source.url ?? '' }} size={14} />
                  <span className="truncate font-semibold text-ink" translate="no">{r.source.name ?? 'Another outlet'}</span>
                  {r.publishedAt && <time dateTime={r.publishedAt} className="flex-none tabular-nums"><span aria-hidden="true" className="mr-1.5 text-faint">·</span>{ago(r.publishedAt)}</time>}
                </p>
                <Link to={newsPath(r.id)} data-track={`${track}:outlet-report`} lang={r.lang ?? undefined} className="mt-1 block text-[14.5px] font-medium leading-[1.32] text-ink underline-offset-[3px] hover:underline">
                  {r.title}
                  <span className="sr-only">{` (from ${r.source.name ?? 'another outlet'})`}</span>
                </Link>
              </li>
            ))}
          </ol>
          <p className="mt-2.5 text-[12px] leading-snug text-muted">
            {more > 0 && `${more} more ${more === 1 ? 'outlet is' : 'outlets are'} not listed here. `}
            Grouped by the wording of their headlines, not checked by us. Each is that outlet’s own report.
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * The rest of what the outlet published, opened in place under a card's summary: the opening of its
 * report as the headline's own page shows it (the whole article only for an outlet that has given
 * permission; the API decides), then the ways on. Asked for only when a reader opens it.
 */
function FullText({ h, id, onCovers }: { h: Headline; id: string; onCovers: (covers: boolean) => void }) {
  const data = useHeadlineItem(h.id)
  const text = data?.item.body?.trim() || data?.item.excerpt?.trim() || null
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase()
  const covers = !!text && !!h.description && flat(text).includes(flat(h.description.replace(/…$/, '')).slice(0, 90))
  useEffect(() => onCovers(covers), [covers])
  const whole = !!data?.item.body?.trim()
  const name = h.source.name ?? 'the outlet'
  return (
    <div id={id} className="mt-2 border-l-2 border-signal pl-3.5">
      {data === undefined ? (
        <div role="status" aria-label="Loading" className="space-y-2 py-1">
          <div className="shimmer h-3.5 w-full rounded bg-paper" />
          <div className="shimmer h-3.5 w-11/12 rounded bg-paper" />
          <div className="shimmer h-3.5 w-3/5 rounded bg-paper" />
        </div>
      ) : text ? (
        <>
          <p className="text-[12.5px] font-semibold text-ink">{whole ? <>From <span translate="no">{name}</span>, in full</> : <>From <span translate="no">{name}</span>’s report, an excerpt</>}</p>
          <div className="mt-1.5 max-w-[72ch] space-y-2.5 font-serif text-[15.5px] leading-[1.55] text-ink" lang={h.lang ?? undefined}>
            {text.split(/\n\s*\n/).map((para, i) => <p key={i}>{para}</p>)}
          </div>
        </>
      ) : (
        <p className="text-[14px] leading-snug text-muted">That is all <span translate="no">{name}</span> published with this headline. The full report is on their site.</p>
      )}
      <p className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13.5px]">
        <Link to={newsPath(h.id)} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">Open the full page</Link>
        <OutLink h={h} label />
      </p>
    </div>
  )
}

/** Our own story, while it is current: under the MirrorActu sign, the same card. */
export function OurCard({ story, comments, as: Title = 'h4', first = true, track, inPlace = false }: {
  story: Story
  comments: number
  as?: 'h2' | 'h3' | 'h4'
  first?: boolean
  track?: string
  /** Comment opens the discussion beside the card (under it on phones), as on HeadlineCard; the card is marked `data-open` meanwhile. Without it, Comment goes to the story's page. */
  inPlace?: boolean
}) {
  const [saved, toggleSaved] = useSavedStories()
  const [liked, toggleLiked] = useLikedStories()
  const toast = useToast()
  const share = useShare()
  const isSaved = saved.includes(story.id)
  const isLiked = liked.includes(story.id)
  const [talk, setTalk] = useState(false)
  const [total, setTotal] = useState<number | null>(null)
  const said = total ?? comments
  const talkId = useId()
  const cardRef = useRef<HTMLElement>(null)
  const talkRef = useRef<HTMLDivElement>(null)
  const openTalk = () => {
    setTalk((on) => !on)
    if (!talk)
      window.requestAnimationFrame(() => {
        const top = cardRef.current?.getBoundingClientRect().top ?? 0
        if (top < 70 || top > window.innerHeight * 0.6) cardRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
        talkRef.current?.focus({ preventScroll: true })
      })
  }
  return (
    <article ref={cardRef} data-open={talk ? '' : undefined} className={twMerge(cardClass, 'scroll-mt-28', talk && 'grid gap-x-8 gap-y-4 sm:grid-cols-2 sm:items-start', first && 'pt-4 xl:pt-0')}>
      <div className="min-w-0">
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
        {inPlace ? (
          <Act label={countLabel(said, 'Comment', 'comment', 'comments')} pressed={talk} expanded={talk} controls={talk ? talkId : undefined} onClick={openTalk} icon={<MessageCircle className={iconClass} fill={talk ? 'currentColor' : 'none'} aria-hidden="true" />} />
        ) : (
          <Act label={countLabel(comments, 'Comment', 'comment', 'comments')} to={`${storyPath(story.id)}#comments`} icon={<MessageCircle className={iconClass} aria-hidden="true" />} />
        )}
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
      </div>
      {talk && <Talk panelRef={talkRef} id={talkId} target={{ kind: 'story', id: story.id }} path={storyPath(story.id)} title={story.h} track={track} onClose={() => setTalk(false)} onTotal={setTotal} />}
    </article>
  )
}

/* ---------- The four actions ---------- */

const iconClass = 'size-[17px] flex-none'
/** "Like", "1 like", "12 likes": one string, so a translator sees the whole label. */
const countLabel = (n: number, none: string, one: string, many: string) => (n > 0 ? `${new Intl.NumberFormat('en', { notation: 'compact' }).format(n)} ${n === 1 ? one : many}` : none)

function Actions({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div data-actions="" className={twMerge('-mx-2 mt-3 flex items-center justify-between gap-x-1 max-[379px]:-mx-1 max-[379px]:gap-x-0 sm:-mx-2.5 sm:justify-start sm:gap-x-2', className)}>{children}</div>
}

/** `iconOnly`: on the narrowest phones the four do not fit with every word, so this one keeps its icon and a spoken label. */
function Act({ label, icon, pressed, tone, onClick, to, track, iconOnly, expanded, controls }: { label: string; icon: React.ReactNode; pressed?: boolean; tone?: 'signal'; onClick?: () => void; to?: string; track?: string; iconOnly?: boolean; /** For a button that opens something in place. */ expanded?: boolean; controls?: string }) {
  const text = <span className={iconOnly ? 'max-[379px]:sr-only' : undefined}>{label}</span>
  const cls = twMerge(
    'inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2 max-[379px]:gap-1 max-[379px]:px-1 text-[13.5px] font-semibold tabular-nums transition-colors duration-150 hover:bg-paper sm:px-2.5',
    pressed ? (tone === 'signal' ? 'text-signal-deep' : 'text-ink') : 'text-muted hover:text-ink'
  )
  if (to) return <Link to={to} onClick={onClick} className={cls} data-track={track}>{icon}{text}</Link>
  return (
    <button type="button" aria-pressed={expanded === undefined ? pressed : undefined} aria-expanded={expanded} aria-controls={controls} onClick={onClick} className={cls} data-track={track}>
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
