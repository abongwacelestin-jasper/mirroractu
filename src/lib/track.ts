/**
 * Engagement: which pages are opened, what is pressed, where readers arrive from and what they
 * search for. It runs only for readers who allowed "Readership measurement", never when the
 * browser sends Global Privacy Control, and what is sent is deliberately small:
 *   page    the path (nothing after "?"), and on the first page of a visit the *site* the
 *           reader came from (a host name such as "google.com", never the full address)
 *   click   a short label: "out:example.com" for a link leaving the site, "offer:…" for an
 *           advertiser offer, or the name an element gives itself with data-track="…"
 *   search  the words searched for (up to 60 characters) and how many results came back
 *   time    how many seconds a page was actually on screen, how many of those the reader was
 *           active, and how far down it they got (in quarters), sent once when they leave it
 *   action  the name, from a fixed list, of something the reader did ("listen-start", "poll-vote",
 *           "newsletter"): never what was typed, chosen or heard
 * With each of those go two things about the visit, not the person:
 *   device  three broad words, such as "phone · Android · Chrome". No versions, no model.
 *   visit   a random code made here for this one visit. It links the pages of the visit to
 *           each other so a journey can be read. It is not built from an IP address, it is
 *           gone when the tab closes or after half an hour of nothing, and the next visit gets
 *           a new one.
 * And with the first page of a visit, two facts the browser works out about itself from two dates
 * it keeps ('ma-seen'): how many days since its last visit, and the week of its first. They let
 * unique and returning visitors be counted without any id that follows a reader.
 * Events are sent a few at a time (POST /events/batch). Nothing is sent by a browser that a
 * program is driving, or from a device staff have switched off with ?ma-staff=on.
 * No IP address is stored and no profile of a reader is built (see POST /events in the API).
 */
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

import { apiOnline, onApiSuccess } from '@/lib/api'
import { hasGlobalPrivacyControl, readConsent } from '@/lib/consent'
import { detectCountry } from '@/lib/edition'
import { actionForApi, depthStep, engagedClock, nextVisit, seenState, utcDay } from '@/lib/trackCore'

const allowed = () => apiOnline && !hasGlobalPrivacyControl() && readConsent()?.measurement === true && !notAReader()

const country = () => {
  try {
    const code = localStorage.getItem('ma-country') || localStorage.getItem('ma-country-geo') || detectCountry()
    return /^[A-Z]{2}$/.test(code) ? code : undefined
  } catch {
    return undefined
  }
}

/** Broad categories only: enough to know whether the site works on phones, not to tell readers apart. */
function device() {
  const ua = navigator.userAgent
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  const tablet = iPad || /Tablet|PlayBook|Silk/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
  const phone = !tablet && ((navigator as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true || /Mobi|iPhone|iPod|Android.*Mobile/.test(ua))
  const os = /Android/.test(ua) ? 'Android' : iPad || /iPhone|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other'
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Other'
  return { device: tablet ? 'tablet' : phone ? 'phone' : 'desktop', os, browser }
}

/** A program driving a browser (a test, a monitor) is not a reader; neither is staff who switched counting off on this device. */
const notAReader = () => {
  try {
    return (navigator as { webdriver?: boolean }).webdriver === true || localStorage.getItem('ma-staff') === '1'
  } catch {
    return false
  }
}
// Staff: open the site once with ?ma-staff=on (the dashboard's Analytics page links to it) and
// this device is left out of the figures; ?ma-staff=off counts it again.
try {
  const staff = new URLSearchParams(location.search).get('ma-staff')
  if (staff === 'on') localStorage.setItem('ma-staff', '1')
  if (staff === 'off') localStorage.removeItem('ma-staff')
} catch {
  /* storage is off: nothing to remember */
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(14)), (b) => (b % 36).toString(36)).join('')

/**
 * This visit's code: random, kept only until the tab closes, and replaced after half an hour
 * without activity. When a visit starts, the browser also works out, from two dates it keeps for
 * itself ('ma-seen': the day of its first visit and of its latest), how long it has been since
 * the last visit and which week the first one was in. Those two facts go with the visit's first
 * page and are what "unique visitors", "new or returning" and "came back" are counted from. No
 * id links one visit to another, here or on the server.
 */
function visit(): string | undefined {
  try {
    const now = Date.now()
    const id = sessionStorage.getItem('ma-visit')
    const { state, started } = nextVisit(id ? { id, lastAt: Number(sessionStorage.getItem('ma-visit-at')) || now } : null, now, newId)
    sessionStorage.setItem('ma-visit-at', String(state.lastAt))
    if (started) {
      sessionStorage.setItem('ma-visit', state.id)
      // Only with consent: this is the one thing measurement keeps on the device between visits.
      if (allowed()) {
        const seen = seenState(localStorage.getItem('ma-seen'), utcDay(now))
        localStorage.setItem('ma-seen', seen.keep)
        sessionStorage.setItem('ma-visit-first', `${seen.gap}|${seen.cohort}`)
      }
    }
    return state.id
  } catch {
    return undefined
  }
}

/** What goes with the first page of a visit, once: the gap since the last visit and the first-visit week. */
function firstOfVisit(): { gap: number; cohort: string } | undefined {
  try {
    const raw = sessionStorage.getItem('ma-visit-first')
    if (!raw) return undefined
    sessionStorage.removeItem('ma-visit-first')
    const [gap, cohort] = raw.split('|')
    return { gap: Number(gap), cohort }
  } catch {
    return undefined
  }
}

/** What goes with every event: the edition's country, the language, the device words and the visit code. */
export const eventContext = () => ({ country: country(), lang: document.documentElement.lang || 'en', ...device(), visit: visit() })

/* ---------- Sending: a few at a time ---------- */

// Events wait here for a few seconds and leave together, so a visit costs a handful of small
// requests. Whatever is still waiting when the page is hidden or closed goes with sendBeacon,
// which the browser delivers even as the tab closes. A failure is dropped: measuring must never
// slow a page or show an error.
const BATCH_URL = '/api/v1/events/batch'
let waiting: { e: Record<string, unknown>; at: number }[] = []
let timer = 0

function flush(closing = false) {
  window.clearTimeout(timer)
  timer = 0
  if (!waiting.length) return
  const now = Date.now()
  const batch = waiting.splice(0, 40)
  if (!allowed()) return void (waiting = [])
  const body = JSON.stringify({ events: batch.map(({ e, at }) => ({ ...e, ago: Math.max(0, now - at) })) })
  try {
    const queued = closing && typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(BATCH_URL, new Blob([body], { type: 'application/json' }))
    if (!queued) fetch(BATCH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true, credentials: 'same-origin' }).catch(() => {})
  } catch {
    /* nothing to do: the events are lost, the page is fine */
  }
  if (waiting.length) flush(closing)
}

function send(e: Record<string, unknown>) {
  if (!allowed()) return
  waiting.push({ e: { path: location.pathname, ...eventContext(), ...e }, at: Date.now() })
  if (waiting.length >= 12) flush()
  else if (!timer) timer = window.setTimeout(flush, 4000)
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flush(true))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush(true))
}

export function track(type: 'page' | 'click' | 'search', data: { label?: string; ref?: string; value?: number; gap?: number; cohort?: string; campaign?: string; medium?: string } = {}) {
  send({ type, ...data })
}

/**
 * Something a reader did, by its name from a fixed list (ACTIONS in server/src/analytics/logic.ts):
 * 'listen-start', 'newsletter', 'poll-vote'… Only the name, the page and the visit are recorded,
 * never what was typed, chosen or listened to.
 */
export function action(id: string) {
  send({ type: 'action', label: id })
}
// Most actions are a call to our own API that succeeded: counted in one place, here.
onApiSuccess((method, path, body) => {
  const id = actionForApi(method, path, body)
  if (id) action(id)
})

/** The site a reader arrived from, as a bare host name. Empty for direct visits and our own pages. */
function arrivedFrom(): string | undefined {
  try {
    const tagged = new URLSearchParams(location.search).get('utm_source')
    if (tagged && /^[a-z0-9.-]{1,80}$/i.test(tagged)) return tagged.toLowerCase()
    if (!document.referrer) return undefined
    const host = new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, '')
    return host && host !== location.hostname.replace(/^www\./, '') && /^[a-z0-9.-]{1,80}$/.test(host) ? host : undefined
  } catch {
    return undefined
  }
}

/** utm_campaign and utm_medium from a tagged link: short words only, anything else is ignored. */
function tagged(): { campaign?: string; medium?: string } {
  try {
    const p = new URLSearchParams(location.search)
    const word = (v: string | null, max: number) => (v && new RegExp(`^[a-z0-9_.-]{1,${max}}$`, 'i').test(v) ? v.toLowerCase() : undefined)
    return { campaign: word(p.get('utm_campaign'), 60), medium: word(p.get('utm_medium'), 30) }
  } catch {
    return {}
  }
}

/** What a click was on, or nothing if it is not worth counting. */
function labelFor(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined
  const named = target.closest<HTMLElement>('[data-track]')
  if (named?.dataset.track) return named.dataset.track.slice(0, 80)
  const link = target.closest<HTMLAnchorElement>('a[href]')
  if (!link) return undefined
  const href = link.getAttribute('href') ?? ''
  if (href.startsWith('mailto:')) return 'mailto'
  let url: URL
  try {
    url = new URL(link.href)
  } catch {
    return undefined
  }
  if (url.origin !== location.origin) return `out:${url.hostname.replace(/^www\./, '')}`.slice(0, 80)
  const offer = url.pathname.match(/\/offers\/(.+)$/)
  // Other links inside the site are counted as the page they open.
  return offer ? `offer:${offer[1]}`.slice(0, 80) : undefined
}

let firstPage = true

/** Call once, in the site layout: counts each page opened and the clicks worth knowing about. */
export function useEngagement(enabled: boolean) {
  const { pathname } = useLocation()
  useEffect(() => {
    if (!enabled) return
    // Ask for the visit first: if this page starts one, its "first page" facts are ready to send.
    if (!allowed()) return
    visit()
    const first = firstOfVisit()
    track('page', { ...(first ?? {}), ...(firstPage ? { ref: arrivedFrom(), ...tagged() } : {}) })
    firstPage = false
  }, [pathname, enabled])

  // Time on page, reported once, when the reader moves on or closes it:
  //   value    the seconds the page was on screen (a tab in the background does not count)
  //   engaged  of those, the seconds the reader was doing something (scrolled, pressed or typed
  //            in the last half minute): a page left open on a desk stops counting
  //   depth    how far down the page they got, in quarters
  // Capped at an hour.
  useEffect(() => {
    if (!enabled) return
    const path = pathname
    const started = performance.now()
    let since = document.visibilityState === 'visible' ? started : 0
    let total = 0
    let sent = false
    let deepest = 0
    const clock = engagedClock(started, document.visibilityState === 'visible')
    const pause = () => {
      if (since) total += performance.now() - since
      since = 0
    }
    const measure = () => {
      const doc = document.documentElement
      deepest = Math.max(deepest, doc.scrollHeight > 0 ? Math.min(1, (window.scrollY + window.innerHeight) / doc.scrollHeight) : 0)
    }
    const onVisibility = () => {
      const visible = document.visibilityState === 'visible'
      clock.visible(performance.now(), visible)
      if (visible) since = since || performance.now()
      else pause()
    }
    let lastActivity = 0
    const onActivity = () => {
      const now = performance.now()
      // Scroll events arrive by the dozen: once a second is plenty.
      if (now - lastActivity < 1000) return
      lastActivity = now
      clock.activity(now)
      measure()
    }
    const report = () => {
      pause()
      measure()
      const seconds = Math.min(3600, Math.round(total / 1000))
      if (sent || seconds < 2) return
      sent = true
      send({ type: 'time', path, value: seconds, engaged: Math.min(seconds, clock.seconds(performance.now())), depth: depthStep(deepest) })
    }
    const kinds = ['scroll', 'pointerdown', 'keydown', 'touchstart'] as const
    kinds.forEach((k) => window.addEventListener(k, onActivity, { passive: true }))
    document.addEventListener('visibilitychange', onVisibility)
    // Capture, so this runs before the listener that sends what is waiting.
    window.addEventListener('pagehide', report, { capture: true })
    return () => {
      kinds.forEach((k) => window.removeEventListener(k, onActivity))
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', report, { capture: true })
      report()
    }
  }, [pathname, enabled])

  useEffect(() => {
    if (!enabled) return
    const onClick = (e: MouseEvent) => {
      const label = labelFor(e.target)
      if (label) track('click', { label })
    }
    document.addEventListener('click', onClick, { capture: true, passive: true })
    return () => document.removeEventListener('click', onClick, { capture: true })
  }, [enabled])
}

/** A search, reported once the reader has stopped typing. */
export function useSearchTracking(query: string, results: number) {
  useEffect(() => {
    const q = query.trim().toLowerCase().slice(0, 60)
    if (q.length < 2) return
    const t = window.setTimeout(() => track('search', { label: q, value: results }), 1800)
    return () => window.clearTimeout(t)
  }, [query, results])
}
