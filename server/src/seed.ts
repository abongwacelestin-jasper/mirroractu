/**
 * Sample content, for development and demonstrations only.
 *
 * With DEMO_CONTENT on (the default outside production, see config.ts) an empty database is
 * filled with the sample edition the website was designed with, so there is something to work
 * on. It never overwrites: once there is content, the dashboard is the only way it changes.
 * Production never loads it: with NODE_ENV=production DEMO_CONTENT is ignored and only an explicit
 * SEED_SAMPLE=true (never on the live site) gets past the check in `seed` below.
 *
 * Older versions loaded the sample in production too. `purgeSample` removes what is left of
 * it, and only what nobody has touched since: see the conditions there.
 */
import * as snapshot from '../../src/data/snapshot'
import { STORY_COUNTRIES } from '../../src/data/geo'
import { config } from './config'
import { one, pool, q } from './db'
import { slugify } from './slug'

const WIRE: [string, string, string, string, string][] = [
  ['Climate', 'climate', 'COP31: finance working group resumes after overnight session in Antalya.', 's-cop31', 'update'],
  ['Sport', 'sport', 'CAF Women’s Champions League final kicks off in Suez.', 's-cafw', 'update'],
  ['World', 'world', 'New Zealand Electoral Commission confirms special-vote count is on schedule for 27 November.', 's-nz', 'confirmed'],
  ['Business', 'business', 'Brent crude feed still stale: last provider update 6 November.', 's-oil', 'data'],
  ['Sport', 'sport', 'AFCON 2027 qualifiers: 12 of 48 matchday-four fixtures completed.', 's-afcon', 'result'],
  ['Health', 'health', 'WHO situation report on DR Congo cholera due Tuesday.', 's-cholera', 'update'],
  ['Tech', 'tech', 'US court sets hearing date in AI impersonation fraud case.', 's-fraud', 'update'],
  ['Culture', 'culture', 'Godzilla Minus Zero holds the North American top spot on Saturday estimates.', 's-godzilla', 'result'],
  ['Africa', 'africa', 'South Africa: final local-election turnout confirmed at 52%.', 's-safrica', 'confirmed'],
  ['Sport', 'sport', 'Premier League snapshot refreshed after ten matches: Arsenal lead on 27 points.', 's-epl', 'data'],
  ['Africa', 'africa', 'AGOA: access for Rwanda and South Africa still due to end on 1 January.', 's-agoa', 'update'],
  ['Tech', 'tech', 'Blue Origin: next New Glenn launch now listed for 2027.', 's-space', 'confirmed'],
]

const S = snapshot as any

/** Addresses of the sample stories migration 020 removed from the live site (for IndexNow). */
export const REMOVED_SAMPLE_SLUGS = [
  'cop31-climate-talks-in-antalya-stretch-into-overtime-over-fossil-fuels',
  'mexican-forces-capture-fbi-most-wanted-fugitive-el-chapo-isidro-in',
  'poland-says-russian-missiles-and-drone-landed-on-its-soil-during-major',
  'cop31-talks-go-into-overtime-as-fossil-fuels-disappear-from-the-draft',
  'poland-says-russian-missiles-and-a-drone-hit-its-territory-during',
  'russia-hits-three-kyiv-bridges-in-one-of-the-wars-heaviest-aerial',
  'arsenal-five-points-clear-after-ten-premier-league-games',
]

/** The edition data loaded with the sample. Categories and tiers are the site's structure, not sample news. */
const sampleContent = (): Record<string, unknown> => ({
  categories: S.CATS,
  tiers: S.TIER,
  viz: S.V,
  agenda: S.AGENDA,
  keyFigures: S.KEY,
  epl: S.EPL,
  nba: S.NBA,
  searchTopics: S.TOPICS,
  trendTopics: S.TREND_TOPICS,
  brief: S.BRIEF,
  frontPage: S.FRONT_PAGE,
})

/** Content keys that hold sample news (everything except the site's structure). `viz` is handled per story. */
const SAMPLE_KEYS = ['agenda', 'keyFigures', 'epl', 'nba', 'searchTopics', 'trendTopics', 'brief', 'frontPage']
const SAMPLE_IDS = (S.S as { id: string }[]).map((s) => s.id)
const SAMPLE_WIRE = WIRE.map((w) => w[2])

export async function seed() {
  // Belt and braces: config.demoContent is already false in production without SEED_SAMPLE=true.
  if (config.production && !/^(1|true|yes|on)$/i.test(process.env.SEED_SAMPLE ?? '')) {
    console.warn('Refusing to load the sample edition in production (set SEED_SAMPLE=true to override; never on the live site).')
    return
  }
  const { n } = (await one<{ n: string }>('SELECT count(*) AS n FROM stories'))!
  if (Number(n) > 0) return

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const used = new Set<string>()
    for (const s of S.S as any[]) {
      let slug = slugify(s.h)
      if (used.has(slug)) slug = `${slug}-${s.id.replace(/^s-/, '')}`
      used.add(slug)
      const story = { ...s, sub: s.sub ?? '', countries: STORY_COUNTRIES[s.id] ?? [] }
      await client.query('INSERT INTO stories (id, slug, data, cats, tier, story_date) VALUES ($1, $2, $3, $4, $5, $6)', [s.id, slug, JSON.stringify(story), s.cats, s.tier, s.d])
    }
    const content = sampleContent()
    for (const [key, data] of Object.entries(content)) await client.query('INSERT INTO content (key, data) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(data)])
    const now = Date.now()
    for (const [i, [desk, cat, text, storyId, kind]] of WIRE.entries()) {
      await client.query('INSERT INTO wire_items (at, desk, cat, text, story_id, kind) VALUES ($1, $2, $3, $4, $5, $6)', [new Date(now - (WIRE.length - i) * 6 * 60000), desk, cat, text, storyId, kind])
    }
    await client.query('COMMIT')
    console.log(`Seeded the SAMPLE edition (DEMO_CONTENT): ${(S.S as any[]).length} stories, ${Object.keys(content).length} content sets and ${WIRE.length} wire items. Never use this on the live site.`)
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

export type PurgeResult = { stories: string[]; storiesKept: string[]; wire: number; content: string[]; contentKept: string[]; viz: number }

/**
 * Remove the sample content an earlier version loaded, leaving everything a person has touched.
 *
 *   stories    a sample id, still at version 1 and never saved by anyone (updated_by is null).
 *              Any edit, publish or unpublish in the dashboard raises the version and sets
 *              updated_by, so a story an editor has worked on is kept.
 *   wire       not filed by anyone (created_by is null) AND word for word one of the sample
 *              items. Both, because created_by also becomes null when a staff account is deleted.
 *   content    the sample edition keys (agenda, key figures, Brief, front page, topics, sport
 *              tables) that have never been saved from the dashboard (no "content.updated" entry
 *              in the audit log). Categories and tiers are the site's structure and stay.
 *   viz        the graphics of the stories removed here; graphics of kept stories stay.
 *
 * `dryRun` works it all out inside a transaction and rolls it back, to show what would go.
 */
export async function purgeSample(dryRun = false): Promise<PurgeResult> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const stories = (await client.query<{ id: string }>('DELETE FROM stories WHERE id = ANY($1) AND version = 1 AND updated_by IS NULL RETURNING id', [SAMPLE_IDS])).rows.map((r) => r.id)
    const storiesKept = (await client.query<{ id: string }>('SELECT id FROM stories WHERE id = ANY($1) ORDER BY id', [SAMPLE_IDS])).rows.map((r) => r.id)
    const wire = (await client.query('DELETE FROM wire_items WHERE created_by IS NULL AND text = ANY($1) RETURNING id', [SAMPLE_WIRE])).rowCount ?? 0
    const edited = "EXISTS (SELECT 1 FROM audit_log a WHERE a.action = 'content.updated' AND a.target = content.key)"
    const content = (await client.query<{ key: string }>(`DELETE FROM content WHERE key = ANY($1) AND NOT ${edited} RETURNING key`, [SAMPLE_KEYS])).rows.map((r) => r.key)
    const contentKept = (await client.query<{ key: string }>('SELECT key FROM content WHERE key = ANY($1) ORDER BY key', [SAMPLE_KEYS])).rows.map((r) => r.key)
    let viz = 0
    if (stories.length) {
      const row = (await client.query<{ n: number }>("SELECT (SELECT count(*) FROM jsonb_object_keys(data) k WHERE k = ANY($1))::int AS n FROM content WHERE key = 'viz' AND jsonb_typeof(data) = 'object'", [stories])).rows[0]
      viz = row?.n ?? 0
      await client.query("UPDATE content SET data = data - $1::text[], updated_at = now() WHERE key = 'viz' AND jsonb_typeof(data) = 'object'", [stories])
      await client.query("DELETE FROM content WHERE key = 'viz' AND data = '{}'::jsonb")
    }
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT')
    return { stories, storiesKept, wire, content, contentKept, viz }
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

export async function storyCount() {
  return Number((await q<{ n: string }>('SELECT count(*) AS n FROM stories'))[0].n)
}

/**
 * Stories loaded before country tags existed get them now, from the snapshot's list. It only
 * fills in stories that have none, so anything an editor has set is left alone.
 */
export async function backfillCountries() {
  let n = 0
  for (const [id, countries] of Object.entries(STORY_COUNTRIES)) {
    const r = await q("UPDATE stories SET data = jsonb_set(data, '{countries}', $2::jsonb) WHERE id = $1 AND NOT (data ? 'countries') RETURNING id", [id, JSON.stringify(countries)])
    n += r.length
  }
  if (n) console.log(`Tagged ${n} stories with the countries they are about`)
}
