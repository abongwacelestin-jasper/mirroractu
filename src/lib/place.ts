/**
 * The reader's place: the town they are in (or chose), finer than the edition's country. Pages
 * curate by it: the weather, the nearest airport on Flights, local panels in the rails.
 *
 * Contract (shared by the pages that read it and the code that fills it in):
 *   - `place` is null until something is known; readers of it fall back to the edition's country.
 *   - `source` says how we know: 'ip' (the server's estimate from the connection), 'device' (the
 *     reader allowed the browser to share its position) or 'picked' (the reader chose a town).
 *   - Nothing is invented: no place is better than a wrong one.
 */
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

/** Placeholder until the place engine lands: nothing is known, so callers use the edition. */
export function usePlace(): PlaceState {
  return { place: null, locate: async () => null, pick: () => {} }
}

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
