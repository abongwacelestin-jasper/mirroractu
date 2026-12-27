/**
 * The living desks: Travel, Hotels, Lifestyle, Fashion and Beauty. Site structure, not news, and
 * shared by the website (src/data/index.ts adds them after the news desks) and the API (the
 * sitemap and the pages search engines read: server/src/seo.ts). It imports nothing, so the API
 * image can carry it (the Dockerfile copies src/data).
 *
 * Each is fed the way Africa and Climate are: a GNews search in headlines' titles
 * (server/src/headlines/lists.ts, DESK_SEARCH), worldwide and in English.
 */
export type LivingDeskId = 'travel' | 'hotels' | 'lifestyle' | 'fashion' | 'beauty'

export const LIVING_DESKS: { id: LivingDeskId; name: string; blurb: string }[] = [
  { id: 'travel', name: 'Travel', blurb: 'Routes, borders, visas and the places worth the journey.' },
  { id: 'hotels', name: 'Hotels', blurb: 'Where to stay, what it costs and the business of hospitality.' },
  { id: 'lifestyle', name: 'Lifestyle', blurb: 'Food, homes, wellbeing and how people live now.' },
  { id: 'fashion', name: 'Fashion', blurb: 'Runways, designers and what people are wearing.' },
  { id: 'beauty', name: 'Beauty', blurb: 'Skin, hair, fragrance and the science in the bottle.' },
]

export const isLivingDesk = (id: string | null | undefined): id is LivingDeskId => LIVING_DESKS.some((d) => d.id === id)
