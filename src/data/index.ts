/**
 * The edition the site shows, typed. Every list starts empty and is filled before the first
 * render from GET /api/v1/bootstrap (see main.tsx), so production only ever shows what the
 * newsroom published. The bundled sample edition (snapshot.ts) is loaded only in demo mode
 * (development, or a build with VITE_DEMO=true), and is labelled "Sample data" when shown.
 */
import { LIVING_DESKS, type LivingDeskId } from './desks'

export type CategoryId = 'world' | 'africa' | 'business' | 'tech' | 'climate' | 'health' | 'culture' | 'sport' | LivingDeskId
export type Tier = 'low' | 'medium' | 'high'

export type Category = { id: CategoryId; name: string; blurb: string }

/** [role, label, url?] */
export type Source = [string, string, string?]

export type Story = {
  id: string
  cats: CategoryId[]
  tier: Tier
  /** ISO date, yyyy-mm-dd */
  d: string
  /** Optional display date that overrides `d` */
  dl?: string
  desk: string
  /** Headline */
  h: string
  /** Standfirst */
  st: string
  what: string
  ok: string[]
  un: string[]
  why: string
  src: Source[]
  tags: string
  /** Topic within the section */
  sub: string
  /** ISO codes of the countries this story is about. Drives country and region trends. */
  countries?: string[]
  /** From the API: the story's address, how many times it was edited, and when it last changed. */
  slug?: string
  version?: number
  updatedAt?: string
}

export type VizSpec =
  | { k: 'bars'; cap: string; src: string; rows: [string, number, string, number?][] }
  | { k: 'div'; cap: string; src: string; rows: [string, number, string][] }
  | { k: 'prog'; p: number; cap: string; src: string }
  | { k: 'fig'; n: string; c: string }
  | { k: 'seats' }
  | { k: 'scale' }
  | { k: 'scores' }

/** [date, label, title, categories, storyId] */
export type AgendaItem = [string, string, string, CategoryId[], string]
/** [value, caption, storyId] */
export type KeyFigure = [string, string, string]

/* Site structure: the desks and the review tiers. These are part of the site, not news. */
export const CATEGORIES: Category[] = [
  { id: 'world', name: 'World', blurb: 'Elections, diplomacy and the decisions that cross borders.' },
  { id: 'africa', name: 'Africa', blurb: 'Politics, trade and daily life across the continent.' },
  { id: 'business', name: 'Business', blurb: 'Markets, companies and the cost of things.' },
  { id: 'tech', name: 'Tech', blurb: 'AI, platforms and the systems behind them.' },
  { id: 'climate', name: 'Climate', blurb: 'The science, the talks and the weather on the ground.' },
  { id: 'health', name: 'Health', blurb: 'Outbreaks, medicines and public health decisions.' },
  { id: 'culture', name: 'Culture', blurb: 'Film, screens and what audiences are choosing.' },
  { id: 'sport', name: 'Sport', blurb: 'Tables, results and the week ahead.' },
  // The living desks (desks.ts). They come after the news desks, so in the masthead they sit under "More".
  ...LIVING_DESKS,
]
export const TIERS: Record<Tier, [string, string]> = {
  low: ['Low', 'Routine data. May publish automatically after checks.'],
  medium: ['Medium', 'General news. An editor approves before publishing.'],
  high: ['High', 'Sensitive subject. A named editor must sign off.'],
}

/* The edition. Empty until hydrate() fills it. */
export const STORIES: Story[] = []
export const VIZ: Record<string, VizSpec> = {}
export const SEARCH_TOPICS: [string, string][] = []
/** [club, won, drawn, lost, points] */
export const EPL_TABLE: [string, number, number, number, number][] = []
/** [home, homeScore, awayScore, away] */
export const NBA_RESULTS: [string, number, number, string][] = []
const noFigures = (): Record<CategoryId, KeyFigure[]> => ({ world: [], africa: [], business: [], tech: [], climate: [], health: [], culture: [], sport: [], travel: [], hotels: [], lifestyle: [], fashion: [], beauty: [] })
export const KEY_FIGURES: Record<CategoryId, KeyFigure[]> = noFigures()
export const AGENDA: AgendaItem[] = []
/** The Brief: chosen by an editor (content key "brief"), otherwise the newest high and medium stories of the last 48 hours. */
export const BRIEF_IDS: string[] = []
/** The front page: lead story and the two beside it (content key "frontPage"), otherwise the newest. */
export const FRONT_PAGE: { lead?: string; rail: string[] } = { rail: [] }

/** Where the edition on screen came from. */
export const EDITION: { source: 'api' | 'saved' | 'sample' | 'none'; savedAt?: string } = { source: 'none' }
export const isSample = () => EDITION.source === 'sample'

/** Today's date as the reader's edition shows it: "Friday 27 November 2026". */
export const todayLabel = (d = new Date()) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d)
  } catch {
    return d.toDateString()
  }
}
export const EDITION_DATE = todayLabel()

/** The brief stops being worth showing below this many stories. */
export const BRIEF_MIN = 3
export const BRIEF_MAX = 8

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const getStory = (id: string | undefined) => STORIES.find((s) => s.id === id)
export const getCategory = (id: string | undefined) => CATEGORIES.find((c) => c.id === id)
export const categoryName = (id: CategoryId) => getCategory(id)?.name ?? id

export const formatDate = (iso: string, withYear = false) => {
  const [y, m, d] = iso.split('-')
  return `${+d} ${MONTHS[+m - 1]}${withYear ? ' ' + y : ''}`
}
export const storyDate = (s: Story, withYear = false) => s.dl || formatDate(s.d, withYear)
export const newestFirst = (list: Story[]) => [...list].sort((a, b) => b.d.localeCompare(a.d))
export const storiesIn = (c: CategoryId) => newestFirst(STORIES.filter((s) => s.cats.includes(c)))

/* ---------- Freshness ----------
   Newest first, and nothing old presented as current. When the newest story is older than
   STALE_AFTER_HOURS (36, or VITE_STALE_AFTER_HOURS at build time), pages lead with the freshest
   live content (other outlets' headlines, live data) and our stories move under a dated
   heading, without their counts, figures or charts presented as today's. */

export const STALE_AFTER_HOURS = Math.max(1, Number(import.meta.env.VITE_STALE_AFTER_HOURS) || 36)
/** When a story counts as published: the end of its day, in the reader's time zone (stories carry a date, not a time). */
export const storyTime = (s: Story) => new Date(`${s.d}T23:59:59`).getTime()
/** Published within STALE_AFTER_HOURS. */
export const isFresh = (s: Story | undefined, now = Date.now()) => !!s && now - storyTime(s) < STALE_AFTER_HOURS * 3600_000
/** The newest story overall, or on one desk. */
export const newestStory = (c?: CategoryId) => (c ? storiesIn(c) : newestFirst(STORIES))[0] as Story | undefined
/** "22 November 2026": the date to put on anything taken from an older story. */
export const longDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${+d} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m - 1]} ${y}`
}

/* ---------- URLs ----------
   Story addresses are readable slugs made from the headline:
     /story/cop31-opens-in-antalya-as-scientists-warn-of-a-1-5c-overshoot
   Internal ids ("s-cop31") never appear in links. An old id link still works and is redirected
   to the slug, so nothing shared earlier breaks. When a CMS is connected, store the slug with the
   story (so a later headline edit does not move the page) and return it from `storySlug`. */

/** "COP31 opens in Antalya…" → "cop31-opens-in-antalya". Accents folded, max 72 characters, cut at a word. */
export function slugify(text: string) {
  const base = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'‘]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (base.length <= 72) return base
  const cut = base.slice(0, 72)
  return cut.slice(0, cut.lastIndexOf('-'))
}

const SLUG_BY_ID = new Map<string, string>()
const ID_BY_SLUG = new Map<string, string>()

/** Work out each story's address. A slug supplied with the story (from the API) wins over one made from the headline. */
function indexSlugs() {
  SLUG_BY_ID.clear()
  ID_BY_SLUG.clear()
  for (const s of STORIES) {
    let slug = (s as Story & { slug?: string }).slug || slugify(s.h)
    // Two stories must never share an address.
    if (ID_BY_SLUG.has(slug)) slug = `${slug}-${s.id.replace(/^s-/, '')}`
    SLUG_BY_ID.set(s.id, slug)
    ID_BY_SLUG.set(slug, s.id)
  }
}
indexSlugs()

/** What GET /api/v1/bootstrap returns. */
export type Edition = {
  generatedAt?: string
  stories: Story[]
  categories?: Category[]
  tiers?: Record<Tier, [string, string]>
  viz?: Record<string, VizSpec>
  agenda?: AgendaItem[]
  keyFigures?: Partial<Record<CategoryId, KeyFigure[]>>
  epl?: typeof EPL_TABLE
  nba?: typeof NBA_RESULTS
  searchTopics?: [string, string][]
  /** Story ids for The Brief, in order */
  brief?: string[]
  /** The front page's lead story and the stories beside it */
  frontPage?: { lead?: string; rail?: string[] }
}

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
const refill = <T,>(target: T[], source: T[]) => {
  target.length = 0
  target.push(...source)
}
const reassign = <T extends object>(target: T, source: T) => {
  for (const k of Object.keys(target)) delete (target as any)[k]
  Object.assign(target, source)
}

/** yyyy-mm-dd in the reader's own time zone. */
export const localIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The newest high and medium stories of the last 48 hours: The Brief when no editor has chosen one. */
function automaticBrief() {
  const since = localIso(new Date(Date.now() - 48 * 3600_000))
  return newestFirst(STORIES.filter((s) => s.tier !== 'low' && s.d >= since)).slice(0, BRIEF_MAX).map((s) => s.id)
}

/**
 * Put an edition on screen. It runs before the first render and changes the exported lists in
 * place, so every page reads the edition without knowing where it came from. An empty edition
 * is applied too: the pages then say there is nothing yet instead of showing anything invented.
 */
export function hydrate(edition: Edition, source: (typeof EDITION)['source'] = 'api', savedAt?: string) {
  const known = new Set(CATEGORIES.map((c) => c.id))
  refill(STORIES, list<Story>(edition?.stories).filter((s) => s && s.id && s.h && Array.isArray(s.cats) && s.cats.every((c) => known.has(c))))
  const cats = list<Category>(edition?.categories).filter((c) => c && known.has(c.id) && c.name)
  // The edition may rename a desk or rewrite its blurb. Desks it does not list (the living desks
  // were added after most editions were made) stay as the site defines them.
  for (const c of cats) {
    const mine = CATEGORIES.find((x) => x.id === c.id)
    if (mine) Object.assign(mine, { name: c.name, blurb: c.blurb || mine.blurb })
  }
  if (edition?.tiers && typeof edition.tiers === 'object') reassign(TIERS, { ...TIERS, ...edition.tiers })
  reassign(VIZ, edition?.viz && typeof edition.viz === 'object' ? edition.viz : {})
  refill(AGENDA, list<AgendaItem>(edition?.agenda).filter((a) => Array.isArray(a) && /^\d{4}-\d{2}-\d{2}$/.test(String(a[0])) && Array.isArray(a[3])))
  refill(EPL_TABLE, list(edition?.epl))
  refill(NBA_RESULTS, list(edition?.nba))
  refill(SEARCH_TOPICS, list(edition?.searchTopics))
  const figures = noFigures()
  for (const c of known) figures[c] = list<KeyFigure>(edition?.keyFigures?.[c])
  reassign(KEY_FIGURES, figures)
  const ids = new Set(STORIES.map((s) => s.id))
  const brief = list<string>(edition?.brief).filter((id) => ids.has(id))
  refill(BRIEF_IDS, brief.length ? brief.slice(0, BRIEF_MAX) : automaticBrief())
  FRONT_PAGE.lead = edition?.frontPage?.lead && ids.has(edition.frontPage.lead) ? edition.frontPage.lead : undefined
  FRONT_PAGE.rail = list<string>(edition?.frontPage?.rail).filter((id) => ids.has(id) && id !== FRONT_PAGE.lead).slice(0, 2)
  EDITION.source = source
  EDITION.savedAt = savedAt
  indexSlugs()
}

/** Agenda dates from today on, soonest first. Past dates drop off by themselves. */
export const upcomingAgenda = () => {
  const today = localIso()
  return AGENDA.filter((a) => a[0] >= today).sort((x, y) => x[0].localeCompare(y[0]))
}

/** The front page's lead story and the stories beside it: the editor's choice, else the newest. */
export function frontPage() {
  const newest = newestFirst(STORIES)
  const lead = getStory(FRONT_PAGE.lead) ?? newest[0]
  const chosen = FRONT_PAGE.rail.map(getStory).filter((s): s is Story => !!s && s.id !== lead?.id)
  const rail = chosen.length ? chosen : newest.filter((s) => s.id !== lead?.id).slice(0, 2)
  return { lead, rail }
}

export const storySlug = (id: string) => SLUG_BY_ID.get(id) ?? id
export const storyPath = (id: string) => `/story/${storySlug(id)}`

/** Find a story from the last part of its address: a slug, or an old-style id. */
export function resolveStory(param: string | undefined): { story?: Story; canonical: boolean } {
  if (!param) return { canonical: false }
  const bySlug = ID_BY_SLUG.get(param)
  if (bySlug) return { story: getStory(bySlug), canonical: true }
  return { story: getStory(param), canonical: false }
}
export const sectionPath = (id: CategoryId) => `/${id}`

export function searchStories(query: string, category: CategoryId | 'all') {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  let r = newestFirst(STORIES)
  if (category !== 'all') r = r.filter((s) => s.cats.includes(category))
  if (!terms.length) return r.slice(0, 6)
  return r.filter((s) => {
    const hay = `${s.h} ${s.st} ${s.what} ${s.tags} ${s.cats.join(' ')}`.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
}
