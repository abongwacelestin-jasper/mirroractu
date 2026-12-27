/**
 * Pruning for tables that otherwise grow for ever. Meant to run with the hourly housekeeping in
 * index.ts (next to the events and sessions deletes); it is cheap when there is nothing to drop.
 *
 *   audit_log    kept one year: long enough to answer "who changed this" about anything recent,
 *                and the dashboard only ever shows the latest 200 entries.
 *   wire_items   kept 90 days, like readership events. Readers see the latest 40 (live.ts), trends
 *                count the last 24 hours and search looks back 14 days, so 90 days is ample.
 *   corrections  a reader's request (their message and, if given, their address) is kept for a
 *                year after staff handled it ("corrected" or "no change"), CORRECTIONS_RETENTION_DAYS.
 *                One still open or being checked is never dropped, however old.
 *
 *   headline_items.body  the full text of an outlet's article (kept only for outlets listed in
 *                HEADLINES_FULL_TEXT_SOURCES) goes HEADLINES_FULL_TEXT_DAYS days after the headline
 *                was last seen in a list; an outlet taken off the list loses its texts at the next
 *                run (and as the server starts: engine.ts, purgeUnlistedBodies), all outlets when
 *                the list is empty. The
 *                row stays, so the headline's page still opens, with its excerpt.
 *
 *   security_events  kept 30 days and cut back to a fixed number of rows; alerts and ended blocks
 *                kept 90 days (security/events.ts, pruneSecurity).
 *
 *   video_channels  what YouTube said about a broadcaster (name, picture, videos) is erased when it
 *                has not been refreshed for 30 days, as YouTube's terms require (video/engine.ts,
 *                pruneVideo). While the Video desk runs, everything is refreshed every half hour.
 *
 * Left alone on purpose: enquiries. They are advertiser leads that staff delete themselves from
 * the dashboard, and there is no agreed retention period to apply; deleting them on a timer
 * could lose a lead nobody has answered yet.
 */
import { config } from './config'
import { q } from './db'
import { purgeUnlistedBodies } from './headlines/engine'
import { pruneSecurity } from './security/events'
import { pruneVideo } from './video/engine'

export const AUDIT_RETENTION_DAYS = 365
export const WIRE_RETENTION_DAYS = 90

/** Delete old rows. Returns how many went from each table; a failure in one does not stop the other. */
export async function pruneOld() {
  const run = async (sql: string, days: number) => {
    try {
      return (await q<{ n: string }>(`WITH gone AS (${sql} RETURNING 1) SELECT count(*) AS n FROM gone`, [days]))[0]?.n ?? '0'
    } catch (e) {
      console.warn(`Prune failed: ${(e as Error).message}`)
      return '0'
    }
  }
  const audit = await run('DELETE FROM audit_log WHERE at < now() - make_interval(days => $1)', AUDIT_RETENTION_DAYS)
  const wire = await run('DELETE FROM wire_items WHERE at < now() - make_interval(days => $1)', WIRE_RETENTION_DAYS)
  // Outlets no longer listed first (all of them when the list is empty), then listed outlets' texts past their days.
  const unlisted = await purgeUnlistedBodies()
  const bodies = await run('UPDATE headline_items SET body = NULL WHERE body IS NOT NULL AND last_seen < now() - make_interval(days => $1)', config.headlines.fullTextDays)
  const corrections = await run("DELETE FROM corrections WHERE status IN ('corrected', 'no_change') AND coalesce(handled_at, created_at) < now() - make_interval(days => $1)", config.correctionsRetentionDays)
  // Security events after 30 days, and never more than a fixed number of rows (security/events.ts).
  const security = await pruneSecurity()
  // YouTube API data not refreshed for 30 days (video/engine.ts).
  const videoChannels = await pruneVideo()
  return { videoChannels, auditLog: Number(audit), wireItems: Number(wire), headlineBodies: Number(bodies) + unlisted, corrections: Number(corrections), ...security }
}
