import { Link } from 'react-router-dom'

import { degrees, useWeather, weatherIcon } from '@/live/weather'
import { usePlace } from '@/lib/place'

/**
 * "Kigali 24°" with an icon, in the masthead's top row; just "24°" when the town beside it
 * (TownButton) already names the place. Nothing at all when there is no weather.
 */
export function WeatherChip({ country }: { country: string }) {
  const { status, weather: w } = useWeather(country)
  const { place } = usePlace()
  if (status !== 'ready' || !w?.now || !w.location) return null
  const { Icon, label } = weatherIcon(w.now.symbol)
  const named = place?.city === w.location.city
  const title = w.sample ? 'Sample data, not live' : `${label}. Weather data: MET Norway${w.stale ? ' (not updated recently)' : ''}`
  return (
    <Link to="/live" title={`${w.location.city}: ${title}`} className="ml-3 inline-flex items-center gap-1.5 text-mirror-light tabular-nums hover:text-white">
      <Icon aria-hidden="true" className="size-[14px] flex-none" strokeWidth={2.2} />
      <span>
        {named ? <span className="sr-only">{w.location.city} </span> : `${w.location.city} `}
        {degrees(w.now.temp)}
        <span className="sr-only">, {label}</span>
        {w.sample && <span className="ml-1 font-mono text-[9.5px] uppercase tracking-[0.12em]">Sample</span>}
      </span>
    </Link>
  )
}
