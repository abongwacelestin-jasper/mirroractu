/**
 * Site search over our own database: the newsroom's published stories and every headline from
 * other outlets we have ever kept (headline_items, metadata only). Never a request to GNews.
 *
 *   GET /api/v1/search?q=&desk=&country=&outlet=&from=&to=&sort=relevance|newest&cursor=
 *   GET /api/v1/search/popular        what readers searched for most today (3+ people each)
 *
 * Matching is Postgres full-text search ('simple' config, accents folded when unaccent is there):
 * every word must match, the last one as a prefix, so results follow typing. Ranked by
 * ts_rank_cd and how recent the headline is. With nothing matching, close matches on the title
 * by trigrams (pg_trgm), when it is installed.
 *
 * Work per request is bounded: at most CANDIDATES rows are ranked (the newest matches), pages are
 * PAGE long up to MAX_OFFSET, and each query has a statement timeout.
 *
 * Searches are counted, privately: a normalised query (no emails, phone numbers, links or long
 * numbers) gets a daily total and a daily count of different people. Who searched is a salted
 * per-day hash kept in Redis (or this instance's memory) for 36 hours to count people once, and
 * never written to the database.
 */
import { createHash } from 'node:crypto'

import { cached, redisClient } from '../cache'
import { config } from '../config'
import { pool, q } from '../db'
import { blockedTerms } from '../webtrends/engine'
import { headlinesOn, imagesOn, topUpSearch } from './engine'
import { HeadlineItem, cleanItems, publicItem } from './lists'

export const PAGE = 20
export const MAX_OFFSET = 200
/** At most this many matches are ranked and counted (the count then reads "3,000 or more"). */
export const CANDIDATES = 3000
/** Shown under "Searched on MirrorActu now" only when this many different network addresses searched it in a day. */
export const POPULAR_MIN_SESSIONS = 5
/** Highlight markers in titles and snippets. The site turns them into <mark>; they never appear in news text. */
export const HL_START = '⟦'
export const HL_END = '⟧'
const DESKS = ['world', 'africa', 'business', 'tech', 'climate', 'health', 'culture', 'sport', 'travel', 'hotels', 'lifestyle', 'fashion', 'beauty']

/* ---------- Words ---------- */

/** A query as it is counted and cached: NFKC, lower case, single spaces, no punctuation at either end. Null below two characters. */
export function normaliseQuery(raw: string): string | null {
  const s = String(raw ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u0000-\u001f\u007f⟦⟧]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}#@+]+|[^\p{L}\p{N}%$)]+$/gu, '')
    .slice(0, 80)
    .trim()
  return s.length >= 2 ? s : null
}

/** Something that could name or reach a person, or is not a search for news at all: never counted. */
export function looksPrivate(s: string): boolean {
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(s) || /@/.test(s)) return true // an email address or a handle
  if (/https?:|www\.|\.(com|net|org|io|co)\b/.test(s)) return true // a link
  const digitRuns = s.match(/\+?\d[\d\s().\-/]*\d/g) ?? []
  if (digitRuns.some((r) => r.replace(/\D/g, '').length >= 7)) return true // a phone, card or account number
  if (/\d{6,}/.test(s)) return true
  return false
}

/** A query that may be counted for "Searched on MirrorActu now". */
export function loggableQuery(raw: string): string | null {
  const s = normaliseQuery(raw)
  if (!s || s.length > 60 || looksPrivate(s)) return null
  if (!/\p{L}/u.test(s) || s.split(' ').length > 8) return null
  return s
}

const STOP = new Set('the a an and or of to in on for at by with from as is are was were be it its this that de la le les des du et en un une el los las y al da di il'.split(' '))

/** The words searched for: letters and digits only (so safe inside a tsquery), without stop words unless that leaves nothing. */
export function searchTerms(raw: string): string[] {
  // Spacing modifier letters (U+02B0–U+02FF: ʼ ʹ ʻ ˈ ː…) are letters to Unicode, but unaccent turns
  // several of them into ' or :, which would break the quoted tsquery: they separate words instead.
  const all = (normaliseQuery(raw) ?? '').replace(/[\u02B0-\u02FF]/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 10)
  const long = all.filter((t) => t.length > 1 || /\d/.test(t))
  const telling = long.filter((t) => !STOP.has(t))
  return (telling.length ? telling : long.length ? long : all).slice(0, 8)
}

/** to_tsquery text: every word, the last as a prefix when it has two characters or more. */
export function tsQueryText(terms: string[]): string {
  // Terms are letters and digits only (searchTerms); quotes and backslashes are dropped all the same.
  return terms.map((t) => t.replace(/['\\]/g, '')).filter(Boolean).map((t, i, all) => `'${t}'${i === all.length - 1 && t.length > 1 ? ':*' : ''}`).join(' & ')
}

/* ---------- Search ---------- */

export type SearchParams = { q: string; desk?: string; country?: string; outlet?: string; from?: string; to?: string; sort?: 'relevance' | 'newest'; cursor?: string; /** The asker's network address, hashed (details.reactionOrigin): limits paid top-ups. Not part of the question. */ origin?: string }
export type StoryHit = { id: string; slug: string; path: string; title: string; titleHl: string; snippet: string; cat: string | null; date: string }
export type HeadlineHit = HeadlineItem & { titleHl: string; snippet: string | null; desks: string[] }
export type SearchAnswer = {
  q: string
  configured: boolean
  images: boolean
  fuzzy: boolean
  stories: StoryHit[]
  items: HeadlineHit[]
  outlets: { name: string; n: number }[]
  /** Every headline that matches (first page only; at most CANDIDATES), plus our stories found. Null on later pages. */
  total: number | null
  /** How many of those are in each desk (first page only). */
  desks: { id: string; n: number }[]
  next: string | null
  /**
   * When a first page finds fewer than FEW results: other headlines to read on, never mixed with
   * the results. First those on the same subjects (the names in what was found, or any one of the
   * words searched for), then the newest on the desk closest to the search. Null otherwise.
   */
  related: Related | null
}
export type RelatedHit = HeadlineItem & { desks: string[]; why: 'subject' | 'desk' | 'latest' }
export type Related = { subjects: string[]; desk: string | null; items: RelatedHit[] }

let trgm: Promise<boolean> | null = null
/** Is there a trigram index to look for close matches with? Asked once. */
const hasTrgm = () =>
  (trgm ??= q<{ ok: boolean }>("SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'headline_items_title_trgm') AS ok")
    .then((r) => !!r[0]?.ok)
    .catch(() => false))

/** Run queries on one connection with a statement timeout, so a heavy search can never hold the database. */
async function bounded<T>(fn: (run: (text: string, params: unknown[]) => Promise<any[]>) => Promise<T>, ms = 4000): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN READ ONLY')
    await client.query(`SET LOCAL statement_timeout = ${Math.max(500, Math.floor(ms))}`)
    const out = await fn(async (text, params) => (await client.query(text, params)).rows)
    await client.query('COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

const TIME = 'coalesce(h.published_at, h.first_seen)'
/** Fewer results than this on a first page, and GNews is asked (engine.ts, topUpSearch). */
export const THIN = 8

/** Filters shared by every headline query, as SQL and parameters (numbered from `start`). */
function itemFilters(p: SearchParams, start: number) {
  const where: string[] = []
  const params: unknown[] = []
  const add = (sql: string, v: unknown) => {
    params.push(v)
    where.push(sql.replace('?', `$${start + params.length - 1}`))
  }
  if (p.desk && DESKS.includes(p.desk)) add(`? = ANY(h.lists)`, `desk:${p.desk}`)
  if (p.country && /^[A-Z]{2}$/.test(p.country)) add(`h.country = ?`, p.country)
  if (p.outlet) add(`h.source_name = ?`, p.outlet.slice(0, 120))
  if (p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from)) add(`${TIME} >= ?::date`, p.from)
  if (p.to && /^\d{4}-\d{2}-\d{2}$/.test(p.to)) add(`${TIME} < ?::date + 1`, p.to)
  return { sql: where.map((w) => ` AND ${w}`).join(''), params }
}

const deskOf = (lists: string[]) => [...new Set((lists ?? []).filter((k) => k.startsWith('desk:')).map((k) => k.slice(5)))]

/** Search our stories and every kept headline. Cached 30 seconds per exact question. */
export async function search(p: SearchParams): Promise<SearchAnswer> {
  const norm = normaliseQuery(p.q) ?? ''
  const terms = searchTerms(norm)
  const offset = Math.min(MAX_OFFSET, Math.max(0, Number.parseInt(p.cursor ?? '0', 10) || 0))
  const sort = p.sort === 'newest' ? 'newest' : 'relevance'
  const empty: SearchAnswer = { q: norm, configured: headlinesOn(), images: imagesOn(), fuzzy: false, stories: [], items: [], outlets: [], total: null, desks: [], next: null, related: null }
  if (!terms.length) return empty
  const key = JSON.stringify([terms, p.desk ?? '', p.country ?? '', p.outlet ?? '', p.from ?? '', p.to ?? '', sort, offset, imagesOn()])
  return cached('headlines', `site-search:${createHash('sha1').update(key).digest('hex')}`, 30, async () => {
    let answer = await runSearch({ ...p, sort }, terms, offset, empty)
    // Little in our own database for this: ask GNews once, keep what it finds, and search again.
    if (offset === 0 && !p.outlet && !p.from && !p.to && answer.items.length + answer.stories.length < THIN && (await topUpSearch(terms, p.origin)) > 0) {
      answer = await runSearch({ ...p, sort }, terms, offset, empty)
    }
    // Still only a few: headlines to read on, so a short answer is never a lone card.
    if (offset === 0 && !p.outlet && answer.items.length + answer.stories.length < FEW) {
      answer.related = await related(p, terms, answer).catch(() => null)
    }
    return answer
  })
}

async function runSearch(p: SearchParams, terms: string[], offset: number, empty: SearchAnswer): Promise<SearchAnswer> {
  const tq = tsQueryText(terms)
  const images = imagesOn()
  const blocked = await blockedTerms()
  const hlOpts = `StartSel=${HL_START}, StopSel=${HL_END}, HighlightAll=true`
  const snipOpts = `StartSel=${HL_START}, StopSel=${HL_END}, MaxFragments=1, MaxWords=32, MinWords=14, ShortWord=2`
  const f = itemFilters(p, 6)
  const newest = p.sort === 'newest'

  return bounded(async (run) => {
    // Our own stories first page only: few rows, so the vector is worked out on the fly.
    const stories =
      offset > 0 || p.outlet || p.country
        ? []
        : await run(
            `WITH x AS (SELECT to_tsquery('simple', ma_unaccent($1)) AS tq)
             SELECT s.id, s.slug, s.data->>'h' AS h, s.data->>'st' AS st, s.data->'cats'->>0 AS cat, to_char(s.story_date, 'YYYY-MM-DD') AS d,
                    ts_headline('simple', s.data->>'h', x.tq, $2) AS hl, ts_headline('simple', coalesce(s.data->>'st', ''), x.tq, $3) AS snip
             FROM stories s, x,
                  LATERAL (SELECT setweight(to_tsvector('simple', ma_unaccent(coalesce(s.data->>'h', ''))), 'A') ||
                                  setweight(to_tsvector('simple', ma_unaccent(coalesce(s.data->>'st', ''))), 'B') ||
                                  setweight(to_tsvector('simple', ma_unaccent(concat_ws(' ', s.data->>'what', s.data->>'tags', s.data->>'sub', s.data->>'desk'))), 'C') AS v) sv
             WHERE s.published AND sv.v @@ x.tq
               AND ($4::text IS NULL OR $4 = ANY(s.cats))
               AND ($5::date IS NULL OR s.story_date >= $5::date) AND ($6::date IS NULL OR s.story_date <= $6::date)
             ORDER BY ts_rank_cd(sv.v, x.tq, 32) DESC, s.story_date DESC LIMIT 6`,
            [tq, hlOpts, snipOpts, p.desk && DESKS.includes(p.desk) ? p.desk : null, p.from || null, p.to || null]
          )

    // Headlines: the newest CANDIDATES matches, ranked by match and freshness.
    let fuzzy = false
    let rows = await run(
      `WITH x AS (SELECT to_tsquery('simple', ma_unaccent($1)) AS tq),
       c AS (
         SELECT h.*, ${TIME} AS t FROM headline_items h, x WHERE h.search_tsv @@ x.tq ${f.sql}
         ORDER BY ${TIME} DESC LIMIT ${CANDIDATES}
       ),
       ranked AS (
         SELECT c.*, ts_rank_cd(c.search_tsv, x.tq, 32) * (0.6 + 1.0 / (1 + greatest(0, extract(epoch FROM now() - c.t)) / 172800.0)) AS score
         FROM c, x ORDER BY ${newest ? 'c.t DESC, c.id' : 'score DESC, c.t DESC, c.id'} LIMIT $2 OFFSET $3
       )
       SELECT r.id, r.url, r.title, r.description, r.image, r.source_name, r.source_url, r.published_at, r.lang, r.country, r.lists,
              ts_headline('simple', r.title, x.tq, $4) AS hl,
              CASE WHEN r.description IS NULL THEN NULL ELSE ts_headline('simple', r.description, x.tq, $5) END AS snip,
              ${offset === 0 ? '(SELECT coalesce(jsonb_agg(o ORDER BY o.n DESC, o.name), \'[]\') FROM (SELECT source_name AS name, count(*)::int AS n FROM c WHERE source_name IS NOT NULL GROUP BY source_name ORDER BY count(*) DESC LIMIT 12) o)' : "'[]'::jsonb"} AS outlets,
              ${offset === 0 ? '(SELECT count(*)::int FROM c)' : 'NULL::int'} AS total,
              ${offset === 0 ? "(SELECT coalesce(jsonb_agg(d ORDER BY d.n DESC, d.id), '[]') FROM (SELECT substr(l, 6) AS id, count(DISTINCT c.id)::int AS n FROM c, unnest(c.lists) l WHERE l LIKE 'desk:%' GROUP BY 1) d)" : "'[]'::jsonb"} AS desks
       FROM ranked r, x ORDER BY ${newest ? 'r.t DESC, r.id' : 'r.score DESC, r.t DESC, r.id'}`,
      [tq, PAGE + 1, offset, hlOpts, snipOpts, ...f.params]
    )
    // Nothing at all: close matches on the title, if trigrams are available.
    if (!rows.length && offset === 0 && !stories.length && terms.every((t) => t.length >= 5) && (await hasTrgm())) {
      const g = itemFilters(p, 3)
      rows = await run(
        `SELECT h.id, h.url, h.title, h.description, h.image, h.source_name, h.source_url, h.published_at, h.lang, h.country, h.lists,
                NULL AS hl, h.description AS snip, '[]'::jsonb AS outlets, NULL::int AS total, '[]'::jsonb AS desks
         FROM headline_items h WHERE ma_unaccent($1) <<% ma_unaccent(lower(h.title)) AND strict_word_similarity(ma_unaccent($1), ma_unaccent(lower(h.title))) >= 0.6 ${g.sql}
         ORDER BY strict_word_similarity(ma_unaccent($1), ma_unaccent(lower(h.title))) DESC, ${TIME} DESC LIMIT $2`,
        [terms.join(' '), PAGE, ...g.params]
      )
      fuzzy = rows.length > 0
    }

    const more = !fuzzy && rows.length > PAGE && offset + PAGE <= MAX_OFFSET
    const items = cleanItems(
      rows.slice(0, PAGE).map((r) => ({
        ...publicItem(
          { id: r.id, title: r.title, url: r.url, source: { name: r.source_name, url: r.source_url }, publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null, lang: r.lang, description: r.description, image: r.image, country: r.country },
          images
        ),
        titleHl: r.hl ?? r.title,
        snippet: r.snip ?? null,
        desks: deskOf(r.lists),
      })),
      blocked,
      PAGE
    )
    return {
      ...empty,
      configured: headlinesOn() || stories.length > 0,
      fuzzy,
      stories: stories
        .filter((s) => s.h)
        .map((s) => ({ id: s.id, slug: s.slug, path: `/story/${s.slug}`, title: s.h, titleHl: s.hl ?? s.h, snippet: s.snip ?? '', cat: s.cat ?? null, date: s.d })),
      items,
      outlets: (rows[0]?.outlets ?? []) as { name: string; n: number }[],
      total: offset > 0 ? null : fuzzy ? rows.length : (rows[0]?.total ?? 0) + stories.length,
      desks: (rows[0]?.desks ?? []) as { id: string; n: number }[],
      next: more ? String(offset + PAGE) : null,
    }
  })
}

/* ---------- Related headlines, for short answers ---------- */

/** Fewer results than this on a first page (ours and other outlets'), and related headlines follow them. */
export const FEW = 6
/** At most this many related headlines. */
const RELATED_MAX = 10
const NAME_STOP = new Set('the a an and or of to in on for at by with from as is are was were be it its this that after before over under says said new how why what who when where will would can could may more most first last top live update updates watch video photos breaking exclusive report news'.split(' '))

/**
 * The subjects of what was found: names in its titles, as runs of capitalised words ("South
 * Africa", "Rwanda"), most frequent first. Words searched for are left out (they found nothing
 * more already), and titles written In Title Case are skipped, since every word looks like a name.
 */
export function subjectsOf(titles: string[], terms: string[], max = 4): string[] {
  const seen = new Map<string, { text: string; n: number; at: number }>()
  const searched = new Set(terms.map((t) => t.toLowerCase()))
  titles.forEach((title, ti) => {
    const words = String(title ?? '').replace(/[⟦⟧]/g, '').match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []
    const caps = words.filter((w) => /^\p{Lu}/u.test(w))
    if (words.length >= 4 && caps.length / words.length > 0.6) return
    let run: string[] = []
    const flush = () => {
      const name = run.join(' ').replace(/[’'.-]+$/, '')
      run = []
      const key = name.toLowerCase()
      if (name.length < 3 || NAME_STOP.has(key) || key.split(/\s+/).every((w) => searched.has(w.replace(/[^\p{L}\p{N}]/gu, '')))) return
      const got = seen.get(key)
      if (got) got.n++
      else seen.set(key, { text: name, n: 1, at: ti * 100 + seen.size })
    }
    words.forEach((w, i) => {
      const clean = w.replace(/[’'.-]+$/, '')
      // A capitalised word, not the first of the title (unless it is an acronym), not a stop word.
      const name = /^\p{Lu}/u.test(clean) && (i > 0 || /^\p{Lu}{2,}$/u.test(clean)) && !NAME_STOP.has(clean.toLowerCase()) && clean.length >= 2
      if (name && run.length < 3) run.push(clean)
      else {
        if (run.length) flush()
        if (name) run.push(clean)
      }
    })
    if (run.length) flush()
  })
  return [...seen.values()]
    .filter((s) => s.text.length >= 3 || /^\p{Lu}{3,}$/u.test(s.text))
    .sort((a, b) => b.n - a.n || a.at - b.at)
    .slice(0, max)
    .map((s) => s.text)
}

/** One subject as a tsquery phrase: 'south' <-> 'africa'. Letters and digits only. */
const phrase = (name: string) => {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0)
  return words.length ? `(${words.map((w) => `'${w}'`).join(' <-> ')})` : ''
}

/** Related headlines for a short answer (see SearchAnswer.related). Database only. */
async function related(p: SearchParams, terms: string[], answer: SearchAnswer): Promise<Related | null> {
  const images = imagesOn()
  const blocked = await blockedTerms()
  const shown = answer.items.map((i) => i.id)
  const subjects = subjectsOf([...answer.stories.map((s) => s.title), ...answer.items.map((i) => i.title)], terms)
  // Any one of several words searched for is related too ("kenya election": Kenya, or elections).
  const parts = [...subjects.map(phrase), ...(terms.length > 1 ? terms.map((t) => `'${t.replace(/['\\]/g, '')}'`) : [])].filter(Boolean)
  const country = p.country && /^[A-Z]{2}$/.test(p.country) ? p.country : null
  const deskCount = new Map<string, number>()
  for (const d of answer.desks) if (DESKS.includes(d.id)) deskCount.set(d.id, d.n)
  for (const s of answer.stories) if (s.cat && DESKS.includes(s.cat)) deskCount.set(s.cat, (deskCount.get(s.cat) ?? 0) + 2)
  const desk = p.desk && DESKS.includes(p.desk) ? p.desk : ([...deskCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null)
  const cols = 'h.id, h.url, h.title, h.description, h.image, h.source_name, h.source_url, h.published_at, h.lang, h.country, h.lists'

  return bounded(async (run) => {
    // Each subject in turn (the freshest best matches of each), so one common name does not crowd out the others.
    const perSubject: any[][] = []
    for (const part of parts.slice(0, 5)) {
      perSubject.push(
        await run(
          `WITH x AS (SELECT to_tsquery('simple', ma_unaccent($1)) AS tq)
           SELECT ${cols} FROM headline_items h, x
           WHERE h.search_tsv @@ x.tq AND ${TIME} > now() - interval '21 days' AND NOT (h.id = ANY($2)) AND ($3::text IS NULL OR h.country = $3)
             -- A country's name in a match report is not the same subject as a trade story: sport only for sport.
             AND ($4::text IS NULL OR $4 = 'desk:sport' OR NOT ('desk:sport' = ANY(h.lists)))
           ORDER BY ts_rank_cd(h.search_tsv, x.tq, 32) * (0.6 + 1.0 / (1 + greatest(0, extract(epoch FROM now() - ${TIME})) / 172800.0)) DESC, ${TIME} DESC
           LIMIT 6`,
          [part, shown, country, desk ? `desk:${desk}` : null]
        )
      )
    }
    const onSubject: any[] = []
    for (let i = 0; i < 6; i++) for (const list of perSubject) if (list[i] && !onSubject.some((r) => r.id === list[i].id)) onSubject.push(list[i])
    const taken = [...shown, ...onSubject.map((r) => r.id)]
    // Then the newest on the closest desk; with no desk to go by, the newest of all (in the edition's country when one was asked for).
    const newest = await run(
      `SELECT ${cols} FROM headline_items h
       WHERE ${TIME} > now() - interval '7 days' AND NOT (h.id = ANY($1)) AND ($2::text IS NULL OR $2 = ANY(h.lists)) AND ($3::text IS NULL OR h.country = $3)
       ORDER BY ${TIME} DESC, h.id LIMIT 24`,
      [taken, desk ? `desk:${desk}` : null, country]
    )
    const hit = (r: any, why: RelatedHit['why']): RelatedHit => ({
      ...publicItem(
        { id: r.id, title: r.title, url: r.url, source: { name: r.source_name, url: r.source_url }, publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null, lang: r.lang, description: r.description, image: r.image, country: r.country },
        images
      ),
      desks: deskOf(r.lists),
      why,
    })
    // Pictures first among the newest, so the block reads as a page and not a list of links.
    const fresh = newest.map((r) => hit(r, desk ? 'desk' : 'latest'))
    const items = cleanItems([...onSubject.slice(0, 6).map((r) => hit(r, 'subject')), ...fresh.filter((h) => h.image), ...fresh.filter((h) => !h.image)], blocked, RELATED_MAX)
    // Already in the results under another link (cleanItems keeps the first of near-same titles).
    const out = items.filter((h) => !answer.items.some((i) => i.url === h.url))
    return out.length ? { subjects: out.some((h) => h.why === 'subject') ? (subjects.length ? subjects : terms) : [], desk: out.some((h) => h.why === 'desk') ? desk : null, items: out } : null
  })
}

/* ---------- Counting searches, privately ---------- */

const day = () => new Date().toISOString().slice(0, 10)
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const seenInMemory = new Map<string, Set<string>>()
let memoryDay = ''
let lastPrune = 0

/**
 * Has this person (a per-day hash of their network address) been counted for this query today? Redis when there is one,
 * else this instance's memory (cleared every day). Answers true when they are new.
 */
async function firstTimeToday(query: string, visitor: string): Promise<boolean> {
  const d = day()
  const who = sha(`${config.analyticsSalt}|search|${d}|${visitor}`).slice(0, 20)
  const key = `ma:searchers:${d}:${sha(query).slice(0, 20)}`
  const redis = redisClient()
  if (redis?.status === 'ready') {
    try {
      const added = await redis.sadd(key, who)
      if (added) await redis.expire(key, 36 * 3600)
      return added === 1
    } catch {
      /* fall back to memory */
    }
  }
  if (memoryDay !== d) {
    seenInMemory.clear()
    memoryDay = d
  }
  let set = seenInMemory.get(key)
  if (!set) {
    if (seenInMemory.size > 20000) return false
    seenInMemory.set(key, (set = new Set()))
  }
  if (set.has(who)) return false
  set.add(who)
  return true
}

/**
 * Count one search that found something. `visitor`: a per-day hash of the caller's network address
 * (details.reactionOrigin, an IPv6 address by its /64), never stored. Not the browser: a caller
 * chooses its own User-Agent, so one address would otherwise pass for as many people as it liked.
 */
export async function recordSearch(raw: string, visitor: string): Promise<boolean> {
  const query = loggableQuery(raw)
  if (!query) return false
  const blocked = await blockedTerms()
  if (blocked.some((b) => query.includes(b))) return false
  const fresh = await firstTimeToday(query, visitor)
  await q(
    `INSERT INTO search_queries (day, query, sessions, searches) VALUES (current_date, $1, $2, 1)
     ON CONFLICT (day, query) DO UPDATE SET sessions = search_queries.sessions + $2, searches = search_queries.searches + 1`,
    [query, fresh ? 1 : 0]
  )
  if (Date.now() - lastPrune > 3600_000) {
    lastPrune = Date.now()
    await q("DELETE FROM search_queries WHERE day < current_date - 180").catch(() => {})
  }
  return true
}

/** "Searched on MirrorActu now": today's and yesterday's queries that at least POPULAR_MIN_SESSIONS people searched in one day. */
export async function popularSearches(limit = 10): Promise<{ q: string; people: number }[]> {
  return cached('headlines', `search-popular:${limit}`, 60, async () => {
    const rows = await q<{ query: string; people: number }>(
      `SELECT query, max(sessions)::int AS people FROM search_queries
       WHERE day >= current_date - 1 AND sessions >= $1 GROUP BY query ORDER BY max(sessions) DESC, sum(searches) DESC LIMIT $2`,
      [POPULAR_MIN_SESSIONS, Math.max(1, Math.min(20, limit)) * 2]
    )
    const blocked = await blockedTerms()
    return rows
      .filter((r) => !looksPrivate(r.query) && !blocked.some((b) => r.query.includes(b)))
      .slice(0, limit)
      .map((r) => ({ q: r.query, people: r.people }))
  })
}
