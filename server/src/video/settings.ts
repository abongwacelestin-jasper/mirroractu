/**
 * Settings of the Video desk (server/src/video), from the environment.
 *
 *   YOUTUBE_API_KEY         a YouTube Data API v3 key (Google Cloud console). Without it the desk
 *                           is off: nothing is fetched and the site shows no video anywhere
 *   VIDEO                   "off" stops all fetching and hides the desk                       (on)
 *   VIDEO_DAILY_QUOTA       most quota units spent at the YouTube Data API in a day (UTC), counted
 *                           in the database. Google's default allowance is 10,000 a day     (5000)
 *   VIDEO_REFRESH_MINUTES   minutes between two looks at each broadcaster's uploads            (30)
 *   VIDEO_PER_CHANNEL       how many of each broadcaster's latest uploads are read             (10)
 */
const env = process.env
const int = (name: string, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(env[name] ?? '', 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

const key = (env.YOUTUBE_API_KEY ?? '').trim()

export const video = {
  key,
  /** Fetching and showing: only with a key, and not when switched off. */
  on: !!key && !/^(off|false|0|no)$/i.test((env.VIDEO ?? '').trim()),
  dailyQuota: int('VIDEO_DAILY_QUOTA', 5000, 0, 1000000),
  refreshMinutes: int('VIDEO_REFRESH_MINUTES', 30, 10, 720),
  perChannel: int('VIDEO_PER_CHANNEL', 10, 3, 25),
}
