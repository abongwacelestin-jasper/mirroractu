import React from 'react'

import { useTrendLevels } from '@/live/trends'
import { useWebTrends } from '@/live/webTrends'

/**
 * Whether today's trends has anything in it: our own trends, or a list from an outside source.
 * The popup offers itself only then (Layout), so it never opens on an empty panel.
 */
export function useHasTrends() {
  const levels = useTrendLevels()
  const web = useWebTrends()
  return levels[0].trends.length > 0 || web.some((l) => l.lists.some((list) => list.items.length > 0))
}

/** Tells Layout whether there are trends to show. Mounted only while the popup could be offered. */
export function TrendsReady({ onChange }: { onChange: (has: boolean) => void }) {
  const has = useHasTrends()
  React.useEffect(() => onChange(has), [has, onChange])
  return null
}
