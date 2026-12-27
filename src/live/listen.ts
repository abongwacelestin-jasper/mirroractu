/**
 * Listening: a headline's page read aloud, with one player for the whole site.
 *
 * The voice is the browser's own (Web Speech API), so it costs nothing, needs no account and
 * sends the text nowhere. What is read is exactly what the page shows: the headline, the outlet's
 * name, then the article in full where the outlet allows it (the API's `body`), otherwise the
 * outlet's summary and the short excerpt. Nothing is generated or reworded.
 *
 * One player, kept outside React (a small store read with useListen), so it goes on reading while
 * the reader scrolls or opens another page. How it differs from one long utterance:
 *   - The text is read a sentence at a time. That gives a position (progress, time left, back and
 *     forward by a sentence), and it avoids two browser faults: Chrome stops an utterance after
 *     about fifteen seconds with online voices, and a long text has no way to change speed or
 *     voice part-way through.
 *   - Pause stops the current sentence and Play says it again from its start. The API's own
 *     pause()/resume() are not used: on iPhones and on Android they either do nothing or leave the
 *     voice stuck silent.
 *   - Speaking always starts inside the reader's tap (iOS Safari refuses it otherwise); a queued
 *     headline that has to be fetched first starts as soon as its text arrives, which iOS allows
 *     once the reader has started the player.
 *   - Speed and the voice chosen for each language are remembered in this browser.
 *   - Lock-screen and headset buttons: the Media Session API is told the title and given
 *     play, pause, previous and next. Browsers show those controls for speech only in some cases
 *     (there is no audio element), so the player on the page is always the reliable control.
 */
import { useSyncExternalStore } from 'react'

import { api } from '@/lib/api'
import { read, writeStored } from '@/lib/store'
import { action } from '@/lib/track'
import type { HeadlineItemAnswer } from '@/live/headlines'

/** One thing to listen to: a headline's page, cut into sentences. */
export type ListenTrack = {
  id: string
  title: string
  outlet: string | null
  /** The language of the text ("fr", "en-GB"), which decides the voice. Null: unknown, read as English. */
  lang: string | null
  /** Its page on MirrorActu. */
  path: string
  /** What is said, in order: the headline, the outlet, then sentences. */
  parts: string[]
  /** True when the parts are the whole article, false when they are the summary and an excerpt. */
  full: boolean
}
/** A headline waiting its turn: its text is fetched when its turn comes. */
export type QueueItem = { id: string; title: string; outlet: string | null }
export type ListenStatus = 'idle' | 'loading' | 'playing' | 'paused'
/** `kind`: a woman's or a man's voice where the voice's name tells us; null when it does not. */
export type ListenVoice = { uri: string; name: string; lang: string; local: boolean; kind: 'female' | 'male' | null }
export type ListenState = {
  supported: boolean
  status: ListenStatus
  track: ListenTrack | null
  /** The part being said (or about to be). */
  index: number
  queue: QueueItem[]
  rate: number
  /** Voices on this device for the track's language, best first. Empty: the browser picks one itself, or has none. */
  voices: ListenVoice[]
  /** The voice in use, by its address. Null: the browser's choice. */
  voice: string | null
}

export const RATES = [0.8, 1, 1.25, 1.5, 2]
const RATE_KEY = 'ma-listen-rate'
const VOICE_KEY = 'ma-listen-voices'
/** Speech at 1x is close to this many characters a second, across voices: for the time left, which is shown as "about". */
const CHARS_PER_SECOND = 15

const supported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
const synth = () => window.speechSynthesis

/* ---------- Text to sentences ---------- */

/** A sentence longer than this is cut at a comma or a space: very long utterances are the ones browsers drop. */
const PART_MAX = 240

function cutLong(s: string): string[] {
  const out: string[] = []
  let rest = s
  while (rest.length > PART_MAX) {
    const head = rest.slice(0, PART_MAX)
    const at = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '))
    const cut = at > PART_MAX * 0.4 ? at + 1 : head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : PART_MAX
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** A text as sentences, in the text's own language where the browser can tell sentence ends (Intl.Segmenter). */
export function sentences(text: string, lang: string | null): string[] {
  const out: string[] = []
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.replace(/\s+/g, ' ').trim()
    if (!p) continue
    let found: string[] = []
    try {
      const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: 'sentence' }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter
      if (Seg) found = [...new Seg(lang ?? undefined, { granularity: 'sentence' }).segment(p)].map((s) => s.segment.trim()).filter(Boolean)
    } catch {
      found = []
    }
    if (!found.length) found = p.match(/[^.!?…]+[.!?…]+["”’)\]]*|[^.!?…]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [p]
    // "Dr." or "No." alone is not worth a stop: a very short piece joins the one after it.
    const joined: string[] = []
    for (const s of found) {
      const last = joined[joined.length - 1]
      if (last !== undefined && last.length < 25) joined[joined.length - 1] = `${last} ${s}`
      else joined.push(s)
    }
    for (const s of joined) out.push(...cutLong(s))
  }
  return out
}

const flat = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * What is read for a headline: its title, the outlet's name, then the whole article when the API
 * sends it (`body`: only outlets that allow it), otherwise the summary and the excerpt as the page
 * shows them. `summary`: the page's own choice of summary (the publisher's preview when it has one).
 */
export function trackOf(item: HeadlineItemAnswer['item'], summary: string | null = item.description): ListenTrack {
  const body = item.body?.trim() || null
  const excerpt = item.excerpt?.trim().replace(/\s*…$/, '') || null
  const lead = summary?.trim().replace(/…$/, '') || null
  // The summary is often the article's first sentence: not said twice.
  const covered = (text: string | null) => !!text && !!lead && flat(text).includes(flat(lead).slice(0, 90))
  const text = body ? [covered(body) ? null : lead, body] : [covered(excerpt) ? null : lead, excerpt]
  const outlet = item.source.name
  return {
    id: item.id,
    title: item.title,
    outlet,
    lang: item.lang,
    path: `/news/${item.id}`,
    parts: [...cutLong(item.title.trim()), ...(outlet ? [`${outlet}.`] : []), ...text.filter((t): t is string => !!t).flatMap((t) => sentences(t, item.lang))],
    full: !!body,
  }
}

/* ---------- The store ---------- */

const storedRate = () => {
  const r = Number(read(RATE_KEY, '1'))
  return RATES.includes(r) ? r : 1
}
const storedVoices = (): Record<string, string> => {
  try {
    const v = JSON.parse(read(VOICE_KEY, '{}'))
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

let state: ListenState = { supported, status: 'idle', track: null, index: 0, queue: [], rate: supported ? storedRate() : 1, voices: [], voice: null }
const listeners = new Set<() => void>()
function set(patch: Partial<ListenState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
  mediaSession()
}
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}
const idle: ListenState = { supported: false, status: 'idle', track: null, index: 0, queue: [], rate: 1, voices: [], voice: null }

/** The player's state, live. */
export const useListen = () => useSyncExternalStore(subscribe, () => state, () => idle)
export const listenState = () => state

/* ---------- Voices ---------- */

const base = (lang: string | null | undefined) => (lang ?? 'en').toLowerCase().split(/[-_]/)[0]

/*
 * The browser says nothing about who a voice is, only its name. These are the names the common
 * systems give their voices (Apple, Google, Microsoft, Android), so that a newsreader-like woman's
 * voice is the one a reader hears first, and the picker can sort voices into women's and men's.
 * A name on neither list is "other". The reader's own choice, once made, always wins.
 */
const FEMALE = /\bfemale\b|#female|\b(samantha|karen|moira|tessa|serena|kate|susan|victoria|allison|ava|zoe|fiona|veena|nicky|martha|stephanie|catherine|isha|sangeeta|aria|jenny|sonia|libby|natasha|zira|hazel|michelle|emma|clara|neerja|ezinne|asilia|leah|imani|luna|molly|maisie|heera|ana|am[eé]lie|audrey|aur[eé]lie|marie|denise|[eé]lo[iï]se|sylvie|julie|hortense|vivienne|ariane|charline|c[eé]line|chantal|coralie|brigitte|virginie|zuri|rehema|salma|zariyah|laila|hala|fatima|amina|helena|katja|anna|petra|marlene|m[oó]nica|paulina|elvira|dalia|helia|laura|francisca|luciana|fernanda|raquel|joana|alice|federica|elsa|isabella|kyoko|nanami|yuna|sunhi|ting-?ting|mei-?jia|sin-?ji|xiaoxiao|lekha|swara|kalpana)\b/i
const MALE = /\bmale\b|#male|\b(daniel|alex|fred|tom|oliver|arthur|aaron|gordon|rishi|ralph|albert|bruce|junior|lee|evan|nathan|reed|rocko|eddy|grandpa|david|mark|george|james|guy|ryan|christopher|eric|brian|andrew|roger|steffan|thomas|liam|william|mitchell|prabhat|abeo|chilemba|luke|elimu|ravi|thomas|henri|paul|claude|jacques|nicolas|r[eé]my|antoine|alain|jean|fabrice|g[eé]rard|daudi|rafiki|hamed|maged|tarik|shakir|hamdan|stefan|conrad|killian|jorge|juan|diego|pablo|alvaro|enrique|daniel|antonio|duarte|luca|diego|cosimo|ichiro|keita|hemant|madhur)\b/i
const kindOf = (name: string): ListenVoice['kind'] => (FEMALE.test(name) ? 'female' : MALE.test(name) ? 'male' : null)
/** The fuller voices a system offers ("Natural", "Enhanced", "Premium", "Neural", Google's online ones) sound least like a machine. */
const FULLER = /natural|neural|enhanced|premium|online|wavenet|google|siri/i

/**
 * Apple's novelty voices (bells, a pipe organ, whispering, "Bad News"): they sing or distort the
 * text, so they are not offered for reading the news. A reader who had already chosen one keeps it.
 */
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox)\b/i

function voicesFor(lang: string | null): SpeechSynthesisVoice[] {
  if (!supported) return []
  const want = base(lang)
  const mine = (typeof navigator !== 'undefined' ? navigator.language : 'en').toLowerCase().replace('_', '-')
  // A woman's voice first, then the fuller-sounding ones, then the reader's own region (en-GB before
  // en-US for a British phone), then voices on the device, then the rest by name.
  const score = (v: SpeechSynthesisVoice) => {
    const kind = kindOf(v.name)
    return (kind === 'female' ? 16 : kind === 'male' ? 0 : 6) + (FULLER.test(v.name) ? 8 : 0) + (v.lang.toLowerCase().replace('_', '-') === mine ? 4 : 0) + (v.localService ? 2 : 0) + (v.default ? 1 : 0)
  }
  return synth()
    .getVoices()
    .filter((v) => base(v.lang) === want && (!NOVELTY.test(v.name) || v.voiceURI === storedVoices()[want]))
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
}

function refreshVoices() {
  const list = voicesFor(state.track?.lang ?? null)
  const chosen = storedVoices()[base(state.track?.lang)]
  set({ voices: list.map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang, local: v.localService, kind: kindOf(v.name) })), voice: list.find((v) => v.voiceURI === chosen)?.voiceURI ?? list[0]?.voiceURI ?? null })
}
// Voices arrive after the page has loaded in Chrome and on Android.
if (supported) synth().addEventListener?.('voiceschanged', refreshVoices)

/* ---------- Speaking ---------- */

/** Each start of speech takes a new number; an utterance's events are ignored once another has started. */
let turn = 0
/** Kept so the browser does not discard an utterance that is still being said (Chrome does, and its `end` never comes). */
let speaking: SpeechSynthesisUtterance | null = null

function say(index: number) {
  const track = state.track
  if (!supported || !track) return
  if (index >= track.parts.length) return void finished()
  const mine = ++turn
  synth().cancel()
  const u = new SpeechSynthesisUtterance(track.parts[index])
  const voice = state.voice ? synth().getVoices().find((v) => v.voiceURI === state.voice) : null
  if (voice) u.voice = voice
  u.lang = voice?.lang ?? track.lang ?? 'en'
  u.rate = state.rate
  u.onend = () => {
    if (mine !== turn) return
    if (index + 1 < track.parts.length) {
      set({ index: index + 1 })
      say(index + 1)
    } else finished()
  }
  u.onerror = (e) => {
    // "interrupted" and "canceled" are our own cancel(), for a skip, a pause or a new track.
    if (mine !== turn || e.error === 'interrupted' || e.error === 'canceled') return
    set({ status: 'paused' })
  }
  speaking = u
  // Starting to speak puts a playing video away (src/components/video/YouTubePlayer.tsx): one thing at a time.
  if (state.status !== 'playing') window.dispatchEvent(new Event('ma:listen-started'))
  set({ status: 'playing', index })
  synth().speak(u)
}

function hush() {
  turn++
  speaking = null
  if (supported) synth().cancel()
}

/** The end of a track: the next in the queue, or the player rests at the top, ready to read it again. */
function finished() {
  action('listen-complete')
  if (state.queue.length) return void next()
  hush()
  set({ status: 'paused', index: 0 })
}

/** Start a track now, from the top. Call it from a tap: iOS will not speak otherwise. */
export function play(track: ListenTrack) {
  if (!supported || !track.parts.length) return
  hush()
  state = { ...state, track, index: 0, queue: state.queue.filter((q) => q.id !== track.id) }
  refreshVoices()
  say(0)
  // Readership measurement, if the reader allowed it: that a listen began, not what was heard.
  action('listen-start')
}

export function pause() {
  if (state.status !== 'playing') return
  hush()
  set({ status: 'paused' })
}

export function resume() {
  if (state.track && state.status === 'paused') say(state.index)
}

export const toggle = () => (state.status === 'playing' ? pause() : resume())

/** Back or forward by sentences. Back from the middle of the first goes to its start. */
export function skip(by: number) {
  const track = state.track
  if (!track) return
  const index = Math.max(0, Math.min(track.parts.length - 1, state.index + by))
  if (state.status === 'playing') say(index)
  else set({ index })
}

/** Go to a share of the track (0 to 1), for the progress bar. */
export function seek(share: number) {
  const track = state.track
  if (!track) return
  skip(Math.round(Math.max(0, Math.min(1, share)) * (track.parts.length - 1)) - state.index)
}

export function setRate(rate: number) {
  if (!RATES.includes(rate)) return
  writeStored(RATE_KEY, String(rate))
  set({ rate })
  // The sentence being said starts again at the new speed: an utterance's speed cannot change once it has begun.
  if (state.status === 'playing') say(state.index)
}

export function setVoice(uri: string) {
  if (!state.voices.some((v) => v.uri === uri)) return
  writeStored(VOICE_KEY, JSON.stringify({ ...storedVoices(), [base(state.track?.lang)]: uri }))
  set({ voice: uri })
  if (state.status === 'playing') say(state.index)
}

/** Stop and put the player away. The queue goes too. */
export function close() {
  hush()
  set({ status: 'idle', track: null, index: 0, queue: [] })
}

/* ---------- The queue ---------- */

export const QUEUE_MAX = 20

/** Add a headline to listen to after this one. False when it is already there, playing, or the queue is full. */
export function enqueue(item: QueueItem): boolean {
  if (!supported || state.track?.id === item.id || state.queue.some((q) => q.id === item.id) || state.queue.length >= QUEUE_MAX) return false
  set({ queue: [...state.queue, item] })
  return true
}

export const dequeue = (id: string) => set({ queue: state.queue.filter((q) => q.id !== id) })

/** On to the next queued headline: its page's data is fetched, then read. One that cannot be fetched is passed over. */
export async function next(): Promise<void> {
  const [head, ...rest] = state.queue
  if (!head) return
  hush()
  set({ status: 'loading', queue: rest })
  const mine = turn
  try {
    const answer = await api<HeadlineItemAnswer>(`/headlines/item/${head.id}`)
    // The reader pressed something else while it was on its way.
    if (mine !== turn) return
    play(trackOf(answer.item))
  } catch {
    if (mine !== turn) return
    if (state.queue.length) return next()
    set({ status: state.track ? 'paused' : 'idle' })
  }
}

/* ---------- Time ---------- */

/** Seconds left at the current speed, roughly: from the characters still to say. */
export function secondsLeft(s: ListenState): number {
  if (!s.track) return 0
  let chars = 0
  for (let i = s.index; i < s.track.parts.length; i++) chars += s.track.parts[i].length
  return Math.round(chars / (CHARS_PER_SECOND * s.rate))
}

/** The whole track's length at the current speed, in seconds, roughly. */
export function secondsTotal(track: ListenTrack, rate = 1): number {
  return Math.round(track.parts.reduce((n, p) => n + p.length, 0) / (CHARS_PER_SECOND * rate))
}

/** "about 4 min", "under a minute". */
export function roughly(seconds: number): string {
  return seconds < 50 ? 'under a minute' : `about ${Math.max(1, Math.round(seconds / 60))} min`
}

/* ---------- Lock screen and headset buttons ---------- */

let sessionReady = false
function mediaSession() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return
  const ms = navigator.mediaSession
  try {
    if (!state.track) {
      ms.metadata = null
      ms.playbackState = 'none'
      return
    }
    if (ms.metadata?.title !== state.track.title) ms.metadata = new MediaMetadata({ title: state.track.title, artist: state.track.outlet ?? 'MirrorActu', album: 'MirrorActu' })
    ms.playbackState = state.status === 'playing' ? 'playing' : 'paused'
    if (sessionReady) return
    sessionReady = true
    const on = (action: MediaSessionAction, fn: () => void) => {
      try {
        ms.setActionHandler(action, fn)
      } catch {
        /* this browser does not know the action */
      }
    }
    on('play', resume)
    on('pause', pause)
    on('stop', close)
    on('previoustrack', () => skip(-1))
    on('nexttrack', () => (state.queue.length ? void next() : skip(1)))
    on('seekbackward', () => skip(-1))
    on('seekforward', () => skip(1))
  } catch {
    /* never in the way of the reading itself */
  }
}

// A page that is closed or reloaded while speaking would otherwise keep talking in some browsers.
if (supported) window.addEventListener('pagehide', () => synth().cancel())
