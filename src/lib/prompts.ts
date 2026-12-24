/**
 * One prompt at a time. Every optional panel that offers itself (the language offer, the desk
 * picker, today's trends, our own promo, the partner promotion, the install offer) asks here
 * before it opens, and the answer follows the same rules for all of them:
 *
 *  - The privacy choice always comes first: nothing is offered while any modal is open, and the
 *    consent dialog is a modal that stays until answered.
 *  - Never on the first page a session opens: a reader who arrives gets the page they came for.
 *  - At most one optional prompt per session, and after one has shown, none for PROMPT_REST_MS.
 *  - Never over another panel, or over a reading page once the reader has scrolled into the text.
 *  - When several want the same moment, the language offer and the welcome go first (each is
 *    asked once). The others take turns: the one that has gone longest without showing goes
 *    first, and PRIORITY settles a tie. Without this the house promo, which rests for less time
 *    than PROMPT_REST_MS, was always ahead of the install offer and the rating question, and
 *    those two could never appear.
 *
 * Each prompt keeps its own rules (its delay, how long it rests once closed, what it offers);
 * this module only answers "may I show now?". Panels the reader opens themselves (Quick look,
 * Get the app) do not ask.
 *
 * It also keeps a list of the panels on screen (bottom sheets and the live alert), so the
 * anchored advert and the live alert can stand aside while one is showing.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'

export type PromptId = 'language' | 'welcome' | 'trends' | 'house' | 'partner' | 'install' | 'rate'

/** Highest first. */
const PRIORITY: PromptId[] = ['language', 'welcome', 'trends', 'house', 'partner', 'install', 'rate']
/** Asked once each, so they keep their place at the front. */
const FIRST: PromptId[] = ['language', 'welcome']
/** After an optional prompt has shown, the next may come this much later, in a later session. */
export const PROMPT_REST_MS = 2 * 24 * 60 * 60 * 1000
const CHECK_MS = 1500

const LAST_KEY = 'ma-prompt-at'
const VISITS_KEY = 'ma-visits'
const SESSION_KEY = 'ma-prompt-session'
const LOG_KEY = 'ma-prompt-log'
const DAYS_KEY = 'ma-days'
const READS_KEY = 'ma-reads'

/* ---------- Session and storage, all tolerant of blocked storage ---------- */

type Session = { views: number; shown: PromptId | '' }
const memory: { session: Session; last: number; visits: number; days: number; reads: number; log: Partial<Record<PromptId, number>> } = { session: { views: 0, shown: '' }, last: 0, visits: 0, days: 0, reads: 0, log: {} }

function readSession(): Session {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (raw) return { ...memory.session, ...JSON.parse(raw) }
  } catch {
    /* blocked */
  }
  return memory.session
}
function writeSession(s: Session) {
  memory.session = s
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
  } catch {
    /* blocked: kept in memory for this page */
  }
}
function readNumber(key: string, fallback: number) {
  try {
    const v = Number(localStorage.getItem(key))
    return Number.isFinite(v) && v > 0 ? v : fallback
  } catch {
    return fallback
  }
}
function writeNumber(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    /* blocked */
  }
}

/** Visits to the site from this browser, this one included. Counted once per session. */
export function visitCount() {
  return readNumber(VISITS_KEY, memory.visits)
}

/** When each prompt last showed, so they take turns. */
function readLog(): Partial<Record<PromptId, number>> {
  try {
    return { ...memory.log, ...JSON.parse(localStorage.getItem(LOG_KEY) ?? '{}') }
  } catch {
    return memory.log
  }
}

/** Separate days this browser has opened the site, today included. Stored as "count:day". */
export function visitDays() {
  try {
    return Number((localStorage.getItem(DAYS_KEY) ?? '').split(':')[0]) || memory.days
  } catch {
    return memory.days
  }
}
function noteDay() {
  const today = new Date().toISOString().slice(0, 10)
  try {
    const [count, day] = (localStorage.getItem(DAYS_KEY) ?? '').split(':')
    if (day === today) return
    memory.days = (Number(count) || 0) + 1
    localStorage.setItem(DAYS_KEY, `${memory.days}:${today}`)
  } catch {
    memory.days ||= 1
  }
}

/** Stories and headline pages opened from this browser. */
export function itemsRead() {
  return readNumber(READS_KEY, memory.reads)
}

let lastView = { path: '', at: 0 }

/** Call on each page view (route change). The first view of a session also counts the visit. */
export function notePageView(path: string) {
  // The same view noted twice in a row (React's development double run) counts once.
  if (path === lastView.path && Date.now() - lastView.at < 1000) return
  lastView = { path, at: Date.now() }
  const s = readSession()
  if (s.views === 0) {
    memory.visits = visitCount() + 1
    writeNumber(VISITS_KEY, memory.visits)
  }
  writeSession({ ...s, views: s.views + 1 })
  noteDay()
  if (/(^|\/)(story|news)\/./.test(path)) {
    memory.reads = itemsRead() + 1
    writeNumber(READS_KEY, memory.reads)
  }
  emit()
}

/* ---------- Panels on screen ---------- */

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

const visible = new Set<string>()

/** Registers a panel (bottom sheet or alert) as on screen while `open` holds. */
export function useSheet(id: string, open: boolean) {
  useEffect(() => {
    if (!open) return
    visible.add(id)
    emit()
    return () => {
      visible.delete(id)
      emit()
    }
  }, [id, open])
}

const sheetsKey = () => [...visible].sort().join(',')

/** The panels on screen, other than `except`. Live, for the advert and the alert. */
export function useOtherSheets(except?: string): string[] {
  const key = useSyncExternalStore(subscribe, sheetsKey, () => '')
  return key ? key.split(',').filter((k) => k !== except) : []
}

/** A modal dialog (consent, search, the desk picker…) is open. */
export const modalOpen = () => typeof document !== 'undefined' && !!document.querySelector('[aria-modal="true"]')

/** On a story or headline page, the reader is in the text: past the top and short of the end. */
function midRead() {
  if (!/(^|\/)(story|news)\//.test(window.location.pathname)) return false
  const y = window.scrollY
  const end = document.documentElement.scrollHeight - window.innerHeight
  return y > window.innerHeight * 0.4 && y < end - window.innerHeight * 0.5
}

/* ---------- The queue ---------- */

const wanting = new Map<PromptId, number>()
let granted: PromptId | null = null
let timer = 0

function grantable(): PromptId | null {
  if (granted) return null
  const s = readSession()
  if (s.shown || s.views < 2) return null
  if (Date.now() - readNumber(LAST_KEY, memory.last) < PROMPT_REST_MS) return null
  if (visible.size || modalOpen() || midRead()) return null
  // One prompt is next in line (see the rules above); the others wait for it, even if their own
  // moment has come, since only one may show this session.
  const log = readLog()
  const turns = PRIORITY.filter((id) => !FIRST.includes(id)).sort((a, b) => (log[a] ?? 0) - (log[b] ?? 0))
  const next = [...FIRST, ...turns].find((id) => wanting.has(id))
  return next && Date.now() >= (wanting.get(next) ?? Infinity) ? next : null
}

function check() {
  const next = grantable()
  if (next) {
    granted = next
    wanting.clear()
    memory.last = Date.now()
    writeNumber(LAST_KEY, memory.last)
    memory.log = { ...readLog(), [next]: memory.last }
    try {
      localStorage.setItem(LOG_KEY, JSON.stringify(memory.log))
    } catch {
      /* blocked */
    }
    writeSession({ ...readSession(), shown: next })
    emit()
  }
  if (!wanting.size) {
    window.clearInterval(timer)
    timer = 0
  }
}

function want(id: PromptId, delayMs: number) {
  if (readSession().shown) return
  wanting.set(id, Date.now() + delayMs)
  if (!timer) timer = window.setInterval(check, CHECK_MS)
}

function unwant(id: PromptId) {
  wanting.delete(id)
}

/**
 * Asks for a turn for prompt `id` once it is `eligible` by its own rules, no sooner than
 * `delayMs` from now. Returns true when it is this prompt's turn: open it then. Call `done`
 * when it closes, so the turn is not handed out again.
 */
export function usePromptTurn(id: PromptId, eligible: boolean, delayMs: number): [boolean, () => void] {
  useSyncExternalStore(subscribe, () => granted, () => null)
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    if (!eligible || closed || granted) return
    want(id, delayMs)
    return () => unwant(id)
  }, [id, eligible, delayMs, closed])
  return [granted === id && !closed, () => setClosed(true)]
}
