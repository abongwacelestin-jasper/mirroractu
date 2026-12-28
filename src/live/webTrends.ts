import { useEffect, useState } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'

export type WebTrend = {
  title: string
  url: string
  note: string
  /** Searches (Google), views (Wikipedia) or a reporting score (GDELT): the source's own measure. */
  weight?: number
  /** Where it is trending, when the source says (Google: the countries; Wikipedia: the wiki's country). */
  places?: string[]
  headline?: { title: string; url: string; publisher: string }
  /** When it began to trend, as the source says (Google). */
  startedAt?: string
  /** How many articles "More on this trend" lists for it. */
  more?: number
  /** GDELT: separate outlets carrying the story, and reports in all. */
  outlets?: number
  reports?: number
  /** Wikipedia: its place among the most-read pages that day. */
  rank?: number
}
export type TrendArticle = { title: string; url: string; publisher: string; snippet?: string; seenAt?: string; lang?: string }
export type TrendPlace = { code: string; name: string; note: string; weight: number; rank?: number; fetchedAt: string | null }
/** More on one trend (GET /api/v1/web-trends/detail): only what its source returned about it. */
export type TrendDetail = {
  source: WebList['source']
  label: string
  credit: { name: string; url: string }
  title: string
  url: string
  fetchedAt: string | null
  weight: number
  startedAt: string | null
  outlets: number | null
  reports: number | null
  places: TrendPlace[]
  articles: TrendArticle[]
  /** Other outlets' headlines kept on MirrorActu that are about the trend. */
  onSite: { id: string; title: string; url?: string; source: { name: string | null; url: string | null }; publishedAt: string | null; description: string | null; lang: string | null; image?: string | null; country?: string | null }[]
  /** A picture for the trend when no kept headline has one: the outlet's own, from one of the articles the source lists. Absent from an older API. */
  picture?: { image: string; url: string; title: string; publisher: string } | null
  wiki: { title: string; extract: string; description: string | null; url: string; licence: { name: string; url: string } } | null
  views: { project: string; days: { date: string; views: number }[]; credit: { name: string; url: string } } | null
}
export type WebList = { source: 'google' | 'gdelt' | 'wikimedia'; label: string; about: string; credit: { name: string; url: string }; fetchedAt: string | null; items: WebTrend[] }
export type WebLevel = { level: 'country' | 'region' | 'global'; name: string; lists: WebList[] }

const cache = new Map<string, WebLevel[]>()
const pathFor = (code: string) => `/web-trends${code ? `?country=${code}` : ''}`
const warmedAt = new Map<string, number>()
/** Ask for an edition's lists before the page that leads with them is drawn (src/App.tsx), so it is drawn with them. */
export function warmWebTrends(country: string): Promise<void> {
  const code = country === 'INT' ? '' : country
  if (cache.has(code)) return Promise.resolve()
  warmedAt.set(code, Date.now())
  return api<{ levels: WebLevel[] }>(pathFor(code))
    .then((d) => void cache.set(code, d.levels ?? []))
    .catch(() => void warmedAt.delete(code))
}
/** True once the API has answered for this edition (with lists or with none). */
export const webTrendsKnown = (country: string) => cache.has(country === 'INT' ? '' : country)

/**
 * "Trending on the web": what outside sources show is trending for the reader's country, its
 * region and the world (GET /api/v1/web-trends). Refreshed every two minutes; the API decides
 * how often each source is really asked. Empty when the API is offline or has nothing yet.
 */
export function useWebTrends(): WebLevel[] {
  const [country] = useEdition()
  const code = country.code === 'INT' ? '' : country.code
  const [levels, setLevels] = useState<WebLevel[]>(cache.get(code) ?? [])
  useEffect(() => {
    if (!apiOnline) return
    let alive = true
    setLevels(cache.get(code) ?? [])
    const load = () =>
      api<{ levels: WebLevel[] }>(pathFor(code))
        .then((d) => {
          cache.set(code, d.levels ?? [])
          if (alive) setLevels(d.levels ?? [])
        })
        .catch(() => {})
    // Asked for a moment ago (before the page was drawn): that answer is the one on show.
    if (!(cache.has(code) && Date.now() - (warmedAt.get(code) ?? 0) < 20000)) load()
    // The API nudges when a list changes; the timer is only the fallback.
    const off = siteSocket.subscribe((m) => (m.t === 'webtrends' || m.t === 'resync') && load())
    const t = window.setInterval(load, 300000)
    return () => {
      alive = false
      off()
      window.clearInterval(t)
    }
  }, [code])
  return levels
}

/** "12 minutes ago", "3 hours ago", "yesterday" */
export function ago(iso: string | null): string {
  if (!iso) return ''
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (m < 2) return 'just now'
  if (m < 60) return `${m} minutes ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`
  return h < 48 ? 'yesterday' : `${Math.round(h / 24)} days ago`
}

const details = new Map<string, TrendDetail | null>()

/**
 * More on one trend, asked for only once the reader opens it (`open`). `undefined` while loading;
 * null when the API has nothing more (an older API, or the trend has left the lists).
 */
export function useTrendDetail(source: WebList['source'], title: string, open: boolean): TrendDetail | null | undefined {
  const key = `${source}:${title}`
  const [state, setState] = useState<{ key: string; data: TrendDetail | null } | null>(details.has(key) ? { key, data: details.get(key)! } : null)
  useEffect(() => {
    if (!open) return
    if (!apiOnline) return setState({ key, data: null })
    if (details.has(key)) return setState({ key, data: details.get(key)! })
    let alive = true
    api<TrendDetail>(`/web-trends/detail?${new URLSearchParams({ source, title })}`)
      .then((d) => {
        const data = d && Array.isArray(d.places) ? d : null
        details.set(key, data)
        if (alive) setState({ key, data })
      })
      .catch(() => alive && setState({ key, data: null }))
    return () => {
      alive = false
    }
  }, [key, open])
  return state && state.key === key ? state.data : undefined
}
