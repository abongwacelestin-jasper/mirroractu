/**
 * Weather (GET /api/v1/weather?country=RW): the reader's edition city, as the API's engine last
 * fetched it from MET Norway. Readers never call MET: the API serves only what it has stored.
 * Loaded once per country and shared by every block on the page (the masthead chip, the Live
 * data tile), loaded again when the API says a forecast changed (the 'weather' nudge), and every
 * ten minutes as a fallback.
 *
 * When weather is off, or the edition has no city (the international edition), the state is
 * 'off' and weather blocks hide themselves. Only in demo mode is a sample shown instead, marked
 * "Sample data".
 */
import { useEffect, useSyncExternalStore } from 'react'
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, LucideIcon, Moon, Sun } from 'lucide-react'

import { siteSocket } from './socket'
import { getCountry } from '@/data/geo'
import { api, apiOnline } from '@/lib/api'
import { DEMO } from '@/lib/demo'

export type WeatherNow = { temp: number; symbol: string | null; wind: number | null; precipNextHour: number | null; at: string }
export type WeatherDay = { date: string; min: number; max: number; symbol: string | null }
export type Weather = {
  configured: boolean
  country: string
  location: { city: string; lat: number; lon: number } | null
  status: 'ok' | 'waiting' | 'error' | 'none'
  now: WeatherNow | null
  days: WeatherDay[]
  updatedAt: string | null
  fetchedAt: string | null
  stale: boolean
  credit: { name: string; url: string; licence: string; licenceUrl: string }
  generatedAt: string
  /** True only for the demo sample, which must be labelled "Sample data" wherever it shows. */
  sample?: boolean
}
/** loading: not known yet. off: nothing to show (hide). unavailable: the API could not be reached. */
export type WeatherState = { status: 'loading' | 'ready' | 'off' | 'unavailable'; weather: Weather | null }

const states = new Map<string, WeatherState>()
const watchers = new Set<() => void>()
const LOADING: WeatherState = { status: 'loading', weather: null }
const set = (code: string, next: WeatherState) => {
  states.set(code, next)
  watchers.forEach((w) => w())
}
const has = (w: Weather | null | undefined) => !!w?.configured && !!w.location && !!w.now

const inflight = new Set<string>()
function load(code: string) {
  if (inflight.has(code)) return
  const prev = states.get(code)?.weather ?? null
  const fallback = (): WeatherState => (prev ? { status: 'ready', weather: prev } : DEMO && code !== 'INT' ? { status: 'ready', weather: sample(code) } : { status: apiOnline ? 'off' : 'unavailable', weather: null })
  if (!apiOnline) return set(code, fallback())
  inflight.add(code)
  api<Weather>(`/weather?country=${encodeURIComponent(code)}`)
    .then((w) => set(code, has(w) ? { status: 'ready', weather: w } : DEMO && code !== 'INT' && !w?.configured ? { status: 'ready', weather: sample(code) } : { status: 'off', weather: null }))
    // A failed refresh keeps what is already shown; its age says how old it is.
    .catch(() => set(code, fallback()))
    .finally(() => inflight.delete(code))
}

const users = new Map<string, number>()
let stop: (() => void) | null = null
const reloadAll = () => users.forEach((_, code) => load(code))
function startShared() {
  const off = siteSocket.subscribe((m) => (m.t === 'weather' || m.t === 'resync') && reloadAll())
  const timer = window.setInterval(reloadAll, 600000)
  stop = () => {
    off()
    window.clearInterval(timer)
  }
}

/** The weather for one edition, by its country code ("RW", or "INT" for none). */
export function useWeather(country: string): WeatherState {
  useEffect(() => {
    const n = (users.get(country) ?? 0) + 1
    users.set(country, n)
    if (users.size === 1 && n === 1) startShared()
    if (n === 1) load(country)
    return () => {
      const left = (users.get(country) ?? 1) - 1
      if (left > 0) users.set(country, left)
      else users.delete(country)
      if (!users.size) {
        stop?.()
        stop = null
      }
    }
  }, [country])
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn)
      return () => void watchers.delete(fn)
    },
    () => states.get(country) ?? LOADING,
    () => states.get(country) ?? LOADING
  )
}

/* ---------- Symbols ---------- */

/**
 * MET Norway symbol codes ("partlycloudy_day", "heavyrainandthunder", "lightsnowshowers_night")
 * to an icon and words. Day and night variants for clear and partly cloudy skies.
 */
export function weatherIcon(symbol: string | null | undefined): { Icon: LucideIcon; label: string } {
  const s = symbol ?? ''
  const night = s.endsWith('_night') || s.endsWith('_polartwilight')
  const base = s.replace(/_(day|night|polartwilight)$/, '')
  if (/thunder/.test(base)) return { Icon: CloudLightning, label: 'Thunder' }
  if (/snow/.test(base)) return { Icon: CloudSnow, label: /sleet/.test(base) ? 'Sleet and snow' : 'Snow' }
  if (/sleet/.test(base)) return { Icon: CloudSnow, label: 'Sleet' }
  if (/^light(rain|rainshowers)$/.test(base)) return { Icon: CloudDrizzle, label: 'Light rain' }
  if (/rain/.test(base)) return { Icon: CloudRain, label: /heavy/.test(base) ? 'Heavy rain' : /showers/.test(base) ? 'Showers' : 'Rain' }
  if (base === 'fog') return { Icon: CloudFog, label: 'Fog' }
  if (base === 'clearsky') return { Icon: night ? Moon : Sun, label: 'Clear' }
  if (base === 'fair') return { Icon: night ? Moon : Sun, label: 'Fair' }
  if (base === 'partlycloudy') return { Icon: night ? CloudMoon : CloudSun, label: 'Partly cloudy' }
  return { Icon: Cloud, label: base === 'cloudy' ? 'Cloudy' : 'Cloud' }
}

/** "24°" */
export const degrees = (t: number) => `${Math.round(t)}°`

/* ---------- Demo mode only ---------- */

/** A fixed sample for development and demo builds. Never shown in production. */
function sample(code: string): Weather {
  const day = (n: number) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA')
  return {
    configured: false,
    sample: true,
    country: code,
    location: { city: getCountry(code).name, lat: 0, lon: 0 },
    status: 'ok',
    now: { temp: 24, symbol: 'partlycloudy_day', wind: 3, precipNextHour: 0, at: new Date().toISOString() },
    days: [
      { date: day(1), min: 16, max: 26, symbol: 'rainshowers_day' },
      { date: day(2), min: 17, max: 27, symbol: 'partlycloudy_day' },
      { date: day(3), min: 16, max: 25, symbol: 'rainandthunder' },
    ],
    updatedAt: null,
    fetchedAt: null,
    stale: false,
    credit: { name: 'Sample data', url: '', licence: '', licenceUrl: '' },
    generatedAt: new Date().toISOString(),
  }
}
