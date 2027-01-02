/**
 * Search engines and link previews.
 *
 * The website is drawn in the browser, but crawlers for search, chat apps and social networks
 * mostly read the page as it arrives. So the web server asks this file for two fragments for
 * every page it serves and stitches them in (see deploy/nginx.site.conf.template):
 *   head  the title, description, keywords, canonical address, share tags and structured data
 *   body  the page's content as plain HTML inside <noscript>, for anything that runs no script
 * It also writes robots.txt, the sitemaps and the RSS feed.
 *
 * Everything said here is taken from the story or page itself. Offers are adverts with
 * placeholder prices, so they get titles and descriptions but no price markup.
 */
import { getCountry } from '../../src/data/geo'
import { MEDIA_LIST } from '../../src/data/media.generated'
import { ADVERTISERS, OFFER_CATEGORIES } from '../../src/data/offers'
import { stylePage } from './style/seo'
import { sportBoard } from './sport/board'
import { MIN_FOR_STRUCTURED_DATA, type ReviewSummary, summary as reviewSummary } from './reviews/service'
import { LIVING_DESKS } from '../../src/data/desks'
import { videoListed, videoOne } from './video/engine'
import { isVideoId } from '../../src/live/videoApi'
import { clubSeo, clubSlug, DEFAULT_DESCRIPTION, DEFAULT_IMAGE, HOME_KEYWORDS, HOME_TITLE, NOT_FOUND, PUBLISHER, PageSeo, SECTION_SEO, SITE_KEYWORDS, SITE_NAME, STATIC_PAGES, TAGLINE, clip, keywordList, stripLocale, withSite } from '../../src/data/seo'
import { cached } from './cache'
import { config } from './config'
import { one, q } from './db'
import { siteUrl } from './mail/send'
import { findItem, headlines } from './headlines/engine'
import { highwireDate } from '../../src/lib/cite'

/**
 * The site's Google AdSense publisher id ("ca-pub-" and sixteen digits), public by nature: it is
 * printed in ads.txt and in every page's head, which is how Google checks the site is ours.
 * ADSENSE_CLIENT replaces it; ADSENSE_CLIENT=off removes both.
 */
export const adsenseClient = () => {
  const set = (process.env.ADSENSE_CLIENT ?? '').trim()
  if (set === 'off') return ''
  return /^ca-pub-\d{16}$/.test(set) ? set : 'ca-pub-4594427767712049'
}

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const xml = (s: unknown) => esc(s).replace(/'/g, '&apos;')
/** JSON that is safe inside a <script> tag. */
const json = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '')
/** An address that may be a link: http(s), or a path on this site. Anything else (javascript:, data:) is not. */
export const webLink = (u: unknown): u is string => typeof u === 'string' && (/^https?:\/\//i.test(u) || /^\/(?![/\\])/.test(u))
const abs = (path: string) => (/^https?:/.test(path) ? path : siteUrl() + path)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

type StoryRow = { id: string; slug: string; data: any; version: number; updated_at: Date; story_date: string }
type Category = { id: string; name: string; blurb: string }
type Crumb = [name: string, path: string]
type Link = { h: string; url: string; note?: string }
type Page = {
  seo: PageSeo
  path: string
  type: 'website' | 'article'
  image: { url: string; alt: string; width?: number; height?: number }
  crumbs: Crumb[]
  jsonld: object[]
  article?: { published: string; modified: string; section: string; tags: string[] }
  /** Another site's address as canonical (a headline's page names the outlet's original article). */
  canonical?: string
  /** For reference managers (Highwire Press and Dublin Core tags): the work as it should be cited. */
  cite?: { title: string; authors: string[]; date: string | null; online?: string | null; publisher: string; url: string; lang?: string | null }
  /** Link previews only: og:type article without the article:* tags (a headline from another outlet). */
  ogType?: 'article'
  /** Plain content for <noscript>: a heading, paragraphs, and links */
  content: { h1: string; lead?: string; paras?: [label: string, text: string][]; lists?: [label: string, items: string[]][]; links?: [label: string, items: Link[]][] }
}

const published = (r: StoryRow) => String(r.data.d ?? r.story_date).slice(0, 10)
/** The day a story was last edited. An untouched story has only its publication date. */
const modified = (r: StoryRow) => (r.version > 1 ? new Date(r.updated_at).toISOString() : published(r))
const storyUrl = (r: { slug: string }) => `/story/${r.slug}`
const storyImage = (r: StoryRow) => MEDIA_LIST[r.id] ?? null
const storyTags = (r: StoryRow): string[] => [
  ...new Set(
    [r.data.sub, ...String(r.data.tags ?? '').split(/\s+/), ...(r.data.countries ?? []).map((c: string) => getCountry(c).name).filter((n: string) => n !== 'International'), ...(r.data.cats ?? []).map((c: string) => `${cap(c)} news`)]
      .map((t) => String(t ?? '').trim())
      .filter((t) => t.length > 1)
  ),
]

const organization = () => ({
  '@type': 'NewsMediaOrganization',
  '@id': `${siteUrl()}/#organization`,
  name: SITE_NAME,
  url: siteUrl(),
  slogan: TAGLINE,
  description: DEFAULT_DESCRIPTION,
  logo: { '@type': 'ImageObject', url: abs('/icons/icon-512.png'), width: 512, height: 512 },
  parentOrganization: { '@type': 'Organization', name: PUBLISHER },
  publishingPrinciples: abs('/how-we-work'),
  correctionsPolicy: abs('/how-we-work'),
  ethicsPolicy: abs('/how-we-work'),
})
const breadcrumbs = (crumbs: Crumb[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })),
})
const itemList = (rows: StoryRow[]) => ({
  '@type': 'ItemList',
  itemListElement: rows.map((r, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(storyUrl(r)), name: r.data.h })),
})
const storyLinks = (rows: StoryRow[]): Link[] => rows.map((r) => ({ h: r.data.h, url: storyUrl(r), note: r.data.st }))

/**
 * Other outlets' newest headlines for a desk (or the international edition), as search engines'
 * copy of the page shows them: so the copy is as current as the page readers see. Reading only:
 * it does not hurry any list. Each links to its /news page (noindex, follow), which names the outlet.
 */
async function webLinks(desk: string | null, limit = 15): Promise<{ links: Link[]; fetchedAt: string | null }> {
  try {
    const a = await headlines(null, desk, limit, { hurry: false })
    return {
      fetchedAt: a.fetchedAt,
      links: a.items.map((i) => ({ h: i.title, url: `/news/${i.id}`, note: [i.source.name ? `Reported by ${i.source.name}` : '', i.publishedAt ? i.publishedAt.slice(0, 16).replace('T', ' ') + ' UTC' : ''].filter(Boolean).join(', ') })),
    }
  } catch {
    return { fetchedAt: null, links: [] }
  }
}
const WEB_LABEL = 'Latest headlines from other outlets (not MirrorActu reporting)'

/** The desks: the edition's own (content key "categories"), then the living desks it does not list (src/data/desks.ts). */
async function categories(): Promise<Category[]> {
  const own = ((await one<{ data: Category[] }>("SELECT data FROM content WHERE key = 'categories'"))?.data ?? []) as Category[]
  return [...own, ...LIVING_DESKS.filter((d) => !own.some((c) => c.id === d.id))]
}
const stories = (where = '', params: unknown[] = [], limit = 200) =>
  q<StoryRow>(`SELECT id, slug, data, version, updated_at, to_char(story_date, 'YYYY-MM-DD') AS story_date FROM stories WHERE published ${where} ORDER BY story_date DESC, CASE tier WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, id LIMIT ${limit}`, params)

const defaultImage = () => ({ url: abs(DEFAULT_IMAGE), alt: `${SITE_NAME}: ${TAGLINE}`, width: 1200, height: 630 })
const webPage = (seo: PageSeo, path: string, extra: object = {}) => ({
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  name: seo.title,
  description: seo.description,
  url: abs(path),
  inLanguage: 'en',
  isPartOf: { '@id': `${siteUrl()}/#website` },
  publisher: { '@id': `${siteUrl()}/#organization` },
  ...extra,
})

/**
 * Readers' own ratings of MirrorActu as structured data, or null. Honest by construction: built
 * only from published reviews that readers wrote, and not at all below MIN_FOR_STRUCTURED_DATA of
 * them, so an average of one or two ratings is never presented to search engines as a score.
 * Exported for the check script.
 */
export function aggregateRating(s: Pick<ReviewSummary, 'count' | 'average' | 'withText'>): object | null {
  if (s.count < MIN_FOR_STRUCTURED_DATA || s.average === null) return null
  return {
    '@context': 'https://schema.org',
    '@type': 'AggregateRating',
    itemReviewed: { '@type': 'WebSite', '@id': `${siteUrl()}/#website`, name: SITE_NAME, url: siteUrl() },
    ratingValue: s.average,
    bestRating: 5,
    worstRating: 1,
    ratingCount: s.count,
    ...(s.withText > 0 ? { reviewCount: s.withText } : {}),
  }
}

/** Work out everything about one address. `raw` may carry a language prefix. */
async function describe(raw: string): Promise<Page> {
  const { path: stripped } = stripLocale(raw.split('?')[0] || '/')
  const path = stripped.length > 1 ? stripped.replace(/\/+$/, '') : '/'
  const [, first, second, third, fourth] = path.split('/')
  const cats = await categories()
  const sectionLinks: Link[] = cats.map((c) => ({ h: `${c.name} news`, url: `/${c.id}`, note: c.blurb }))
  const base = { path, type: 'website' as const, image: defaultImage() }
  const notFound = (): Page => ({ ...base, seo: NOT_FOUND, crumbs: [], jsonld: [], content: { h1: 'Page not found', lead: 'There is no page at this address.', links: [['Sections', sectionLinks]] } })

  /* Front page */
  if (path === '/') {
    const [latest, web] = await Promise.all([stories('', [], 12), webLinks(null, 20)])
    const seo: PageSeo = { title: HOME_TITLE, description: DEFAULT_DESCRIPTION, keywords: HOME_KEYWORDS }
    return {
      ...base,
      seo,
      crumbs: [],
      jsonld: [
        {
          '@context': 'https://schema.org',
          '@graph': [
            organization(),
            {
              '@type': 'WebSite',
              '@id': `${siteUrl()}/#website`,
              name: SITE_NAME,
              alternateName: PUBLISHER,
              url: siteUrl(),
              description: DEFAULT_DESCRIPTION,
              inLanguage: 'en',
              publisher: { '@id': `${siteUrl()}/#organization` },
              potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${siteUrl()}/search?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
            },
            // Only our own stories are listed, and only when there are some: an empty list says nothing.
            ...(latest.length ? [{ ...itemList(latest), name: 'Latest stories' }] : []),
          ],
        },
      ],
      content: { h1: `${SITE_NAME}: Africa and world news, verified and live`, lead: DEFAULT_DESCRIPTION, links: [['Latest stories', storyLinks(latest)], [WEB_LABEL, web.links], ['Sections', sectionLinks], ['More', [{ h: 'Trending news today', url: '/trends' }, { h: 'The Brief: today’s news in two minutes', url: '/brief' }, { h: 'Live news wire, scores and markets', url: '/live' }, { h: 'Coming up', url: '/coming-up' }, { h: 'How we work', url: '/how-we-work' }]]] },
    }
  }

  /* A story */
  if (first === 'story' && second && !third) {
    const [r] = await stories('AND (slug = $1 OR id = $1)', [second], 1)
    if (!r) return notFound()
    const d = r.data
    const cat = cats.find((c) => c.id === d.cats?.[0])
    const media = storyImage(r)
    const tags = storyTags(r)
    const related = (await stories('AND cats && $1 AND id <> $2', [d.cats ?? [], r.id], 6)) as StoryRow[]
    const url = storyUrl(r)
    const crumbs: Crumb[] = [['Home', '/'], ...(cat ? ([[`${cat.name} news`, `/${cat.id}`]] as Crumb[]) : []), [d.h, url]]
    return {
      path: url,
      type: 'article',
      // A comment's permalink (?c=<id>) shows the same story: kept out of search results, canonical to the story.
      seo: { title: d.h, description: clip(`${d.st} ${d.what}`), keywords: tags, ...(raw.endsWith('?c') ? { noindex: true } : {}) },
      image: media ? { url: abs(media.src), alt: media.alt } : defaultImage(),
      crumbs,
      article: { published: published(r), modified: modified(r), section: cat?.name ?? 'News', tags },
      cite: { title: d.h, authors: [SITE_NAME], date: published(r), online: modified(r), publisher: SITE_NAME, url: abs(url), lang: 'en' },
      jsonld: [
        {
          '@context': 'https://schema.org',
          '@type': 'NewsArticle',
          '@id': `${abs(url)}#article`,
          mainEntityOfPage: { '@type': 'WebPage', '@id': abs(url) },
          headline: clip(d.h, 110),
          alternativeHeadline: clip(d.st, 200),
          description: clip(`${d.st} ${d.what}`, 300),
          articleBody: [d.what, `Why it matters: ${d.why}`, `What we know: ${(d.ok ?? []).join(' ')}`, (d.un ?? []).length ? `What we do not know yet: ${d.un.join(' ')}` : ''].filter(Boolean).join('\n\n'),
          image: media ? [abs(media.src)] : [abs(DEFAULT_IMAGE)],
          datePublished: published(r),
          dateModified: modified(r),
          articleSection: cat?.name ?? 'News',
          keywords: tags.join(', '),
          inLanguage: 'en',
          isAccessibleForFree: true,
          author: { '@type': 'Organization', name: `${SITE_NAME} ${d.desk ?? 'newsroom'}`, url: abs('/how-we-work') },
          publisher: organization(),
          ...((d.countries ?? []).length ? { about: d.countries.map((c: string) => ({ '@type': 'Country', name: getCountry(c).name })) } : {}),
          ...((d.src ?? []).some((s: string[]) => webLink(s[2])) ? { isBasedOn: d.src.filter((s: string[]) => webLink(s[2])).map((s: string[]) => s[2]) } : {}),
        },
        breadcrumbs(crumbs),
      ],
      content: {
        h1: d.h,
        lead: d.st,
        paras: [['What happened', d.what], ['Why it matters', d.why]],
        lists: [['What we know', d.ok ?? []], ['What we do not know yet', d.un ?? []], ['Sources', (d.src ?? []).map((s: string[]) => `${s[0]}: ${s[1]}`)]],
        links: [[`More ${cat?.name ?? ''} news`.replace('  ', ' '), storyLinks(related)], ['Sections', sectionLinks]],
      },
    }
  }

  /* A headline from another outlet (/news/<id>): not our reporting. Never indexed, never in a
     sitemap, and canonical to the outlet's original, so it cannot pass for a copy of it. */
  if (first === 'news' && second && !third) {
    const item = await findItem(second)
    if (!item) return notFound()
    const outlet = item.source.name ?? 'another outlet'
    const seo: PageSeo = { title: `${item.title} (${outlet})`, description: clip(`Reported by ${outlet}, not by ${SITE_NAME}. ${item.description ?? ''}`), keywords: [], noindex: true }
    // The publisher's own bylines, when its page has been read (headlines/publisher.ts); never its text.
    const meta = await one<{ authors: string[]; published_at: Date | null }>("SELECT authors, published_at FROM headline_meta WHERE id = $1 AND status = 'ok'", [item.id]).catch(() => undefined)
    const date = item.publishedAt ?? (meta?.published_at ? new Date(meta.published_at).toISOString() : null)
    // The outlet's picture is theirs: link previews show ours, unless NEWS_PREVIEW_IMAGE=outlet (and pictures are on).
    const outletImage = config.newsDetails.previewImage === 'outlet' && config.headlines.images && item.image ? { url: item.image, alt: `Picture from ${outlet}` } : null
    return {
      ...base,
      seo,
      ogType: 'article',
      ...(outletImage ? { image: outletImage } : {}),
      canonical: item.url,
      // Described as the outlet's article, for reference managers: the original is what should be cited.
      cite: { title: item.title, authors: meta?.authors?.length ? meta.authors : [outlet], date, publisher: outlet, url: item.url, lang: item.lang },
      crumbs: [['Home', '/'], [item.title, path]],
      jsonld: [],
      content: {
        h1: item.title,
        lead: `Reported by ${outlet}. Not ${SITE_NAME} reporting: we have not checked it.`,
        paras: item.description ? [[`What ${outlet} says`, item.description]] : [],
        links: [[`Read the full story at ${outlet}`, [{ h: item.title, url: item.url }]], ['Sections', sectionLinks]],
      },
    }
  }

  /* Offers: advertising */
  if (first === 'offers' && config.offersEnabled) {
    const all = ADVERTISERS.flatMap((a) => a.offers.map((o) => ({ a, o })))
    if (!second) {
      const seo = STATIC_PAGES['/offers']
      return { ...base, seo, crumbs: [['Home', '/'], ['Offers', '/offers']], jsonld: [webPage(seo, path), breadcrumbs([['Home', '/'], ['Offers', '/offers']])], content: { h1: seo.title, lead: seo.description, links: [['Categories', OFFER_CATEGORIES.map((c) => ({ h: `${c.name} offers`, url: `/offers/${c.id}`, note: c.blurb }))], ['Offers (advertising)', all.map(({ a, o }) => ({ h: `${o.title}, from ${a.name}`, url: `/offers/${a.category}/${o.id}`, note: o.detail }))]] } }
    }
    const category = OFFER_CATEGORIES.find((c) => c.id === second)
    if (!category) return notFound()
    const inCat = all.filter((x) => x.a.category === category.id)
    if (!third) {
      const seo: PageSeo = { title: `${category.name} offers from our advertisers`, description: clip(`${category.blurb} ${inCat.map((x) => x.o.title).join(', ')}. Advertising, clearly labelled and kept apart from the newsroom.`), keywords: [`${category.name.toLowerCase()} offers`, `${category.name.toLowerCase()} deals`, ...inCat.map((x) => x.o.title), ...new Set(inCat.map((x) => x.a.name))] }
      const crumbs: Crumb[] = [['Home', '/'], ['Offers', '/offers'], [category.name, path]]
      return { ...base, seo, crumbs, jsonld: [webPage(seo, path), breadcrumbs(crumbs)], content: { h1: seo.title, lead: seo.description, links: [[`${category.name} (advertising)`, inCat.map(({ a, o }) => ({ h: `${o.title}, from ${a.name}`, url: `/offers/${a.category}/${o.id}`, note: o.detail }))]] } }
    }
    const found = inCat.find((x) => x.o.id === third)
    if (!found) return notFound()
    const seo: PageSeo = { title: `${found.o.title}, from ${found.a.name}`, description: clip(`Advertiser offer from ${found.a.name}: ${found.o.detail} ${found.o.about}`), keywords: [found.o.title, found.a.name, `${category.name.toLowerCase()} offers`, ...found.o.facts.map((f) => f[1]).filter((v) => v.length < 30)] }
    const crumbs: Crumb[] = [['Home', '/'], ['Offers', '/offers'], [category.name, `/offers/${category.id}`], [found.o.title, path]]
    return { ...base, seo, image: { url: abs(found.o.image.src), alt: found.o.image.alt }, crumbs, jsonld: [webPage(seo, path), breadcrumbs(crumbs)], content: { h1: seo.title, lead: `Advertisement. ${found.o.detail}`, paras: [['About this offer', found.o.about], ['Conditions', found.o.terms]], lists: [['Included', found.o.includes], ['Good to know', found.o.goodToKnow]] } }
  }
  if (first === 'offers') return notFound()

  /* Pages that are private to a reader or that repeat other pages */
  if (first === 'newsletter' && second) return { ...base, seo: { title: 'Your morning email', description: 'Confirm or stop the MirrorActu morning email.', keywords: [], noindex: true }, crumbs: [], jsonld: [], content: { h1: 'Your morning email' } }
  if (first === 'account' && second) return { ...base, seo: { title: 'Your account', description: 'Sign in to MirrorActu or finish setting up your account.', keywords: [], noindex: true }, crumbs: [], jsonld: [], content: { h1: 'Your account' } }
  if (first === 'search' && !second) {
    const seo = { ...STATIC_PAGES['/search'], noindex: raw.includes('?') }
    return { ...base, seo, crumbs: [['Home', '/'], ['Search', '/search']], jsonld: [], content: { h1: seo.title, lead: seo.description, links: [['Sections', sectionLinks]] } }
  }

  /* The Video desk exists only while it has videos to show (server/src/video). */
  if ((first === 'video' || first === 'watch') && !(await videoListed())) return notFound()

  /* One video on the Watch feed: a shared link shows the broadcaster's own title and the video's own picture. Never indexed: it is theirs, and gone in a week. */
  if (first === 'watch' && second && !third) {
    const found = isVideoId(second) ? await videoOne(second) : null
    // A video that has left the desk: the address still opens the feed, so the link says what the feed is.
    if (!found) {
      const seo = { ...STATIC_PAGES['/watch'], noindex: true }
      return { ...base, seo, crumbs: [['Home', '/'], ['Watch', '/watch']], jsonld: [], content: { h1: seo.title, lead: seo.description, links: [['Sections', sectionLinks]] } }
    }
    const seo: PageSeo = { title: `${found.title} (${found.channel})`, description: clip(`A video from ${found.channel}, played in YouTube’s player on ${SITE_NAME}’s Watch feed. Not ${SITE_NAME} reporting.`), keywords: [], noindex: true }
    return {
      ...base,
      seo,
      // Only a picture from YouTube's own picture host goes into the page; anything else, ours.
      image: /^https:\/\/i\d?\.ytimg\.com\/[\w\-./]+$/.test(found.picture) ? { url: found.picture, alt: `Picture of the video, from ${found.channel}` } : defaultImage(),
      crumbs: [['Home', '/'], ['Watch', '/watch'], [found.title, path]],
      jsonld: [],
      content: { h1: found.title, lead: `A video from ${found.channel}. Not ${SITE_NAME} reporting: we have not checked it.`, links: [['Watch on YouTube', [{ h: found.title, url: `https://www.youtube.com/watch?v=${second}` }]], ['Sections', sectionLinks]] },
    }
  }

  /* Fixed pages */
  const fixed = STATIC_PAGES[`/${first}`]
  if (fixed && !second) {
    const crumbs: Crumb[] = [['Home', '/'], [fixed.title.split(':')[0], path]]
    const latest = ['trends', 'brief', 'live', 'coming-up', 'newsletter'].includes(first) ? await stories('', [], 8) : []
    // Readers' ratings of MirrorActu, on the reviews page only, and only once enough real reviews are published.
    const rating = first === 'reviews' ? aggregateRating(await reviewSummary()) : null
    return { ...base, seo: fixed, crumbs, jsonld: fixed.noindex ? [] : [webPage(fixed, path, latest.length ? { mainEntity: itemList(latest) } : first === 'how-we-work' ? { about: { '@id': `${siteUrl()}/#organization` } } : {}), breadcrumbs(crumbs), ...(rating ? [rating] : [])], content: { h1: fixed.title, lead: fixed.description, links: [...(latest.length ? ([['Stories we are following', storyLinks(latest)]] as [string, Link[]][]) : []), ['Sections', sectionLinks]] } }
  }

  /* A club's page on the sport desk (/sport/club/<competition>/<club>): our own page, worked out from
     league data, so indexable with itself as canonical, but only for a club the stored table lists.
     Any other name at this address is "not found" and stays out of search results. Not in the sitemap. */
  if (first === 'sport' && second === 'club') {
    if (!third || !fourth || path.split('/').length !== 5) return notFound()
    const board = await sportBoard().catch(() => null)
    const comp = board?.competitions.find((c) => clubSlug(c.name) === third)
    const row = comp?.table.rows.find((r) => clubSlug(r.team) === fourth)
    if (!comp || !row) return notFound()
    const seo = clubSeo(row.team, comp.name, comp.source)
    const crumbs: Crumb[] = [['Home', '/'], ['Sport news', '/sport'], [row.team, path]]
    const rate = comp.sport === 'basketball' || comp.sport === 'american-football' || comp.sport === 'baseball'
    const group = row.group ? comp.table.rows.filter((r) => r.group === row.group) : comp.table.rows
    const stands = `${row.team} stand ${row.pos} of ${group.length} in the ${comp.name}${row.group ? ` (${row.group})` : ''}${comp.table.computed ? ', in a table worked out from results' : ''}: ${rate ? `won ${row.w}, lost ${row.l}` : `${row.pts} points from ${row.p} games, won ${row.w}, drawn ${row.d}, lost ${row.l}, goals ${row.gf}–${row.ga}`}.`
    const others: Link[] = group.filter((r) => r.team !== row.team).map((r) => ({ h: r.team, url: `/sport/club/${third}/${clubSlug(r.team)}` }))
    return {
      ...base,
      seo,
      crumbs,
      jsonld: [{ ...webPage(seo, path), ...(comp.table.fetchedAt ? { dateModified: comp.table.fetchedAt } : {}), about: { '@type': 'SportsTeam', name: row.team } }, breadcrumbs(crumbs)],
      content: { h1: seo.title, lead: seo.description, paras: [[`The ${comp.name} table`, `${stands} Data: ${comp.credit.name}${comp.table.fetchedAt ? `, table updated ${comp.table.fetchedAt.slice(0, 10)}` : ''}.`]], links: [[`Other ${comp.name} ${comp.sport === 'football' ? 'clubs' : 'teams'}`, others], ['Sections', sectionLinks]] },
    }
  }

  /* The style desks' record pages: an ingredient, the ingredient list, a product, a museum object (style/seo.ts) */
  const styled = await stylePage(first, second, third, fourth).catch(() => null)
  if (styled) return styled === 'none' ? notFound() : { ...base, ...styled, jsonld: styled.seo.noindex ? [] : [webPage(styled.seo, path), breadcrumbs(styled.crumbs)] }

  /* A section */
  const section = cats.find((c) => c.id === first)
  if (section && !second) {
    const [rows, web] = await Promise.all([stories('AND $1 = ANY(cats)', [section.id], 30), webLinks(section.id, 20)])
    const seo: PageSeo = SECTION_SEO[section.id] ?? { title: `${section.name} news today`, description: section.blurb, keywords: [`${section.name} news`] }
    const topical = [...new Set(rows.flatMap((r) => [r.data.sub, ...(r.data.countries ?? []).map((c: string) => getCountry(c).name)]).filter((t) => t && t !== 'International'))].slice(0, 14) as string[]
    const crumbs: Crumb[] = [['Home', '/'], [`${section.name} news`, path]]
    return {
      ...base,
      seo: { ...seo, keywords: [...seo.keywords, ...topical] },
      image: rows[0] && storyImage(rows[0]) ? { url: abs(storyImage(rows[0])!.src), alt: storyImage(rows[0])!.alt } : defaultImage(),
      crumbs,
      jsonld: [{ ...webPage(seo, path), '@type': 'CollectionPage', ...(rows.length ? { mainEntity: itemList(rows) } : {}) }, breadcrumbs(crumbs)],
      content: { h1: seo.title, lead: seo.description, links: [[`Latest ${section.name} stories`, storyLinks(rows)], [`${WEB_LABEL.replace('headlines', `${section.name} headlines`)}`, web.links], ['Other sections', sectionLinks.filter((l) => l.url !== path)]] },
    }
  }
  return notFound()
}

const page = (raw: string) => {
  // The key is the address exactly as asked (not lower-cased): /story/MY-SLUG, which is not a page,
  // must not be cached as the answer for /story/my-slug (a "not found, noindex" served for the real story).
  const path = raw.split('?')[0]
  if (path.length > 300) return cached('content', 'seo:<too-long>', 120, () => describe('/__too_long__'))
  const key = path + (raw.endsWith('?c') ? '?c' : raw.includes('?') ? '?' : '')
  return cached('content', `seo:${key}`, 120, () => describe(raw))
}

/**
 * Reference-manager tags (Zotero, Mendeley, Google Scholar-style readers): Highwire Press and
 * Dublin Core. For a headline from another outlet they describe the outlet's original article.
 */
function citeTags(p: Page): string[] {
  const c = p.cite
  if (!c) return []
  const m = (name: string, content: string | null | undefined) => (content ? `<meta name="${name}" content="${esc(content)}" />` : '')
  return [
    m('citation_title', c.title),
    ...c.authors.map((a) => m('citation_author', a)),
    m('citation_publication_date', highwireDate(c.date)),
    m('citation_online_date', highwireDate(c.online ?? c.date)),
    m('citation_publisher', c.publisher),
    m('citation_journal_title', c.publisher),
    m('citation_public_url', c.url),
    m('citation_language', c.lang ?? null),
    m('DC.title', c.title),
    ...c.authors.map((a) => m('DC.creator', a)),
    m('DC.date', c.date ? c.date.slice(0, 10) : null),
    m('DC.publisher', c.publisher),
    m('DC.identifier', c.url),
    m('DC.type', 'Text'),
    m('DC.language', c.lang ?? null),
  ].filter(Boolean)
}

/** The tags for <head>. */
export async function headHtml(raw: string): Promise<string> {
  const p = await page(raw)
  const title = p.path === '/' ? p.seo.title : withSite(p.seo.title)
  const url = abs(p.path)
  const keywords = keywordList(p.seo.keywords, p.path === '/' ? [] : [], SITE_KEYWORDS)
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(p.seo.description)}" />`,
    `<meta name="keywords" content="${esc(keywords)}" />`,
    p.article ? `<meta name="news_keywords" content="${esc(p.article.tags.slice(0, 10).join(', '))}" />` : '',
    `<meta name="robots" content="${p.seo.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'}" />`,
    `<meta name="author" content="${esc(SITE_NAME)}" />`,
    // Site ownership for Google Search Console and Bing Webmaster Tools (GOOGLE_SITE_VERIFICATION, BING_SITE_VERIFICATION).
    config.seo.googleVerification ? `<meta name="google-site-verification" content="${esc(config.seo.googleVerification)}" />` : '',
    config.seo.bingVerification ? `<meta name="msvalidate.01" content="${esc(config.seo.bingVerification)}" />` : '',
    `<meta name="publisher" content="${esc(PUBLISHER)}" />`,
    // The English address is the one to index: translated addresses show the same text until the reader's browser translates it.
    p.canonical ? `<link rel="canonical" href="${esc(p.canonical)}" data-locale />` : p.seo.noindex ? '' : `<link rel="canonical" href="${esc(url)}" data-locale />`,
    `<link rel="alternate" type="application/rss+xml" title="${esc(SITE_NAME)}: latest stories" href="${esc(abs('/feed.xml'))}" />`,
    `<meta property="og:site_name" content="${esc(SITE_NAME)}" />`,
    `<meta property="og:locale" content="en_GB" />`,
    `<meta property="og:type" content="${p.ogType ?? p.type}" />`,
    `<meta property="og:title" content="${esc(p.seo.title)}" />`,
    `<meta property="og:description" content="${esc(p.seo.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(p.image.url)}" />`,
    adsenseClient() ? `<meta name="google-adsense-account" content="${adsenseClient()}" />` : '',
    p.image.width ? `<meta property="og:image:width" content="${p.image.width}" /><meta property="og:image:height" content="${p.image.height}" />` : '',
    `<meta property="og:image:alt" content="${esc(p.image.alt)}" />`,
    ...(p.article
      ? [
          `<meta property="article:published_time" content="${esc(p.article.published)}" />`,
          `<meta property="article:modified_time" content="${esc(p.article.modified)}" />`,
          `<meta property="article:section" content="${esc(p.article.section)}" />`,
          `<meta property="article:publisher" content="${esc(siteUrl())}" />`,
          ...p.article.tags.slice(0, 8).map((t) => `<meta property="article:tag" content="${esc(t)}" />`),
        ]
      : []),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(p.seo.title)}" />`,
    `<meta name="twitter:description" content="${esc(p.seo.description)}" />`,
    `<meta name="twitter:image" content="${esc(p.image.url)}" />`,
    `<meta name="twitter:image:alt" content="${esc(p.image.alt)}" />`,
    ...citeTags(p),
    ...p.jsonld.map((j) => `<script type="application/ld+json" data-seo>${json(j)}</script>`),
  ]
  return tags.filter(Boolean).join('\n    ')
}

/** The page's content as plain HTML, shown only where scripts do not run. */
export async function bodyHtml(raw: string): Promise<string> {
  const p = await page(raw)
  const c = p.content
  const a = (l: Link) => `<li>${webLink(l.url) ? `<a href="${esc(l.url)}">${esc(l.h)}</a>` : esc(l.h)}${l.note ? `: ${esc(l.note)}` : ''}</li>`
  return [
    '<noscript>',
    '<div style="max-width:760px;margin:0 auto;padding:32px 20px;background:#fff;color:#0e1424;font:17px/1.6 system-ui,sans-serif">',
    `<p><a href="/"><strong>${esc(SITE_NAME)}</strong></a>: ${esc(TAGLINE)}</p>`,
    p.crumbs.length > 1 ? `<nav aria-label="Breadcrumb"><p>${p.crumbs.map(([name, path], i) => (i === p.crumbs.length - 1 ? esc(name) : `<a href="${esc(path)}">${esc(name)}</a>`)).join(' › ')}</p></nav>` : '',
    p.article ? '<article>' : '<main>',
    `<h1>${esc(c.h1)}</h1>`,
    c.lead ? `<p><strong>${esc(c.lead)}</strong></p>` : '',
    p.article ? `<p><time datetime="${esc(p.article.published)}">${esc(p.article.published)}</time> · ${esc(p.article.section)}</p>` : '',
    p.type === 'article' && p.image.url !== abs(DEFAULT_IMAGE) ? `<p><img src="${esc(p.image.url)}" alt="${esc(p.image.alt)}" style="max-width:100%;height:auto" loading="lazy" /></p>` : '',
    ...(c.paras ?? []).map(([label, text]) => `<h2>${esc(label)}</h2><p>${esc(text)}</p>`),
    ...(c.lists ?? []).filter(([, items]) => items.length).map(([label, items]) => `<h2>${esc(label)}</h2><ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`),
    p.article ? '</article>' : '</main>',
    ...(c.links ?? []).filter(([, items]) => items.length).map(([label, items]) => `<nav aria-label="${esc(label)}"><h2>${esc(label)}</h2><ul>${items.map(a).join('')}</ul></nav>`),
    '<p>The full site, with live updates, video and search, needs JavaScript turned on.</p>',
    '</div>',
    '</noscript>',
  ]
    .filter(Boolean)
    .join('\n')
}

/* ---------- robots.txt, sitemaps, feed ---------- */

/**
 * The API's read-only answers that a page needs to draw itself. Search engines that run scripts
 * (Google, Bing) fetch them while rendering, and obey robots.txt when they do: with all of /api/
 * closed the page they render has no edition and no headlines. Every /api/ response carries
 * "X-Robots-Tag: noindex" (deploy/nginx.site.conf.template), so none of these turns up as a
 * search result. Searches and anything a reader writes or owns stay closed.
 */
const RENDER_API = ['bootstrap', 'timeline', 'headlines', 'trends', 'web-trends', 'polls/current', 'sport', 'video', 'style', 'reviews/summary']

export function robotsTxt() {
  return [
    '# MirrorActu. News pages are open to every search engine.',
    'User-agent: *',
    'Allow: /',
    '# Not pages: the API, and pages private to one reader.',
    'Disallow: /api/',
    '# Read-only data the pages are drawn from, so a search engine that runs scripts sees the page as readers do.',
    ...RENDER_API.map((p) => `Allow: /api/v1/${p}`),
    'Disallow: /api/v1/headlines/search',
    // One headline's own data: its pages are not indexed, and reading one can make us fetch the outlet's page (a daily budget).
    'Disallow: /api/v1/headlines/item/',
    'Disallow: /saved',
    'Disallow: /account',
    'Disallow: /admin',
    'Disallow: /newsletter/',
    'Disallow: /search?',
    '',
    `Sitemap: ${abs('/sitemap.xml')}`,
    `Sitemap: ${abs('/news-sitemap.xml')}`,
    '',
  ].join('\n')
}

export const sitemap = () =>
  cached('content', 'seo:sitemap', 300, async () => {
    const rows = await stories('', [], 5000)
    const cats = await categories()
    // A page changes when our newest story does or when its headlines from other outlets were last
    // refreshed (the page shows those too), whichever is later.
    const fetched = new Map(
      (await q<{ key: string; at: Date }>("SELECT key, fetched_at AS at FROM headline_lists WHERE fetched_at IS NOT NULL AND jsonb_array_length(items) > 0").catch(() => [])).map((r) => [r.key, new Date(r.at).toISOString()])
    )
    const later = (...d: (string | undefined)[]) => d.filter((x): x is string => !!x).sort((a, b) => Date.parse(b) - Date.parse(a))[0]
    // The Video desk is listed only while it has videos to show.
    const hasVideo = await videoListed()
    const anyList = later(...fetched.values())
    const newestStory = rows[0] ? published(rows[0]) : undefined
    const newest = later(newestStory, fetched.get('ed:INT') ?? anyList)
    const url = (path: string, lastmod?: string, image?: { src: string; alt: string } | null) =>
      `  <url><loc>${xml(abs(path))}</loc>${lastmod ? `<lastmod>${xml(lastmod)}</lastmod>` : ''}${image ? `<image:image><image:loc>${xml(abs(image.src))}</image:loc></image:image>` : ''}</url>`
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
      url('/', newest),
      ...cats.map((c) => {
        const own = rows.find((r) => (r.data.cats ?? []).includes(c.id))
        return url(`/${c.id}`, later(own ? published(own) : undefined, fetched.get(`desk:${c.id}`)))
      }),
      ...Object.entries(STATIC_PAGES).filter(([p, s]) => !s.noindex && p !== '/search' && (config.offersEnabled || p !== '/offers') && (hasVideo || (p !== '/video' && p !== '/watch'))).map(([p]) => url(p, ['/trends', '/brief', '/live', '/coming-up'].includes(p) ? newest : undefined)),
      // Advertiser offers only when they are switched on (OFFERS_ENABLED).
      ...(config.offersEnabled ? OFFER_CATEGORIES.map((c) => url(`/offers/${c.id}`)) : []),
      ...(config.offersEnabled ? ADVERTISERS.flatMap((a) => a.offers.map((o) => url(`/offers/${a.category}/${o.id}`, undefined, o.image))) : []),
      ...rows.map((r) => url(storyUrl(r), modified(r), storyImage(r))),
      '</urlset>',
      '',
    ].join('\n')
  })

/** Google News reads this one: only stories from the last two days, as it asks. */
export const newsSitemap = () =>
  cached('content', 'seo:news-sitemap', 300, async () => {
    const rows = await stories("AND story_date >= current_date - 2", [], 1000)
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">',
      ...rows.map((r) => `  <url><loc>${xml(abs(storyUrl(r)))}</loc><news:news><news:publication><news:name>${xml(SITE_NAME)}</news:name><news:language>en</news:language></news:publication><news:publication_date>${xml(published(r))}</news:publication_date><news:title>${xml(r.data.h)}</news:title></news:news></url>`),
      '</urlset>',
      '',
    ].join('\n')
  })

export const feed = () =>
  cached('content', 'seo:feed', 300, async () => {
    const rows = await stories('', [], 40)
    const date = (r: StoryRow) => new Date(`${published(r)}T00:00:00Z`).toUTCString()
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
      '<channel>',
      `<title>${xml(SITE_NAME)}: latest stories</title>`,
      `<link>${xml(siteUrl())}</link>`,
      `<description>${xml(DEFAULT_DESCRIPTION)}</description>`,
      '<language>en</language>',
      `<atom:link href="${xml(abs('/feed.xml'))}" rel="self" type="application/rss+xml" />`,
      rows[0] ? `<lastBuildDate>${date(rows[0])}</lastBuildDate>` : '',
      ...rows.map((r) => `<item><title>${xml(r.data.h)}</title><link>${xml(abs(storyUrl(r)))}</link><guid isPermaLink="true">${xml(abs(storyUrl(r)))}</guid><pubDate>${date(r)}</pubDate>${(r.data.cats ?? []).map((c: string) => `<category>${xml(cap(c))}</category>`).join('')}<description>${xml(`${r.data.st} ${r.data.what}`)}</description></item>`),
      '</channel>',
      '</rss>',
      '',
    ].join('\n')
  })
