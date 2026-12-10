/**
 * What changed between two answers about the same matches, for the live push (see engine.ts and
 * live.ts). Pure: no network, no database. Checked in sport/check.ts.
 *
 * Each changed match is sent to open pages as it now stands (a "patch"), and the moments a reader
 * cares about are named as events: kick-off, a goal (or a score corrected down, after VAR), half
 * time, the restart, full time, postponed or called off. A minute ticking on is a patch with no event.
 */
import type { Match, MatchStatus } from './providers'

export type LiveEvent = { id: string; kind: 'kickoff' | 'goal' | 'correction' | 'ht' | 'resume' | 'ft' | 'postponed' | 'cancelled'; side?: 'home' | 'away' }
/** A match as pushed: no badges (they are never needed to patch a score), so the message stays small. */
export type LivePatch = Pick<Match, 'id' | 'comp' | 'kickoff' | 'status' | 'minute' | 'home' | 'away' | 'hs' | 'as'>
export type LiveChanges = { patches: LivePatch[]; events: LiveEvent[] }

const playing = (s?: MatchStatus) => s === 'live' || s === 'ht'
const slim = (m: Match): LivePatch => ({ id: m.id, comp: m.comp, kickoff: m.kickoff, status: m.status, minute: m.minute, home: m.home, away: m.away, hs: m.hs, as: m.as })
const sameShown = (a: Match, b: Match) => a.status === b.status && a.minute === b.minute && a.hs === b.hs && a.as === b.as && a.kickoff === b.kickoff

export function diffMatches(before: Match[], after: Match[]): LiveChanges {
  const old = new Map(before.map((m) => [m.id, m]))
  const patches: LivePatch[] = []
  const events: LiveEvent[] = []
  for (const m of after) {
    const b = old.get(m.id)
    if (!b) {
      // A match new to the list: only worth pushing if it is already under way.
      if (playing(m.status) || m.status === 'ft') patches.push(slim(m))
      continue
    }
    if (sameShown(b, m)) continue
    patches.push(slim(m))
    if (!playing(b.status) && b.status !== 'ft' && playing(m.status)) events.push({ id: m.id, kind: 'kickoff' })
    if (b.status === 'live' && m.status === 'ht') events.push({ id: m.id, kind: 'ht' })
    if (b.status === 'ht' && m.status === 'live') events.push({ id: m.id, kind: 'resume' })
    if (b.status !== 'ft' && m.status === 'ft') events.push({ id: m.id, kind: 'ft' })
    if (m.status === 'postponed' && b.status !== 'postponed') events.push({ id: m.id, kind: 'postponed' })
    if (m.status === 'cancelled' && b.status !== 'cancelled') events.push({ id: m.id, kind: 'cancelled' })
    // Goals: compared side by side. A score that comes down was corrected (VAR, a data fix).
    const bh = b.hs ?? 0
    const ba = b.as ?? 0
    if (typeof m.hs === 'number' && typeof m.as === 'number' && (typeof b.hs === 'number' || playing(m.status))) {
      if (m.hs > bh) events.push({ id: m.id, kind: 'goal', side: 'home' })
      if (m.as > ba) events.push({ id: m.id, kind: 'goal', side: 'away' })
      if (m.hs < bh || m.as < ba) events.push({ id: m.id, kind: 'correction' })
    }
  }
  return { patches, events }
}
