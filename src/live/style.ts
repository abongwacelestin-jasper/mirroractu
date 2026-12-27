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
import { useEffect, useState, useSyncExternalStore } from 'react'

import type { ArchiveObjectAnswer, ArchiveShelf, IngredientAnswer, IngredientIndex, IngredientShelf, ProductAnswer, ProductLookup, StyleDesk } from './styleApi'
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

/** Every ingredient held, to search and to browse by function. Fewer than twelve is not a catalogue. */
export const useIngredientIndex = (on = true) => useShelf<IngredientIndex>(on ? '/style/ingredients/all' : null, 12)

/**
 * One record with a page of its own (an ingredient, a product, a museum object).
 * loading; ready; missing: the source or the site holds no such record; busy: this minute's
 * questions to the source are used, try shortly; error: no answer just now.
 */
export type RecordState<T> = { status: 'loading' | 'ready' | 'missing' | 'busy' | 'error'; data: T | null }

const records = new Map<string, { at: number; data: unknown }>()

function useRecord<T>(path: string | null, turn = 0): RecordState<T> {
  const known = () => {
    const hit = path ? records.get(path) : undefined
    return hit && Date.now() - hit.at < REFRESH_MS ? (hit.data as T) : null
  }
  const [state, setState] = useState<RecordState<T> & { path: string | null }>(() => ({ path, status: known() ? 'ready' : 'loading', data: known() }))
  useEffect(() => {
    if (!path) return setState({ path, status: 'missing', data: null })
    const hit = known()
    if (hit && !turn) return setState({ path, status: 'ready', data: hit })
    let live = true
    setState({ path, status: 'loading', data: null })
    api<T & { status?: string }>(path, { timeoutMs: 25000 })
      .then((data) => {
        if (!live) return
        // A product's answer says so itself when the source was busy or silent.
        if (data?.status === 'busy' || data?.status === 'error' || data?.status === 'none') return setState({ path, status: data.status === 'none' ? 'missing' : data.status, data: null })
        records.set(path, { at: Date.now(), data })
        if (records.size > 200) records.delete(records.keys().next().value!)
        setState({ path, status: 'ready', data })
      })
      .catch((e: any) => live && setState({ path, status: e?.status === 404 || e?.status === 400 ? 'missing' : e?.status === 429 ? 'busy' : 'error', data: null }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, turn])
  // The address changed: what is held is for another record until the effect has run.
  return state.path === path ? state : { status: known() ? 'ready' : 'loading', data: known() }
}

/** `turn`: raise it to ask again after "busy" or "error". */
export const useIngredient = (slug: string | null, turn = 0) => useRecord<IngredientAnswer>(slug ? `/style/ingredient/${slug}` : null, turn)
export const useProduct = (code: string | null, turn = 0) => useRecord<ProductAnswer>(code ? `/style/product/${code}` : null, turn)
export const useArchiveObject = (desk: StyleDesk | null, id: string | null, turn = 0) => useRecord<ArchiveObjectAnswer>(desk && id ? `/style/object/${id}?desk=${desk}` : null, turn)
