/**
 * The Lifestyle, Fashion and Beauty desks' open-data sections (contract: src/live/styleApi.ts):
 * museum objects from The Met's Open Access collection, cosmetic ingredients from Open Beauty
 * Facts with Wikipedia's summaries, and a reader's product look-up.
 *
 * The shelves are what the API's engine last stored; readers never call the sources. Each is
 * loaded once and shared by everything on the page that shows it, and asked for again when a
 * page that shows it opens more than ten minutes later.
 *
 * There is no sample: with the API unreachable, the engine off or a shelf empty, the state is
 * 'off' and the section leaves itself out.
 */
import { useEffect, useSyncExternalStore } from 'react'

import type { ArchiveShelf, IngredientShelf, ProductLookup, StyleDesk } from './styleApi'
import { api, apiOnline } from '@/lib/api'

/**
 * loading: not known yet. off: nothing to show (leave the section out).
 * `on`: the API answered and the sections are switched on, whether or not this shelf has anything.
 */
export type ShelfState<T> = { status: 'loading' | 'ready' | 'off'; shelf: T | null; on: boolean }

const LOADING: ShelfState<never> = { status: 'loading', shelf: null, on: false }
const OFF: ShelfState<never> = { status: 'off', shelf: null, on: false }
const REFRESH_MS = 600000

const states = new Map<string, ShelfState<unknown>>()
const loadedAt = new Map<string, number>()
const inflight = new Set<string>()
const watchers = new Set<() => void>()
const set = (key: string, next: ShelfState<unknown>) => {
  states.set(key, next)
  watchers.forEach((w) => w())
}

function load<T extends { configured: boolean; items: unknown[] }>(path: string, enough: number) {
  if (inflight.has(path) || Date.now() - (loadedAt.get(path) ?? 0) < REFRESH_MS) return
  if (!apiOnline) return set(path, OFF)
  inflight.add(path)
  api<T>(path)
    .then((shelf) => {
      loadedAt.set(path, Date.now())
      set(path, shelf?.configured && Array.isArray(shelf.items) && shelf.items.length >= enough ? { status: 'ready', shelf, on: true } : { ...OFF, on: !!shelf?.configured })
    })
    // A failed refresh keeps what is already shown.
    .catch(() => set(path, states.get(path)?.shelf ? states.get(path)! : OFF))
    .finally(() => inflight.delete(path))
}

function useShelf<T extends { configured: boolean; items: unknown[] }>(path: string | null, enough: number): ShelfState<T> {
  useEffect(() => {
    if (path) load<T>(path, enough)
  }, [path, enough])
  const read = () => (path ? ((states.get(path) as ShelfState<T> | undefined) ?? LOADING) : OFF)
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn)
      return () => void watchers.delete(fn)
    },
    read,
    read
  )
}

/** A desk's shelf of museum objects. Fewer than four objects is not a shelf. */
export const useArchive = (desk: StyleDesk | null) => useShelf<ArchiveShelf>(desk ? `/style/archive?desk=${desk}` : null, 4)

/** Today's cosmetic ingredients. Fewer than three is not a shelf. */
export const useIngredients = (on = true) => useShelf<IngredientShelf>(on ? '/style/ingredients' : null, 3)

/**
 * Look a product up by name or barcode. Sent only when the reader asks (never as they type): the
 * source allows few searches a minute, and the API keeps to a budget under that. Never throws:
 * a look-up that could not be made comes back as status 'error'.
 */
export async function lookUpProduct(query: string): Promise<ProductLookup | { status: 'error' | 'busy' }> {
  try {
    return await api<ProductLookup>(`/style/products?q=${encodeURIComponent(query)}`, { timeoutMs: 25000 })
  } catch (e: any) {
    return { status: e?.status === 429 ? 'busy' : 'error' }
  }
}
