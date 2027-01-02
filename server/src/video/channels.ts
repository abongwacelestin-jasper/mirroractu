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
type Group = 'world' | 'africa' | 'fr' | 'ar' | 'sw' | 'sport' | 'sport-fr'
export type Broadcaster = { id: string; name: string; lang: string; handle: string; in: (Group | string)[]; desk?: 'sport' }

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
  /*
   * Sport: competitions', clubs' and sport broadcasters' own channels. Never part of the news desk:
   * they are asked for apart (GET /video?desk=sport), for the Sport desk, the clubs' pages and the
   * Sport choice on Watch. Each id and its verification mark were read from the channel's own
   * page on 2 January 2027. Left out, no mark then: CAF, SuperSport, DAZN Football.
   */
  { id: 'UCG5qGWdu8nIRZqJ_GgDwQ-w', name: 'Premier League', lang: 'en', handle: '@premierleague', in: ['sport'], desk: 'sport' },
  { id: 'UCpcTrCXblq78GZrTUTLWeBw', name: 'FIFA', lang: 'en', handle: '@FIFA', in: ['sport'], desk: 'sport' },
  { id: 'UCJUCcJUeh0Cz2xyKwkw5Q1w', name: 'beIN SPORTS', lang: 'en', handle: '@beINSPORTS', in: ['sport'], desk: 'sport' },
  { id: 'UCfj4kQ6_mYO5r4hzX5KloVw', name: 'beIN SPORTS France', lang: 'fr', handle: '@beinsportsfrance', in: ['sport-fr'], desk: 'sport' },
  { id: 'UCZ7wY7MRDSygp63HIEfdQZA', name: 'Sky Sports Football', lang: 'en', handle: '@SkySportsFootball', in: ['sport'], desk: 'sport' },
  { id: 'UCNAf1k0yIjyGu3k9BwAg3lg', name: 'Sky Sports Premier League', lang: 'en', handle: '@skysportspremierleague', in: ['sport'], desk: 'sport' },
  { id: 'UC6c1z7bA__85CIWZ_jpCK-Q', name: 'ESPN FC', lang: 'en', handle: '@espnfc', in: ['sport'], desk: 'sport' },
  { id: 'UCTv-XvfzLX3i4IGWAm4sbmA', name: 'LALIGA', lang: 'en', handle: '@LaLiga', in: ['sport'], desk: 'sport' },
  { id: 'UC6UL29enLNe4mqwTfAyeNuw', name: 'Bundesliga', lang: 'en', handle: '@bundesliga', in: ['sport'], desk: 'sport' },
  { id: 'UCQsH5XtIc9hONE1BQjucM0g', name: 'Ligue 1', lang: 'en', handle: '@Ligue1', in: ['sport'], desk: 'sport' },
  { id: 'UCBJeMCIeLQos7wacox4hmLQ', name: 'Serie A', lang: 'en', handle: '@seriea', in: ['sport'], desk: 'sport' },
  { id: 'UCyGa1YEx9ST66rYrJTGIKOw', name: 'UEFA', lang: 'en', handle: '@UEFA', in: ['sport'], desk: 'sport' },
  { id: 'UCWJ2lWNubArHWmf3FIHbfcQ', name: 'NBA', lang: 'en', handle: '@NBA', in: ['sport'], desk: 'sport' },
  { id: 'UCtInrnU3QbWqFGsdKT1GZtg', name: 'FIBA Basketball', lang: 'en', handle: '@FIBA', in: ['sport'], desk: 'sport' },
  { id: 'UCQk7fWv15ChjMJLCRVmtApw', name: 'World Athletics', lang: 'en', handle: '@WorldAthletics', in: ['sport'], desk: 'sport' },
  { id: 'UCW6-BQWFA70Dyyc7ZpZ9Xlg', name: 'BBC Sport', lang: 'en', handle: '@BBCSport', in: ['sport'], desk: 'sport' },
  { id: 'UCTl3QQTvqHFjurroKxexy2Q', name: 'Olympics', lang: 'en', handle: '@olympics', in: ['sport'], desk: 'sport' },
  { id: 'UClhp9g6TPiqCTOlcw0ROfNg', name: 'TNT Sports', lang: 'en', handle: '@tntsports', in: ['sport'], desk: 'sport' },
  { id: 'UCkzCjdRMrW2vXLx8mvPVLdQ', name: 'Man City', lang: 'en', handle: '@mancity', in: ['sport'], desk: 'sport' },
  { id: 'UC9LQwHZoucFT94I2h6JOcjw', name: 'Liverpool FC', lang: 'en', handle: '@LiverpoolFC', in: ['sport'], desk: 'sport' },
  { id: 'UCpryVRk_VDudG8SHXgWcG0w', name: 'Arsenal', lang: 'en', handle: '@Arsenal', in: ['sport'], desk: 'sport' },
  { id: 'UCU2PacFf99vhb3hNiYDmxww', name: 'Chelsea', lang: 'en', handle: '@chelseafc', in: ['sport'], desk: 'sport' },
  { id: 'UC6yW44UGJJBvYTlfC7CRg2Q', name: 'Manchester United', lang: 'en', handle: '@manutd', in: ['sport'], desk: 'sport' },
  { id: 'UCWV3obpZVGgJ3j9FVhEjF2Q', name: 'Real Madrid', lang: 'en', handle: '@realmadrid', in: ['sport'], desk: 'sport' },
  { id: 'UC14UlmYlSNiQCBe9Eookf_A', name: 'FC Barcelona', lang: 'en', handle: '@FCBarcelona', in: ['sport'], desk: 'sport' },
  { id: 'UCt9a_qP9CqHCNwilf-iULag', name: 'Paris Saint-Germain', lang: 'en', handle: '@PSG', in: ['sport'], desk: 'sport' },
  { id: 'UCZkcxFIsqW5htimoUQKA0iA', name: 'FC Bayern Munich', lang: 'en', handle: '@FCBayern', in: ['sport'], desk: 'sport' },
  { id: 'UCLzKhsxrExAC6yAdtZ-BOWw', name: 'Juventus', lang: 'en', handle: '@juventus', in: ['sport'], desk: 'sport' },
  { id: 'UCE28rwYoaV7jvU6GVzdu_GQ', name: 'World Rugby', lang: 'en', handle: '@WorldRugby', in: ['sport'], desk: 'sport' },
  { id: 'UCt2JXOLNxqry7B_4rRZME3Q', name: 'ICC', lang: 'en', handle: '@ICC', in: ['sport'], desk: 'sport' },
  { id: 'UCY_5h5zaSwN7Or4kIJDYNXA', name: 'ATP Tour', lang: 'en', handle: '@ATPTour', in: ['sport'], desk: 'sport' },
  { id: 'UCaBIVVpHjq6j3tSyxwTE-8Q', name: 'WTA', lang: 'en', handle: '@wta', in: ['sport'], desk: 'sport' },
  { id: 'UCvgfXK4nTYKudb0rFR6noLA', name: 'UFC', lang: 'en', handle: '@UFC', in: ['sport'], desk: 'sport' },
  { id: 'UCB_qr75-ydFVKSF9Dmo6izg', name: 'Formula 1', lang: 'en', handle: '@Formula1', in: ['sport'], desk: 'sport' },
  { id: 'UCET00YnetHT7tOpu12v8jxg', name: 'CBS Sports Golazo', lang: 'en', handle: '@CBSSportsGolazo', in: ['sport'], desk: 'sport' },
  { id: 'UCqZQlzSHbVJrwrn5XvzrzcA', name: 'NBC Sports', lang: 'en', handle: '@NBCSports', in: ['sport'], desk: 'sport' },
  { id: 'UCyIV8rkza5Uk_sJIhqilBvQ', name: 'L\'Équipe', lang: 'fr', handle: '@lequipe', in: ['sport-fr'], desk: 'sport' },
  { id: 'UCR5V8BTvlkyYtw6T_9swNEw', name: 'RMC Sport', lang: 'fr', handle: '@RMCSport', in: ['sport-fr'], desk: 'sport' },
  { id: 'UC8ggH3zU61XO0nMskSQwZdA', name: 'CANAL+ Sport', lang: 'fr', handle: '@CANALPlusSport', in: ['sport-fr'], desk: 'sport' },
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

/** The sport channels an edition is shown: those in French first where the edition reads French, then the rest. */
export function sportChannelsFor(country: string): Broadcaster[] {
  const french = FRENCH.has(getCountry(String(country).toUpperCase()).code)
  return [...(french ? CHANNELS.filter((c) => c.in.includes('sport-fr')) : []), ...CHANNELS.filter((c) => c.in.includes('sport'))]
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
