/**
 * Settings of the style desks' open-data sections (server/src/style), from the environment.
 *
 *   STYLE                    "off" stops all fetching and hides the sections                  (on)
 *   STYLE_USER_AGENT         how the fetcher names itself to The Met, Open Beauty Facts and
 *                            Wikimedia. Open Beauty Facts asks for a name and a contact:
 *                            "MirrorActu/1.0 (newsroom@example.org)". Default: the name the
 *                            headline fetcher uses, which carries the site's address
 *   STYLE_ARCHIVE_HOURS      hours before a desk's museum shelf is drawn again                (6)
 *   STYLE_LOOKUP_PER_MINUTE  most product look-ups sent to Open Beauty Facts a minute, by one
 *                            API instance; their limit is 10 searches a minute per address   (4)
 *   STYLE_PRODUCT_PER_MINUTE most product pages read from Open Beauty Facts a minute, by one
 *                            API instance; their limit is 15 product reads a minute          (6)
 *   STYLE_DAILY_LOOKUPS      most look-ups and product reads a day, counted in the database
 *                            (so a restart does not start the count again)                (1500)
 */
import { config } from '../config'

const env = process.env
const int = (name: string, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(env[name] ?? '', 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export const style = {
  on: !/^(off|false|0|no)$/i.test((env.STYLE ?? '').trim()),
  userAgent: (env.STYLE_USER_AGENT ?? '').trim() || config.newsDetails.userAgent,
  archiveHours: int('STYLE_ARCHIVE_HOURS', 6, 1, 168),
  lookupPerMinute: int('STYLE_LOOKUP_PER_MINUTE', 4, 0, 8),
  productPerMinute: int('STYLE_PRODUCT_PER_MINUTE', 6, 0, 12),
  dailyLookups: int('STYLE_DAILY_LOOKUPS', 1500, 0, 20000),
}
