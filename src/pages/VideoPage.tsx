import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Play } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OtherMark } from '@/components/feed/Headlines'
import { Container, LiveDot, TextLink } from '@/components/ui'
import { HoverPreview } from '@/components/video/HoverPreview'
import { LiveBadge, YouTubeIcon, YouTubePlayer } from '@/components/video/YouTubePlayer'
import { useEdition } from '@/lib/edition'
import { type VideoAnswer, type VideoChannel, type VideoItem, useVideo } from '@/live/video'
import { clock, isVideoId } from '@/live/videoApi'
import { ago } from '@/live/webTrends'
import { NotFoundPage } from '@/pages/NotFoundPage'

/*
 * The Video desk: the latest videos from news broadcasters' own YouTube channels, for the reader's
 * edition. None of it is MirrorActu reporting, and the page says so at its head: the videos are
 * the broadcasters', listed through the YouTube Data API and played in YouTube's own player.
 *
 * On ink, a stage: the chosen video in the player (a picture until the reader presses play, see
 * YouTubePlayer), with its broadcaster, time and title under it, and what is next beside it (under
 * it on phones). Below, on white: a filter by broadcaster and every video as a card; pressing one
 * brings it to the stage and plays it there. A mouse resting on a card shows its video there,
 * without sound, for a reader who has allowed YouTube (HoverPreview). One video plays at a time.
 *
 * No adverts are placed on this page (Layout, AD_FREE). With nothing to show for this edition (no
 * key at the API, the source down, too few videos) the page is "Not found" and nothing links here.
 */

const FIRST = 12
const MORE = 12

export function VideoPage() {
  const { status, answer } = useVideo()
  if (status === 'loading') return <Waiting />
  if (status === 'off' || !answer) return <NotFoundPage />
  return <Desk answer={answer} />
}

/** The stage's shape while the first answer is on its way. Nothing pretends to be a video. */
function Waiting() {
  return (
    <section aria-busy="true" aria-label="Loading video" className="min-h-[70vh] bg-ink">
      <Container className="pb-10 pt-6 lg:pt-9">
        <div className="shimmer-dark h-12 w-40 rounded-[4px]" />
        <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="shimmer-dark -mx-[18px] aspect-video sm:mx-0 sm:rounded-[var(--radius-media)]" />
          <div className="hidden space-y-4 lg:block">
            {[0, 1, 2, 3].map((i) => <div key={i} className="shimmer-dark h-[76px] rounded-[4px]" />)}
          </div>
        </div>
      </Container>
    </section>
  )
}

function Desk({ answer }: { answer: VideoAnswer }) {
  const [country] = useEdition()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const stage = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const channels = useMemo(() => new Map(answer.channels.map((c) => [c.id, c])), [answer.channels])
  const items = answer.items.filter((v) => isVideoId(v.id) && channels.has(v.channelId))

  // The video on the stage: the one the address names (?v=), otherwise the first (a live stream, or the newest).
  // Once a video is on the stage it stays there until the reader picks another: a newer list arriving
  // (every few minutes) must never pull a playing video away, even if it has left the list.
  const named = params.get('v')
  const held = useRef<{ video: VideoItem; channel: VideoChannel } | null>(null)
  const keep = held.current && (!named || held.current.video.id === named) ? held.current : null
  const current = items.find((v) => v.id === named) ?? (keep ? (items.find((v) => v.id === keep.video.id) ?? keep.video) : items[0])
  // Pressed somewhere (a card here, or the strip on the front page): the player starts it, asking first if it must.
  const [wantedId, setWantedId] = useState<string | null>(() => ((location.state as { play?: boolean } | null)?.play && named ? named : null))

  const [filter, setFilter] = useState<string | null>(null)
  const [count, setCount] = useState(FIRST)
  useEffect(() => setCount(FIRST), [filter])
  const active = filter && channels.has(filter) ? filter : null

  if (!current) return <NotFoundPage />
  const channel = channels.get(current.channelId) ?? keep!.channel
  held.current = { video: current, channel }
  const rest = items.filter((v) => v.id !== current.id)
  const next = rest.slice(0, 5)
  // Everything: what is not already on the stage or beside it. One broadcaster: all of theirs.
  const pool = active ? items.filter((v) => v.channelId === active) : rest.slice(next.length)
  const shown = pool.slice(0, count)
  const liveCount = items.filter((v) => v.live).length

  const choose = (v: VideoItem) => {
    setWantedId(v.id)
    setParams({ v: v.id }, { replace: true, preventScrollReset: true })
    // Up to the stage, and the keyboard with it.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    stage.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    window.setTimeout(() => title.current?.focus({ preventScroll: true }), 0)
  }

  return (
    <>
      <section aria-labelledby="video-title" className="relative bg-ink text-white">
        <Container className="pb-8 pt-5 lg:pb-11 lg:pt-7">
          {/* The desk line: what this is, how fresh, and whose it is. */}
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b border-rule-dark pb-4 lg:pb-5">
            <div className="flex min-w-0 items-baseline gap-x-5 gap-y-1 max-sm:flex-col">
              <h1 id="video-title" className="rise flex-none text-[clamp(40px,4.6vw,64px)] font-bold leading-[0.9] tracking-[-0.045em]">Video</h1>
              <p className="min-w-0 font-serif text-[16px] font-light leading-snug text-mirror-light max-sm:hidden sm:text-[19px]">The latest from news broadcasters, as they published it.</p>
              <Link to="/watch" data-track="video:watch-feed" className="inline-flex h-10 flex-none items-center gap-2 self-center rounded-full bg-signal px-4 text-[14.5px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover max-sm:self-start">
                <Play className="size-3.5" fill="currentColor" strokeWidth={0} aria-hidden="true" /> Watch one after another
              </Link>
            </div>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-mirror">
              <span>{country.name} edition</span>
              {answer.fetchedAt && <span className="flex items-center gap-2"><LiveDot /> Checked <time dateTime={answer.fetchedAt}>{ago(answer.fetchedAt)}</time></span>}
              {liveCount > 0 && <span className="font-semibold text-signal">{liveCount === 1 ? '1 live now' : `${liveCount} live now`}</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2.5 py-3.5 text-[13px] leading-snug text-mirror">
            <p className="flex max-w-[78ch] items-start gap-2.5">
              <OtherMark dark className="mt-[3px]" />
              <span>
                <b className="font-semibold text-white">Not MirrorActu reporting.</b> These are the broadcasters’ own videos. We have not checked or edited them; they play in YouTube’s player, with YouTube’s adverts.
              </span>
            </p>
            <FromYouTube />
          </div>

          <div ref={stage} className="grid scroll-mt-[calc(var(--safe-top)+120px)] gap-x-9 gap-y-8 lg:scroll-mt-[calc(var(--safe-top)+84px)] lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] xl:gap-x-11">
            {/* The stage */}
            <article aria-labelledby="video-now" className="min-w-0">
              <YouTubePlayer
                key={current.id}
                video={current}
                channel={channel.name}
                wanted={wantedId === current.id}
                className="-mx-[18px] w-[calc(100%+36px)] sm:mx-0 sm:w-full sm:rounded-[var(--radius-media)]"
              />
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 lg:mt-5">
                <Broadcaster channel={channel} dark />
                <span aria-hidden="true" className="text-mirror/60">·</span>
                {current.live ? <LiveBadge /> : <time dateTime={current.publishedAt} className="text-[13.5px] text-mirror">{ago(current.publishedAt)}</time>}
                {!current.live && current.durationS !== null && <span className="text-[13.5px] tabular-nums text-mirror"><span className="sr-only">Length </span>{clock(current.durationS)}</span>}
              </div>
              <h2 id="video-now" ref={title} tabIndex={-1} lang={channel.lang} dir="auto" className="mt-2.5 max-w-[30em] text-[clamp(22px,2.4vw,34px)] font-bold leading-[1.12] tracking-[-0.025em] outline-none">
                {current.title}
              </h2>
              <p className="mt-3.5 flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
                <OutLink href={current.url} track="video:watch-on-youtube">Watch on YouTube</OutLink>
                <OutLink href={channel.url} track="video:channel">{`${channel.name} on YouTube`}</OutLink>
              </p>
            </article>

            {/* Next */}
            {next.length > 0 && (
              <aside aria-labelledby="video-next" className="min-w-0 border-t border-rule-dark pt-5 lg:border-l lg:border-t-0 lg:pl-9 lg:pt-0 xl:pl-11">
                <h2 id="video-next" className="text-[13px] font-semibold text-mirror">Next</h2>
                <ol className="mt-1">
                  {next.map((v, i) => (
                    <li key={v.id} className={i ? 'border-t border-rule-dark' : ''}>
                      <Row video={v} channel={channels.get(v.channelId)!} onPlay={() => choose(v)} />
                    </li>
                  ))}
                </ol>
              </aside>
            )}
          </div>
        </Container>
        <div aria-hidden="true" className="axis-x h-0.5" />
      </section>

      {/* Every video, by broadcaster */}
      <section aria-labelledby="video-all" className="py-8 lg:py-11">
        <Container>
          <div className="mb-5 lg:mb-6">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id="video-all" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">From the broadcasters</h2>
            <p className="mt-1.5 max-w-[62ch] text-[14.5px] text-muted">
              {`${answer.channels.length} broadcasters in the ${country.name} edition, newest first. Press a video to play it at the top of the page; choose a broadcaster to see only theirs.`}
            </p>
          </div>

          {answer.channels.length > 1 && (
            <div role="group" aria-label="Show videos from" className="no-scrollbar -mx-[18px] mb-6 flex gap-2 overflow-x-auto px-[18px] pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
              <Chip on={!active} onClick={() => setFilter(null)}>All</Chip>
              {answer.channels.map((c) => (
                <Chip key={c.id} on={active === c.id} onClick={() => setFilter(active === c.id ? null : c.id)}>
                  <Avatar channel={c} size={20} />
                  <span translate="no">{c.name}</span>
                </Chip>
              ))}
            </div>
          )}

          {/* Three across at most: a picture is then large enough (200px tall, YouTube's minimum for a player) for its video to play in it under a resting mouse. */}
          <ul aria-label={active ? `Videos from ${channels.get(active)!.name}` : 'All videos'} className="grid gap-x-6 gap-y-0 sm:grid-cols-2 sm:gap-y-9 lg:grid-cols-3">
            {shown.map((v) => (
              <li key={v.id} className="border-t border-rule first:border-t-0 sm:border-t-0">
                <Card video={v} channel={channels.get(v.channelId)!} current={v.id === current.id} onPlay={() => choose(v)} />
              </li>
            ))}
          </ul>
          {pool.length > count && (
            <p className="mt-8 text-center">
              <button type="button" onClick={() => setCount((n) => n + MORE)} className="inline-flex min-h-11 items-center rounded-full border border-rule-strong px-6 text-[15px] font-semibold transition-colors duration-150 hover:border-ink">
                {`Show more (${pool.length - count} more)`}
              </button>
            </p>
          )}

          {/* Whose this is, and the terms it comes under. */}
          <p className="mt-10 max-w-[92ch] border-t border-rule pt-4 text-[12.5px] leading-relaxed text-muted">
            Videos, titles and pictures come from{' '}
            <a href={answer.credit.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">YouTube</a>, listed with YouTube API Services and played in YouTube’s
            embedded player; each belongs to its broadcaster. By playing a video here you agree to the{' '}
            <a href={answer.credit.termsUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">YouTube Terms of Service</a>; Google’s use of what the player
            collects is set out in the{' '}
            <a href={answer.credit.privacyUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">Google Privacy Policy</a>. What we do and do not load from
            YouTube: <TextLink to="/legal#video" className="underline-offset-[3px]">our privacy notice</TextLink>.
          </p>
        </Container>
      </section>
    </>
  )
}

/* ---------- Parts ---------- */

/** Where the videos come from: YouTube's icon and name, on a link to YouTube. */
export function FromYouTube({ className }: { className?: string }) {
  return (
    <a
      href="https://www.youtube.com/"
      target="_blank"
      rel="noopener noreferrer"
      className={twMerge('inline-flex flex-none items-center gap-2 py-1 text-[13px] font-semibold text-mirror-light hover:text-white', className)}
    >
      <YouTubeIcon className="h-[18px]" />
      <span>Videos from YouTube<span className="sr-only"> (opens YouTube)</span></span>
    </a>
  )
}

/** The broadcaster's own picture from YouTube; its initial when YouTube gave none or it does not load. */
export function Avatar({ channel, size, dark = false }: { channel: VideoChannel; size: number; dark?: boolean }) {
  const [failed, setFailed] = useState(false)
  const box = { width: size, height: size }
  if (channel.avatar && !failed)
    return <img src={channel.avatar} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} style={box} className="flex-none rounded-full bg-paper-2 object-cover" />
  return (
    <span aria-hidden="true" style={{ ...box, fontSize: Math.round(size * 0.46) }} className={twMerge('inline-flex flex-none items-center justify-center rounded-full font-bold', dark ? 'bg-ink-3 text-mirror-light' : 'bg-paper-2 text-muted')}>
      {channel.name.charAt(0)}
    </span>
  )
}

function Broadcaster({ channel, dark = false }: { channel: VideoChannel; dark?: boolean }) {
  return (
    <a href={channel.url} target="_blank" rel="noopener noreferrer" className={twMerge('group inline-flex min-w-0 items-center gap-2.5 text-[15px] font-semibold', dark ? 'text-white' : 'text-ink')}>
      <Avatar channel={channel} size={30} dark={dark} />
      <span translate="no" className="truncate decoration-signal decoration-2 underline-offset-4 group-hover:underline">{channel.name}</span>
      <span className="sr-only"> on YouTube (opens YouTube)</span>
    </a>
  )
}

function OutLink({ href, track, children }: { href: string; track: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" data-track={track} className="inline-flex items-center gap-1 font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-4 hover:text-white">
      {children}
      <ArrowUpRight size={15} strokeWidth={2.2} aria-hidden="true" />
      <span className="sr-only"> (opens YouTube)</span>
    </a>
  )
}

/** A picture of a video with its length or "Live", and a play mark on hover. Never smaller than 120 by 70 (YouTube's minimum for a picture that starts a video). */
export function Thumb({ video, className, dark = false, preview = false }: { video: VideoItem; className?: string; dark?: boolean; /** The picture a preview on hover is laid over (HoverPreview). */ preview?: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <span data-preview={preview ? '' : undefined} className={twMerge('relative block aspect-video overflow-hidden rounded-[var(--radius-media)]', dark ? 'bg-ink-2' : 'bg-paper', className)}>
      {failed ? (
        <span aria-hidden="true" className={twMerge('absolute inset-0', dark ? 'plate-dark' : 'plate')} />
      ) : (
        <img
          src={video.thumb}
          alt=""
          width={320}
          height={180}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-[var(--ease-out-strong)] motion-safe:group-hover:scale-[1.03]"
        />
      )}
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center bg-ink/0 opacity-0 transition-[opacity,background-color] duration-200 group-hover:bg-ink/25 group-hover:opacity-100 group-focus-visible:bg-ink/25 group-focus-visible:opacity-100 motion-reduce:transition-none">
        <span className="flex size-10 items-center justify-center rounded-full bg-signal text-ink"><Play className="ml-0.5 size-[18px]" fill="currentColor" strokeWidth={0} /></span>
      </span>
      {video.live ? (
        <LiveBadge className="absolute left-1.5 top-1.5" />
      ) : (
        video.durationS !== null && <span aria-hidden="true" className="absolute bottom-1.5 right-1.5 rounded-[3px] bg-ink/85 px-1 py-px text-[11.5px] font-semibold tabular-nums text-white">{clock(video.durationS)}</span>
      )}
    </span>
  )
}

const label = (v: VideoItem, c: VideoChannel) => `Play ${v.title}, from ${c.name}, ${v.live ? 'live now' : `${ago(v.publishedAt)}${v.durationS !== null ? `, ${clock(v.durationS)} long` : ''}`}`

/** One of the next videos beside the stage: picture left, words right, on ink. */
function Row({ video, channel, onPlay }: { video: VideoItem; channel: VideoChannel; onPlay: () => void }) {
  return (
    <button type="button" onClick={onPlay} data-track="video:next" aria-label={label(video, channel)} className="group grid w-full grid-cols-[136px_minmax(0,1fr)] items-start gap-x-3.5 py-3.5 text-left">
      <Thumb video={video} dark />
      <span className="min-w-0">
        <span translate="no" className="block truncate text-[12.5px] font-semibold text-mirror">{channel.name}</span>
        <span lang={channel.lang} dir="auto" className="mt-1 line-clamp-3 text-[15px] font-semibold leading-[1.22] text-white decoration-signal decoration-2 underline-offset-[0.16em] group-hover:underline group-focus-visible:underline">{video.title}</span>
        {!video.live && <time dateTime={video.publishedAt} className="mt-1 block text-[12.5px] text-mirror">{ago(video.publishedAt)}</time>}
      </span>
    </button>
  )
}

/** A video in the grid: a row on phones, a card from 640px. Under a resting mouse its video plays in its picture, without sound, where the picture is large enough. */
function Card({ video, channel, current, onPlay }: { video: VideoItem; channel: VideoChannel; current: boolean; onPlay: () => void }) {
  return (
    <HoverPreview video={video}>
      <button
        type="button"
        onClick={onPlay}
        data-track="video:card"
        aria-label={label(video, channel)}
        aria-current={current ? 'true' : undefined}
        className="group grid w-full grid-cols-[136px_minmax(0,1fr)] items-start gap-x-3.5 py-3.5 text-left sm:block sm:py-0"
      >
        <Thumb video={video} preview />
        <span className="block min-w-0 sm:mt-3">
          <span className="flex items-center gap-2 text-[12.5px] font-semibold text-muted">
            <span className="hidden sm:inline-flex"><Avatar channel={channel} size={20} /></span>
            <span translate="no" className="truncate">{channel.name}</span>
            {current && <span className="flex-none rounded-[3px] bg-ink px-1.5 py-px text-[10.5px] font-semibold text-white">On the stage</span>}
          </span>
          <span lang={channel.lang} dir="auto" className="mt-1 line-clamp-3 text-[15.5px] font-semibold leading-[1.22] tracking-[-0.01em] text-ink decoration-signal decoration-2 underline-offset-[0.16em] group-hover:underline group-focus-visible:underline sm:mt-1.5 sm:text-[17px]">
            {video.title}
          </span>
          {!video.live && <time dateTime={video.publishedAt} className="mt-1 block text-[12.5px] text-muted sm:mt-1.5">{ago(video.publishedAt)}</time>}
        </span>
      </button>
    </HoverPreview>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={twMerge(
        'inline-flex h-10 flex-none items-center gap-2 whitespace-nowrap rounded-full border border-rule-strong px-3.5 text-[14px] font-semibold transition-colors duration-150 hover:border-ink',
        on && 'border-ink bg-ink text-white'
      )}
    >
      {children}
    </button>
  )
}
