import { useEffect, useState } from 'react'

import { siteSocket } from './socket'
import { api, apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'

export type Headline = { title: string; url: string; source: { name: string | null; url: string | null }; publishedAt: string | null; lang: string | null }
export type HeadlineList = {
  configured: boolean
  list: string | null
  name: string | null
  fetchedAt: string | null
  stale: boolean
  credit: { name: string; url: string }
  items: Headline[]
}

const cache = new Map<string, HeadlineList>()

/**
 * "Headlines from around the web" (GET /api/v1/headlines): other outlets' headlines from GNews,
 * for the reader's edition, or for a desk (`desk`) when that desk has a list of its own. Readers
 * never call GNews. Loaded again when the API says a list changed (the 'headlines' nudge), and
 * every 10 minutes as a fallback. Null while loading, when the API is offline, or when headlines
 * are not configured: the panel then hides itself.
 */
export function useHeadlines(desk?: string): HeadlineList | null {
  const [country] = useEdition()
  const code = country.code === 'INT' ? 'INT' : country.code
  const key = `${code}|${desk ?? ''}`
  const [list, setList] = useState<HeadlineList | null>(cache.get(key) ?? null)
  useEffect(() => {
    if (!apiOnline) return
    let alive = true
    setList(cache.get(key) ?? null)
    const p = new URLSearchParams({ country: code })
    if (desk) p.set('cat', desk)
    const load = () =>
      api<HeadlineList>(`/headlines?${p}`)
        .then((d) => {
          cache.set(key, d)
          if (alive) setList(d)
        })
        .catch(() => {})
    load()
    const off = siteSocket.subscribe((m) => (m.t === 'headlines' || m.t === 'resync') && load())
    const t = window.setInterval(load, 600000)
    return () => {
      alive = false
      off()
      window.clearInterval(t)
    }
  }, [key, code, desk])
  return list
}
