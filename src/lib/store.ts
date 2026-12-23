/**
 * Reader preferences kept in localStorage: saved stories, followed sections, text size. A few of
 * them are also kept with a signed-in reader's account (src/lib/sync.ts).
 */
import { useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
const memory: Record<string, string> = {}

/** A stored preference, read once, outside React (useStoredValue is the live version). */
export function read(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? memory[key] ?? fallback
  } catch {
    return memory[key] ?? fallback
  }
}

function write(key: string, value: string) {
  memory[key] = value
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage blocked: keep it for this session */
  }
  listeners.forEach((l) => l())
  writeWatchers.forEach((w) => w(key))
}

/** Told the key of every value written here, for the signed-in reader's sync (src/lib/sync.ts). */
const writeWatchers = new Set<(key: string) => void>()
export function onStoredWrite(fn: (key: string) => void) {
  writeWatchers.add(fn)
  return () => void writeWatchers.delete(fn)
}
/** Write a stored value from outside React, so every part of the page showing it updates. */
export const writeStored = (key: string, value: string) => write(key, value)

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

function useStored(key: string, fallback: string) {
  return useSyncExternalStore(subscribe, () => read(key, fallback), () => fallback)
}

function useToggleList(key: string): [string[], (id: string) => void] {
  const list: string[] = JSON.parse(useStored(key, '[]'))
  const toggle = (id: string) =>
    write(key, JSON.stringify(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))
  return [list, toggle]
}

export const useSavedStories = () => useToggleList('ma-saved')
export const useFollowedSections = () => useToggleList('ma-follow')

/** A single stored string, e.g. cookie consent or a dismissed popup. */
export function useStoredValue(key: string, fallback: string): [string, (v: string) => void] {
  return [useStored(key, fallback), (v) => write(key, v)]
}

export type TextSize = 'm' | 'l'
export function useTextSize(): [TextSize, (s: TextSize) => void] {
  const size = useStored('ma-size', 'm') as TextSize
  return [size, (s) => write('ma-size', s)]
}

/** Stories the reader has opened, oldest first. Drives "read" marks and the For you ranking. */
export function useReadStories(): [string[], (id: string) => void] {
  const list: string[] = JSON.parse(useStored('ma-read', '[]'))
  const markRead = (id: string) => {
    if (!list.includes(id)) write('ma-read', JSON.stringify([...list, id].slice(-200)))
  }
  return [list, markRead]
}

/**
 * Headlines from other outlets the reader saved: a small copy of each (headline, outlet, link,
 * time, picture link), so /saved can list them after the headline's page has gone. Newest first.
 */
export type SavedHeadline = { id: string; title: string; url: string; source: { name: string | null; url: string | null }; publishedAt: string | null; image: string | null; country: string | null; lang: string | null; savedAt: string }
export function useSavedHeadlines(): [SavedHeadline[], (h: Omit<SavedHeadline, 'savedAt'>) => boolean] {
  const list: SavedHeadline[] = JSON.parse(useStored('ma-saved-headlines', '[]'))
  /** Save, or unsave if already saved. Returns true when it is now saved. */
  const toggle = (h: Omit<SavedHeadline, 'savedAt'>) => {
    const now: SavedHeadline[] = JSON.parse(read('ma-saved-headlines', '[]'))
    const had = now.some((x) => x.id === h.id)
    const { id, title, url, source, publishedAt, image, country, lang } = h
    write('ma-saved-headlines', JSON.stringify(had ? now.filter((x) => x.id !== h.id) : [{ id, title, url, source, publishedAt, image, country, lang, savedAt: new Date().toISOString() }, ...now].slice(0, 200)))
    return !had
  }
  return [list, toggle]
}

/** Outlets the reader chose not to see, by name, in every list of headlines from other outlets. */
export function useHiddenOutlets(): [string[], (name: string) => void, (name: string) => void] {
  const list: string[] = JSON.parse(useStored('ma-hidden-outlets', '[]'))
  const hide = (name: string) => {
    const now: string[] = JSON.parse(read('ma-hidden-outlets', '[]'))
    if (!now.includes(name)) write('ma-hidden-outlets', JSON.stringify([...now, name].slice(-100)))
  }
  const unhide = (name: string) => write('ma-hidden-outlets', JSON.stringify((JSON.parse(read('ma-hidden-outlets', '[]')) as string[]).filter((x) => x !== name)))
  return [list, hide, unhide]
}

/**
 * A random id for this browser, made the first time it is needed, for one like or dislike per
 * headline without an account. The server keeps only a salted hash of it; it names nobody.
 */
export function deviceId(): string {
  let id = read('ma-device', '')
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    const bytes = new Uint8Array(18)
    crypto.getRandomValues(bytes)
    id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    write('ma-device', id)
  }
  return id
}

/** This browser's own like (1) or dislike (-1) of each headline, so the buttons show it at once. */
export function useHeadlineReaction(id: string): [-1 | 0 | 1, (v: -1 | 0 | 1) => void] {
  const all: Record<string, number> = JSON.parse(useStored('ma-reactions', '{}'))
  const set = (v: -1 | 0 | 1) => {
    const now: Record<string, number> = JSON.parse(read('ma-reactions', '{}'))
    if (v) now[id] = v
    else delete now[id]
    const keys = Object.keys(now)
    if (keys.length > 300) keys.slice(0, keys.length - 300).forEach((k) => delete now[k])
    write('ma-reactions', JSON.stringify(now))
  }
  return [((all[id] ?? 0) as -1 | 0 | 1), set]
}

/** Stories the reader liked. Kept in this browser; there is no public count. */
export const useLikedStories = () => useToggleList('ma-liked')
/** Stories the reader asked not to see in their feed. */
export const useHiddenStories = () => useToggleList('ma-hidden')

/* ---------- The reader's data on this device ---------- */

/** Every value this site keeps in the browser, keyed by its storage name. */
export function storedData(): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith('ma-')) out[k] = localStorage.getItem(k) ?? ''
    }
  } catch {
    Object.assign(out, memory)
  }
  return out
}

/** Remove everything this site stored, including Google Translate's language cookie. */
export function eraseStoredData() {
  for (const k of Object.keys(storedData())) {
    delete memory[k]
    try {
      localStorage.removeItem(k)
    } catch {
      /* storage blocked */
    }
  }
  document.cookie = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  listeners.forEach((l) => l())
}
