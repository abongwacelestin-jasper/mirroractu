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
import { SHELVES, fetchObject, parseObject, parseObjectDetail, parseSearch, searchMet } from './met'
import { fetchCandidates, fetchTaxonomy, parseExamples, parseFacet, parseFunctions, parseProduct, parseProductDetail, parseRegister, parseSummary, parseTaxonomyEntry, parseWikidata, productsWith, readTags, sameSubstance, searchProducts, splitIngredients, wikiItems, wikiSummary } from './obf'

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
/* The object's own page: the rest of the museum's record, and only its own picture addresses. */
const whole = parseObjectDetail({
  ...object, primaryImage: 'https://images.metmuseum.org/CRDImages/ci/original/DT2161.jpg', additionalImages: ['https://images.metmuseum.org/CRDImages/ci/original/DT2161_B.jpg', 'https://evil.example/original/x.jpg', 'https://images.metmuseum.org/CRDImages/ci/original/DT2161.jpg'],
  artistDisplayBio: 'French, 1858–1956', artistRole: 'Design House', dimensions: '[no dimensions available]', classification: '', period: '', dynasty: '', accessionNumber: '1976.258.1a, b', GalleryNumber: '', country: 'France', city: 'Paris',
})!
assert.equal(whole.title, 'Evening dress')
assert.deepEqual(whole.detail, {
  imageFull: 'https://images.metmuseum.org/CRDImages/ci/original/DT2161.jpg', more: ['https://images.metmuseum.org/CRDImages/ci/web-large/DT2161_B.jpg'], makerBio: 'French, 1858–1956', makerRole: 'Design House',
  dimensions: null, classification: null, period: null, place: 'Paris, France', accession: '1976.258.1a, b', gallery: null,
}, 'other views at the page size, from the museum only; never the same picture twice; placeholders are not facts')
assert.equal(parseObjectDetail({ ...object, isPublicDomain: false }), null)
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
/* The catalogue also takes recognised ingredients that have no Wikidata item. */
assert.deepEqual(parseFacet({ tags: [...facet.tags, { id: 'en:cetearyl-alcohol', known: 1, name: 'CETEARYL ALCOHOL', products: 2500, sameAs: null }] }, true).map((c) => [c.id, c.wikidata]), [['en:glycerin', 'Q132501'], ['en:tocopherol', 'Q141180'], ['en:cetearyl-alcohol', null]])
/* The rest of an ingredient's record: the source's own fields, verbatim; nothing said twice. */
assert.deepEqual(
  parseRegister({ cas: { en: '56-81-5' }, cosing: { en: '34040' }, einecs: { en: '200-289-5' }, inci_description: { en: 'Glycerol' }, 'inn-name': { en: 'glycerol' }, name: { en: 'GLYCERIN' }, 'ph-eur-name': { en: 'glycerolum' }, synonyms: { en: ['GLYCERIN', 'Glycerin'] } }),
  { description: 'Glycerol', names: [{ label: 'European Pharmacopoeia name', value: 'glycerolum' }], einecs: ['200-289-5'], cosing: '34040', restriction: null, groups: [] }
)
const limonene = parseRegister({ einecs: { en: '205-341-0/931-893-3' }, inci_restriction: { en: 'III/88 III/167 III/168' }, name: { en: 'LIMONENE' }, parents: ['en:allergenic-fragrances', 'fr:x'], cosing: { en: 'x<1' } })
assert.deepEqual([limonene.einecs, limonene.restriction, limonene.groups, limonene.cosing, limonene.description], [['205-341-0', '931-893-3'], 'III/88 III/167 III/168', ['allergenic fragrances'], null, null])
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

/* A product's own page: the label as the source read it, its tags made readable, no guessed percentages, no pictures. */
assert.deepEqual(readTags(['en:hair-care', 'en:non-food-products', 'en:open-beauty-facts', 'en:Incorrect-product-type', 'fr:Laits de toilette', 'en:hair-care', 'x', 'en:<b>']), ['Hair care', 'Laits de toilette'])
const page = parseProductDetail({
  code: '8410757001090', product_name: 'Crema Manos', brands: "S'nonas", quantity: '150 ml', ingredients_text: 'Aqua, Glycerin', last_modified_t: 1779248127, created_t: 1731329832, generic_name: '',
  ingredients: [{ id: 'en:aqua', is_in_taxonomy: 1, percent_estimate: 52.08, text: 'Aqua' }, { id: 'en:glycerin', is_in_taxonomy: 1, text: '_Glycerin_' }, { id: 'fr:truc', is_in_taxonomy: 0, text: 'Truc' }, { text: '' }],
  categories_tags: ['en:creams', 'en:non-food-products'], labels_tags: ['en:vegan'], countries_tags: ['en:france', 'en:morocco'], periods_after_opening: '12 M', packaging: 'Tube, en:plastic', image_front_url: 'https://images.openbeautyfacts.org/x.jpg',
})!
assert.deepEqual(page.label, [{ text: 'Aqua', id: 'en:aqua', functions: [] }, { text: 'Glycerin', id: 'en:glycerin', functions: [] }, { text: 'Truc', id: null, functions: [] }])
assert.deepEqual([page.categories, page.labels, page.countries, page.afterOpening, page.packaging, page.genericName], [['Creams'], ['Vegan'], ['France', 'Morocco'], '12 months', ['Tube'], null])
assert.equal(page.createdAt, '2024-11-11T12:57:12.000Z')
assert.ok(!JSON.stringify(page).includes('images.openbeautyfacts') && !JSON.stringify(page).includes('52.08'), 'no photograph, no estimate')
assert.deepEqual(parseProductDetail({ code: '42164104', product_name: 'Creme', ingredients_text: 'Aqua, Paraffinum Liquidum' })!.label.map((l) => l.text), ['Aqua', 'Paraffinum Liquidum'], 'no reading by the source: the typed list, split')
assert.deepEqual(
  parseExamples({ products: [{ code: '42164104', product_name: 'Creme', brands: 'NIVEA' }, { code: '3600541177741', product_name: '68YN5T 400ml' }, { code: '6111260265321' }, { code: '42164104', product_name: 'Creme', brands: 'NIVEA' }, { code: '4000196901163', product_name: 'Glysolid', quantity: '125 ml' }] }),
  [{ code: '42164104', name: 'Creme', brand: 'NIVEA', quantity: null }, { code: '4000196901163', name: 'Glysolid', brand: null, quantity: '125 ml' }],
  'only products with a name a reader can read, once each'
)

/* The engine's choices and the look-up budget need the settings, which need no database. */
const { todaysCandidates, functionCounts, relatedByFunction } = await import('./engine')
const { normaliseQuery, spend, withHeld } = await import('./lookup')
const held = [
  { id: 'en:glycerin', inci: 'GLYCERIN', functions: ['humectant', 'solvent'], products: 900 },
  { id: 'en:propylene-glycol', inci: 'PROPYLENE GLYCOL', functions: ['humectant', 'solvent'], products: 500 },
  { id: 'en:sorbitol', inci: 'SORBITOL', functions: ['humectant'], products: 300 },
  { id: 'en:alcohol', inci: 'ALCOHOL', functions: ['solvent', 'antimicrobial'], products: 700 },
  { id: 'en:octocrylene', inci: 'OCTOCRYLENE', functions: ['uv filter'], products: 200 },
]
assert.deepEqual(functionCounts(held), [{ name: 'solvent', count: 3 }, { name: 'humectant', count: 3 }, { name: 'antimicrobial', count: 1 }, { name: 'uv filter', count: 1 }].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)))
assert.deepEqual(relatedByFunction('en:glycerin', ['humectant', 'solvent'], held).map((g) => [g.function, g.items.map((i) => i.id)]), [['humectant', ['en:propylene-glycol', 'en:sorbitol']], ['solvent', ['en:alcohol']]], 'never itself, none twice, the most listed first')
assert.deepEqual(relatedByFunction('en:octocrylene', ['uv filter'], held), [], 'nothing shares it: no group')
assert.deepEqual(withHeld(page, new Map([['en:glycerin', { functions: ['humectant', 'solvent', 'denaturant'] }]])).label, [{ text: 'Aqua', id: null, functions: [] }, { text: 'Glycerin', id: 'en:glycerin', functions: ['humectant', 'solvent'] }, { text: 'Truc', id: null, functions: [] }], 'a label links only to ingredients the site holds')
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
  const articles = await wikiItems(chosen.map((c) => c.wikidata!), ua)
  for (const c of chosen) {
    const a = articles[c.wikidata!]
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
  const first = looked.details[0]
  assert.ok(first && first.code === looked.products[0].code, 'a look-up carries each product\'s whole record')
  console.log(`  its page: ${first.label.length} on the label (${first.label.filter((l) => l.id).length} recognised) | ${first.categories.join(', ') || '-'} | ${first.countries.join(', ') || '-'}`)
  console.log(`  glycerin's record: ${JSON.stringify(taxonomy['en:glycerin']?.register)}`)
  await wait(15000)
  const examples = await productsWith('en:glycerin', ua)
  assert.ok(examples.length >= 3, `only ${examples.length} example products`)
  console.log(`  listed on: ${examples.map((e) => [e.brand, e.name].filter(Boolean).join(' ')).join(' | ')}`)
  const ball = await fetchObject(81112, ua)
  assert.ok(ball?.detail?.imageFull && ball.detail.accession, 'the museum\'s whole record')
  console.log(`  object: ${ball.title} | ${ball.detail.makerRole}: ${ball.maker} (${ball.detail.makerBio}) | ${ball.detail.accession} | ${ball.detail.more.length} more views`)
  const view = ball.detail.more[0]
  if (view) assert.equal((await fetch(view, { method: 'HEAD', headers: { 'User-Agent': ua } })).status, 200, 'another view opens at the page size')
}

console.log('Style checks passed')
