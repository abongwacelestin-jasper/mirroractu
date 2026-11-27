/**
 * Where the weather is for: one city per country edition (src/data/geo.ts). The capital, except
 * where another city is plainly the country's main city and news centre (Dar es Salaam, Lagos,
 * Abidjan, Bujumbura, Johannesburg, Dubai, Sydney). Coordinates are city centres, rounded to
 * 4 decimals as MET Norway asks. `tz` is the city's time zone, so "tomorrow" is the city's own.
 *
 * The international edition (INT) has no city and gets no weather: any one city would be
 * arbitrary for readers everywhere.
 */
import { COUNTRIES } from '../../../src/data/geo'

export type Location = { country: string; city: string; lat: number; lon: number; tz: string }

const L = (country: string, city: string, lat: number, lon: number, tz: string): Location => ({ country, city, lat, lon, tz })

export const LOCATIONS: Location[] = [
  L('RW', 'Kigali', -1.9441, 30.0619, 'Africa/Kigali'),
  L('KE', 'Nairobi', -1.2864, 36.8172, 'Africa/Nairobi'),
  L('UG', 'Kampala', 0.3476, 32.5825, 'Africa/Kampala'),
  L('TZ', 'Dar es Salaam', -6.7924, 39.2083, 'Africa/Dar_es_Salaam'),
  L('BI', 'Bujumbura', -3.3614, 29.3599, 'Africa/Bujumbura'),
  L('CD', 'Kinshasa', -4.4419, 15.2663, 'Africa/Kinshasa'),
  L('ET', 'Addis Ababa', 9.0054, 38.7636, 'Africa/Addis_Ababa'),
  L('SD', 'Khartoum', 15.5007, 32.5599, 'Africa/Khartoum'),
  L('SS', 'Juba', 4.8594, 31.5713, 'Africa/Juba'),
  L('EG', 'Cairo', 30.0444, 31.2357, 'Africa/Cairo'),
  L('MA', 'Rabat', 34.0209, -6.8416, 'Africa/Casablanca'),
  L('NG', 'Lagos', 6.5244, 3.3792, 'Africa/Lagos'),
  L('GH', 'Accra', 5.6037, -0.187, 'Africa/Accra'),
  L('SN', 'Dakar', 14.7167, -17.4677, 'Africa/Dakar'),
  L('CI', 'Abidjan', 5.36, -4.0083, 'Africa/Abidjan'),
  L('CM', 'Yaoundé', 3.848, 11.5021, 'Africa/Douala'),
  L('ZA', 'Johannesburg', -26.2041, 28.0473, 'Africa/Johannesburg'),
  L('ZW', 'Harare', -17.8252, 31.0335, 'Africa/Harare'),
  L('GB', 'London', 51.5074, -0.1278, 'Europe/London'),
  L('FR', 'Paris', 48.8566, 2.3522, 'Europe/Paris'),
  L('DE', 'Berlin', 52.52, 13.405, 'Europe/Berlin'),
  L('TR', 'Ankara', 39.9334, 32.8597, 'Europe/Istanbul'),
  L('US', 'Washington', 38.9072, -77.0369, 'America/New_York'),
  L('CA', 'Ottawa', 45.4215, -75.6972, 'America/Toronto'),
  L('BR', 'Brasília', -15.7939, -47.8828, 'America/Sao_Paulo'),
  L('IN', 'New Delhi', 28.6139, 77.209, 'Asia/Kolkata'),
  L('CN', 'Beijing', 39.9042, 116.4074, 'Asia/Shanghai'),
  L('JP', 'Tokyo', 35.6762, 139.6503, 'Asia/Tokyo'),
  L('KR', 'Seoul', 37.5665, 126.978, 'Asia/Seoul'),
  L('AE', 'Dubai', 25.2048, 55.2708, 'Asia/Dubai'),
  L('AU', 'Sydney', -33.8688, 151.2093, 'Australia/Sydney'),
  L('NZ', 'Wellington', -41.2865, 174.7762, 'Pacific/Auckland'),
]

export const locationFor = (country: string | undefined) => LOCATIONS.find((l) => l.country === (country ?? '').toUpperCase()) ?? null

/** Editions with no city here (other than the international one), so a new edition is not forgotten. */
export const editionsWithoutCity = () => COUNTRIES.filter((c) => c.code !== 'INT' && !locationFor(c.code)).map((c) => c.code)
