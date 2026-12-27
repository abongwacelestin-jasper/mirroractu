/**
 * Hotel search (the API's contract is src/live/hotelsApi.ts). Commercial content: rates come from
 * a hotel rates provider, and a booking made through it earns the site a commission.
 *
 * Whether there is a provider at all is asked once per visit. Until the API says there is one,
 * and whenever it says there is none or cannot be reached, useHotelsStatus is null and every
 * part of the site that offers hotels leaves itself out: no empty search, no broken panel.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'

import type { HotelDetail, HotelSearchAnswer, HotelsStatus } from './hotelsApi'
import { ApiError, api, apiOnline } from '@/lib/api'

export type { HotelDetail, HotelRate, HotelSearchAnswer, HotelsStatus } from './hotelsApi'

let status: HotelsStatus | null = null
let asked: Promise<void> | null = null
const watchers = new Set<() => void>()

function load() {
  if (asked || !apiOnline) return
  asked = api<HotelsStatus>('/hotels/status')
    .then((s) => {
      status = s?.configured ? s : null
    })
    .catch(() => {
      // Ask again the next time a page wants it.
      asked = null
    })
    .finally(() => watchers.forEach((w) => w()))
}

/** The hotel provider, when one is configured; otherwise null (also while not yet known). */
export function useHotelsStatus(): HotelsStatus | null {
  useEffect(load, [])
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn)
      return () => void watchers.delete(fn)
    },
    () => status,
    () => null
  )
}

export type Stay = { place: string; checkin: string; checkout: string; adults: number; rooms: number; children: number[] }

export const stayQuery = (s: Stay) => {
  const p = new URLSearchParams({ place: s.place, checkin: s.checkin, checkout: s.checkout, adults: String(s.adults), rooms: String(s.rooms) })
  if (s.children.length) p.set('children', s.children.join(','))
  return p.toString()
}

/** idle: nothing asked. searching. ready: an answer (possibly no hotels). problem: a sentence to show. */
export type HotelSearch = { status: 'idle' | 'searching' | 'ready' | 'problem'; answer: HotelSearchAnswer | null; problem: string | null }

const answers = new Map<string, HotelSearchAnswer>()

/** Hotels with a price for a stay. `stay` null: nothing is asked. The same stay is asked once per visit to the page, however often it is shown. */
export function useHotelSearch(stay: Stay | null): HotelSearch {
  const key = stay ? stayQuery(stay) : ''
  const [state, setState] = useState<HotelSearch>(() => (key && answers.has(key) ? { status: 'ready', answer: answers.get(key)!, problem: null } : { status: key ? 'searching' : 'idle', answer: null, problem: null }))
  useEffect(() => {
    if (!key) return setState({ status: 'idle', answer: null, problem: null })
    const known = answers.get(key)
    if (known) return setState({ status: 'ready', answer: known, problem: null })
    let live = true
    setState({ status: 'searching', answer: null, problem: null })
    api<HotelSearchAnswer>(`/hotels/search?${key}`, { timeoutMs: 20000 })
      .then((a) => {
        if (!live) return
        if (!a?.configured) return setState({ status: 'problem', answer: null, problem: 'Hotel search is not available at the moment.' })
        answers.set(key, a)
        setState({ status: 'ready', answer: a, problem: null })
      })
      .catch((e: unknown) => {
        if (!live) return
        const limited = e instanceof ApiError && e.status === 429
        setState({ status: 'problem', answer: null, problem: limited ? 'That is a lot of searches in a short time. Try again in a few minutes.' : e instanceof ApiError && e.status ? e.message : 'Hotel prices could not be fetched just now. Check your connection and try again.' })
      })
    return () => {
      live = false
    }
  }, [key])
  return state
}

const details = new Map<string, HotelDetail>()

/** One hotel's description, pictures and facilities, asked for when a reader opens it. undefined: loading. null: could not be read. */
export function useHotelDetail(id: string | null, key: string | undefined): HotelDetail | null | undefined {
  const [hotel, setHotel] = useState<HotelDetail | null | undefined>(() => (id ? details.get(id) : undefined))
  useEffect(() => {
    if (!id) return
    const known = details.get(id)
    if (known) return setHotel(known)
    if (!key) return setHotel(null)
    let live = true
    setHotel(undefined)
    api<HotelDetail>(`/hotels/hotel/${encodeURIComponent(id)}?k=${encodeURIComponent(key)}`, { timeoutMs: 15000 })
      .then((h) => {
        if (h?.id) details.set(id, h)
        if (live) setHotel(h?.id ? h : null)
      })
      .catch(() => live && setHotel(null))
    return () => {
      live = false
    }
  }, [id, key])
  return hotel
}
