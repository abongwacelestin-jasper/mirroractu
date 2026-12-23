import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, MessageCircle, Share2, ThumbsUp } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, NotOurs, OtherMark, OutLink, OutletIcon, isNew } from '@/components/feed/Headlines'
import { useToast } from '@/components/overlays/Toast'
import { StoryImage, hasPhoto } from '@/components/story/StoryImage'
import { OursMark } from '@/components/story/StoryParts'
import { Container, Hl, LiveDot, TextLink } from '@/components/ui'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { CATEGORIES, Category, Story, isFresh, sectionPath, storiesIn, storyDate, storyPath } from '@/data'
import { Headline, newsPath, sendReaction, useDeskTops, useHeadlines } from '@/live/headlines'
import { ago } from '@/live/webTrends'
import { api, apiOnline } from '@/lib/api'
import { useShare } from '@/lib/share'
import { useHeadlineReaction, useLikedStories, useSavedHeadlines, useSavedStories } from '@/lib/store'

/** How many cards a desk shows here; the rest are on the desk's own page. */
const SHOWN = 8
const HOUR = 3600_000

/**
 * Every desk, on the front page: the desks listed in a box on the left (a dropdown on phones),
 * and the chosen desk's newest reporting as a feed of cards on the right. One desk at a time;
 * the choice is kept in the address (?desk=) so it survives a reload and can be shared.
 * A desk with nothing is left out; with no desk at all the section is left out.
 */
export function EveryDesk() {
  const tops = useDeskTops()
  useMinute()
  const [params, setParams] = useSearchParams()
  const sectionRef = useRef<HTMLElement>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  const desks = CATEGORIES.map((c) => {
    const ours = storiesIn(c.id).find((s) => isFresh(s))
    const web = tops?.desks[c.id]
    const items = web?.items ?? []
    return { cat: c, ours, web, items, fresh: items.filter((h) => h.publishedAt && Date.now() - Date.parse(h.publishedAt) < HOUR).length }
  }).filter((d) => d.ours || d.items.length > 0)

  const asked = params.get('desk')
  const active = desks.find((d) => d.cat.id === asked) ?? desks[0]
  if (!active) return null

  const choose = (id: string) => {
    if (id === active.cat.id) return
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        next.set('desk', id)
        return next
      },
      { replace: true, preventScrollReset: true }
    )
    // Deep in a long feed, the new desk starts from its top.
    const el = sectionRef.current
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
  }

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const to = e.key === 'ArrowDown' ? (i + 1) % desks.length : e.key === 'ArrowUp' ? (i - 1 + desks.length) % desks.length : e.key === 'Home' ? 0 : e.key === 'End' ? desks.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    const id = desks[to].cat.id
    choose(id)
    tabRefs.current[id]?.focus()
  }

  return (
    <section ref={sectionRef} aria-labelledby="every-desk" className="scroll-mt-[calc(var(--safe-top)+90px)] lg:scroll-mt-[calc(var(--safe-top)+58px)] py-9 lg:py-12 xl:scroll-mt-[calc(var(--safe-top)+var(--head-h,58px))]">
      <Container className="grid gap-x-8 gap-y-4 md:grid-cols-[200px_minmax(0,1fr)] lg:grid-cols-[212px_minmax(0,1fr)] lg:gap-x-10 min-[90rem]:grid-cols-[232px_minmax(0,1fr)] min-[90rem]:gap-x-12">
        {/* The desks: a ruled box that stays in view under the header while the feed scrolls. */}
        <div className="min-w-0 md:sticky md:top-[calc(var(--safe-top)+106px)] lg:top-[calc(var(--safe-top)+74px)] md:self-start md:[--stick-gap:16px] xl:top-[calc(var(--safe-top)+var(--head-h,58px)+16px)]">
          <div className="md:overflow-hidden md:rounded-[10px] md:border md:border-rule-strong md:bg-white">
            <h2 id="every-desk" className="text-[26px] font-bold leading-none tracking-[-0.03em] md:border-b-2 md:border-ink md:px-4 md:pb-3 md:pt-3.5 md:text-[19px] md:tracking-[-0.02em]">Every desk</h2>
            <div role="tablist" aria-labelledby="every-desk" aria-orientation="vertical" className="hidden md:block">
              {desks.map((d, i) => {
                const on = d.cat.id === active.cat.id
                return (
                  <button
                    key={d.cat.id}
                    ref={(el) => void (tabRefs.current[d.cat.id] = el)}
                    type="button"
                    role="tab"
                    id={`desk-tab-${d.cat.id}`}
                    aria-selected={on}
                    aria-controls="desk-panel"
                    tabIndex={on ? 0 : -1}
                    onClick={() => choose(d.cat.id)}
                    onKeyDown={(e) => onKey(e, i)}
                    data-track="everydesk:desk"
                    title={d.fresh > 0 ? `${d.fresh} new in the last hour` : undefined}
                    className={twMerge(
                      'relative flex h-[42px] w-full items-center justify-between gap-3 px-4 text-left text-[15px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal',
                      i > 0 && 'border-t border-rule',
                      on ? 'bg-ink font-semibold text-white' : 'font-medium text-ink hover:bg-paper'
                    )}
                  >
                    {on && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-signal" />}
                    <span>{d.cat.name}</span>
                    {d.fresh > 0 && (
                      <span className={twMerge('flex items-center gap-1.5 text-[12px] font-bold tabular-nums', on ? 'text-white' : 'text-signal-deep')}>
                        <LiveDot />
                        <span aria-hidden="true">{d.fresh}</span>
                        <span className="sr-only">{`${d.fresh} new in the last hour`}</span>
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
          {/* Phones: the same choice as a dropdown, never a row that scrolls sideways. */}
          <ChoiceMenu
            className="mt-3 md:hidden"
            label="Desk"
            value={active.cat.id}
            options={desks.map((d) => ({ value: d.cat.id, label: d.cat.name, note: d.fresh > 0 ? `${d.fresh} new` : undefined }))}
            onChange={choose}
          />
        </div>

        <DeskPanel key={active.cat.id} cat={active.cat} ours={active.ours} tops={active.items} fetchedAt={active.web?.fetchedAt ?? null} stale={!!active.web?.stale} fresh={active.fresh} />
      </Container>
    </section>
  )
}

/** The chosen desk: a few words about it, then its cards, then the way to the rest. */
function DeskPanel({ cat, ours, tops, fetchedAt, stale, fresh }: { cat: Category; ours?: Story; tops: Headline[]; fetchedAt: string | null; stale: boolean; fresh: number }) {
  // The front page's list has a desk's first few; the desk's own list fills the feed up to SHOWN.
  const more = useHeadlines(cat.id, SHOWN)
  const items = useMemo(() => {
    const seen = new Set<string>()
    return [...tops, ...(more?.items ?? [])].filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true))).slice(0, ours ? SHOWN - 1 : SHOWN)
  }, [tops, more, ours])
  const counts = useCounts(items, ours?.id)
  const updated = more?.fetchedAt && (!fetchedAt || more.fetchedAt > fetchedAt) ? more.fetchedAt : fetchedAt

  return (
    <div role="tabpanel" id="desk-panel" aria-labelledby={`desk-tab-${cat.id}`} className="grid min-w-0 gap-x-10 xl:grid-cols-[minmax(0,1fr)_208px] min-[90rem]:grid-cols-[minmax(0,1fr)_248px] min-[90rem]:gap-x-12">
      {/* About the desk: above the feed, and beside it where the page is wide enough. */}
      <div className="min-w-0 border-b border-rule pb-3.5 xl:sticky xl:top-[calc(var(--safe-top)+var(--head-h,58px)+16px)] xl:col-start-2 xl:row-start-1 xl:self-start xl:border-b-0 xl:border-t-2 xl:border-ink xl:pb-0 xl:pt-3 xl:[--stick-gap:16px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 xl:block">
          <h3 className="text-[22px] font-bold leading-tight tracking-[-0.025em] max-md:sr-only xl:text-[19px]">{cat.name}</h3>
          {fresh > 0 && <p className="text-[13px] font-semibold text-signal-deep xl:mt-1">{`${fresh} new in the last hour`}</p>}
        </div>
        <p className="mt-1 text-[14.5px] leading-snug text-muted xl:mt-2">{cat.blurb}</p>
        <div className="hidden xl:block">
          <Updated at={updated} stale={stale} className="mt-3" />
          <p className="mt-3"><TextLink to={sectionPath(cat.id)} className="text-[14px]">{`All ${cat.name}`}</TextLink></p>
          {items.length > 0 && <NotOurs small className="mt-4 border-t border-rule pt-3" />}
        </div>
      </div>

      <div className="min-w-0 xl:col-start-1 xl:row-start-1">
        <ol>
          {ours && <li><OurCard story={ours} comments={counts.comments[ours.id] ?? 0} /></li>}
          {items.map((h, i) => (
            <li key={h.id}><HeadlineCard h={h} first={i === 0 && !ours} likes={counts.likes[h.id]} comments={counts.comments[h.id] ?? 0} /></li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-4">
          <TextLink to={sectionPath(cat.id)} className="text-[15px]" data-track="everydesk:all">{`All ${cat.name}`}</TextLink>
          <Updated at={updated} stale={stale} className="xl:hidden" />
        </div>
        {items.length > 0 && <NotOurs small className="mt-4 max-w-[70ch] xl:hidden" />}
      </div>
    </div>
  )
}

function Updated({ at, stale, className }: { at: string | null; stale: boolean; className?: string }) {
  if (!at) return null
  return (
    <p className={twMerge('flex items-center gap-2 text-[12.5px] text-muted', className)}>
      <LiveDot live={!stale} />
      <time dateTime={at}>{`Updated ${ago(at)}`}</time>
    </p>
  )
}

const cardClass = 'border-b border-rule py-5 md:py-6'
const titleClass = 'mt-2 text-[20px] font-bold leading-[1.2] tracking-[-0.02em] text-ink sm:text-[22px]'
const detailsClass = 'mt-1.5 line-clamp-3 max-w-[68ch] font-serif text-[16px] leading-[1.5] text-muted'

/** Another outlet's headline: its picture, the outlet and the age, the headline and its summary, the four actions. */
function HeadlineCard({ h, first, likes, comments }: { h: Headline; first: boolean; likes?: number; comments: number }) {
  const [noPic, setNoPic] = useState(false)
  const [saved, toggleSaved] = useSavedHeadlines()
  const isSaved = saved.some((x) => x.id === h.id)
  const toast = useToast()
  const share = useShare()
  const like = useLike(h.id, likes)
  const fresh = isNew(h.publishedAt)
  const pic = !!h.image && !noPic
  return (
    <article className={twMerge(cardClass, first && 'pt-4 xl:pt-0')}>
      {pic && (
        <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="group mb-3.5 block">
          <HeadlineImage h={h} ratio="aspect-[16/9] sm:aspect-[5/2] xl:aspect-[8/3]" onFail={() => setNoPic(true)} />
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
        <span className="-my-2 ml-auto flex-none"><OutLink h={h} /></span>
      </div>
      <h4 className={titleClass}>
        <Link to={newsPath(h.id)} className="group" data-track="headline:open" lang={h.lang ?? undefined}>
          <Hl>{h.title}</Hl>
          <span className="sr-only">{` (from ${h.source.name ?? 'another outlet'})`}</span>
        </Link>
      </h4>
      {h.description && <p className={detailsClass} lang={h.lang ?? undefined}>{h.description}</p>}
      <Actions>
        <Act label={countLabel(like.count, 'Like', 'like', 'likes')} pressed={like.mine} tone="signal" onClick={like.press} track="news:like" icon={<ThumbsUp key={String(like.mine)} className={twMerge(iconClass, like.mine && 'pop')} fill={like.mine ? 'currentColor' : 'none'} aria-hidden="true" />} />
        <Act label={countLabel(comments, 'Comment', 'comment', 'comments')} to={`${newsPath(h.id)}#comments`} track="everydesk:comment" icon={<MessageCircle className={iconClass} aria-hidden="true" />} />
        <Act label="Share" iconOnly onClick={() => share(h.title, newsPath(h.id))} track="everydesk:share" icon={<Share2 className={iconClass} aria-hidden="true" />} />
        <Act
          label={isSaved ? 'Saved' : 'Save'}
          pressed={isSaved}
          onClick={() => toast(toggleSaved(h) ? 'Saved. Find it under Saved.' : 'Removed from Saved')}
          track="everydesk:save"
          icon={<Bookmark key={String(isSaved)} className={twMerge(iconClass, isSaved && 'pop')} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />}
        />
      </Actions>
    </article>
  )
}

/** Our own story on the desk, while it is current: first in the feed, under the MirrorActu sign. */
function OurCard({ story, comments }: { story: Story; comments: number }) {
  const [saved, toggleSaved] = useSavedStories()
  const [liked, toggleLiked] = useLikedStories()
  const toast = useToast()
  const share = useShare()
  const isSaved = saved.includes(story.id)
  const isLiked = liked.includes(story.id)
  return (
    <article className={twMerge(cardClass, 'pt-4 xl:pt-0')}>
      {hasPhoto(story) && (
        <Link to={storyPath(story.id)} tabIndex={-1} aria-hidden="true" className="group mb-3.5 block overflow-hidden rounded-[var(--radius-media)]">
          <StoryImage story={story} caption={false} ratio="aspect-[16/9] sm:aspect-[5/2] xl:aspect-[8/3]" />
        </Link>
      )}
      <div className="flex min-w-0 items-center gap-2.5 text-[13px] leading-none">
        <OursMark label className="font-semibold text-ink" />
        <span className="text-muted">{storyDate(story)}</span>
      </div>
      <h4 className={titleClass}>
        <Link to={storyPath(story.id)} className="group"><Hl>{story.h}</Hl></Link>
      </h4>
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
  if (to) return <Link to={to} className={cls} data-track={track}>{icon}{text}</Link>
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
 * back if the API does not accept it.
 */
function useLike(id: string, initial?: number) {
  const [mine, setMine] = useHeadlineReaction(id)
  const [count, setCount] = useState(initial ?? 0)
  const busy = useRef(false)
  const toast = useToast()
  useEffect(() => {
    if (initial !== undefined) setCount(initial)
  }, [initial])
  const press = async () => {
    if (busy.current) return
    const next = mine === 1 ? 0 : 1
    const before = { mine, count }
    setMine(next)
    setCount(Math.max(0, count + (next === 1 ? 1 : -1)))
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
  return { mine: mine === 1, count: Math.max(count, mine === 1 ? 1 : 0), press }
}

/** Likes and published comments for the cards on show, asked once for the whole set. */
function useCounts(items: Headline[], storyId?: string) {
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
function useMinute() {
  const [, set] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), 60_000)
    return () => window.clearInterval(t)
  }, [])
}
