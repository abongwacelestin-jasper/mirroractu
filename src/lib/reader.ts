/**
 * The signed-in reader, shared by every part of the page that needs it (comments, the
 * account page). Readers sign in with a link sent by email; the session is an httpOnly
 * cookie this code never sees. See server/src/routes/readers.ts.
 */
import { useEffect, useSyncExternalStore } from 'react'

import { api } from '@/lib/api'

export type Reader = {
  id: number
  email: string
  displayName: string | null
  status: 'active' | 'muted' | 'banned'
  mutedUntil: string | null
  trusted: boolean
  isSubscriber: boolean
  termsVersion: string | null
  createdAt: string
}
export type ReaderState = {
  loaded: boolean
  reader: Reader | null
  /** Readers whose comments this reader chose not to see */
  blocked: number[]
  comments: { enabled: boolean; posting: 'readers' | 'subscribers'; termsVersion: string }
}

let state: ReaderState = { loaded: false, reader: null, blocked: [], comments: { enabled: true, posting: 'readers', termsVersion: '' } }
let loading: Promise<void> | null = null
const watchers = new Set<() => void>()
const set = (next: Partial<ReaderState>) => {
  state = { ...state, ...next }
  watchers.forEach((w) => w())
}

/** Ask the API who is signed in. Repeated calls while one is running share it. */
export function refreshReader() {
  loading ??= api<Omit<ReaderState, 'loaded'>>('/account/me')
    .then((d) => set({ ...d, loaded: true }))
    .catch(() => set({ loaded: true }))
    .finally(() => {
      loading = null
    })
  return loading
}

export function useReader() {
  const s = useSyncExternalStore(
    (fn) => {
      watchers.add(fn)
      return () => void watchers.delete(fn)
    },
    () => state,
    () => state
  )
  useEffect(() => {
    if (!state.loaded) void refreshReader()
  }, [])
  return s
}

/**
 * Empty the API answers the service worker saved for offline reading (public/sw.js, "ma-data-…").
 * Only public answers are saved, but a shared device should hold nothing from a session that has
 * ended; the edition is saved again by the next page load.
 */
function forgetSavedAnswers() {
  try {
    void caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('ma-data-')).map((n) => caches.delete(n))))
      .catch(() => {})
  } catch {
    /* no Cache API here */
  }
}

export async function signOut() {
  await api('/account/signout', { body: {} }).catch(() => {})
  set({ reader: null, blocked: [] })
  forgetSavedAnswers()
}

export async function setBlocked(readerId: number, block: boolean) {
  await api(`/account/blocks/${readerId}`, { method: block ? 'POST' : 'DELETE', body: {} })
  set({ blocked: block ? [...new Set([...state.blocked, readerId])] : state.blocked.filter((id) => id !== readerId) })
}

/** After a change to the account (a new display name, deletion). */
export const updateReader = (reader: Reader | null) => {
  set({ reader })
  if (!reader) forgetSavedAnswers()
}
/** The signed-in reader right now, outside React (null when signed out or not yet loaded). */
export const currentReader = () => state.reader
/** Told whenever the answer to "who is signed in" changes, outside React (src/lib/sync.ts). */
export function onReader(fn: (s: ReaderState) => void) {
  const w = () => fn(state)
  watchers.add(w)
  return () => void watchers.delete(w)
}
