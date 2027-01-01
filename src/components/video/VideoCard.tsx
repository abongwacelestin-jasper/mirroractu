import React, { useRef, useState } from 'react'
import { ArrowUpRight, Headphones, Play, Share2, Volume2, VolumeX, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OtherMark } from '@/components/feed/Headlines'
import { cardClass } from '@/components/feed/PostCard'
import { LiveDot } from '@/components/ui'
import { LiveBadge, type PlayerMode, YouTubeIcon, YouTubePlayer } from '@/components/video/YouTubePlayer'
import { useConsent } from '@/lib/consent'
import { useShare } from '@/lib/share'
import { dock } from '@/live/miniPlayer'
import { type FeedVideo, useAutoplay } from '@/live/video'
import { clock, isVideoId } from '@/live/videoApi'
import { ago } from '@/live/webTrends'
import { Avatar } from '@/pages/VideoPage'

/*
 * A broadcaster's video as a card in a feed of headlines: the same frame as the headline card
 * (components/feed/PostCard), with the video's picture and a play mark where the headline has its
 * photo, the broadcaster and the age, the broadcaster's own title, then the ways on.
 *
 * It plays where it is. Pressing play puts YouTube's own player in the picture's place (asking
 * first, in the same place, when the reader has not allowed "Video by YouTube": see YouTubePlayer),
 * and the card is marked `data-open`, so a feed set two or three to a row gives it the whole row:
 * the player is then large, with the words beside it where there is room. It keeps that row until
 * the reader closes it, also after another video has taken over, so nothing the reader is looking
 * at further down moves. One video plays at a time; one scrolled well away is paused.
 *
 * For a reader who has allowed "Video by YouTube" it also starts by itself when the card is on
 * screen (YouTubePlayer's `autoplay`), with its sound where the browser allows it, and then stays
 * the size it is: nothing on the page moves because a video began. "Mute" takes the sound away,
 * for this video and those after it; "Sound on" (or a press on the title) gives it back. The "Autoplay" switch beside the actions turns this off
 * and on for every video, in this browser; a card the reader closed does not start again.
 *
 * Never MirrorActu reporting: the other-outlet mark, the broadcaster's name and "Video" are on
 * every card, and the open card says whose it is and whose player it plays in. There is no Like,
 * Comment or Save: those are kept for headlines and stories, and a video has no page of its own
 * here to hold them. Share gives the video's address on the Video desk.
 */

const iconClass = 'size-[17px] flex-none'
const actClass =
  'inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2 text-[13.5px] font-semibold text-muted transition-colors duration-150 hover:bg-paper hover:text-ink max-[379px]:gap-1 max-[379px]:px-1 sm:px-2.5'
/** A video published within the hour is marked as new, as a headline is. */
const isFresh = (iso: string) => Date.now() - Date.parse(iso) < 3600_000

export function VideoCard({ video, channel, as: Title = 'h3', dense = false, track = 'feedvideo', className }: FeedVideo & {
  as?: 'h2' | 'h3' | 'h4'
  /** For a feed set two cards to a row: tighter type, the actions at the foot so rows line up. */
  dense?: boolean
  /** Prefix for the click names in measurement. */
  track?: string
  className?: string
}) {
  const share = useShare()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<PlayerMode>('poster')
  // Raised to ask the player to start (a press on the title); the player is made anew to close it.
  const [request, setRequest] = useState(0)
  const [made, setMade] = useState(0)
  // Playing by itself, and whether without sound; `sound` is raised to turn its sound on or off; a closed card stays closed.
  const [auto, setAuto] = useState(false)
  const [silent, setSilent] = useState(false)
  const [sound, setSound] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  // The second the video has reached, for "Keep listening" (the docked player goes on from there).
  const reached = useRef<() => number>(() => 0)
  const { allows } = useConsent()
  const autoplay = useAutoplay()
  const card = useRef<HTMLElement>(null)
  if (!isVideoId(video.id)) return null

  /** The card takes the whole row as it opens, and gives it back as it closes: keep it where the reader was looking. */
  const settle = () =>
    window.requestAnimationFrame(() => {
      const top = card.current?.getBoundingClientRect().top ?? 0
      if (top < 70 || top > window.innerHeight * 0.6) card.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
    })
  const onMode = (next: PlayerMode, byReader: boolean, byItself: boolean) => {
    setMode(next)
    setAuto(byItself)
    // Started by itself: the card keeps its size and place.
    if (byItself) return
    if (next !== 'poster') {
      if (!open) settle()
      setOpen(true)
    } else if (byReader) {
      // "Not now": the card is as it was.
      setOpen(false)
      settle()
    }
  }
  const close = () => {
    setOpen(false)
    setMode('poster')
    setMade((n) => n + 1)
    setRequest(0)
    setSound(0)
    setAuto(false)
    setDismissed(true)
    settle()
  }
  const fresh = !video.live && isFresh(video.publishedAt)

  return (
    <article
      ref={card}
      data-open={open ? '' : undefined}
      data-video={video.id}
      aria-label={`Video from ${channel.name}`}
      className={twMerge(cardClass, '@container scroll-mt-28', dense && 'h-full py-4 md:py-[18px]', className)}
    >
      <div className={twMerge('min-w-0', dense && !open && 'flex h-full flex-col', open && 'grid gap-x-8 gap-y-3.5 @[46rem]:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] @[46rem]:items-start')}>
        {/* A plain block around the player: as a flex item itself, its 16:9 box would take its width from the row's height. */}
        <div className={twMerge('min-w-0 flex-none', !open && (dense ? 'mb-3' : 'mb-3.5'))}>
          <YouTubePlayer key={made} video={video} channel={channel.name} inFeed autoplay={!dismissed} request={request} sound={sound} onMode={onMode} onSilent={setSilent} time={reached} className="rounded-[var(--radius-media)]" />
        </div>
        <div className={twMerge('flex min-w-0 flex-col', dense && !open && 'grow')}>
          <div className="flex min-w-0 items-center gap-2.5 text-[13px] leading-none">
            <OtherMark />
            <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
              <Avatar channel={channel} size={16} />
              <span className="truncate" translate="no">{channel.name}</span>
            </span>
            {video.live ? (
              <LiveBadge className="flex-none" />
            ) : (
              <time dateTime={video.publishedAt} className={twMerge('flex flex-none items-center gap-1.5 tabular-nums', fresh ? 'font-semibold text-signal-deep' : 'text-muted')}>
                {fresh ? <LiveDot live={false} className="[&>span]:bg-signal" /> : <span aria-hidden="true" className="text-faint">·</span>}
                {ago(video.publishedAt)}
              </time>
            )}
            <span className={twMerge('flex flex-none items-center gap-1 border-l border-rule-strong pl-2.5 text-muted max-[379px]:hidden', open && '@[46rem]:hidden')}>
              <Play className="size-[11px]" fill="currentColor" strokeWidth={0} aria-hidden="true" />
              Video
              {!video.live && video.durationS !== null && <span className="sr-only">{`, ${clock(video.durationS)} long`}</span>}
            </span>
          </div>
          <Title lang={channel.lang} dir="auto" className={twMerge('mt-2 text-[20px] font-bold leading-[1.2] tracking-[-0.02em] text-ink sm:text-[22px]', dense && 'mt-1.5 text-[18px] leading-[1.22] sm:text-[18.5px]', open && '@[46rem]:text-[22px]')}>
            {/* The picture is the play button; a press on the title does the same for a mouse or a finger. */}
            <span
              onClick={mode === 'poster' ? () => setRequest((n) => n + 1) : auto && silent ? () => setSound((n) => n + 1) : undefined}
              className={twMerge((mode === 'poster' || (auto && silent)) && 'cursor-pointer decoration-signal decoration-2 underline-offset-[0.16em] hover:underline')}
            >
              {video.title}
            </span>
          </Title>
          {/* Whose it is and where it plays: on every card, where a headline card has the outlet's summary. */}
          <p className={twMerge('mt-1.5 max-w-[60ch] text-[13px] leading-[1.45] text-muted', open && 'mt-2')}>
            <b className="font-semibold text-ink">Not MirrorActu reporting.</b> <span translate="no">{channel.name}</span>’s own video, as they published it. It plays here in YouTube’s player, with YouTube’s adverts.
          </p>
          <div data-actions="" className={twMerge('-mx-2 mt-3 flex flex-wrap items-center gap-x-1 max-[379px]:-mx-1 max-[379px]:gap-x-0 sm:-mx-2.5 sm:gap-x-2', dense && !open && 'mt-auto pt-2')}>
            {auto && (
              <button
                type="button"
                onClick={() => setSound((n) => n + 1)}
                data-track={`${track}:${silent ? 'sound' : 'mute'}`}
                className={twMerge('mr-1 inline-flex h-9 items-center gap-2 rounded-full pl-3 pr-3.5 text-[13.5px] font-semibold transition-colors duration-150', silent ? 'bg-ink text-white hover:bg-ink-3' : 'border border-rule-strong text-ink hover:border-ink')}
              >
                {silent ? <Volume2 className="size-4 flex-none" aria-hidden="true" /> : <VolumeX className="size-4 flex-none" aria-hidden="true" />}
                {silent ? 'Sound on' : 'Mute'}
                <span className="sr-only">{silent ? `: this video from ${channel.name} is playing without sound` : ` this video from ${channel.name}, and the videos after it`}</span>
              </button>
            )}
            <button type="button" onClick={() => share(video.title, `/video?v=${video.id}`)} data-track={`${track}:share`} className={actClass}>
              <Share2 className={iconClass} aria-hidden="true" />
              Share<span className="sr-only">{` this video from ${channel.name}`}</span>
            </button>
            <a href={video.url} target="_blank" rel="noopener noreferrer" data-track={`${track}:youtube`} className={actClass}>
              <YouTubeIcon className="h-3" />
              <span>Watch on YouTube</span>
              <ArrowUpRight className="-ml-0.5 size-[15px] flex-none" strokeWidth={2.2} aria-hidden="true" />
              <span className="sr-only"> (opens YouTube)</span>
            </a>
            {mode === 'playing' && (
              <button type="button" onClick={() => dock(video, channel, Math.floor(reached.current()))} data-track={`${track}:listen`} className={actClass} title="Moves the video to a small player that stays with you as you read on">
                <Headphones className={iconClass} aria-hidden="true" />
                Keep listening
              </button>
            )}
            <Link to={`/watch/${video.id}`} data-track={`${track}:watch`} className={twMerge(actClass, 'max-[379px]:hidden')}>
              <Play className="size-[13px] flex-none" fill="currentColor" strokeWidth={0} aria-hidden="true" />
              More videos<span className="sr-only">: opens the Watch feed at this video</span>
            </Link>
            {open || (mode === 'playing' && !auto) ? (
              <button type="button" onClick={close} data-track={`${track}:close`} className={twMerge(actClass, 'text-ink')}>
                <X className={iconClass} aria-hidden="true" />
                Close<span className="sr-only"> this video</span>
              </button>
            ) : allows('video') && autoplay.capable ? (
              <button
                type="button"
                role="switch"
                aria-checked={autoplay.chosen}
                onClick={() => autoplay.set(!autoplay.chosen)}
                data-track={`${track}:autoplay-${autoplay.chosen ? 'off' : 'on'}`}
                title={autoplay.chosen ? 'Videos start by themselves. Press to stop that.' : 'Videos wait for you to press play. Press to let them start by themselves.'}
                className={twMerge(actClass, 'ml-auto gap-2')}
              >
                <span aria-hidden="true" className={twMerge('relative h-[18px] w-8 flex-none rounded-full transition-colors duration-150', autoplay.chosen ? 'bg-ink' : 'bg-rule-strong')}>
                  <span className={twMerge('absolute top-0.5 size-[14px] rounded-full bg-white transition-[left] duration-150 motion-reduce:transition-none', autoplay.chosen ? 'left-4' : 'left-0.5')} />
                </span>
                Autoplay
              </button>
            ) : (
              <Link to="/video" data-track={`${track}:desk`} className={twMerge(actClass, 'ml-auto max-[379px]:hidden')}>
                All video
              </Link>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}
