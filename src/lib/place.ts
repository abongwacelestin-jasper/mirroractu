/**
 * The reader's place: the town they are in (or chose), finer than the edition's country. Pages
 * curate by it: the weather, the nearest airport on Flights, local panels in the rails.
 *
 * Contract (shared by the pages that read it and the code that fills it in):
 *   - `place` is null until something is known; readers of it fall back to the edition's country.
 *   - `source` says how we know: 'ip' (the server's estimate from the connection), 'device' (the
 *     reader allowed the browser to share its position) or 'picked' (the reader chose a town).
 *   - Nothing is invented: no place is better than a wrong one.
 *
 * How it is filled in:
 *   'ip'      GET /api/v1/place, asked once per visit and kept in memory only. The API answers
 *             only when a proxy in front of the site names the town (server/src/place.ts).
 *   'device'  Only when the reader presses "Use my location". The browser's position stays in
 *             this page: it is compared with the towns list (src/data/towns.ts) and only the
 *             nearest town is kept, with the town's coordinates, never the device's.
 *   'picked'  A town from the list.
 * A device or picked town is kept in this browser under `ma-place` and outranks the estimate.
 */
import { useEffect, useSyncExternalStore } from 'react'

import { Town, distanceKm, nearestTown, townNamed } from '@/data/towns'
import { api, apiOnline } from '@/lib/api'
import { read, useStoredValue } from '@/lib/store'

export { distanceKm }

export type Place = {
  city: string
  /** ISO 3166-1 alpha-2 */
  country: string
  lat: number
  lon: number
  source: 'ip' | 'device' | 'picked'
}

export type PlaceState = {
  place: Place | null
  /** Ask the browser for the device's position (shows the browser's permission prompt). */
  locate: () => Promise<Place | null>
  /** Set a town by hand, or clear it (null) to go back to the estimate. */
  pick: (place: Omit<Place, 'source'> | null) => void
}

const KEY = 'ma-place'
/** A device further than this from every listed town gets no town: we cannot name where it is. */
export const NEAR_KM = 80

const valid = (p: any): p is Omit<Place, 'source'> =>
  !!p && typeof p.city === 'string' && !!p.city && p.city.length <= 60 && /^[A-Z]{2}$/.test(p.country ?? '') && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180

function parse(raw: string): Place | null {
  try {
    const p = JSON.parse(raw)
    return valid(p) && (p as Place).source !== 'ip' && ['device', 'picked'].includes((p as Place).source) ? { city: p.city, country: p.country, lat: p.lat, lon: p.lon, source: (p as Place).source } : null
  } catch {
    return null
  }
}

/* ---------- The server's estimate: one request, shared by everything on the page ---------- */

let estimate: Place | null = null
let asked = false
const watchers = new Set<() => void>()
const watch = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
function ask() {
  if (asked || !apiOnline) return
  asked = true
  api<{ place: Omit<Place, 'source'> | null }>('/place')
    .then((d) => {
      if (!valid(d?.place)) return
      estimate = { city: d.place.city, country: d.place.country, lat: d.place.lat, lon: d.place.lon, source: 'ip' }
      watchers.forEach((w) => w())
    })
    .catch(() => {})
}

/* ---------- The device's position, on request ---------- */

/** Why the last "Use my location" gave no town, for the picker to say. */
export type LocateProblem = 'unsupported' | 'denied' | 'unavailable' | 'far'
let problem: LocateProblem | null = null
export const locateProblem = () => problem

function position(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject('unsupported')
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      // Town level is all we need: no GPS fix, and a recent position will do.
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 }
    )
  })
}

/* ---------- The hook ---------- */

export function usePlace(): PlaceState {
  const [raw, setRaw] = useStoredValue(KEY, '')
  const guess = useSyncExternalStore(watch, () => estimate, () => null)
  useEffect(ask, [])
  const kept = raw ? parse(raw) : null

  const pick: PlaceState['pick'] = (p) => {
    problem = null
    setRaw(p && valid(p) ? JSON.stringify({ city: p.city, country: p.country, lat: p.lat, lon: p.lon, source: 'picked' }) : '')
  }
  const locate: PlaceState['locate'] = async () => {
    problem = null
    try {
      const near = nearestTown(await position(), NEAR_KM)
      if (!near) {
        problem = 'far'
        return null
      }
      const { town } = near
      const next: Place = { city: town.city, country: town.country, lat: town.lat, lon: town.lon, source: 'device' }
      setRaw(JSON.stringify(next))
      return next
    } catch (e) {
      problem = e === 'unsupported' || e === 'denied' ? e : 'unavailable'
      return null
    }
  }
  return { place: kept ?? guess, locate, pick }
}

/** The listed town a place is, if it is one (a town a proxy named may not be on the list). */
export const townOfPlace = (place: Pick<Place, 'city' | 'country'> | null | undefined): Town | null => (place ? townNamed(place.country, place.city) : null)

/**
 * The reader's town for one country's figures (the weather): their place when it is a listed
 * town of that country, else null and the country's own city is used. Outside React.
 */
export function townFor(country: string, place: Place | null): Town | null {
  const town = place && place.country === country ? townOfPlace(place) : null
  return town
}

/** The reader's place as it stands now, outside React (the kept town, else the estimate). */
export const currentPlace = (): Place | null => parse(read(KEY, '')) ?? estimate
