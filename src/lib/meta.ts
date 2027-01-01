/**
 * Page titles and share details, kept in step with the route. Each page gets its own browser
 * tab title, description, and the tags social networks and messaging apps read when a link is
 * shared (Open Graph and Twitter cards).
 *
 * In production the same details are already in the page when it arrives (the web server asks
 * the API for them: server/src/seo.ts), so search engines and messaging apps see them without
 * running any script. This file keeps them right as a reader moves from page to page.
 */
import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

import { getCategory, resolveStory } from '@/data'
import { getCountry } from '@/data/geo'
import { storyMedia } from '@/data/media'
import { OFFER_CATEGORIES, findOffer } from '@/data/offers'
import { CLUB_PAGE, DEFAULT_DESCRIPTION, DEFAULT_IMAGE, HOME_KEYWORDS, HOME_TITLE, NOT_FOUND, SECTION_SEO, SITE_KEYWORDS, SITE_NAME, STATIC_PAGES, clip, keywordList, withSite } from '@/data/seo'

const SITE = SITE_NAME

export type PageMeta = { title: string; description: string; image: string; type: 'website' | 'article'; heading: string; keywords: string[]; noindex?: boolean }

/**
 * Work out the title, description and keywords for an address (without its language prefix).
 * The wording for fixed pages and sections is in src/data/seo.ts, shared with the API, which
 * writes the same details into the page before it is sent (server/src/seo.ts).
 */
export function metaFor(pathname: string, search = ''): PageMeta {
  const page = (heading: string, description = DEFAULT_DESCRIPTION, image = DEFAULT_IMAGE, type: PageMeta['type'] = 'website', keywords: string[] = [], noindex = false): PageMeta => ({ title: withSite(heading), description, image, type, heading, keywords, noindex })
  if (pathname === '/') return { title: HOME_TITLE, description: DEFAULT_DESCRIPTION, image: DEFAULT_IMAGE, type: 'website', heading: 'Front page', keywords: HOME_KEYWORDS }

  const [, first, second, third] = pathname.split('/')
  if (first === 'story') {
    const { story } = resolveStory(second)
    if (!story) return page('Story not found', NOT_FOUND.description, DEFAULT_IMAGE, 'website', [], true)
    const places = ((story as { countries?: string[] }).countries ?? []).map((c) => getCountry(c).name).filter((n) => n !== 'International')
    // A comment's permalink (?c=<id>) is the same story: never indexed (server/src/seo.ts says the same).
    const permalink = /[?&]c=\d/.test(search)
    return page(story.h, clip(`${story.st} ${story.what}`), storyMedia(story.id)?.src ?? DEFAULT_IMAGE, 'article', [story.sub, ...(story.tags ?? '').split(/\s+/), ...places, ...story.cats.map((c) => `${c.charAt(0).toUpperCase()}${c.slice(1)} news`)].filter((t) => t && t.length > 1), permalink)
  }
  // Another outlet's headline (/news/:id): never indexed. The page sets its own title once loaded, and names the outlet's article as canonical.
  if (first === 'news' && second && !third) return page('Headline from another outlet', 'A headline and short summary from another outlet, with a link to the original. Not MirrorActu reporting.', DEFAULT_IMAGE, 'website', [], true)
  if (first === 'offers' && second) {
    const found = findOffer(second, third)
    if (found) return page(`${found.offer.title}, from ${found.advertiser.name}`, clip(`Advertiser offer from ${found.advertiser.name}: ${found.offer.detail} ${found.offer.about}`), found.offer.image.src, 'website', [found.offer.title, found.advertiser.name])
    const cat = OFFER_CATEGORIES.find((c) => c.id === second)
    if (cat && !third) return page(`${cat.name} offers from our advertisers`, `${cat.blurb} Advertising, clearly labelled and kept apart from the newsroom.`, DEFAULT_IMAGE, 'website', [`${cat.name.toLowerCase()} offers`, `${cat.name.toLowerCase()} deals`])
    return page(NOT_FOUND.title, NOT_FOUND.description, DEFAULT_IMAGE, 'website', [], true)
  }
  if (first === 'search') {
    const q = new URLSearchParams(search).get('q')
    if (q) return page(`“${q}”: search results`, `MirrorActu stories, videos and dates matching “${q}”.`, DEFAULT_IMAGE, 'website', [], true)
  }
  if (first === 'newsletter' && second) return page(second === 'unsubscribe' ? 'Unsubscribe from the morning email' : 'Your morning email', 'Confirm or stop the MirrorActu morning email.', DEFAULT_IMAGE, 'website', [], true)
  if (first === 'account' && second) return page('Your account', 'Sign in to MirrorActu or finish setting up your account.', DEFAULT_IMAGE, 'website', [], true)
  // One video on the Watch feed (/watch/:videoId): the page sets its own title once it is on screen; the server writes the video's own for link previews.
  if (first === 'watch' && second && !third) return page('A news video', 'A news broadcaster’s own video, played in YouTube’s player. Not MirrorActu reporting.', DEFAULT_IMAGE, 'website', [], true)
  const fixed = STATIC_PAGES[`/${first}`]
  if (fixed && !second) return page(fixed.title, fixed.description, DEFAULT_IMAGE, 'website', fixed.keywords, fixed.noindex)
  // The style desks' record pages (src/pages/StylePages.tsx): each sets its own title once its record is in.
  if (first === 'beauty' && second === 'ingredients' && !third) return page('Cosmetic ingredients: what each does, and how many products list it', 'The ingredients most often printed on cosmetics’ labels: what each is used for and how many products list it, from Open Beauty Facts. Search them, or browse by function.', DEFAULT_IMAGE, 'website', ['cosmetic ingredients', 'INCI list', 'skincare ingredients', 'what is in cosmetics'])
  if (first === 'beauty' && second === 'ingredient' && third) return page('A cosmetic ingredient', 'What a cosmetic ingredient is and what it does in a product, with its registry numbers, from Open Beauty Facts and Wikipedia.')
  if (first === 'beauty' && second === 'product' && third) return page('A product’s label', 'A cosmetic product’s ingredient list, in the order its label prints it, as recorded in Open Beauty Facts.', DEFAULT_IMAGE, 'website', [], true)
  if (second === 'object' && third && ['fashion', 'lifestyle', 'beauty'].includes(first)) return page('From the archive', 'An object from The Met’s Open Access collection, as the museum records it.')
  // A club's page (src/pages/ClubPage.tsx): it sets its own title, and allows indexing, once the scoreboard confirms the club.
  if (first === 'sport' && second === 'club' && third && pathname.split('/')[4]) return page(CLUB_PAGE.title, CLUB_PAGE.description, DEFAULT_IMAGE, 'website', [], true)
  const section = getCategory(first)
  if (section && !second) {
    const seo = SECTION_SEO[section.id]
    return page(seo?.title ?? `${section.name} news today`, seo?.description ?? section.blurb, DEFAULT_IMAGE, 'website', seo?.keywords ?? [`${section.name} news`])
  }
  return page(NOT_FOUND.title, NOT_FOUND.description, DEFAULT_IMAGE, 'website', [], true)
}

function setTag(selector: string, create: () => HTMLElement, attr: string, value: string) {
  let el = document.head.querySelector<HTMLElement>(selector)
  if (!el) {
    el = create()
    document.head.appendChild(el)
  }
  el.setAttribute(attr, value)
}
const metaName = (name: string, content: string) => setTag(`meta[name="${name}"]`, () => Object.assign(document.createElement('meta'), { name }), 'content', content)
const metaProp = (property: string, content: string) =>
  setTag(`meta[property="${property}"]`, () => {
    const m = document.createElement('meta')
    m.setAttribute('property', property)
    return m
  }, 'content', content)

/** Keep the document head in step with the current route. Call once, in the layout. */
export function usePageMeta() {
  const { pathname, search } = useLocation()
  const first = useRef(pathname + search)
  useEffect(() => {
    const m = metaFor(pathname, search)
    // Shared links point at the English address: it is the one every reader and crawler can open as written.
    const url = location.origin + pathname
    const image = location.origin + m.image
    // Structured data and article tags written for the page that was first loaded do not describe this one.
    if (first.current !== pathname + search) document.head.querySelectorAll('script[data-seo], meta[property^="article:"], meta[name="news_keywords"], meta[property="og:image:width"], meta[property="og:image:height"], meta[property="og:image:alt"], meta[name="twitter:image:alt"]').forEach((el) => el.remove())
    document.title = m.title
    metaName('description', m.description)
    metaName('keywords', keywordList(m.keywords, SITE_KEYWORDS))
    metaName('robots', m.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1')
    metaProp('og:site_name', SITE)
    metaProp('og:type', m.type)
    metaProp('og:title', m.heading === 'Front page' ? m.title : m.heading)
    metaProp('og:description', m.description)
    metaProp('og:url', url)
    metaProp('og:image', image)
    metaName('twitter:card', 'summary_large_image')
    metaName('twitter:title', m.heading === 'Front page' ? m.title : m.heading)
    metaName('twitter:description', m.description)
    metaName('twitter:image', image)
  }, [pathname, search])
}
