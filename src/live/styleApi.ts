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
