/**
 * The broadcasters on the Video desk: news broadcasters' own, official YouTube channels, by
 * channel id, and which editions each is shown in.
 *
 * Every id here was read from the channel's own page at YouTube (the address under the handle
 * given beside it) and kept only where that page carries YouTube's verification mark beside the
 * broadcaster's name; none is guessed. Left out because their pages carried no mark when checked
 * (27 December 2026): Arise News, NHK WORLD-JAPAN, Rwanda TV, Newzroom Afrika. To add one: open the broadcaster's channel from the broadcaster's own
 * website, check the verification mark beside its name, take the id from "Share channel > Copy
 * channel ID", and add a line. A channel YouTube no longer lists simply stops being shown.
 *
 * An edition's mix, in this order: its own country's broadcasters, then (African editions) the
 * pan-African ones, then those in the edition's other languages, then the international ones.
 */
import { getCountry } from '../../../src/data/geo'
import { isChannelId } from '../../../src/live/videoApi'

/** Where a channel is shown: a country code, or one of these groups. */
type Group = 'world' | 'africa' | 'fr' | 'ar' | 'sw'
export type Broadcaster = { id: string; name: string; lang: string; handle: string; in: (Group | string)[] }

export const CHANNELS: Broadcaster[] = [
  /* Kenya */
  { id: 'UChBQgieUidXV1CmDxSdRm3g', name: 'Citizen TV Kenya', lang: 'en', handle: '@kenyacitizentv', in: ['KE'] },
  { id: 'UCKVsdeoHExltrWMuK0hOWmg', name: 'KTN News Kenya', lang: 'en', handle: '@ktnnews_kenya', in: ['KE'] },
  /* Nigeria */
  { id: 'UCEXGDNclvmg6RW0vipJYsTQ', name: 'Channels Television', lang: 'en', handle: '@ChannelsTelevision', in: ['NG'] },
  { id: 'UCgp4A6I8LCWrhUzn-5SbKvA', name: 'TVC News Nigeria', lang: 'en', handle: '@tvcnewsnigeria', in: ['NG'] },
  /* South Africa */
  { id: 'UC8yH-uI81UUtEMDsowQyx1g', name: 'SABC News', lang: 'en', handle: '@sabcdigitalnews', in: ['ZA'] },
  { id: 'UCI3RT5PGmdi1KVp9FG_CneA', name: 'eNCA', lang: 'en', handle: '@encanews', in: ['ZA'] },
  /* Uganda */
  { id: 'UCwga1dPCqBddbtq5KYRii2g', name: 'NTV Uganda', lang: 'en', handle: '@ntvuganda', in: ['UG'] },
  /* Africa, in English */
  { id: 'UCvhPRRiwI1_p4OBsY0yz6mg', name: 'BBC News Africa', lang: 'en', handle: '@BBCAfrica', in: ['africa', 'INT'] },
  { id: 'UC1_E8NeF5QHY2dtdLRBCCLA', name: 'Africanews', lang: 'en', handle: '@africanews', in: ['africa', 'INT'] },
  /* In Swahili */
  { id: 'UCoerKKIKIMlDYaVFSTlsWGw', name: 'BBC News Swahili', lang: 'sw', handle: '@BBCNewsSwahili', in: ['sw'] },
  /* In French */
  { id: 'UC25EuGAePOPvPrUA5cmu3dQ', name: 'Africanews (en français)', lang: 'fr', handle: '@africanewsfr', in: ['fr'] },
  { id: 'UCCCPCZNChQdGa9EkATeye4g', name: 'France 24', lang: 'fr', handle: '@FRANCE24', in: ['fr'] },
  { id: 'UCzKH70qfN_yuXq3s91fdwmg', name: 'TV5MONDE Info', lang: 'fr', handle: '@TV5MONDEInfo', in: ['fr'] },
  { id: 'UCm4fSpMpPIZ9z6KHoezLUAg', name: 'RFI', lang: 'fr', handle: '@RFI_Fr', in: ['fr'] },
  { id: 'UCO6K_kkdP-lnSCiO3tPx7WA', name: 'franceinfo', lang: 'fr', handle: '@franceinfo', in: ['FR'] },
  { id: 'UClxaaAzHu1B5EoTtBYea7ig', name: 'Radio-Canada Info', lang: 'fr', handle: '@RadioCanadaInfo', in: ['CA'] },
  /* In Arabic */
  { id: 'UCfiwzLy-8yKzIbsmZTzxDgw', name: 'Al Jazeera Arabic', lang: 'ar', handle: '@aljazeera', in: ['ar'] },
  { id: 'UCdTyuXgmJkG_O8_75eqej-w', name: 'France 24 Arabic', lang: 'ar', handle: '@France24_ar', in: ['ar'] },
  /* Other countries' own */
  { id: 'UCoMdktPbSTixAyNGwb-UYkQ', name: 'Sky News', lang: 'en', handle: '@SkyNews', in: ['GB'] },
  { id: 'UCTrQ7HXWRRxr7OsOtodr2_w', name: 'Channel 4 News', lang: 'en', handle: '@Channel4News', in: ['GB'] },
  { id: 'UC5NOEUbkLheQcaaRldYW5GA', name: 'tagesschau', lang: 'de', handle: '@tagesschau', in: ['DE'] },
  { id: 'UCMIgOXM2JEQ2Pv2d0_PVfcg', name: 'DW Deutsch', lang: 'de', handle: '@dwdeutsch', in: ['DE'] },
  { id: 'UC7fWeaHhqgM4Ry-RMpM2YYw', name: 'TRT World', lang: 'en', handle: '@trtworld', in: ['TR'] },
  { id: 'UC6ZFN9Tx6xh-skXCuRHCDpQ', name: 'PBS NewsHour', lang: 'en', handle: '@PBSNewsHour', in: ['US'] },
  { id: 'UCBi2mrWuNuyYy4gbM6fU18Q', name: 'ABC News', lang: 'en', handle: '@ABCNews', in: ['US'] },
  { id: 'UCuFFtHWoLl5fauMMD5Ww2jA', name: 'CBC News', lang: 'en', handle: '@CBCNews', in: ['CA'] },
  { id: 'UCthbIFAxbXTTQEC7EcQvP1Q', name: 'BBC News Brasil', lang: 'pt', handle: '@BBCNewsBrasil', in: ['BR'] },
  { id: 'UCZFMm1mMw0F81Z37aaEzTUA', name: 'NDTV', lang: 'en', handle: '@NDTV', in: ['IN'] },
  { id: 'UCVgO39Bk5sMo66-6o6Spn6Q', name: 'ABC News (Australia)', lang: 'en', handle: '@abcnewsaustralia', in: ['AU', 'NZ'] },
  /* International, in English: every edition */
  { id: 'UC16niRr50-MSBwiO3YDb3RA', name: 'BBC News', lang: 'en', handle: '@BBCNews', in: ['world'] },
  { id: 'UCNye-wNBqNL5ZzHSJj3l8Bg', name: 'Al Jazeera English', lang: 'en', handle: '@aljazeeraenglish', in: ['world'] },
  { id: 'UCQfwfsi5VrQ8yKZ-UWmAEFg', name: 'France 24 English', lang: 'en', handle: '@France24_en', in: ['world'] },
  { id: 'UCknLrEdhRCp1aegoMqRaCZg', name: 'DW News', lang: 'en', handle: '@dwnews', in: ['world'] },
  { id: 'UChqUTb7kYRX8-EiaN3XFrSQ', name: 'Reuters', lang: 'en', handle: '@Reuters', in: ['world'] },
  { id: 'UC52X5wxOL_s5yw0dQk7NtgA', name: 'Associated Press', lang: 'en', handle: '@AssociatedPress', in: ['world'] },
]

/** Editions read in French, Arabic and Swahili beside English (src/data/geo.ts lists each country's languages). */
const FRENCH = new Set(['RW', 'BI', 'CD', 'SN', 'CI', 'CM', 'MA', 'FR', 'CA'])
const ARABIC = new Set(['SD', 'SS', 'EG', 'MA', 'AE'])
const SWAHILI = new Set(['KE', 'TZ', 'UG', 'RW', 'BI', 'CD'])

/** The groups an edition belongs to, most local first. An unknown code is the international edition. */
export function groupsFor(country: string): string[] {
  const c = getCountry(String(country).toUpperCase())
  const code = c.code
  return [code, ...(c.region === 'Africa' ? ['africa'] : []), ...(SWAHILI.has(code) ? ['sw'] : []), ...(FRENCH.has(code) ? ['fr'] : []), ...(ARABIC.has(code) ? ['ar'] : []), 'world']
}

/** An edition's broadcasters, most local first. Never empty: the international ones are in every edition. */
export function channelsFor(country: string): Broadcaster[] {
  const out: Broadcaster[] = []
  for (const g of groupsFor(country)) for (const c of CHANNELS) if (c.in.includes(g) && !out.includes(c)) out.push(c)
  return out
}

/** A list with a wrong or repeated id is a mistake in this file: said at start-up and in the check. */
export function listProblems(): string[] {
  const seen = new Set<string>()
  const problems: string[] = []
  for (const c of CHANNELS) {
    if (!isChannelId(c.id)) problems.push(`${c.name}: "${c.id}" is not a channel id`)
    if (seen.has(c.id)) problems.push(`${c.name}: listed twice`)
    seen.add(c.id)
    if (!c.in.length) problems.push(`${c.name}: shown in no edition`)
  }
  return problems
}
