import { useEffect, useMemo, useState } from 'react'

import { Entry, newsroomEntries, nextChange, pollEntries, sortEntries, sportEntries, tvEntries, weatherEntries } from './model'
import { upcomingAgenda } from '@/data'
import { useEdition } from '@/lib/edition'
import { useSport } from '@/live/sport'
import { usePolls } from '@/live/timeline'
import { useTv } from '@/live/tv'
import { useWeather } from '@/live/weather'

/**
 * The clock the list is drawn against. It moves every 30 seconds, and exactly when the list next
 * changes by time alone (an entry starts, one drops off, midnight), so nothing waits to be "on now".
 */
function useNow(entriesFor: (now: number) => Entry[]) {
  const [now, setNow] = useState(() => Date.now())
  const entries = useMemo(() => entriesFor(now), [entriesFor, now])
  useEffect(() => {
    const wait = Math.min(30_000, Math.max(250, nextChange(entries, now) - Date.now() + 60))
    const t = window.setTimeout(() => setNow(Date.now()), wait)
    return () => window.clearTimeout(t)
  }, [entries, now])
  // A tab that was in the background comes back to the present at once.
  useEffect(() => {
    const on = () => document.visibilityState === 'visible' && setNow(Date.now())
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return { now, entries }
}

/** Every dated thing ahead, soonest first, kept current by the live modules it reads. */
export function useAgenda() {
  const [country] = useEdition()
  const sport = useSport()
  const tv = useTv(country.code)
  const weather = useWeather(country.code)
  const [polls] = usePolls(country.code)

  const entriesFor = useMemo(
    () => (now: number) => sortEntries([...sportEntries(sport.board, now), ...tvEntries(tv.board, now), ...weatherEntries(weather.weather, now), ...pollEntries(polls, now), ...newsroomEntries(upcomingAgenda())]),
    [sport.board, tv.board, weather.weather, polls]
  )
  const { now, entries } = useNow(entriesFor)
  /** Still waiting for a first answer from a source that may have dates. */
  const loading = sport.status === 'loading' || tv.status === 'loading' || weather.status === 'loading'
  return { now, entries, loading }
}
