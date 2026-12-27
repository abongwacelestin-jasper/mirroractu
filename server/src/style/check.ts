/**
 * A quick check of the style desks' parsers, the day's choice of ingredients and the look-up
 * budget. No database.
 *
 *   cd server && npx tsx src/style/check.ts          built-in answers shaped like the sources'
 *   cd server && npx tsx src/style/check.ts live     also asks The Met, Open Beauty Facts and
 *                                                    Wikipedia a handful of real questions
 */
import assert from 'node:assert/strict'

import { LIVING_DESKS } from '../../../src/data/desks'
import { STYLE_DESKS, isStyleDesk } from '../../../src/live/styleApi'
import { SHELVES, fetchObject, parseObject, parseSearch, searchMet } from './met'
import { fetchCandidates, fetchTaxonomy, parseFacet, parseFunctions, parseProduct, parseSummary, parseTaxonomyEntry, parseWikidata, sameSubstance, searchProducts, splitIngredients, wikiItems, wikiSummary } from './obf'

/* Every style desk is a desk the site has, and has searches of its own. */
for (const d of STYLE_DESKS) {
  assert.ok(LIVING_DESKS.some((l) => l.id === d), d)
  assert.ok(SHELVES[d].queries.length >= 8 && new Set(SHELVES[d].queries).size === SHELVES[d].queries.length, d)
}
assert.equal(isStyleDesk('fashion'), true)
assert.equal(isStyleDesk('travel'), false)
assert.equal(isStyleDesk(undefined), false)

/* The Met: only public-domain objects with a picture at the museum's own addresses. */
const object = {
  objectID: 81112, isPublicDomain: true, primaryImageSmall: 'https://images.metmuseum.org/CRDImages/ci/web-large/DT2161.jpg', objectURL: 'https://www.metmuseum.org/art/collection/search/81112',
  objectName: 'Evening dress', title: 'Evening dress', artistDisplayName: 'House of Worth', culture: 'French', objectDate: '1898–1900', medium: 'silk,  rhinestones', department: 'Costume Institute', creditLine: 'Gift of Miss Eva Drexel Dahlgren, 1976',
}
assert.deepEqual(parseObject(object), {
  id: 81112, title: 'Evening dress', kind: null, maker: 'House of Worth', culture: 'French', date: '1898–1900', medium: 'silk, rhinestones', department: 'Costume Institute', creditLine: 'Gift of Miss Eva Drexel Dahlgren, 1976',
  image: 'https://images.metmuseum.org/CRDImages/ci/web-large/DT2161.jpg', url: 'https://www.metmuseum.org/art/collection/search/81112',
})
assert.equal(parseObject({ ...object, title: '"Clover Leaf"' })?.kind, 'Evening dress')
assert.equal(parseObject({ ...object, title: '', objectName: 'Fan' })?.title, 'Fan')
assert.equal(parseObject({ ...object, artistDisplayName: '' })?.maker, null)
assert.equal(parseObject({ ...object, artistDisplayName: 'Unknown', medium: '[no medium available]' })?.maker, null)
assert.equal(parseObject({ ...object, artistDisplayName: 'Unknown', medium: '[no medium available]' })?.medium, null, 'the museum\'s placeholders are not facts')
assert.equal(parseObject({ ...object, isPublicDomain: false }), null, 'a work in copyright is never shown')
assert.equal(parseObject({ ...object, primaryImageSmall: '' }), null, 'no picture, no entry')
assert.equal(parseObject({ ...object, primaryImageSmall: 'https://evil.example/x.jpg' }), null)
assert.equal(parseObject({ ...object, primaryImageSmall: 'javascript:alert(1)' }), null)
assert.equal(parseObject({ ...object, objectURL: 'https://example.com/' }), null)
assert.equal(parseObject({ ...object, title: '', objectName: '' }), null)
assert.equal(parseObject(null), null)
assert.deepEqual(parseSearch({ total: 3, objectIDs: [1, 2, 'x'] }), { total: 3, ids: [1, 2] })
assert.deepEqual(parseSearch({ total: 2752, objectIDs: null }), { total: 2752, ids: [] }, 'past the end')
assert.throws(() => parseSearch({ message: 'retired' }))

/* Open Beauty Facts: ingredients. */
const facet = {
  tags: [
    { id: 'en:water', known: 0, name: 'water', products: 12777, sameAs: ['https://www.wikidata.org/wiki/Q283'] },
    { id: 'en:aqua', known: 1, name: 'AQUA', products: 8244, sameAs: ['https://www.wikidata.org/wiki/Q283'] },
    { id: 'en:glycerin', known: 1, name: 'GLYCERIN', products: 7819, sameAs: ['https://www.wikidata.org/wiki/Q132501'] },
    { id: 'en:fragrance', known: 1, name: 'fragrance', products: 7199, sameAs: null },
    { id: 'en:e422', known: 0, name: 'e422', products: 4493, sameAs: null },
    { id: 'fr:parfum', known: 1, name: 'fr:parfum', products: 2952, sameAs: null },
    { id: 'en:glycerol', known: 1, name: 'GLYCEROL', products: 12, sameAs: ['https://www.wikidata.org/wiki/Q132501'] },
    { id: 'en:tocopherol', known: 1, name: 'TOCOPHEROL', products: 3028, sameAs: ['https://www.wikidata.org/wiki/Q141180'] },
  ],
}
assert.deepEqual(parseFacet(facet).map((c) => c.id), ['en:glycerin', 'en:tocopherol'])
assert.equal(parseFacet(facet)[0].url, 'https://world.openbeautyfacts.org/facets/ingredients/glycerin')
assert.deepEqual(parseFacet({}), [])
assert.deepEqual(parseFunctions({ inci_functions: { en: 'en:denaturant, en:hair-conditioning, en:humectant, en:humectant' } }), ['denaturant', 'hair conditioning', 'humectant'])
assert.deepEqual(parseFunctions({}), [])
/* Wikipedia is quoted only for the very substance: a shared CAS number, or the ingredient's own name. */
const pentylene = parseTaxonomyEntry({ name: { en: 'PENTYLENE GLYCOL' }, cas: { en: '5343-92-0' }, inci_functions: { en: 'en:skin-conditioning, en:solvent' } })
assert.deepEqual(pentylene, { functions: ['skin conditioning', 'solvent'], cas: '5343-92-0', allCas: ['5343-92-0'], names: ['PENTYLENE GLYCOL'] })
const wd = parseWikidata({ entities: { Q1: { sitelinks: { enwiki: { title: '1,5-Pentanediol' } }, claims: { P231: [{ mainsnak: { datavalue: { value: '111-29-5' } } }] } }, Q2: { sitelinks: {} } } }, ['Q1', 'Q2', 'Q3'])
assert.deepEqual(wd, { Q1: { title: '1,5-Pentanediol', cas: ['111-29-5'] } })
assert.equal(sameSubstance(pentylene, 'PENTYLENE GLYCOL', wd.Q1), false, 'another isomer is not quoted')
assert.equal(sameSubstance(pentylene, 'PENTYLENE GLYCOL', { title: '1,2-Pentanediol', cas: ['5343-92-0'] }), true)
const tocopherol = parseTaxonomyEntry({ name: { en: 'TOCOPHEROL' }, synonyms: { en: ['TOCOPHEROL', 'vitamin E'] }, cas: { en: '54-28-4 -gamma-/ 16698-35-4-beta- / 59-02-9 -D-' } })
assert.equal(tocopherol.cas, null, 'several numbers: none is shown as the number')
assert.equal(sameSubstance(tocopherol, 'TOCOPHEROL', { title: 'Tocopherol', cas: ['59-02-9'] }), true)
assert.equal(sameSubstance(parseTaxonomyEntry({ synonyms: { en: ['vitamin E'] } }), 'TOCOPHEROL', { title: 'Vitamin E', cas: [] }), true, 'no numbers: its own name')
assert.equal(sameSubstance(undefined, 'SILICA', { title: 'Silicon dioxide', cas: [] }), false, 'cannot be checked: not quoted')
const summary = { type: 'standard', title: 'Glycerol', description: 'Chemical compound', extract: 'Glycerol is a sugar alcohol. '.repeat(40).trim(), content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Glycerol' } } }
const wiki = parseSummary(summary)
assert.ok(wiki && wiki.extract.length <= 700 && wiki.extract.endsWith('.'), 'cut at the end of a sentence')
assert.equal(parseSummary({ ...summary, type: 'disambiguation' }), null)
assert.equal(parseSummary({ ...summary, content_urls: { desktop: { page: 'https://example.com/' } } }), null)

/* Open Beauty Facts: products. */
assert.deepEqual(splitIngredients('Aqua, Glycerin (vegetable, organic), _Lanolin_ Alcohol; Parfum.'), ['Aqua', 'Glycerin (vegetable, organic)', 'Lanolin Alcohol', 'Parfum'])
assert.deepEqual(splitIngredients(null), [])
const product = parseProduct({ code: '42164104', product_name: 'Creme', brands: 'NIVEA', quantity: '', ingredients_text: 'Aqua, Paraffinum Liquidum', last_modified_t: 1792762330 })
assert.deepEqual(product, { code: '42164104', name: 'Creme', brand: 'NIVEA', quantity: null, ingredients: ['Aqua', 'Paraffinum Liquidum'], updatedAt: '2026-10-23T13:32:10.000Z', url: 'https://world.openbeautyfacts.org/product/42164104' })
assert.equal(parseProduct({ code: '42164104', product_name: '' }), null, 'a record without a name is not shown')
assert.equal(parseProduct({ code: '../x', product_name: 'Creme' }), null)

/* The engine's choices and the look-up budget need the settings, which need no database. */
const { todaysCandidates } = await import('./engine')
const { normaliseQuery, spend } = await import('./lookup')
const many = Array.from({ length: 70 }, (_, i) => ({ id: `en:i${i}`, inci: `I${i}`, products: 100 - i, url: '', wikidata: `Q${i}` }))
assert.deepEqual(todaysCandidates(many, 0).map((c) => c.id), ['en:i0', 'en:i9', 'en:i18', 'en:i27', 'en:i36', 'en:i45', 'en:i54', 'en:i63'], 'one from each band, most listed first')
const eightDays = Array.from({ length: 8 }, (_, d) => todaysCandidates(many, d).map((c) => c.id)).flat()
assert.equal(new Set(eightDays).size, 64, 'nothing returns for eight days')
assert.deepEqual(todaysCandidates(many, 8), todaysCandidates(many, 0))
assert.equal(todaysCandidates(many.slice(0, 5), 9).length, 5)
assert.equal(normaliseQuery('  Nivea   <b>Creme</b> '), 'nivea b creme b')
assert.equal(normaliseQuery('ab'), null)
assert.equal(normaliseQuery('!!!'), null)
assert.equal(normaliseQuery(42), null)
assert.equal(normaliseQuery('x'.repeat(200))?.length, 60)
const t0 = 1_000_000
assert.deepEqual([spend(t0, 2), spend(t0 + 1, 2), spend(t0 + 2, 2)], [true, true, false], 'the budget holds')
assert.equal(spend(t0 + 60001, 2), true, 'and returns a minute later')

/* Real answers, if asked for. */
if (process.argv[2] === 'live') {
  const ua = 'MirrorActu-check/1.0 (+https://mirroractu.net/how-we-work)'
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  for (const desk of STYLE_DESKS) {
    const query = SHELVES[desk].queries[0]
    const found = await searchMet(query, SHELVES[desk].departmentId, 0, 8, ua)
    let kept = 0
    for (const id of found.ids) {
      await wait(400)
      const item = await fetchObject(id, ua)
      if (!item) continue
      kept++
      console.log(`${desk}: ${item.title} | ${item.maker ?? '-'} | ${item.date ?? '-'} | ${item.department}`)
    }
    assert.ok(found.total > 20 && kept >= 1, `${desk}: "${query}" gave ${found.total} results, ${kept} usable`)
  }
  const candidates = await fetchCandidates(ua)
  assert.ok(candidates.length >= 24, `only ${candidates.length} ingredient candidates`)
  await wait(7000)
  const chosen = [...candidates.slice(0, 3), ...candidates.filter((c) => /pentylene-glycol|silica$|citronellol/.test(c.id))]
  const taxonomy = await fetchTaxonomy(chosen.map((c) => c.id), ua)
  const articles = await wikiItems(chosen.map((c) => c.wikidata), ua)
  for (const c of chosen) {
    const a = articles[c.wikidata]
    const w = a && sameSubstance(taxonomy[c.id], c.inci, a) ? await wikiSummary(a.title, ua) : null
    console.log(`  wikidata: ${a?.title} cas ${a?.cas.join('/')} vs ${taxonomy[c.id]?.allCas.join('/')}`)
    console.log(`ingredient: ${c.inci} | ${c.products} products | ${taxonomy[c.id]?.functions.join(', ')} | ${w?.title}: ${w?.extract.slice(0, 80)}`)
    assert.ok(taxonomy[c.id]?.functions.length || w, c.id)
  }
  await wait(7000)
  const looked = await searchProducts('nivea creme', ua)
  assert.ok(looked.total > 0 && looked.products.length > 0)
  console.log(`look-up: ${looked.total} products; first: ${looked.products[0].brand} ${looked.products[0].name}, ${looked.products[0].ingredients.length} ingredients`)
  console.log(`candidates: ${candidates.length}`)
}

console.log('Style checks passed')
