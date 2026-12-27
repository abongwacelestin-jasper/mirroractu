/**
 * The API did not answer in time when the site started, so the page shows the edition saved on
 * this device (or, with nothing saved, the "Can't reach" page). This keeps asking quietly and
 * says when the API answers again, so the reader is not left offline for the whole visit after
 * one slow moment. Nothing is asked while the tab is in the background.
 */
import { useSyncExternalStore } from 'react'

import { api } from '@/lib/api'

const RETRY_MS = 12000
const RELOADED_KEY = 'ma-auto-reload'

let back = false
let touched = false
const listeners = new Set<() => void>()

function found() {
  back = true
  listeners.forEach((l) => l())
}

function probe() {
  if (document.hidden) {
    document.addEventListener('visibilitychange', probe, { once: true })
    return
  }
  api('/bootstrap', { timeoutMs: 15000 }).then(found, () => window.setTimeout(probe, RETRY_MS))
}

/**
 * Start watching. `pending`: the first request, if it is still on its way (it was slow, not
 * refused): its answer counts.
 */
export function watchForApi(pending: Promise<unknown> | null) {
  // Whether the reader has started using the page: then it is never reloaded under them.
  const touch = () => (touched = true)
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const) window.addEventListener(type, touch, { once: true, passive: true, capture: true })
  if (pending) pending.then(found, () => window.setTimeout(probe, RETRY_MS))
  else window.setTimeout(probe, RETRY_MS)
}

/** True once the API has answered again. */
export const useApiBack = () => useSyncExternalStore((cb) => (listeners.add(cb), () => void listeners.delete(cb)), () => back, () => false)

/**
 * Whether the page may load the live edition by itself: only if the reader has not touched it
 * yet, and only once per visit (so a flapping connection cannot reload it again and again).
 */
export function mayReloadUnasked() {
  if (touched || window.scrollY > 0) return false
  try {
    if (sessionStorage.getItem(RELOADED_KEY)) return false
    sessionStorage.setItem(RELOADED_KEY, '1')
    return true
  } catch {
    return false
  }
}
