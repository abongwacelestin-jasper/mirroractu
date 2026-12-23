/**
 * A signed-in reader's habits follow them to another device: saved stories and headlines,
 * followed desks, what For you has learned, and the streak.
 *
 * The pages go on reading and writing the same values in this browser as before (src/lib/store.ts).
 * While a reader is signed in, this file also:
 *   - on load and on sign-in, fetches the account's copy, joins it with this device's and shows
 *     the result (the joining rules, which never lose anything, are in src/lib/readerState.ts);
 *   - after a change here, sends this device's copy a moment later, and at once when the page is
 *     hidden. The API joins it with the stored copy and answers with the result.
 *
 * A reader who is not signed in sends nothing, exactly as before. Signing out stops the sending
 * and leaves everything on the device. Offline or a failed request changes nothing on screen:
 * the device carries on with its own copy and tries again later.
 *
 *   ma-sync   For the three lists (saved stories, saved headlines, followed desks): when each
 *             item was added, and what was removed in the last 30 days, so a removal here is not
 *             undone by another device. Kept for the signed-in reader only.
 */
import { type Docs, type Headline, type Kind, KINDS, type SetDoc, type HeadlinesDoc, cleanDoc, emptyDoc, listOfHeadlines, listOfSet, mergeDoc, observeHeadlines, observeSet, same } from '@/lib/readerState'
import { onReader } from '@/lib/reader'
import { onStoredWrite, read, writeStored } from '@/lib/store'

const KEY: Record<Kind, string> = { saved: 'ma-saved', headlines: 'ma-saved-headlines', follows: 'ma-follow', tuning: 'ma-affinity', streak: 'ma-streak' }
const KIND_OF = Object.fromEntries(KINDS.map((k) => [KEY[k], k])) as Record<string, Kind | undefined>
const SHADOW = 'ma-sync'
const SEND_AFTER_MS = 2500
const REFRESH_AFTER_MS = 5 * 60_000
const RETRY_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000]

/** The signed-in reader's id while syncing, null otherwise. */
let active: number | null = null
/** True while this file is writing a joined copy to the device: those writes are not the reader's. */
let applying = false
const dirty = new Set<Kind>()
let sending = false
let timer = 0
let failures = 0
let pulledAt = 0

const json = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/* ---------- The lists' added and removed times ---------- */

type Lists = 'saved' | 'headlines' | 'follows'
type Shadow = { reader: number; docs: Partial<Record<Lists, unknown>> }
let shadowMemory = ''
function shadow(): Shadow {
  let raw = shadowMemory
  try {
    raw = localStorage.getItem(SHADOW) ?? shadowMemory
  } catch {
    /* storage blocked: this visit only */
  }
  const v = json(raw) as Shadow | null
  // Another reader's times say nothing about this one's: start from the lists as they are.
  return v && v.reader === active && v.docs && typeof v.docs === 'object' ? v : { reader: active ?? 0, docs: {} }
}
function keepShadow(kind: Lists, doc: unknown) {
  const next = shadow()
  if (same(next.docs[kind], doc)) return
  next.docs[kind] = doc
  shadowMemory = JSON.stringify(next)
  try {
    localStorage.setItem(SHADOW, shadowMemory)
  } catch {
    /* storage blocked */
  }
}

/* ---------- This device's copy of each kind ---------- */

const strings = (raw: string) => {
  const v = json(raw)
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

/** This device's copy, brought up to date with what the pages have written. */
function localDoc<K extends Kind>(kind: K, now: number): Docs[K] {
  const raw = read(KEY[kind], '')
  if (kind === 'saved' || kind === 'follows') {
    const doc = observeSet(cleanDoc(kind as 'saved', shadow().docs[kind as 'saved'], now) ?? emptyDoc('saved'), strings(raw), now)
    keepShadow(kind as Lists, doc)
    return doc as Docs[K]
  }
  if (kind === 'headlines') {
    const list = json(raw)
    const doc = observeHeadlines(cleanDoc('headlines', shadow().docs.headlines, now) ?? emptyDoc('headlines'), Array.isArray(list) ? (list.filter((h) => h && typeof h.id === 'string') as Headline[]) : [], now)
    keepShadow('headlines', doc)
    return doc as Docs[K]
  }
  // The streak and the tuning are stored in the document's own shape, without the version.
  const v = json(raw)
  return cleanDoc(kind, v && typeof v === 'object' ? { ...v, v: 1 } : null, now) ?? emptyDoc(kind)
}

/** Put a joined copy on this device, where the pages read it. Nothing is written when nothing changed. */
function apply<K extends Kind>(kind: K, doc: Docs[K], now: number) {
  applying = true
  try {
    const key = KEY[kind]
    if (kind === 'saved' || kind === 'follows') {
      keepShadow(kind as Lists, doc)
      const ids = listOfSet(doc as SetDoc)
      if (!same(ids, strings(read(key, '[]')))) writeStored(key, JSON.stringify(ids))
    } else if (kind === 'headlines') {
      keepShadow('headlines', doc)
      const list = listOfHeadlines(doc as HeadlinesDoc)
      if (!same(list, json(read(key, '[]')))) writeStored(key, JSON.stringify(list))
    } else if (!same(doc, localDoc(kind, now))) {
      const { v: _v, ...plain } = doc
      writeStored(key, JSON.stringify(plain))
    }
  } finally {
    applying = false
  }
}

/* ---------- Talking to the API ---------- */

async function request(method: 'GET' | 'PUT', path: string, body?: unknown, keepalive = false): Promise<{ status: number; data: any }> {
  try {
    const res = await fetch(`/api/v1/account/state${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      keepalive,
      signal: keepalive ? undefined : AbortSignal.timeout(15_000),
    })
    return { status: res.status, data: res.ok ? await res.json().catch(() => null) : null }
  } catch {
    return { status: 0, data: null }
  }
}

function schedule(ms: number) {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void send(), ms)
}
/** Not reachable, or busy: say nothing and try again later, a little later each time. */
function later() {
  schedule(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)])
}
/** The session ended somewhere else: carry on as a signed-out reader until the page says otherwise. */
function stop() {
  active = null
  dirty.clear()
  window.clearTimeout(timer)
}

/** Fetch the account's copy of everything, join each kind with this device's, and send back what the account lacks. */
async function pull() {
  const reader = active
  if (!reader) return
  const res = await request('GET', '')
  if (active !== reader) return
  if (res.status === 401) return stop()
  if (res.status !== 200 || !res.data || typeof res.data.state !== 'object') return later()
  pulledAt = Date.now()
  const now = Date.now()
  for (const kind of KINDS) {
    const remote = cleanDoc(kind, res.data.state?.[kind], now) ?? emptyDoc(kind)
    const joined = mergeDoc(kind, localDoc(kind, now), remote as never, now)
    apply(kind, joined as never, now)
    if (!same(joined, remote)) dirty.add(kind)
  }
  if (dirty.size) schedule(0)
}

/** Send every kind that changed here. One at a time; a change made meanwhile goes in the next round. */
async function send() {
  window.clearTimeout(timer)
  if (!active || sending || !dirty.size) return
  const reader = active
  sending = true
  let failed = false
  for (const kind of [...dirty]) {
    dirty.delete(kind)
    const res = await request('PUT', `/${kind}`, { data: localDoc(kind, Date.now()) })
    if (active !== reader) break
    if (res.status === 401) {
      stop()
      break
    }
    if (res.status === 200) {
      const now = Date.now()
      const answer = cleanDoc(kind, res.data?.data, now)
      // The answer holds what other devices did meanwhile; whatever changed here since is joined in.
      if (answer) apply(kind, mergeDoc(kind, localDoc(kind, now), answer as never, now) as never, now)
    } else if (res.status === 0 || res.status === 429 || res.status >= 500) {
      dirty.add(kind)
      failed = true
      break
    }
    // Any other answer (refused as too large or malformed) would be refused again: it is not retried.
  }
  sending = false
  if (active !== reader) return
  if (failed) return later()
  failures = 0
  if (dirty.size) schedule(SEND_AFTER_MS)
}

/** The page is going away: send what is waiting now, in requests that outlive the page. */
function sendNow() {
  if (!active || !dirty.size) return
  window.clearTimeout(timer)
  for (const kind of [...dirty]) {
    dirty.delete(kind)
    // Not awaited. If it does not arrive, the next visit finds the difference and sends it.
    void request('PUT', `/${kind}`, { data: localDoc(kind, Date.now()) }, true)
  }
}

let started = false
/** Start following the signed-in reader. Called once when the site starts; does nothing until someone is signed in. */
export function startSync() {
  if (started) return
  started = true

  onReader((s) => {
    const id = s.loaded ? (s.reader?.id ?? null) : null
    if (id === active) return
    stop()
    failures = 0
    active = id
    if (id) void pull()
  })

  onStoredWrite((key) => {
    const kind = KIND_OF[key]
    if (!active || applying || !kind) return
    // Note the change's time now, while it is known, then send a moment later.
    localDoc(kind, Date.now())
    dirty.add(kind)
    if (!sending) schedule(SEND_AFTER_MS)
  })

  window.addEventListener('pagehide', sendNow)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendNow()
    else if (active && Date.now() - pulledAt > REFRESH_AFTER_MS) void pull()
  })
  window.addEventListener('online', () => {
    if (!active) return
    failures = 0
    if (dirty.size) schedule(0)
    else if (!pulledAt) void pull()
  })
}
