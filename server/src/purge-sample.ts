/**
 * Remove the sample (demo) content that earlier versions loaded into the database, from the
 * command line. The same rules as Dashboard > Edition > "Remove sample content":
 *   - sample stories still at version 1 that no editor has changed
 *   - sample wire items filed by nobody, with the exact sample text
 *   - sample edition settings (agenda, key figures, ...) never saved from the dashboard
 *   - the graphics of the stories removed
 * Anything a person has touched is kept and listed.
 *
 * Without --yes it only reports what it would remove (nothing is changed).
 *
 *   Local:      cd server && DATABASE_URL=postgres://... npm run purge-sample [-- --yes]
 *   Docker:     docker compose exec api node /opt/mirroractu/api/dist/purge-sample.js [--yes]
 *   Railway:    railway run --service api node dist/purge-sample.js [--yes]
 */
import { audit } from './auth'
import { bump } from './cache'
import { pool, waitForDb } from './db'
import { purgeSample } from './seed'

const apply = process.argv.includes('--yes')

await waitForDb()
const r = await purgeSample(!apply)
const list = (xs: string[]) => (xs.length ? xs.join(', ') : 'none')

console.log(apply ? 'Removed sample content:' : 'Dry run. Would remove:')
console.log(`  stories:           ${r.stories.length}  (${list(r.stories)})`)
console.log(`  wire items:        ${r.wire}`)
console.log(`  edition settings:  ${list(r.content)}`)
console.log(`  story graphics:    ${r.viz}`)
console.log('Kept, because a person changed them (review these by hand):')
console.log(`  stories:           ${list(r.storiesKept)}`)
console.log(`  edition settings:  ${list(r.contentKept)}`)

if (apply) {
  // Open pages and every API instance hear about it (bus), so nobody keeps the old edition cached.
  await bump('content')
  await bump('trends')
  await audit(null, 'demo.purged', 'command line', { stories: r.stories.length, storyIds: r.stories.slice(0, 60), storiesKept: r.storiesKept, wire: r.wire, content: r.content, contentKept: r.contentKept, viz: r.viz })
} else {
  console.log('\nRun again with --yes to remove it.')
}

await pool.end()
process.exit(0)
