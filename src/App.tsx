import React, { Suspense, lazy, useState } from 'react'
import { LazyMotion } from 'framer-motion'
import { Route, Routes } from 'react-router-dom'

import { Layout } from '@/components/layout/Layout'
import { PreviewContext, PreviewState } from '@/lib/preview'
import { OFFERS } from '@/lib/features'
import { localeFromPath } from '@/lib/translate'
import { CATEGORIES } from '@/data'
import { editionCode } from '@/lib/edition'
import { headlineItemPath, headlinesPath, warm } from '@/live/headlines'
import { warmSport } from '@/live/sport'
import { warmWebTrends } from '@/live/webTrends'

/**
 * Every page, the front page included, is a chunk of its own, loaded when first visited. The page
 * a reader arrives on is fetched straight away: index.html asks for its files alongside the main
 * bundle (vite.config.ts, routePreload) and the `pageFor` call below starts loading it while the
 * edition is still on its way, so by the first render it is usually there and is drawn at once,
 * without a skeleton in between.
 */
const page = <T extends string>(load: () => Promise<Record<T, React.ComponentType>>, name: T) => {
  let ready: React.ComponentType | undefined
  const preload = (): Promise<React.ComponentType> => load().then((m) => (ready = m[name] as React.ComponentType))
  const Lazy = lazy(() => preload().then((c) => ({ default: c })))
  function Page() {
    // Decided once per visit to the page, so it never switches between the two and remounts.
    const [Ready] = useState(() => ready)
    return Ready ? <Ready /> : <Lazy />
  }
  return Object.assign(Page, { preload })
}

const HomePage = page(() => import('@/pages/HomePage'), 'HomePage')
const StoryPage = page(() => import('@/pages/StoryPage'), 'StoryPage')
const SectionPage = page(() => import('@/pages/SectionPage'), 'SectionPage')
const BriefPage = page(() => import('@/pages/BriefPage'), 'BriefPage')
const AgendaPage = page(() => import('@/pages/AgendaPage'), 'AgendaPage')
const LivePage = page(() => import('@/pages/LivePage'), 'LivePage')
const SavedPage = page(() => import('@/pages/SavedPage'), 'SavedPage')
const ForYouPage = page(() => import('@/pages/ForYouPage'), 'ForYouPage')
const StandardsPage = page(() => import('@/pages/StandardsPage'), 'StandardsPage')
const OffersPage = page(() => import('@/pages/OffersPage'), 'OffersPage')
const OfferPage = page(() => import('@/pages/OffersPage'), 'OfferPage')
const FlightsPage = page(() => import('@/pages/FlightsPage'), 'FlightsPage')
// Broadcasters' latest videos, played from YouTube (not our reporting). Absent without videos to show.
const VideoPage = page(() => import('@/pages/VideoPage'), 'VideoPage')
// Watch: the edition's news videos one to a screen
const WatchPage = page(() => import('@/pages/WatchPage'), 'WatchPage')
const TrendsPage = page(() => import('@/pages/TrendsPage'), 'TrendsPage')
const SearchPage = page(() => import('@/pages/SearchPage'), 'SearchPage')
// Other outlets' headlines, each on a page of its own (not our reporting).
const NewsPage = page(() => import('@/pages/NewsPage'), 'NewsPage')
// One club's season, opened from the league table on the sport desk.
const ClubPage = page(() => import('@/pages/ClubPage'), 'ClubPage')
// The dashboard is compiled in only for the admin build and for local development. In the
// public site build this is `null`, the import is removed, and none of its code is shipped.
const AdminApp = import.meta.env.VITE_APP_TARGET !== 'site' ? page(() => import('@/admin/AdminApp'), 'AdminApp') : null
const ADMIN_ONLY = import.meta.env.VITE_APP_TARGET === 'admin'
const NewsletterPage = page(() => import('@/pages/NewsletterPage'), 'NewsletterPage')
const LegalPage = page(() => import('@/pages/LegalPage'), 'LegalPage')
const NotFoundPage = page(() => import('@/pages/NotFoundPage'), 'NotFoundPage')
// Reader accounts and comments
const AccountPage = page(() => import('@/pages/AccountPage'), 'AccountPage')
const CommunityPage = page(() => import('@/pages/CommunityPage'), 'CommunityPage')
// The style desks' record pages: an ingredient, the ingredient list, a product, a museum object
const IngredientsPage = page(() => import('@/pages/StylePages'), 'IngredientsPage')
const IngredientPage = page(() => import('@/pages/StylePages'), 'IngredientPage')
const ProductPage = page(() => import('@/pages/StylePages'), 'ProductPage')
const ObjectPage = page(() => import('@/pages/StylePages'), 'ObjectPage')
// Readers' ratings and reviews of MirrorActu itself
const ReviewsPage = page(() => import('@/pages/ReviewsPage'), 'ReviewsPage')

/** The page for an address (without its language prefix), as the route table below picks it. */
function pageFor(path: string) {
  const [first = '', second] = path.split('/').filter(Boolean)
  if (!first) return HomePage
  const fixed: Record<string, { preload: () => Promise<unknown> }> = {
    story: StoryPage, news: NewsPage, search: SearchPage, live: LivePage, trends: TrendsPage, brief: BriefPage,
    'coming-up': AgendaPage, saved: SavedPage, 'for-you': ForYouPage, 'how-we-work': StandardsPage, legal: LegalPage, flights: FlightsPage, video: VideoPage, watch: WatchPage, account: AccountPage, community: CommunityPage, reviews: ReviewsPage,
  }
  if (fixed[first]) return fixed[first]
  if (first === 'newsletter' && second) return NewsletterPage
  if (first === 'sport' && second === 'club') return ClubPage
  return second ? null : SectionPage
}
/** The headlines the arrival page draws first, asked for alongside the edition (see warm in live/headlines.ts). */
function warmFor(path: string): Promise<void>[] {
  const [first = '', second] = path.split('/').filter(Boolean)
  const edition = () => headlinesPath(editionCode(), undefined, 25)
  if (!first) return [warm(edition()), warmWebTrends(editionCode())]
  if (first === 'news') {
    const item = headlineItemPath(second)
    return item ? [warm(item)] : []
  }
  if (first === 'search') return [warm(edition()), warm('/headlines/desks')]
  if (first === 'sport' && second === 'club') return [warmSport()]
  if (!second && CATEGORIES.some((c) => c.id === first)) return [warm(headlinesPath(editionCode(), first, first === 'africa' ? 80 : 25)), ...(first === 'sport' ? [warmSport()] : [])]
  return []
}

/** The longest the first render waits for the arrival page's code and headlines (they usually come with the edition). */
const WARM_WAIT_MS = 800

// Start loading the page the reader arrived on now, not when React first draws it, and hold the
// first render (main.tsx renders once this module has run) until its code and headlines are in, or briefly
// at most: a page drawn without them would draw again, and jump, a moment later.
if (!ADMIN_ONLY) {
  const { rest } = localeFromPath()
  const pending: Promise<unknown>[] = [...warmFor(rest), pageFor(rest)?.preload().catch(() => {}) ?? Promise.resolve()]
  await Promise.race([Promise.all(pending), new Promise((done) => window.setTimeout(done, WARM_WAIT_MS))])
}

// The animation engine (lib/motionFeatures.ts) arrives after the page's own code: see there.
const motionFeatures = () => import('@/lib/motionFeatures').then((m) => m.default)

/**
 * MirrorActu route table. Mount inside any router:
 * <BrowserRouter><App /></BrowserRouter> in production, MemoryRouter in previews.
 */
export function App({ preview = 'live' }: { preview?: PreviewState }) {
  return (
    <PreviewContext.Provider value={preview}>
      <LazyMotion features={motionFeatures}>
      <Routes>
        {/* The staff dashboard has its own shell: no masthead, adverts or reader popups.
            Admin build: it is the whole app, at the root. Development: it sits under /admin.
            Public site build: there is no dashboard route at all. */}
        {AdminApp && ADMIN_ONLY && (
          <>
            <Route index element={<Suspense fallback={null}><AdminApp /></Suspense>} />
            <Route path=":tab" element={<Suspense fallback={null}><AdminApp /></Suspense>} />
            <Route path="*" element={<Suspense fallback={null}><AdminApp /></Suspense>} />
          </>
        )}
        {AdminApp && !ADMIN_ONLY && (
          <>
            <Route path="admin" element={<Suspense fallback={null}><AdminApp /></Suspense>} />
            <Route path="admin/:tab" element={<Suspense fallback={null}><AdminApp /></Suspense>} />
          </>
        )}
        {!ADMIN_ONLY && (
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="story/:storyId" element={<StoryPage />} />
          <Route path="brief" element={<BriefPage />} />
          <Route path="coming-up" element={<AgendaPage />} />
          <Route path="live" element={<LivePage />} />
          <Route path="saved" element={<SavedPage />} />
          <Route path="for-you" element={<ForYouPage />} />
          <Route path="how-we-work" element={<StandardsPage />} />
          <Route path="trends" element={<TrendsPage />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="news/:itemId" element={<NewsPage />} />
          <Route path="legal" element={<LegalPage />} />
          <Route path="newsletter" element={<NewsletterPage />} />
          <Route path="newsletter/:action" element={<NewsletterPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="account/:action" element={<AccountPage />} />
          <Route path="community" element={<CommunityPage />} />
          <Route path="reviews" element={<ReviewsPage />} />
          <Route path="video" element={<VideoPage />} />
          <Route path="watch" element={<WatchPage />} />
          <Route path="watch/:videoId" element={<WatchPage />} />
          {/* Advertiser offers only when switched on (VITE_HOUSE_ADS, see lib/features.ts). */}
          {/* Live flight data, not advertising: on whether or not the offers pages are. */}
          <Route path="flights" element={<FlightsPage />} />
          {OFFERS && <Route path="offers" element={<OffersPage />} />}
          {OFFERS && <Route path="offers/:category" element={<OffersPage />} />}
          {OFFERS && <Route path="offers/:category/:offerId" element={<OfferPage />} />}
          <Route path="beauty/ingredients" element={<IngredientsPage />} />
          <Route path="beauty/ingredient/:slug" element={<IngredientPage />} />
          <Route path="beauty/product/:code" element={<ProductPage />} />
          <Route path=":sectionId/object/:objectId" element={<ObjectPage />} />
          <Route path="sport/club/:comp/:team" element={<ClubPage />} />
          <Route path=":sectionId" element={<SectionPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        )}
      </Routes>
      </LazyMotion>
    </PreviewContext.Provider>
  )
}
