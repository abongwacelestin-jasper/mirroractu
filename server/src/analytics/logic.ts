/**
 * Analytics, the parts with no database in them: which requests are a program and not a reader,
 * what kind of page a path is, what kind of site a reader arrived from, which things a reader
 * did count as an "action", how an incoming event is checked and cut down, how periods are
 * compared, how unique visitors are added up, and how a table is written as CSV.
 *
 * The page, source and action rules are written once, as short patterns, and used twice: here
 * in TypeScript and as SQL text for the queries (queries.ts), so the two cannot drift apart.
 * The patterns use only what JavaScript and Postgres regular expressions share.
 */
import { z } from 'zod'

/* ---------- Programs, not readers ---------- */

const BOT = /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|statuscake|monitor|prerender|phantomjs|puppeteer|playwright|selenium|webdriver|curl\/|wget\/|python|httpx|aiohttp|axios|node-fetch|undici|go-http|okhttp|java\/|libwww|scrapy|facebookexternalhit|whatsapp\/|telegrambot|slackbot|discordbot|twitterbot|linkedinbot|embedly|preview|feedfetcher|bingpreview|google-inspectiontool|chrome-lighthouse|ahrefs|semrush|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|perplexity/i

/** True for a crawler, a link previewer, a monitor or a script: anything that says it is not a person's browser, or says nothing. */
export const isBot = (userAgent: string | undefined | null): boolean => {
  const ua = (userAgent ?? '').trim()
  return ua.length < 12 || BOT.test(ua)
}

/* ---------- Kinds of page ---------- */

/** [kind, pattern]. First match wins; anything else is 'other'. */
export const PAGE_TYPES: [string, string][] = [
  ['front', '^/$'],
  ['story', '^/story/'],
  ['headline', '^/news/'],
  ['search', '^/search(/|$)'],
  ['for-you', '^/for-you(/|$)'],
  ['live', '^/live(/|$)'],
  ['brief', '^/brief(/|$)'],
  ['trends', '^/trends(/|$)'],
  ['flights', '^/flights(/|$)'],
  ['offers', '^/offers(/|$)'],
  ['account', '^/(account|saved|newsletter)(/|$)'],
  ['community', '^/(community|reviews)(/|$)'],
  ['about', '^/(legal|how-we-work|coming-up)(/|$)'],
  ['desk', '^/[a-z][a-z0-9-]*/?$'],
]
export const PAGE_TYPE_IDS = [...PAGE_TYPES.map(([id]) => id), 'other']

export const pageType = (path: string): string => PAGE_TYPES.find(([, re]) => new RegExp(re).test(path))?.[0] ?? 'other'
/** The desk a section page belongs to ("/world" is "world"); null for every other page. */
export const deskOf = (path: string): string | null => (pageType(path) === 'desk' ? path.replace(/^\/|\/$/g, '') : null)

export const pageTypeSql = (col: string) => `CASE ${PAGE_TYPES.map(([id, re]) => `WHEN ${col} ~ '${re}' THEN '${id}'`).join(' ')} ELSE 'other' END`
export const deskSql = (col: string) => `CASE WHEN ${pageTypeSql(col)} = 'desk' THEN trim(both '/' from ${col}) END`

/* ---------- Where a visit came from ---------- */

const SEARCH = '(^|\\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|qwant|startpage|brave)(\\.|$)'
const SOCIAL = '(^|\\.)(facebook|fb|instagram|twitter|linkedin|lnkd|whatsapp|telegram|reddit|youtube|youtu|tiktok|threads|pinterest|bsky|snapchat)(\\.|$)|^(x\\.com|t\\.co|t\\.me|wa\\.me)$'
const EMAIL = '^(newsletter|email|e-mail|mail)$'
export const SOURCE_IDS = ['direct', 'search', 'social', 'email', 'referral'] as const

/** `ref` is a host name ("google.com") or a utm_source word; `medium` is utm_medium, if the link was tagged. */
export function sourceKind(ref: string | null | undefined, medium?: string | null): (typeof SOURCE_IDS)[number] {
  if ((medium && new RegExp(EMAIL).test(medium)) || (ref && new RegExp(EMAIL).test(ref))) return 'email'
  if (!ref) return 'direct'
  if (new RegExp(SEARCH).test(ref)) return 'search'
  if (new RegExp(SOCIAL).test(ref)) return 'social'
  return 'referral'
}
export const sourceSql = (ref: string, medium: string) =>
  `CASE WHEN ${medium} ~ '${EMAIL}' OR ${ref} ~ '${EMAIL}' THEN 'email' WHEN ${ref} IS NULL OR ${ref} = '' THEN 'direct' WHEN ${ref} ~ '${SEARCH}' THEN 'search' WHEN ${ref} ~ '${SOCIAL}' THEN 'social' ELSE 'referral' END`

/* ---------- Actions ---------- */

/**
 * What a reader can do that is worth counting. `sent` actions arrive as an 'action' event with
 * this id as its label (src/lib/track.ts); the others are read off events the site already sent
 * (a search, or a press on something that names itself with data-track).
 * `deep` marks the ones that make the third step of the funnel (visit, read, act, sign up).
 */
export const ACTIONS: { id: string; name: string; sent: boolean; click?: string; deep?: boolean; signup?: boolean }[] = [
  { id: 'listen-start', name: 'Listens started', sent: true, deep: true },
  { id: 'listen-complete', name: 'Listens finished', sent: true },
  { id: 'save', name: 'Saves', sent: false, click: '^(news|story):save$', deep: true },
  { id: 'share', name: 'Share pressed', sent: false, click: '^(news|story):share$', deep: true },
  { id: 'reaction', name: 'Likes and dislikes', sent: true, deep: true },
  { id: 'comment', name: 'Comments posted', sent: true, deep: true },
  { id: 'review', name: 'Reviews and ratings', sent: true, deep: true },
  { id: 'poll-vote', name: 'Poll votes', sent: true, deep: true },
  { id: 'search', name: 'Searches', sent: false },
  { id: 'outbound', name: 'Clicks out to publishers', sent: false, click: '^(out:|headline:out)' },
  { id: 'newsletter', name: 'Newsletter sign-ups', sent: true, signup: true },
  { id: 'signin', name: 'Account sign-ins', sent: true, signup: true },
  { id: 'hotel-search', name: 'Hotel searches', sent: true },
  { id: 'hotel-book', name: 'Hotel “Book” hand-offs', sent: false, click: '^hotel:book$' },
  { id: 'flight-search', name: 'Flight searches', sent: true },
  { id: 'style-lookup', name: 'Style look-ups', sent: true },
]
export const SENT_ACTIONS = ACTIONS.filter((a) => a.sent).map((a) => a.id)

export function actionOf(type: string, label: string | null | undefined): string | null {
  if (type === 'action') return label && SENT_ACTIONS.includes(label) ? label : null
  if (type === 'search') return 'search'
  if (type !== 'click' || !label) return null
  return ACTIONS.find((a) => a.click && new RegExp(a.click).test(label))?.id ?? null
}
const inList = (ids: string[]) => ids.map((i) => `'${i}'`).join(', ')
export const actionSql = (type = 'type', label = 'label') =>
  `CASE WHEN ${type} = 'action' AND ${label} IN (${inList(SENT_ACTIONS)}) THEN ${label} WHEN ${type} = 'search' THEN 'search' ${ACTIONS.filter((a) => a.click).map((a) => `WHEN ${type} = 'click' AND ${label} ~ '${a.click}' THEN '${a.id}'`).join(' ')} END`
export const DEEP_SQL = inList(ACTIONS.filter((a) => a.deep).map((a) => a.id))
export const SIGNUP_SQL = inList(ACTIONS.filter((a) => a.signup).map((a) => a.id))

/* ---------- An incoming event ---------- */

export const GAP_MAX = 400
/** Events may be sent a little after they happened (they wait in the page for a few seconds). */
export const AGO_MAX_MS = 15 * 60 * 1000

export const eventSchema = z.object({
  type: z.enum(['view', 'page', 'click', 'search', 'time', 'action']),
  storyId: z.string().max(80).optional(),
  path: z.string().max(300),
  country: z.string().max(3).optional(),
  lang: z.string().max(8).optional(),
  /** What was clicked, the words searched for, or (type 'action') one of SENT_ACTIONS */
  label: z.string().trim().max(80).optional(),
  /** The site the reader came from: a host name only, never a full address */
  ref: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]{1,80}$/).optional(),
  value: z.number().int().min(0).max(100000).optional(),
  /** Broad categories only, chosen from fixed lists */
  device: z.enum(['phone', 'tablet', 'desktop']).optional(),
  os: z.enum(['Android', 'iOS', 'Windows', 'macOS', 'Linux', 'ChromeOS', 'Other']).optional(),
  browser: z.enum(['Chrome', 'Safari', 'Firefox', 'Edge', 'Opera', 'Samsung Internet', 'Other']).optional(),
  /** A random code for this one visit, made by the reader's browser */
  visit: z.string().regex(/^[a-z0-9]{10,24}$/).optional(),
  engaged: z.number().int().min(0).max(100000).optional(),
  depth: z.number().int().min(0).max(100).optional(),
  gap: z.number().int().min(-1).max(100000).optional(),
  cohort: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  campaign: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{1,60}$/).optional(),
  medium: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{1,30}$/).optional(),
  /** How many milliseconds ago it happened, for events that waited in the page before being sent */
  ago: z.number().int().min(0).max(86400000).optional(),
})
export type EventInput = z.infer<typeof eventSchema>

export type EventRow = {
  at: string
  type: string
  story_id: string | null
  path: string
  country: string | null
  lang: string | null
  label: string | null
  ref: string | null
  value: number | null
  device: string | null
  os: string | null
  browser: string | null
  visit: string | null
  engaged: number | null
  depth: number | null
  gap: number | null
  cohort: string | null
  campaign: string | null
  medium: string | null
}

const monday = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}
export const mondayOf = monday

/**
 * One checked event as it will be stored, or null if it is not worth storing. Everything is
 * bounded here whatever the page sent: only the path is kept (nothing after "?"), an action must
 * be one of the list, times are capped, the scroll depth is one of four steps, the gap and first
 * week only go with the first page of a visit, and a first week in the future or that is not a
 * Monday is dropped.
 */
export function normalizeEvent(b: EventInput, ctx: { country: string | null; now: number }): EventRow | null {
  const path = b.path.split(/[?#]/)[0]
  if (!path.startsWith('/')) return null
  if (b.type === 'action' && !SENT_ACTIONS.includes(b.label ?? '')) return null
  const time = b.type === 'time'
  const first = b.type === 'page'
  const today = new Date(ctx.now).toISOString().slice(0, 10)
  const cohort = first && b.cohort && !Number.isNaN(Date.parse(b.cohort)) && b.cohort <= today && monday(b.cohort) === b.cohort ? b.cohort : null
  const value = time ? Math.min(b.value ?? 0, 3600) : (b.value ?? null)
  const depth = time && b.depth != null ? ([25, 50, 75, 100].filter((s) => b.depth! >= s).pop() ?? 0) : null
  return {
    at: new Date(ctx.now - Math.min(b.ago ?? 0, AGO_MAX_MS)).toISOString(),
    type: b.type,
    story_id: b.storyId ?? null,
    path,
    country: ctx.country ?? (b.country && /^[A-Za-z]{2}$/.test(b.country) ? b.country.toUpperCase() : null),
    lang: b.lang ?? null,
    label: b.label || null,
    ref: first ? b.ref || null : null,
    value,
    device: b.device ?? null,
    os: b.os ?? null,
    browser: b.browser ?? null,
    visit: b.visit ?? null,
    // Engaged time can never be more than the time on screen.
    engaged: time && b.engaged != null ? Math.min(b.engaged, value ?? 0) : null,
    depth,
    gap: first && b.gap != null ? Math.min(b.gap, GAP_MAX) : null,
    cohort,
    campaign: first ? b.campaign ?? null : null,
    medium: first ? b.medium ?? null : null,
  }
}

/* ---------- Periods ---------- */

export type Range = { from: string; to: string }
const DAY = 86400000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY)
export const addDays = (day: string, n: number) => iso(Date.parse(`${day}T00:00:00Z`) + n * DAY)
/** How many days a range covers, both ends included. */
export const rangeDays = (r: Range) => dayNumber(r.to) - dayNumber(r.from) + 1
export const daysIn = (r: Range) => Array.from({ length: rangeDays(r) }, (_, i) => addDays(r.from, i))

/** The same number of days, ending the day before the range begins. */
export const previousRange = (r: Range): Range => ({ from: addDays(r.from, -rangeDays(r)), to: addDays(r.from, -1) })

/** A preset ("today", "7d", "28d", "90d") or two dates, as a range of UTC days ending no later than today. Null if it makes no sense. */
export function parseRange(input: { range?: string; from?: string; to?: string }, today: string, maxDays = 800): Range | null {
  const preset = { today: 1, '7d': 7, '28d': 28, '90d': 90 }[input.range ?? '']
  if (preset) return { from: addDays(today, -(preset - 1)), to: today }
  const ok = (d?: string): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && iso(Date.parse(`${d}T00:00:00Z`)) === d
  if (!ok(input.from) || !ok(input.to)) return null
  const to = input.to > today ? today : input.to
  if (input.from > to) return null
  const r = { from: input.from, to }
  return rangeDays(r) > maxDays ? null : r
}

/** Change against the period before, as a fraction (0.25 is "up 25%"). Null when there was nothing to compare with. */
export const change = (now: number, before: number): number | null => (before > 0 ? (now - before) / before : null)

/* ---------- Unique visitors ---------- */

/**
 * Unique visitors over a stretch of days, from how many visits began with each gap on each day.
 * A visit is a new person for the stretch if it was a first visit (-1), or if the browser's
 * previous visit was before the stretch began (gap greater than the days since it began). A
 * second visit the same day (gap 0) never counts again. Visits that sent no gap (-2: the number
 * of different daily reader codes that day) are added day by day: someone who came on two days
 * is counted twice there, which is why a figure that includes them is an estimate.
 */
export function uniquesFromGaps(rows: { day: string; gap: number; visits: number }[], from: string): { exact: number; estimated: number } {
  let exact = 0
  let estimated = 0
  for (const r of rows) {
    if (r.day < from) continue
    if (r.gap === -2) estimated += r.visits
    else if (r.gap === -1 || r.gap > dayNumber(r.day) - dayNumber(from)) exact += r.visits
  }
  return { exact, estimated }
}

/* ---------- CSV ---------- */

/**
 * One cell. A cell that a spreadsheet would read as a formula (it starts with = + - @, a tab or
 * a return) gets an apostrophe in front, so text from outside (a page path, a site's name) is
 * shown, never run. The same rule as the subscribers export in routes/admin.ts. Numbers are
 * written bare.
 */
export const csvCell = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : `"${String(v ?? '').replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`)
export const toCsv = (head: string[], rows: unknown[][]): string => [head.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n')
