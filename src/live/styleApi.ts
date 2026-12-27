/**
 * The Lifestyle, Fashion and Beauty desks' open-data sections: the contract between the API
 * (server/src/style) and the site (src/live/style.ts, src/components/style). Types only; it
 * imports nothing, so the API image can carry it.
 *
 * Everything is the source's own record, shown with its credit. Nothing is written by us.
 *
 * Routes (all under /api/v1, from stored data only unless said otherwise):
 *   GET /style/archive?desk=fashion     -> ArchiveShelf        objects from The Met's Open Access collection
 *   GET /style/ingredients              -> IngredientShelf     cosmetic ingredients from Open Beauty Facts,
 *                                                              each with Wikipedia's own summary when it has one
 *   GET /style/products?q=nivea+creme   -> ProductLookup       a reader's look-up in Open Beauty Facts (asked of
 *                                                              the source, on a budget, and kept a few hours)
 *   GET /style/ingredients/all          -> IngredientIndex     every ingredient held, to search and to browse by function
 *   GET /style/ingredient/glycerin      -> IngredientAnswer    one ingredient's whole record (404 when not held)
 *   GET /style/product/42164104         -> ProductAnswer       one product's record (asked of the source on a budget
 *                                                              unless a look-up just returned it; kept a few hours)
 *   GET /style/object/81112?desk=fashion-> ArchiveObjectAnswer one museum object's record (404 when it was never on a shelf)
 */
export type StyleDesk = 'lifestyle' | 'fashion' | 'beauty'
export const STYLE_DESKS: StyleDesk[] = ['lifestyle', 'fashion', 'beauty']
export const isStyleDesk = (id: string | null | undefined): id is StyleDesk => STYLE_DESKS.includes(id as StyleDesk)

export type StyleCredit = { name: string; url: string; licence: string; licenceUrl: string }

/** One museum object, as the museum's own record describes it. */
export type ArchiveItem = {
  id: number
  /** The object's title, or what it is ("Evening dress") when it has none. */
  title: string
  /** What it is, when the title says something else: "Dress" for a piece titled "Clover Leaf". */
  kind: string | null
  /** Designer, maker or house. Null when the museum names none. */
  maker: string | null
  /** "French", "American or European". */
  culture: string | null
  /** The museum's own wording: "ca. 1870", "spring/summer 1937". */
  date: string | null
  medium: string | null
  /** The museum department that holds it. */
  department: string | null
  /** The museum's credit line: "Gift of …, 1953". */
  creditLine: string | null
  /** A public-domain picture (CC0), shown from the museum's address. */
  image: string
  /** The object's page at the museum. */
  url: string
}

/** What the museum's record says beyond the plate's label. Every field is the museum's own. */
export type ArchiveObject = ArchiveItem & {
  detail: {
    /** The full-size public-domain picture, to open; the page itself shows `image`. */
    imageFull: string | null
    /** Other views of the object. */
    more: string[]
    /** "French, 1858–1956" */
    makerBio: string | null
    /** "Design House", "Designer" */
    makerRole: string | null
    dimensions: string | null
    classification: string | null
    /** Period, dynasty or reign, as the museum words it. */
    period: string | null
    /** Where it was made or found, as the museum words it. */
    place: string | null
    accession: string | null
    /** The gallery it is on view in, when it is. */
    gallery: string | null
  } | null
}

export type ArchiveObjectAnswer = {
  configured: boolean
  desk: StyleDesk
  item: ArchiveObject
  /** Other objects on that desk's shelf now. */
  others: ArchiveItem[]
  credit: StyleCredit
}

export type ArchiveShelf = {
  desk: StyleDesk
  /** False when the engine is off: the section is left out. */
  configured: boolean
  items: ArchiveItem[]
  /** When this selection was drawn from the collection. */
  fetchedAt: string | null
  credit: StyleCredit
}

/** One cosmetic ingredient: Open Beauty Facts' record, and Wikipedia's summary when it has one. */
export type Ingredient = {
  /** Open Beauty Facts' id: "en:glycerin". */
  id: string
  /** The name on the label (INCI), in the source's spelling: "GLYCERIN". */
  inci: string
  /** What it does in a product, from the EU's CosIng list as Open Beauty Facts carries it: "humectant". */
  functions: string[]
  /** CAS registry number, when it is a single one. */
  cas: string | null
  /** Products in Open Beauty Facts whose label lists it. */
  products: number
  /** The ingredient's page at Open Beauty Facts. */
  url: string
  wiki: { title: string; description: string | null; extract: string; url: string } | null
}

/** "en:glycerin" → "glycerin": the part of an ingredient's id that its address on the site carries. */
export const ingredientSlug = (id: string) => id.replace(/^en:/, '')
export const ingredientPath = (id: string) => `/beauty/ingredient/${ingredientSlug(id)}`
export const isIngredientSlug = (s: string | null | undefined): s is string => !!s && /^[a-z0-9-]{2,70}$/.test(s)
/** Where a museum object's record is on the site. */
export const objectPath = (desk: StyleDesk, id: number) => `/${desk}/object/${id}`
export const productPath = (code: string) => `/beauty/product/${code}`

/** An ingredient in a list: enough to name it, sort it and filter it. */
export type IngredientBrief = Pick<Ingredient, 'id' | 'inci' | 'functions' | 'products'>

/** A product whose label lists an ingredient, as Open Beauty Facts records it. */
export type ExampleProduct = { code: string; name: string; brand: string | null; quantity: string | null }

/** One ingredient's whole record. Every field is the source's; nothing is ours. */
export type IngredientRecord = Ingredient & {
  /** The chemical or other name CosIng gives it: "Glycerol". */
  description: string | null
  /** Other names the source lists: its synonyms, its international non-proprietary name, its pharmacopoeia name. */
  names: { label: string; value: string }[]
  /** Every CAS number the source gives (one substance can have several). */
  allCas: string[]
  /** EC (EINECS) numbers. */
  einecs: string[]
  /** Its reference number in CosIng, the European Commission's database of cosmetic ingredients. */
  cosing: string | null
  /** CosIng's annex references in the EU Cosmetics Regulation, verbatim: "III/88 III/167". */
  restriction: string | null
  /** Groups Open Beauty Facts files it under: "allergenic fragrances". */
  groups: string[]
  /** Up to six of the most-scanned products that list it. Null: not read yet. */
  examples: ExampleProduct[] | null
  /** Other ingredients held that share a function, the most listed first. */
  related: { function: string; items: IngredientBrief[] }[]
  /** When the product count was last read. */
  countedAt: string | null
}

export type IngredientAnswer = { configured: boolean; item: IngredientRecord; credit: StyleCredit; wikiCredit: StyleCredit }

export type IngredientIndex = {
  configured: boolean
  /** Every ingredient held, the most listed first. */
  items: IngredientBrief[]
  /** Each function and how many of the ingredients held have it, the commonest first. */
  functions: { name: string; count: number }[]
  fetchedAt: string | null
  credit: StyleCredit
}

export type IngredientShelf = {
  configured: boolean
  items: Ingredient[]
  fetchedAt: string | null
  credit: StyleCredit
  /** Wikipedia's text is under its own licence. */
  wikiCredit: StyleCredit
}

/** One product, as its Open Beauty Facts page records it. */
export type BeautyProduct = {
  /** The barcode. */
  code: string
  name: string
  brand: string | null
  quantity: string | null
  /** The label's ingredient list, in order, as contributors typed it. Empty when nobody has yet. */
  ingredients: string[]
  /** When the record was last edited. */
  updatedAt: string | null
  /** The product's page at Open Beauty Facts. */
  url: string
}

/** One product's whole record, as its Open Beauty Facts page has it. No photograph: see server/src/style/obf.ts. */
export type BeautyProductDetail = Omit<BeautyProduct, 'ingredients'> & {
  /** What kind of product the record says it is: "Hand cream". */
  genericName: string | null
  /** The label, in its order. `id` is set when the site holds that ingredient's record, with what it does. */
  label: { text: string; id: string | null; functions: string[] }[]
  categories: string[]
  /** Labels and certifications on the pack, as recorded: "Vegan", "Not tested on animals". */
  labels: string[]
  /** Countries where contributors found it on sale. */
  countries: string[]
  /** "12 months": how long the pack says it keeps once opened. */
  afterOpening: string | null
  packaging: string[]
  createdAt: string | null
}

export type ProductAnswer = {
  configured: boolean
  /** ok: here it is. none: the source has no such product. busy: this minute's budget is spent. error: the source did not answer. */
  status: 'ok' | 'none' | 'busy' | 'error'
  product: BeautyProductDetail | null
  credit: StyleCredit
}

export type ProductLookup = {
  configured: boolean
  /** ok: answered (possibly with nothing found). busy: the look-up budget for this minute is spent, try shortly. error: the source did not answer. */
  status: 'ok' | 'busy' | 'error'
  query: string
  /** How many products the source has for the query; `products` holds the first few. */
  total: number
  products: BeautyProduct[]
  credit: StyleCredit
}
