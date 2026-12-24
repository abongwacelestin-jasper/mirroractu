import { BRIEF_MAX } from '@/data'
import { Headline, useDeskTops, useHeadlines } from './headlines'

const words = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w.length > 3))
const alike = (a: string, b: string) => {
  const x = words(a)
  const y = words(b)
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n >= 3
}

/**
 * The Brief from other outlets, for days with too few stories of ours: the edition's top three,
 * then the newest headline on each desk, one story each, newest first. Labelled as other outlets'
 * reporting; each opens its page here.
 */
export function useWebBrief(on: boolean): { items: (Headline & { desk?: string })[]; fetchedAt: string | null; credit: { name: string; url: string } | null } {
  const edition = useHeadlines(undefined, 25)
  const tops = useDeskTops()
  if (!on) return { items: [], fetchedAt: null, credit: null }
  const picked: (Headline & { desk?: string })[] = []
  const add = (h: Headline, desk?: string) => {
    if (picked.length >= BRIEF_MAX || picked.some((p) => p.id === h.id || alike(p.title, h.title))) return
    picked.push({ ...h, desk })
  }
  for (const h of edition?.items.slice(0, 3) ?? []) add(h)
  for (const [desk, d] of Object.entries(tops?.desks ?? {})) if (d.items[0]) add(d.items[0], desk)
  for (const h of edition?.items.slice(3) ?? []) add(h)
  const times = [edition?.fetchedAt, ...Object.values(tops?.desks ?? {}).map((d) => d.fetchedAt)].filter((t): t is string => !!t).sort()
  return {
    items: picked.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')),
    fetchedAt: times[times.length - 1] ?? null,
    credit: edition?.credit ?? tops?.credit ?? null,
  }
}
