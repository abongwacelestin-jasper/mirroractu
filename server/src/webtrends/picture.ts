/**
 * A picture for a trend: the one the outlet's own article declares (og:image and the like), for
 * the article a trend's source gives as the reason it is trending. Trends come with words only
 * (the sources' own thumbnails sit on their servers and are never used: a reader's browser does
 * not contact Google by opening a page), so without this a trend has a picture only when a
 * headline kept here happens to be about it.
 *
 * The page is read by the same careful reader as a headline's details (headlines/publisher.ts:
 * public addresses only, robots.txt obeyed, one request a second, one per site every ten seconds,
 * the shared daily budget), in the background: the request that asks never waits for it, and the
 * picture is there for the next one. Only the picture's address is stored (web_trend_pictures);
 * the article's text is parsed for its <head> and thrown away. A page is read once and its answer
 * kept a week (a failure: a day). On top of the shared budget, at most WEB_TRENDS_PICTURES_BUDGET
 * pages a day are read for trends (300), so headlines' own details are never starved.
 */
import { createHash } from 'node:crypto'

import { config } from '../config'
import { one, q } from '../db'
import { isIconImage } from '../headlines/lists'
import { pace, parseMeta, robotsAllows, robotsFor, safeGet, spend, urlAllowed } from '../headlines/publisher'

const DAILY = Math.max(0, Number(process.env.WEB_TRENDS_PICTURES_BUDGET ?? 300) || 0)
const KEEP_S = 7 * 86400
const RETRY_S = 86400

/** The row's key: a hash of the article's address. Exported for the check. */
export const pictureKey = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 32)

/** A picture address fit to show: http(s), not a site's icon or logo, not overlong. Exported for the check. */
export const usablePicture = (image: string | null | undefined): string | null =>
  typeof image === 'string' && /^https?:\/\//i.test(image) && image.length <= 1000 && !isIconImage(image) ? image : null

/** The pictures already known for these article addresses (address → picture address). */
export async function storedPictures(urls: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!urls.length) return out
  const rows = await q<{ url: string; image: string }>("SELECT url, image FROM web_trend_pictures WHERE id = ANY($1) AND status = 'ok' AND image IS NOT NULL", [urls.map(pictureKey)])
  for (const r of rows) if (usablePicture(r.image)) out.set(r.url, r.image)
  return out
}

const inflight = new Set<string>()

/** Read the article's picture in the background, if it is due and the budgets allow. Never throws, never waited for. */
export function wantPicture(url: string): void {
  if (!config.newsDetails.on || !DAILY || url.length > 1000) return
  const id = pictureKey(url)
  if (inflight.has(id)) return
  inflight.add(id)
  void read(id, url)
    .catch(() => {})
    .finally(() => inflight.delete(id))
}

const finish = (id: string, status: 'ok' | 'none' | 'failed' | 'robots' | 'skipped', image: string | null, retryS: number, read = false) =>
  q(`UPDATE web_trend_pictures SET status = $2, image = $3, next_at = now() + make_interval(secs => $4::int), fetched_at = CASE WHEN $5 THEN now() ELSE fetched_at END WHERE id = $1`, [id, status, image, retryS, read])

async function read(id: string, url: string) {
  // Claim it: only one instance reads a page, and only when it is due (never read, or its answer has aged out).
  const claim = await one<{ id: string }>(
    `INSERT INTO web_trend_pictures (id, url, next_at) VALUES ($1, $2, now() + interval '10 minutes')
     ON CONFLICT (id) DO UPDATE SET next_at = now() + interval '10 minutes' WHERE web_trend_pictures.next_at <= now()
     RETURNING id`,
    [id, url]
  )
  if (!claim) return
  const u = urlAllowed(url)
  if (!u) return finish(id, 'skipped', null, KEEP_S)
  const today = await one<{ n: number }>("SELECT count(*)::int AS n FROM web_trend_pictures WHERE fetched_at >= date_trunc('day', now())")
  if ((today?.n ?? 0) >= DAILY) return finish(id, 'skipped', null, 3600)
  if (!(await pace(u.host.toLowerCase()))) return finish(id, 'skipped', null, 120)
  let robots: Awaited<ReturnType<typeof robotsFor>>
  try {
    robots = await robotsFor(u)
  } catch (e: any) {
    return finish(id, 'skipped', null, e?.message === 'Budget' ? 3600 : RETRY_S)
  }
  if (robots === 'deny' || (Array.isArray(robots) && !robotsAllows(robots, u.pathname + u.search))) return finish(id, 'robots', null, KEEP_S)
  if (!(await spend('publisher'))) return finish(id, 'skipped', null, 3600)
  try {
    const r = await safeGet(u.toString())
    if (r.status < 200 || r.status >= 300 || !/html|xml/i.test(r.contentType)) return finish(id, 'failed', null, RETRY_S, true)
    const image = usablePicture(parseMeta(r.body, r.url).image)
    return finish(id, image ? 'ok' : 'none', image, KEEP_S, true)
  } catch {
    return finish(id, 'failed', null, RETRY_S, true)
  }
}
