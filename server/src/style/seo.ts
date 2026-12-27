/**
 * What search engines and link previews are told about the style desks' record pages
 * (src/pages/StylePages.tsx), for server/src/seo.ts. From stored data only; a page whose record
 * is not held is "not found" there, as on the site.
 *
 *   /beauty/ingredients           indexed: the list is ours to offer, each line the source's
 *   /beauty/ingredient/<slug>     indexed, with the source's own facts as its text
 *   /beauty/product/<barcode>     never indexed: a volunteer's record, fetched for the reader who asked
 *   /<desk>/object/<id>           indexed, with the museum's own label and its public-domain picture
 */
import { clip, type PageSeo } from '../../../src/data/seo'
import { isIngredientSlug, isStyleDesk } from '../../../src/live/styleApi'
import { archiveObject, ingredientIndex, ingredientRecord } from './engine'

type Crumb = [name: string, path: string]
type Link = { h: string; url: string; note?: string }
export type StylePage = {
  seo: PageSeo
  crumbs: Crumb[]
  image?: { url: string; alt: string }
  content: { h1: string; lead?: string; paras?: [string, string][]; lists?: [string, string[]][]; links?: [string, Link[]][] }
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
/** "GLYCERIN" → "Glycerin": the label's spelling in ordinary case (as the site sets it). */
const calm = (inci: string) => inci.replace(/\p{L}+/gu, (w) => (w.length <= 3 && /^(CI|PEG|PPG|BHT|BHA|MEA|DEA|TEA|PVP|VP|PCA|SD|HCL|UV)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()))
const DESK: Record<string, string> = { fashion: 'Fashion', lifestyle: 'Lifestyle', beauty: 'Beauty' }

/** The page at /first/second/third when it is one of the style desks' record pages: its details, 'none' when its record is not held, null when the address is not one of these. */
export async function stylePage(first: string, second: string | undefined, third: string | undefined, fourth?: string): Promise<StylePage | 'none' | null> {
  if (fourth) return null
  if (first === 'beauty' && second === 'ingredients' && !third) {
    const index = await ingredientIndex()
    if (!index.configured || index.items.length < 12) return 'none'
    const title = 'Cosmetic ingredients: what each does, and how many products list it'
    const description = clip(`The ${index.items.length} ingredients most often printed on cosmetics’ labels: what each is used for and how many products list it, from Open Beauty Facts. Search them, or browse by function.`)
    return {
      seo: { title, description, keywords: ['cosmetic ingredients', 'INCI list', 'skincare ingredients', 'what is in cosmetics', ...index.functions.slice(0, 8).map((f) => `${f.name} ingredients`)] },
      crumbs: [['Home', '/'], ['Beauty news', '/beauty'], ['Ingredients', '/beauty/ingredients']],
      content: { h1: title, lead: description, links: [['Ingredients (records from Open Beauty Facts)', index.items.slice(0, 120).map((i) => ({ h: calm(i.inci), url: `/beauty/ingredient/${i.id.replace(/^en:/, '')}`, note: i.functions.join(', ') }))]] },
    }
  }
  if (first === 'beauty' && second === 'ingredient' && third) {
    const found = isIngredientSlug(third) ? await ingredientRecord(third) : null
    if (!found) return 'none'
    const i = found.item
    const name = calm(i.inci)
    const title = `${name}: what it is and what it does in cosmetics`
    const description = clip(`${name} on a cosmetics label: ${i.functions.length ? `used as ${i.functions.slice(0, 4).join(', ')}; ` : ''}listed on ${i.products.toLocaleString('en-GB')} products in Open Beauty Facts, with its registry numbers.`)
    const facts = [`Name on labels (INCI): ${i.inci}`, ...(i.description ? [`Chemical name or description: ${i.description}`] : []), ...(i.allCas.length ? [`CAS: ${i.allCas.join(', ')}`] : []), ...(i.einecs.length ? [`EC: ${i.einecs.join(', ')}`] : []), `Products in Open Beauty Facts that list it: ${i.products.toLocaleString('en-GB')}`]
    return {
      seo: { title, description, keywords: [name, `${name} in cosmetics`, `what is ${name}`, `${name} skincare`, ...i.functions.map((f) => `${f} ingredient`), ...(i.wiki && i.wiki.title.toLowerCase() !== i.inci.toLowerCase() ? [i.wiki.title] : [])] },
      crumbs: [['Home', '/'], ['Beauty news', '/beauty'], ['Ingredients', '/beauty/ingredients'], [name, `/beauty/ingredient/${third}`]],
      content: {
        h1: title,
        lead: description,
        // Wikipedia's words stay Wikipedia's: named, and only as a quotation.
        paras: i.wiki ? [[`What it is (from Wikipedia’s article “${i.wiki.title}”, CC BY-SA 4.0)`, i.wiki.extract]] : [],
        lists: [['What it does in a product (CosIng functions, from Open Beauty Facts)', i.functions.map(cap)], ['In the registers (from Open Beauty Facts)', facts]],
        links: [['Used for the same job', i.related.flatMap((g) => g.items.map((r) => ({ h: calm(r.inci), url: `/beauty/ingredient/${r.id.replace(/^en:/, '')}`, note: g.function })))], ['More', [{ h: 'Every ingredient held', url: '/beauty/ingredients' }, { h: 'Beauty news', url: '/beauty' }]]],
      },
    }
  }
  if (first === 'beauty' && second === 'product' && third) {
    if (!/^\d{6,14}$/.test(third)) return 'none'
    // Nothing is asked of the source to describe the page: the reader's own request does that.
    const title = 'A product’s label'
    return { seo: { title, description: 'A cosmetic product’s ingredient list, in the order its label prints it, as recorded in Open Beauty Facts.', keywords: [], noindex: true }, crumbs: [], content: { h1: title, links: [['More', [{ h: 'Check a label', url: '/beauty' }]]] } }
  }
  if (second === 'object' && third && isStyleDesk(first)) {
    const found = /^\d{1,10}$/.test(third) ? await archiveObject(Number(third), first) : null
    if (!found) return 'none'
    const o = found.item
    const by = o.maker ?? o.culture
    const title = [o.title, by, o.date].filter(Boolean).join(', ')
    const description = clip(`${[o.kind ?? o.title, by, o.date, o.medium].filter(Boolean).join(', ')}. From The Met’s Open Access collection, as the museum records it.`)
    const label = [o.kind, by, o.date, o.medium, o.detail?.dimensions, o.department, o.detail?.accession ? `Object number ${o.detail.accession}` : null, o.creditLine].filter((v): v is string => !!v)
    return {
      seo: { title, description, keywords: [o.title, ...(o.kind ? [o.kind] : []), ...(o.maker ? [o.maker] : []), 'The Met Open Access', `${DESK[first]} history`] },
      crumbs: [['Home', '/'], [`${DESK[first]} news`, `/${first}`], [o.title, `/${first}/object/${o.id}`]],
      image: { url: o.image, alt: [o.kind ?? o.title, by, o.date].filter(Boolean).join(', ') },
      content: { h1: title, lead: description, lists: [['The museum’s record (The Metropolitan Museum of Art, Open Access, CC0)', label]], links: [['Also on the shelf', found.others.map((x) => ({ h: x.title, url: `/${first}/object/${x.id}`, note: [x.maker ?? x.culture, x.date].filter(Boolean).join(', ') }))], ['More', [{ h: `${DESK[first]} news`, url: `/${first}` }, { h: 'This object at The Met', url: o.url }]]] },
    }
  }
  return null
}
