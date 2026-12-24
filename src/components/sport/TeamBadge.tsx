/**
 * A team's badge, wherever a team appears: its crest when the API sends one we may show, otherwise a
 * monogram in the team's own colours.
 *
 * Crests: only the ones the API passes through from a source that allows them (football-data.org's
 * crests). Never TheSportsDB artwork, whose terms forbid public use unless its licence field says
 * "Yes", and never any other hotlinked logo: a URL from an unlisted host is ignored.
 *
 * Monograms: NBA teams in their official primary colour with their three-letter code (colours are
 * facts, the codes are the league's own abbreviations). Any other team without a crest gets its
 * initials on a calm ink tone, picked from its name so it is the same everywhere.
 *
 * Always a fixed square, so nothing moves when a crest loads or fails.
 */
import React, { useState } from 'react'
import { twMerge } from 'tailwind-merge'

/** Hosts whose crests we may show. football-data.org serves its crests for use with its data. */
const CREST_HOSTS = ['crests.football-data.org']

export function crestUrl(logo: string | undefined | null) {
  if (!logo) return null
  try {
    const u = new URL(logo)
    return u.protocol === 'https:' && CREST_HOSTS.includes(u.hostname) ? logo : null
  } catch {
    return null
  }
}

/** NBA: [code, primary, secondary]. Official team colours. */
const NBA: Record<string, [string, string, string]> = {
  'Atlanta Hawks': ['ATL', '#E03A3E', '#C1D32F'],
  'Boston Celtics': ['BOS', '#007A33', '#BA9653'],
  'Brooklyn Nets': ['BKN', '#000000', '#FFFFFF'],
  'Charlotte Hornets': ['CHA', '#1D1160', '#00788C'],
  'Chicago Bulls': ['CHI', '#CE1141', '#000000'],
  'Cleveland Cavaliers': ['CLE', '#860038', '#FDBB30'],
  'Dallas Mavericks': ['DAL', '#00538C', '#B8C4CA'],
  'Denver Nuggets': ['DEN', '#0E2240', '#FEC524'],
  'Detroit Pistons': ['DET', '#C8102E', '#1D42BA'],
  'Golden State Warriors': ['GSW', '#1D428A', '#FFC72C'],
  'Houston Rockets': ['HOU', '#CE1141', '#C4CED4'],
  'Indiana Pacers': ['IND', '#002D62', '#FDBB30'],
  'Los Angeles Clippers': ['LAC', '#C8102E', '#1D428A'],
  'Los Angeles Lakers': ['LAL', '#552583', '#FDB927'],
  'Memphis Grizzlies': ['MEM', '#5D76A9', '#12173F'],
  'Miami Heat': ['MIA', '#98002E', '#F9A01B'],
  'Milwaukee Bucks': ['MIL', '#00471B', '#EEE1C6'],
  'Minnesota Timberwolves': ['MIN', '#0C2340', '#78BE20'],
  'New Orleans Pelicans': ['NOP', '#0C2340', '#C8102E'],
  'New York Knicks': ['NYK', '#006BB6', '#F58426'],
  'Oklahoma City Thunder': ['OKC', '#007AC1', '#EF3B24'],
  'Orlando Magic': ['ORL', '#0077C0', '#C4CED4'],
  'Philadelphia 76ers': ['PHI', '#006BB6', '#ED174C'],
  'Phoenix Suns': ['PHX', '#1D1160', '#E56020'],
  'Portland Trail Blazers': ['POR', '#E03A3E', '#000000'],
  'Sacramento Kings': ['SAC', '#5A2D81', '#63727A'],
  'San Antonio Spurs': ['SAS', '#000000', '#C4CED4'],
  'Toronto Raptors': ['TOR', '#CE1141', '#000000'],
  'Utah Jazz': ['UTA', '#002B5C', '#F9A01B'],
  'Washington Wizards': ['WAS', '#002B5C', '#E31837'],
}
// Short names some feeds use ("LA Clippers", "Philadelphia").
const NBA_ALIAS: Record<string, string> = { 'LA Clippers': 'Los Angeles Clippers', 'LA Lakers': 'Los Angeles Lakers' }
for (const [full, v] of Object.entries(NBA)) {
  const city = full.split(' ').slice(0, -1).join(' ')
  const nick = full.split(' ').at(-1)!
  if (!NBA_ALIAS[nick]) NBA_ALIAS[nick] = full
  if (city && !Object.values(NBA).some((x, i) => x !== v && Object.keys(NBA)[i].startsWith(city + ' '))) NBA_ALIAS[city] = full
}
export const nbaTeam = (team: string) => NBA[team] ?? NBA[NBA_ALIAS[team] ?? '']
/** The full NBA name for any name a feed uses ("Golden State", "Warriors", "LA Clippers"), or null. */
export const nbaFullName = (team: string) => (NBA[team] ? team : NBA_ALIAS[team] ?? null)

/* Text on the badge: the secondary colour when it reads well on the primary, else white or ink. */
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const textOn = (bg: string, preferred: string) => {
  if (contrast(bg, preferred) >= 4.5) return preferred
  return contrast(bg, '#FFFFFF') >= contrast(bg, '#0E1424') ? '#FFFFFF' : '#0E1424'
}

const TONES = ['#0e1424', '#2f3d5c', '#4a5166', '#1f4d57', '#3d3a5c', '#5a3527']
const hashOf = (name: string) => [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)
const SKIP = /^(fc|afc|cf|sc|ac|as|ss|ud|cd|rc|sl|sv|vfb|vfl|tsg|1\.|real|club|de|the)$/i
export const teamInitials = (team: string) => {
  const words = team.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  const main = words.filter((w) => !SKIP.test(w))
  const use = main.length ? main : words
  if (use.length === 1) return use[0].slice(0, 3).toUpperCase()
  return use.slice(0, 2).map((w) => w[0]).join('').toUpperCase()
}

export function TeamBadge({ team, logo, size = 24, plate = false, className }: { team: string; logo?: string | null; size?: number; plate?: boolean; className?: string }) {
  const [failed, setFailed] = useState(false)
  const src = crestUrl(logo)
  const box: React.CSSProperties = { width: size, height: size }
  if (src && !failed) {
    const pad = plate ? Math.max(2, Math.round(size * 0.14)) : 0
    return (
      <span style={box} className={twMerge('inline-flex flex-none items-center justify-center', plate && 'rounded-full bg-white shadow-[0_0_0_1px_rgb(14_20_36/0.08)]', className)}>
        <img
          src={src}
          alt={`${team} crest`}
          width={size - pad * 2}
          height={size - pad * 2}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          style={{ width: size - pad * 2, height: size - pad * 2 }}
          className="object-contain"
        />
      </span>
    )
  }
  const nba = nbaTeam(team)
  const bg = nba ? nba[1] : TONES[hashOf(team) % TONES.length]
  const fg = nba ? textOn(bg, nba[2]) : '#FFFFFF'
  const code = nba ? nba[0] : teamInitials(team)
  return (
    <span
      role="img"
      aria-label={`${team} badge`}
      translate="no"
      style={{ ...box, background: bg, color: fg, fontSize: Math.max(7, Math.round(size * (code.length > 2 ? 0.34 : 0.4))), boxShadow: nba ? `inset 0 0 0 ${Math.max(1, Math.round(size / 18))}px ${nba[2]}55` : undefined }}
      className={twMerge('inline-flex flex-none select-none items-center justify-center rounded-full font-extrabold leading-none tracking-[-0.03em]', className)}
    >
      {code}
    </span>
  )
}

/** Every crest a competition's table and matches carry, by team name. Worked out once per board. */
const crestCache = new WeakMap<object, Map<string, string>>()
export function crestOf(comp: { table: { rows: { team: string; logo?: string }[] }; matches: { rows: { home: string; away: string; homeLogo?: string; awayLogo?: string }[] } } | null | undefined, team: string) {
  if (!comp) return undefined
  let map = crestCache.get(comp)
  if (!map) {
    map = new Map()
    for (const r of comp.table.rows) if (r.logo) map.set(r.team, r.logo)
    for (const m of comp.matches.rows) {
      if (m.homeLogo && !map.has(m.home)) map.set(m.home, m.homeLogo)
      if (m.awayLogo && !map.has(m.away)) map.set(m.away, m.awayLogo)
    }
    crestCache.set(comp, map)
  }
  return map.get(team)
}

/** The team's short label for tight spaces: NBA code, else the name. */
export const teamShort = (team: string) => nbaTeam(team)?.[0] ?? team

/** The name for phones: an NBA team by its nickname ("Celtics", "Trail Blazers"), any other team as it is. */
export const teamBrief = (team: string) => {
  const full = nbaFullName(team)
  if (!full) return team
  const words = full.split(' ')
  return words.at(-2) === 'Trail' ? words.slice(-2).join(' ') : words.at(-1)!
}
