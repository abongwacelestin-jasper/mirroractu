/**
 * Where the weather is for: the towns of each country edition (src/data/towns.ts). The first
 * town of a country is its default: the capital, except where another city is plainly the
 * country's main city and news centre (Dar es Salaam, Lagos, Abidjan, Bujumbura, Johannesburg,
 * Dubai, Sydney). A reader whose town is known (src/lib/place.ts) gets that town's weather;
 * everyone else gets the default. Coordinates are city centres, rounded to 4 decimals as MET
 * Norway asks. `tz` is the town's time zone, so "tomorrow" is the town's own.
 *
 * `key` is what the forecast is stored under (weather_locations.country): the country code for
 * a default town ("CM"), the town's id for the others ("cm-douala").
 *
 * The international edition (INT) has no city and gets no weather: any one city would be
 * arbitrary for readers everywhere.
 */
import { COUNTRIES } from '../../../src/data/geo'
import { TOWNS, townById } from '../../../src/data/towns'

export type Location = { key: string; country: string; city: string; lat: number; lon: number; tz: string }

const seen = new Set<string>()
/** Every town, each country's default first in the list so a fresh database fills those first. */
export const LOCATIONS: Location[] = TOWNS.map((t) => {
  const first = !seen.has(t.country)
  seen.add(t.country)
  return { key: first ? t.country : t.id, country: t.country, city: t.city, lat: t.lat, lon: t.lon, tz: t.tz }
}).sort((a, b) => Number(b.key === b.country) - Number(a.key === a.country))

const BY_KEY = new Map(LOCATIONS.map((l) => [l.key, l]))

export const locationByKey = (key: string) => BY_KEY.get(key) ?? null
/** A country's default town. */
export const locationFor = (country: string | undefined) => BY_KEY.get((country ?? '').toUpperCase()) ?? null
/** The reader's town when it is one of that country's, else the country's default. */
export function locationOf(country: string | undefined, town: string | undefined) {
  const t = townById(town)
  const code = (country ?? '').toUpperCase()
  return (t && t.country === code ? (BY_KEY.get(t.id) ?? BY_KEY.get(t.country)) : null) ?? locationFor(code)
}

/** Editions with no city here (other than the international one), so a new edition is not forgotten. */
export const editionsWithoutCity = () => COUNTRIES.filter((c) => c.code !== 'INT' && !locationFor(c.code)).map((c) => c.code)
