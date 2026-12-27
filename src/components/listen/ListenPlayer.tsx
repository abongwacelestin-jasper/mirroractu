import React, { useEffect, useId, useRef, useState } from 'react'
import { ChevronUp, Loader2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { RATES, close, dequeue, next, roughly, secondsLeft, seek, setRate, setVoice, skip, toggle, useListen } from '@/live/listen'

const languageName = (code: string | null) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of((code ?? 'en').split('-')[0]) ?? 'this language'
  } catch {
    return 'this language'
  }
}
const rateLabel = (r: number) => `${r}×`

/**
 * The listening player: one for the whole site (components/layout/Layout), shown only while
 * something is being listened to. It stays as the reader scrolls and as they move between pages.
 *
 * A bar at the foot of the screen, above the tab bar on phones and docked bottom-right on wide
 * screens: play or pause, the headline (a link back to its page), time left, back and forward by
 * a sentence, speed, and a panel that opens upward with the sentence being read, the voice, and
 * what is queued next. The thin line along its top is the position, and can be dragged or moved
 * with the arrow keys.
 */
export function ListenPlayer() {
  const s = useListen()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const root = useRef<HTMLElement>(null)
  const active = !!s.track || s.status === 'loading'

  // The page's own foot stays reachable: room for the bar while it is up.
  useEffect(() => {
    if (!active) return
    const el = document.documentElement
    el.style.setProperty('--listen-h', '64px')
    return () => void el.style.removeProperty('--listen-h')
  }, [active])
  useEffect(() => {
    if (!active) setOpen(false)
  }, [active])
  // Escape folds the panel away when the keyboard is inside the player.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && root.current?.contains(document.activeElement)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!active) return null
  const track = s.track
  const playing = s.status === 'playing'
  const loading = s.status === 'loading'
  const parts = track?.parts.length ?? 0
  const share = parts > 1 ? s.index / (parts - 1) : 0
  const left = secondsLeft(s)
  const upNext = s.queue[0]
  const round = 'flex size-10 flex-none items-center justify-center rounded-full text-mirror-light transition-colors duration-150 hover:bg-ink-3 hover:text-white disabled:opacity-40'

  return (
    <section
      ref={root}
      aria-label="Listening player"
      className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-[54] bg-ink text-white shadow-[0_-18px_44px_-22px_rgba(14,20,36,.75)] lg:inset-x-auto lg:bottom-5 lg:right-5 lg:w-[440px] lg:overflow-hidden lg:rounded-[10px] lg:border lg:border-mirror/25 lg:shadow-[0_24px_60px_-20px_rgba(14,20,36,.7)] print:hidden"
    >
      {/* What is being read, the voice and the queue: opens upward. */}
      {open && track && (
        <div id={panelId} className="page-in max-h-[min(62dvh,480px)] overflow-y-auto overscroll-contain border-b border-rule-dark px-4 pb-4 pt-3.5 sm:px-5">
          <p className="flex items-center justify-between gap-3 text-[12px] font-semibold text-mirror">
            <span>{track.full ? `The full article, from ${track.outlet ?? 'the outlet'}` : `The headline, summary and an excerpt${track.outlet ? `, from ${track.outlet}` : ''}`}</span>
            <span className="flex-none tabular-nums">{`${s.index + 1} of ${parts}`}</span>
          </p>
          {/* The sentence being said, in the article's own words and language. */}
          <p lang={track.lang ?? undefined} translate="no" className="mt-2 min-h-[3.2em] border-l-[3px] border-signal pl-3 font-serif text-[16.5px] leading-[1.45] text-white">
            {track.parts[s.index]}
          </p>

          <div className="mt-4 grid gap-x-5 gap-y-3.5 sm:grid-cols-2">
            <div role="group" aria-label="Speed">
              <p className="text-[12px] font-semibold text-mirror">Speed</p>
              <div className="mt-1.5 flex gap-1">
                {RATES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={s.rate === r}
                    aria-label={`${r} times speed`}
                    onClick={() => setRate(r)}
                    className={twMerge('h-9 min-w-0 flex-1 rounded-full border border-rule-dark text-[13px] font-semibold tabular-nums text-mirror-light transition-colors duration-150 hover:border-mirror hover:text-white', s.rate === r && 'border-signal bg-signal text-ink hover:border-signal hover:text-ink')}
                  >
                    {rateLabel(r)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor={`${panelId}-voice`} className="text-[12px] font-semibold text-mirror">{`Voice (${languageName(track.lang)})`}</label>
              {s.voices.length > 0 ? (
                <select
                  id={`${panelId}-voice`}
                  value={s.voice ?? ''}
                  onChange={(e) => setVoice(e.target.value)}
                  translate="no"
                  className="mt-1.5 h-9 w-full min-w-0 rounded-full border border-rule-dark bg-ink-2 px-3 text-[13.5px] font-semibold text-white outline-offset-2 hover:border-mirror"
                >
                  {([['female', "Women's voices"], ['male', "Men's voices"], [null, 'Other voices']] as const).map(([kind, label]) => {
                    const group = s.voices.filter((v) => v.kind === kind)
                    if (!group.length) return null
                    const options = group.map((v) => <option key={v.uri} value={v.uri}>{`${v.name.replace(/\s*\(.*\)\s*$/, '')} · ${v.lang}`}</option>)
                    // One kind only on this device: a plain list, with no heading over it.
                    return group.length === s.voices.length ? options : <optgroup key={label} label={label}>{options}</optgroup>
                  })}
                </select>
              ) : (
                <p className="mt-1.5 text-[13px] leading-[1.4] text-mirror-light">{`This device lists no ${languageName(track.lang)} voice, so your browser reads with its own default.`}</p>
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-rule-dark pt-3">
            <p className="text-[12px] font-semibold text-mirror">{s.queue.length ? `Up next (${s.queue.length})` : 'Up next'}</p>
            {s.queue.length > 0 ? (
              <ol className="mt-1">
                {s.queue.map((q, i) => (
                  <li key={q.id} className="flex items-center gap-2 border-b border-rule-dark py-1.5 last:border-b-0">
                    <span aria-hidden="true" className="w-4 flex-none text-[12px] tabular-nums text-mirror">{i + 1}</span>
                    <Link to={`/news/${q.id}`} className="min-w-0 flex-1 text-[14px] leading-snug hover:underline">
                      <span className="line-clamp-2 font-semibold">{q.title}</span>
                      {q.outlet && <span className="block text-[12px] text-mirror" translate="no">{q.outlet}</span>}
                    </Link>
                    <button type="button" onClick={() => dequeue(q.id)} aria-label={`Remove from the queue: ${q.title}`} className={twMerge(round, 'size-9')}>
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-[13px] leading-[1.45] text-mirror-light">Open another headline and choose Listen next, under its More actions menu (the three dots), to line it up after this one.</p>
            )}
          </div>
        </div>
      )}

      {/* Where it is: a line along the top, which is also a slider. */}
      <div className="relative h-[3px] bg-ink-3">
        <div aria-hidden="true" className="h-full origin-left bg-signal motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${Math.round(share * 1000) / 10}%` }} />
        <input
          type="range"
          min={0}
          max={Math.max(1, parts - 1)}
          step={1}
          value={s.index}
          disabled={!track || parts < 2}
          onChange={(e) => seek(Number(e.target.value) / Math.max(1, parts - 1))}
          aria-label="Position in the article"
          aria-valuetext={track ? `Sentence ${s.index + 1} of ${parts}, ${roughly(left)} left` : undefined}
          className="absolute inset-x-0 -top-2.5 h-6 w-full cursor-pointer opacity-0 focus-visible:opacity-100 focus-visible:accent-signal"
        />
      </div>

      <div className="mx-auto flex h-[61px] max-w-[1320px] items-center gap-1 px-2.5 sm:gap-1.5 sm:px-4 lg:px-3">
        <button
          type="button"
          onClick={toggle}
          disabled={loading}
          data-track={playing ? 'listen:pause' : 'listen:play'}
          aria-label={loading ? 'Getting the next headline' : playing ? 'Pause' : 'Play'}
          className="flex size-11 flex-none items-center justify-center rounded-full bg-signal text-ink transition-colors duration-150 hover:bg-signal-hover disabled:opacity-70"
        >
          {loading ? <Loader2 className="size-5 motion-safe:animate-spin" aria-hidden="true" /> : playing ? <Pause className="size-5" fill="currentColor" aria-hidden="true" /> : <Play className="size-5 translate-x-px" fill="currentColor" aria-hidden="true" />}
        </button>

        <div className="min-w-0 flex-1 pl-1.5 leading-tight">
          {track ? (
            <Link to={track.path} className="block truncate text-[14.5px] font-semibold hover:underline" lang={track.lang ?? undefined}>{track.title}</Link>
          ) : (
            <span className="block truncate text-[14.5px] font-semibold">Getting the next headline…</span>
          )}
          <span className="mt-0.5 block truncate text-[12.5px] text-mirror">
            {track?.outlet && <span translate="no">{`${track.outlet} · `}</span>}
            <span>{loading ? 'One moment' : !track ? '' : left > 0 && s.index > 0 ? `${roughly(left)} left` : `${roughly(left)} to listen`}</span>
            {upNext && <span className="max-sm:hidden">{` · next: ${upNext.title}`}</span>}
          </span>
        </div>

        <button type="button" onClick={() => skip(-1)} disabled={!track || s.index === 0} aria-label="Back one sentence" className={twMerge(round, 'max-[419px]:hidden')}>
          <SkipBack className="size-[18px]" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => (track && s.index >= parts - 1 && upNext ? void next() : skip(1))} disabled={!track || (s.index >= parts - 1 && !upNext)} aria-label={track && s.index >= parts - 1 && upNext ? 'Next headline' : 'Forward one sentence'} className={round}>
          <SkipForward className="size-[18px]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setRate(RATES[(RATES.indexOf(s.rate) + 1) % RATES.length])}
          aria-label={`Speed: ${s.rate} times. Change it`}
          className="flex h-9 min-w-[46px] flex-none items-center justify-center rounded-full border border-rule-dark px-2 text-[13px] font-semibold tabular-nums text-mirror-light transition-colors duration-150 hover:border-mirror hover:text-white max-[359px]:hidden"
        >
          {rateLabel(s.rate)}
        </button>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={panelId} disabled={!track} aria-label={open ? 'Hide voice, speed and queue' : 'Voice, speed and queue'} className={round}>
          <ChevronUp className={twMerge('size-5 motion-safe:transition-transform motion-safe:duration-200', open && 'rotate-180')} aria-hidden="true" />
        </button>
        <button type="button" onClick={close} data-track="listen:close" aria-label="Stop listening and close the player" className={round}>
          <X className="size-[18px]" aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}
