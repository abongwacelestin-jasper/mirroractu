import { Link } from 'react-router-dom'

import { degrees, useWeather, weatherIcon } from '@/live/weather'

/** "Kigali 24°" with an icon, in the masthead's top row. Nothing at all when there is no weather. */
export function WeatherChip({ country }: { country: string }) {
  const { status, weather: w } = useWeather(country)
  if (status !== 'ready' || !w?.now || !w.location) return null
  const { Icon, label } = weatherIcon(w.now.symbol)
  const title = w.sample ? 'Sample data, not live' : `${label}. Weather data: MET Norway${w.stale ? ' (not updated recently)' : ''}`
  return (
    <Link to="/live" title={title} className="ml-4 inline-flex items-center gap-1.5 text-mirror-light tabular-nums hover:text-white">
      <Icon aria-hidden="true" className="size-[14px] flex-none" strokeWidth={2.2} />
      <span>
        {w.location.city} {degrees(w.now.temp)}
        <span className="sr-only">, {label}</span>
        {w.sample && <span className="ml-1 font-mono text-[9.5px] uppercase tracking-[0.12em]">Sample</span>}
      </span>
    </Link>
  )
}
