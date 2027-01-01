import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Play } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { useSiteActions } from '@/lib/actions'
import { useConsent } from '@/lib/consent'
import { listenState, pause as pauseListening } from '@/live/listen'
import { docked } from '@/live/miniPlayer'
import { LISTEN_STARTED, VIDEO_STARTED, type VideoItem, useAutoplay, useVideoSound } from '@/live/video'
import { EMBED_ORIGIN, clock, embedUrl, isVideoId, watchUrl } from '@/live/videoApi'

/**
 * YouTube's own embedded player, loaded only when the reader asks for it.
 *
 * Until then this is a picture and a play button: nothing of YouTube's player is on the page. On
 * play, a reader who has allowed "Video by YouTube" (Cookie settings) gets the player at once; one
 * who has not is asked here, in the player's own space, with a link to watch on YouTube instead.
 * The player comes from youtube-nocookie.com (YouTube's privacy-enhanced mode), in an iframe of
 * its own, never nested, and exactly as YouTube serves it: its controls, branding and adverts are
 * untouched, and once it is playing nothing of ours is drawn over it. It is never smaller than
 * 200 by 200 pixels (YouTube's minimum).
 *
 * It starts from the reader's own press, with sound. With `autoplay`, and only for a reader who has
 * allowed "Video by YouTube" and has not switched autoplay off (useAutoplay: also off for reduced
 * motion and data saving), it also starts by itself once more than half of it has been on screen
 * for a moment, as YouTube's rules for autoplay ask. Never while another video is playing in view:
 * one player plays by itself at a time. Scrolled mostly away it is paused, and it goes on when it
 * is back; in a hidden tab it is paused too; wholly off the screen it is a picture again.
 *
 * It starts with its sound (the owner's choice), where that can be: a browser lets a page make
 * sound only once the reader has pressed or typed something on it, so before that the video starts
 * silent and is given its sound at the reader's first press anywhere. If the browser still refuses
 * the sound, the video goes on without it. Silent too while the listening player is speaking, and
 * after the reader has pressed "Mute" (useVideoSound), until they press "Sound on". `sound`,
 * raised, turns the sound on or off. Until permission is given nothing of this applies: the
 * picture waits for a press, and the press asks.
 *
 * This is not the site's own VideoPlayer (components/media): no pre-roll of ours ever runs here.
 * Starting a video pauses the listening player; the listening player starting puts the video away.
 * So does another of these players starting: one video plays on a page at a time.
 *
 * `inFeed` is for a player that sits in a card among headlines (VideoCard): a smaller play mark, a
 * picture that waits until it is near the screen, a question that takes the height its words need
 * in a narrow card, and a player that is paused once the reader has scrolled well past it (asked of
 * YouTube's player by message; nothing is started again when they come back).
 */
export type PlayerMode = 'poster' | 'ask' | 'playing'

/** The player playing now, and whether the reader can see it: nothing starts by itself over one in view. */
let current: { id: symbol; inView: boolean } | null = null

export function YouTubePlayer({ video, channel, wanted = false, inFeed = false, autoplay = false, request = 0, sound = 0, onMode, onSilent, onEnded, time, className }: {
  video: VideoItem
  /** The broadcaster's name, for the play button's label. */
  channel: string
  /** The reader has just pressed play on this very video somewhere else on the page. */
  wanted?: boolean
  inFeed?: boolean
  /** May start by itself, without sound, when it comes into view (for a reader who allowed YouTube and kept autoplay on). */
  autoplay?: boolean
  /** Raised by one each time the reader presses play on this video somewhere else in its card (its title). */
  request?: number
  /** Raised by one each time the reader turns the sound of a video that started by itself on or off. */
  sound?: number
  /** Told whether a video playing by itself is without sound now (also when the reader mutes it in YouTube's own controls). */
  onSilent?: (silent: boolean) => void
  /** Told when the video has played to its end (heard from YouTube's player; only where it takes commands). */
  onEnded?: () => void
  /**
   * Given a way to ask which second the video has reached, for "Keep listening" to go on from
   * there. YouTube's player says the time only now and then, so between two sayings it is reckoned
   * from the clock while the video plays.
   */
  time?: { current: () => number }
  /**
   * Told when the player changes: `byReader` is false when it started by itself, was put away by
   * something else starting, or by permission being withdrawn. `auto` is true while it plays by
   * itself.
   */
  onMode?: (mode: PlayerMode, byReader: boolean, auto: boolean) => void
  className?: string
}) {
  const { allows, grant } = useConsent()
  const { openCookieSettings } = useSiteActions()
  const allowed = allows('video')
  const [mode, setMode] = useState<PlayerMode>(() => (wanted ? (allowed ? 'playing' : 'ask') : 'poster'))
  const [noPicture, setNoPicture] = useState(false)
  const ask = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const told = useRef(onMode)
  told.current = onMode
  const me = useRef(Symbol('player')).current
  // `auto`: playing by itself. `muted`: the player was started without sound (its address says so, and stays as it is when the reader turns the sound on).
  const [auto, setAuto] = useState(false)
  const [muted, setMuted] = useState(false)
  // YouTube's player has arrived in its frame: until then the video's picture stays where it was, behind it.
  const [arrived, setArrived] = useState(false)
  // Playing by itself without sound now. What the card's sound button shows.
  const [silent, setSilentState] = useState(false)
  const timeRef = useRef(time)
  timeRef.current = time
  const toldEnded = useRef(onEnded)
  toldEnded.current = onEnded
  const toldSilent = useRef(onSilent)
  toldSilent.current = onSilent
  const setSilent = (next: boolean) => {
    setSilentState(next)
    toldSilent.current?.(next)
  }
  const soundChoice = useVideoSound()
  // Read when a video starts, from a timer set earlier: the choice as it is then, not as it was.
  const soundOn = useRef(soundChoice.on)
  soundOn.current = soundChoice.on
  const go = (next: PlayerMode, byReader = true, byItself = false) => {
    if (next !== 'playing' || mode !== 'playing') {
      // By itself: with sound if the reader has not muted videos, nothing is being read aloud, and
      // the reader has pressed or typed something on this page (before that a browser allows no sound).
      const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
      const quiet = next === 'playing' && byItself && (!soundOn.current || listenState().status === 'playing' || activation?.hasBeenActive === false)
      setMuted(quiet)
      setSilent(quiet)
    }
    setAuto(next === 'playing' && byItself)
    if (next !== 'playing') setArrived(false)
    setMode(next)
    told.current?.(next, byReader, next === 'playing' && byItself)
  }
  const autoNow = useRef(false)
  autoNow.current = mode === 'playing' && auto
  const autoplayChoice = useAutoplay()
  const mayStart = autoplay && allowed && autoplayChoice.on

  // An id is put into the player's address only if it is exactly a video id. In a feed, and where it
  // may start by itself, the player also takes commands by message (to be paused, to be given its
  // sound), from this site's own address only.
  const src = embedUrl(video.id, { autoplay: true, mute: muted, ...((inFeed || autoplay) && typeof window !== 'undefined' ? { api: true, origin: window.location.origin } : {}) })
  const onYouTube = watchUrl(video.id)
  const post = (message: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), EMBED_ORIGIN)
  // What the player is asked to be doing. A player still loading hears nothing, so this is kept and
  // said when it answers that it is ready, and again each time it changes.
  const want = useRef({ play: true, sound: true })
  const ready = useRef(false)
  const apply = () => {
    if (!ready.current) return
    if (want.current.sound) {
      post({ event: 'command', func: 'unMute', args: [] })
      post({ event: 'command', func: 'setVolume', args: [100] })
    } else post({ event: 'command', func: 'mute', args: [] })
    post({ event: 'command', func: want.current.play ? 'playVideo' : 'pauseVideo', args: [] })
  }
  // Playing, where the player takes commands: ask it to say when it is ready (as YouTube's own
  // script for embedders does), and listen for that from its own frame and address only.
  const commanded = inFeed || autoplay
  useEffect(() => {
    if (mode !== 'playing' || !commanded) return
    ready.current = false
    want.current = { play: true, sound: !muted }
    let knock = 0
    let check = 0
    // YouTube's own words for what the player is doing: 1 playing, 3 loading the next seconds.
    let doing: number | null = null
    // The second the video had reached when YouTube last said, when that was, and how fast it plays.
    const reached = { second: 0, at: Date.now(), rate: 1 }
    const now = () => reached.second + (doing === 1 ? ((Date.now() - reached.at) / 1000) * reached.rate : 0)
    const heard = (e: MessageEvent) => {
      if (e.origin !== EMBED_ORIGIN || e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return
      let said: { event?: unknown; info?: { playerState?: unknown; muted?: unknown; currentTime?: unknown; playbackRate?: unknown } | null }
      try {
        said = JSON.parse(e.data)
      } catch {
        return
      }
      if (said.event !== 'onReady' && said.event !== 'infoDelivery' && said.event !== 'initialDelivery') return
      if (typeof said.info?.playbackRate === 'number') reached.rate = said.info.playbackRate
      if (typeof said.info?.currentTime === 'number') Object.assign(reached, { second: said.info.currentTime, at: Date.now() })
      if (typeof said.info?.playerState === 'number') {
        // 0: played to its end. Said once, as it happens.
        if (said.info.playerState === 0 && doing !== 0) toldEnded.current?.()
        // Stopping or starting: the time reckoned so far is kept, and the clock starts from here.
        Object.assign(reached, { second: now(), at: Date.now() })
        doing = said.info.playerState
      }
      if (timeRef.current) timeRef.current.current = now
      // The reader's own press on the player's sound control is heard too, so the card's button says what is so.
      if (typeof said.info?.muted === 'boolean' && autoNow.current && ready.current) setSilent(said.info.muted)
      if (ready.current) return
      ready.current = true
      window.clearInterval(knock)
      apply()
      // Started by itself with its sound, and not playing a few seconds on: the browser refused
      // the sound. It goes on without it, which a browser always allows.
      check = window.setTimeout(() => {
        if (!autoNow.current || !want.current.sound || !want.current.play || doing === 1 || doing === 3) return
        want.current.sound = false
        setSilent(true)
        apply()
      }, 3000)
    }
    window.addEventListener('message', heard)
    knock = window.setInterval(() => post({ event: 'listening', id: 1, channel: 'widget' }), 500)
    return () => {
      window.clearInterval(knock)
      window.clearTimeout(check)
      window.removeEventListener('message', heard)
    }
  }, [mode, commanded])
  // Started silent only because the reader had not yet pressed anything on the page: their first
  // press or key, anywhere, gives the video its sound.
  useEffect(() => {
    if (mode !== 'playing' || !auto || !silent || !muted || !soundChoice.on || listenState().status === 'playing') return
    const first = () => {
      want.current.sound = true
      setSilent(false)
      apply()
    }
    window.addEventListener('pointerup', first, { once: true })
    window.addEventListener('keydown', first, { once: true })
    return () => {
      window.removeEventListener('pointerup', first)
      window.removeEventListener('keydown', first)
    }
  }, [mode, auto, silent, muted, soundChoice.on])

  // Playing: quiet the listening player (a video that started by itself leaves it alone, and is silent beside it), and say so for anything else that plays.
  useEffect(() => {
    if (mode !== 'playing') return
    if (!auto) pauseListening()
    // Said before this player starts listening, so it does not hear itself.
    window.dispatchEvent(new Event(VIDEO_STARTED))
    current = { id: me, inView: true }
    const away = () => go('poster', false)
    // Something is read aloud: a video the reader started is put away, one playing by itself loses its sound.
    const hush = () => {
      want.current.sound = false
      setSilent(true)
      apply()
    }
    window.addEventListener(LISTEN_STARTED, auto ? hush : away)
    // Another video started somewhere on the page: this one is put away.
    window.addEventListener(VIDEO_STARTED, away)
    return () => {
      if (current?.id === me) current = null
      window.removeEventListener(LISTEN_STARTED, away)
      window.removeEventListener(LISTEN_STARTED, hush)
      window.removeEventListener(VIDEO_STARTED, away)
    }
  }, [mode, auto])
  // Permission withdrawn while a video is up: the player goes. So does one playing by itself when autoplay is switched off.
  useEffect(() => {
    if (mode !== 'playing') return
    if (!allowed || (auto && !mayStart)) go('poster', false)
  }, [allowed, mayStart])
  // Play pressed on the card's title: the same as pressing the picture.
  useEffect(() => {
    if (request > 0 && mode === 'poster') go(allowed ? 'playing' : 'ask')
  }, [request])
  // The reader turns the sound of a video that started by itself on or off: remembered for the videos after it.
  useEffect(() => {
    if (sound <= 0 || mode !== 'playing' || !auto) return
    const on = silent
    want.current.sound = on
    if (on) {
      want.current.play = true
      pauseListening()
    }
    setSilent(!on)
    soundChoice.set(on)
    apply()
  }, [sound])
  // Waiting as a picture, and allowed to start by itself: more than half on screen for a moment, it starts without sound.
  useEffect(() => {
    const el = box.current
    if (mode !== 'poster' || !mayStart || !el || typeof IntersectionObserver === 'undefined') return
    let timer = 0
    const io = new IntersectionObserver(
      (entries) => {
        window.clearTimeout(timer)
        const seen = entries[entries.length - 1]
        if (!seen || seen.intersectionRatio < 0.6) return
        timer = window.setTimeout(() => {
          // Not in a tab nobody is looking at, and never over a video that is playing in view.
          // Nor while the reader is listening to a video in the docked player (live/miniPlayer.ts).
          if (document.visibilityState !== 'visible' || current?.inView || docked()) return
          go('playing', false, true)
        }, 700)
      },
      { threshold: [0, 0.6] }
    )
    io.observe(el)
    return () => {
      window.clearTimeout(timer)
      io.disconnect()
    }
  }, [mode, mayStart])
  // Playing by itself: paused once it is mostly off the screen or the tab is hidden, and on again
  // when it is back; wholly off the screen it is put away, and is a picture again.
  useEffect(() => {
    const el = box.current
    if (mode !== 'playing' || !auto || !el || typeof IntersectionObserver === 'undefined') return
    let paused = false
    let inView = true
    const set = () => {
      const show = inView && document.visibilityState === 'visible'
      if (current?.id === me) current.inView = show
      if (show === !paused) return
      paused = !show
      want.current.play = show
      apply()
    }
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries[entries.length - 1]
        const ratio = seen?.intersectionRatio ?? 0
        if (seen && !seen.isIntersecting) return go('poster', false)
        // Between the two it stays as it is, so a card resting on the edge does not stop and start.
        if (ratio < 0.4) inView = false
        else if (ratio >= 0.6) inView = true
        set()
      },
      { threshold: [0, 0.4, 0.6] }
    )
    io.observe(el)
    document.addEventListener('visibilitychange', set)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', set)
    }
  }, [mode, auto])
  // In a feed, started by the reader: scrolled well off the screen while playing, the video is paused where it is.
  useEffect(() => {
    const el = box.current
    if (mode !== 'playing' || auto || !inFeed || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        const here = !!entries[entries.length - 1]?.isIntersecting
        if (current?.id === me) current.inView = here
        if (!here) {
          want.current.play = false
          apply()
        }
      },
      // "Well off": the whole player is more than a quarter of a screen past either edge.
      { rootMargin: '25% 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [mode, auto, inFeed])
  // The question takes the keyboard when it appears, so a screen reader hears it.
  useEffect(() => {
    if (mode === 'ask') ask.current?.focus()
  }, [mode])

  if (!isVideoId(video.id) || !src || !onYouTube) return null
  const what = `${video.title}, from ${channel}`

  return (
    <div ref={box} data-player={mode} data-auto={auto ? '' : undefined} className={twMerge('relative aspect-video min-h-[200px] w-full min-w-[200px] overflow-hidden bg-black', mode === 'ask' && (inFeed ? 'aspect-auto' : 'aspect-auto sm:aspect-video'), className)}>
      {mode === 'playing' ? (
        <>
          {/* The video's picture, behind the player, until the player has arrived: no black gap. Nothing is ever drawn over the player. */}
          {!arrived && !noPicture && <img src={video.poster} alt="" aria-hidden="true" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" />}
          <iframe
            ref={frame}
            key={video.id}
            src={src}
            title={`YouTube video player: ${what}`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share"
            allowFullScreen
            // YouTube asks embedders to say where the player is shown: our address, nothing more.
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setArrived(true)}
            className={twMerge('absolute inset-0 size-full border-0 transition-opacity duration-300 motion-reduce:transition-none', !arrived && 'opacity-0')}
          />
        </>
      ) : mode === 'ask' ? (
        <div
          ref={ask}
          tabIndex={-1}
          role="group"
          aria-label="Allow YouTube to play this video?"
          className={twMerge('flex size-full min-h-[240px] flex-col justify-center gap-3 bg-ink-2 px-5 py-6 text-white outline-none', !inFeed && 'sm:absolute sm:inset-0 sm:min-h-0 sm:gap-4 sm:px-9')}
        >
          <p className={twMerge('text-[19px] font-bold leading-tight tracking-[-0.02em]', !inFeed && 'sm:text-[24px]')}>This video plays from YouTube</p>
          <p className={twMerge('max-w-[56ch] text-[13.5px] leading-snug text-mirror-light', !inFeed && 'sm:text-[15px]')}>
            Playing it loads YouTube’s player on this page. YouTube, a Google service, then receives your IP address and what you watch, may store cookies, and may show its own adverts. Nothing is loaded from YouTube’s player until you agree.
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <button
              type="button"
              data-track="video:allow"
              onClick={() => {
                grant('video')
                go('playing')
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-signal px-5 text-[15px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover"
            >
              <Play size={15} fill="currentColor" strokeWidth={0} aria-hidden="true" /> Allow YouTube and play
            </button>
            <a
              href={onYouTube}
              target="_blank"
              rel="noopener noreferrer"
              data-track="video:youtube"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-mirror/50 px-5 text-[15px] font-semibold text-white transition-colors duration-150 hover:border-white"
            >
              Watch on YouTube <ArrowUpRight size={16} strokeWidth={2.2} aria-hidden="true" /><span className="sr-only"> (opens YouTube)</span>
            </a>
            <button type="button" onClick={() => go('poster')} className="min-h-11 px-2 text-[14px] font-semibold text-mirror-light underline decoration-mirror/50 underline-offset-4 hover:text-white">
              Not now
            </button>
          </div>
          <p className="text-[12.5px] text-mirror">
            Your choice is remembered and can be changed in{' '}
            <button type="button" onClick={openCookieSettings} className="font-semibold text-mirror-light underline decoration-mirror/50 underline-offset-[3px] hover:text-white">Cookie settings</button>.
          </p>
        </div>
      ) : (
        <button
          type="button"
          data-track="video:play"
          onClick={() => go(allowed ? 'playing' : 'ask')}
          aria-label={`Play video: ${what}${video.live ? ', live now' : ''}. Plays from YouTube.`}
          className="group absolute inset-0 block size-full cursor-pointer text-left"
        >
          {noPicture ? (
            <span aria-hidden="true" className="plate-dark absolute inset-0" />
          ) : (
            <img
              src={video.poster}
              alt=""
              loading={inFeed ? 'lazy' : undefined}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setNoPicture(true)}
              className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-[var(--ease-out-strong)] motion-safe:group-hover:scale-[1.015]"
            />
          )}
          <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/5 to-ink/25" />
          <span aria-hidden="true" className={twMerge('absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-signal text-ink shadow-[0_14px_40px_-10px_rgba(0,0,0,.7)] transition-transform duration-200 ease-out group-hover:scale-105 group-focus-visible:scale-105 motion-reduce:transition-none', inFeed ? 'size-[60px]' : 'size-[68px] sm:size-[84px]')}>
            <Play className={inFeed ? 'ml-1 size-6' : 'ml-1 size-7 sm:size-9'} fill="currentColor" strokeWidth={0} />
          </span>
          {video.live ? (
            <LiveBadge className="absolute left-3 top-3 sm:left-4 sm:top-4" />
          ) : (
            video.durationS !== null && <span aria-hidden="true" className="absolute bottom-3 right-3 rounded-[3px] bg-ink/85 px-1.5 py-0.5 text-[12.5px] font-semibold tabular-nums text-white sm:bottom-4 sm:right-4">{clock(video.durationS)}</span>
          )}
        </button>
      )}
    </div>
  )
}

/** "Live": on air when YouTube was last asked, a few minutes ago at most. The dot is still for reduced motion. */
export function LiveBadge({ className }: { className?: string }) {
  return (
    <span className={twMerge('inline-flex items-center gap-1.5 rounded-[3px] bg-signal px-1.5 py-0.5 text-[11.5px] font-bold uppercase tracking-[0.04em] text-ink', className)}>
      <span aria-hidden="true" className="relative inline-flex size-1.5">
        <span className="absolute inset-0 rounded-full bg-ink opacity-50 motion-safe:animate-ping" />
        <span className="relative size-1.5 rounded-full bg-ink" />
      </span>
      Live
    </span>
  )
}

/**
 * YouTube's icon, as YouTube publishes it (colours and shape unchanged), for the line that says
 * where the videos come from. Never smaller than 12px tall, per YouTube's branding guidelines.
 */
export function YouTubeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28.57 20" role="img" aria-label="YouTube" className={twMerge('h-4 w-auto flex-none', className)}>
      <path fill="#FF0000" d="M27.9727 3.12324C27.6435 1.89323 26.6768 0.926623 25.4468 0.597366C23.2197 2.24288e-07 14.285 0 14.285 0C14.285 0 5.35042 2.24288e-07 3.12323 0.597366C1.89323 0.926623 0.926623 1.89323 0.597366 3.12324C2.24288e-07 5.35042 0 10 0 10C0 10 2.24288e-07 14.6496 0.597366 16.8768C0.926623 18.1068 1.89323 19.0734 3.12323 19.4026C5.35042 20 14.285 20 14.285 20C14.285 20 23.2197 20 25.4468 19.4026C26.6768 19.0734 27.6435 18.1068 27.9727 16.8768C28.5701 14.6496 28.5701 10 28.5701 10C28.5701 10 28.5677 5.35042 27.9727 3.12324Z" />
      <path fill="#FFFFFF" d="M11.4253 14.2854L18.8477 10.0004L11.4253 5.71533V14.2854Z" />
    </svg>
  )
}
