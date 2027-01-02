import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'

import { AdInfo, SiteActions, SiteActionsContext } from '@/lib/actions'
import { dismissBoot, hasBootSplash } from '@/lib/boot'
import { usePageMeta } from '@/lib/meta'
import { useEngagement } from '@/lib/track'
import { startPwa } from '@/lib/pwa'
import { initReveal } from '@/lib/reveal'
import { useConsent } from '@/lib/consent'
import { ADSENSE_CLIENT, loadAdSense } from '@/lib/google'
import { alternateLinks, applyLocale } from '@/lib/translate'
import { usePreviewState } from '@/lib/preview'
import { useStoredValue } from '@/lib/store'
import { itemsRead, notePageView, useOtherSheets, usePromptTurn, visitCount, visitDays } from '@/lib/prompts'
import { hasRated } from '@/live/reviews'
import { AdInfoModal, AnchorAd } from '@/components/ads/AdSlot'
import { Footer } from '@/components/layout/Footer'
import { LiveAlert, LiveBar } from '@/components/live/LiveFeed'
import { BrandSplash, PageSkeleton, SkeletonKind } from '@/components/loading/Loading'
import { Masthead } from '@/components/layout/Masthead'
import { TabBar } from '@/components/layout/TabBar'
import { ConsentModal } from '@/components/overlays/ConsentModal'
import { AppStatusBars, InstallPrompt } from '@/components/overlays/AppPrompts'
import { ListenPlayer } from '@/components/listen/ListenPlayer'
import { MiniPlayer } from '@/components/video/MiniPlayer'
// Not on demand: the translation bar and language offer from the same file show on most visits.
import { EditionModal, LanguageOffer, TranslationBar } from '@/components/overlays/EditionModal'
import { useReader } from '@/lib/reader'
import { ToastProvider } from '@/components/overlays/Toast'
import { EditionNotice } from '@/components/layout/EditionNotice'
import { HOUSE_ADS, PARTNER_PROMO } from '@/lib/features'

/**
 * A modal or prompt whose code is downloaded the first time it is wanted (when `wanted` first
 * holds), not with the page: most visits never open most of them. Once loaded it stays mounted,
 * so it still animates out when it closes.
 */
function onDemand<K extends string, P extends object>(load: () => Promise<Record<K, React.ComponentType<P>>>, name: K, wanted: (props: P) => boolean) {
  const Lazy = lazy(() => load().then((m) => ({ default: m[name] })))
  function OnDemand(props: P) {
    const [used, setUsed] = useState(false)
    if (!used && wanted(props)) setUsed(true)
    return used ? <Suspense fallback={null}>{React.createElement(Lazy as unknown as React.ComponentType<P>, props)}</Suspense> : null
  }
  return Object.assign(OnDemand, { preload: load })
}

const SearchDialog = onDemand(() => import('@/components/layout/SearchDialog'), 'SearchDialog', (p) => p.open)
const NewsletterModal = onDemand(() => import('@/components/overlays/Popups'), 'NewsletterModal', (p) => p.open)
const WelcomeModal = onDemand(() => import('@/components/overlays/Popups'), 'WelcomeModal', (p) => p.open)
const CorrectionModal = onDemand(() => import('@/components/overlays/Popups'), 'CorrectionModal', (p) => p.open)
const TrendsReady = onDemand(() => import('@/components/overlays/TrendsReady'), 'TrendsReady', () => true)
const TrendsModal = onDemand(() => import('@/components/overlays/TrendsModal'), 'TrendsModal', (p) => p.open)
const HousePromo = onDemand(() => import('@/components/overlays/HousePromo'), 'HousePromo', (p) => p.enabled)
const PartnerPromo = onDemand(() => import('@/components/overlays/PartnerPromo'), 'PartnerPromo', (p) => p.enabled)
const RatePrompt = onDemand(() => import('@/components/reviews/RatePrompt'), 'RatePrompt', (p) => p.enabled)

/**
 * SPLASH_MS: how long the React splash stays up where index.html has not already drawn one.
 * ROUTE_MS: minimum time a route skeleton shows, so a fast load does not flash.
 */
const SPLASH_MS = 900
const ROUTE_MS = 420
const WELCOME_AFTER_MS = 1500
/** Today's trends offers itself on the front page to returning readers, at most once a day. */
const TRENDS_AFTER_MS = 8000
const DAY_MS = 24 * 60 * 60 * 1000
const SEARCH_PRELOAD_MS = 4000
/** Who may be asked to rate MirrorActu: see rateAllowed below. */
const RATE_DAYS = 3
const RATE_READS = 5

/** Pages that carry no advertising: the standards and legal pages. */
// '/video': the page is made of YouTube's data and player, and YouTube's terms do not allow adverts sold against that alone.
const AD_FREE = ['/how-we-work', '/legal', '/video', '/watch']
const isAdFree = (path: string) => AD_FREE.includes(path) || path.startsWith('/watch/') || path.startsWith('/offers') || path.startsWith('/newsletter')

/**
 * Shell for every route: splash, masthead, live bar, search, the page (or its skeleton), footer,
 * and every modal and popup. Components open those through `useSiteActions()`.
 */
export function Layout() {
  const preview = usePreviewState()
  usePageMeta()
  const { pathname, hash } = useLocation()
  const { reader } = useReader()
  // No pop-ups in the way of someone who came to comment: signed-in readers, the account and
  // guidelines pages, and a story opened at its comments (the sign-in link lands there).
  const quiet = !!reader || pathname.startsWith('/account') || pathname === '/community' || hash === '#comments'
  const [search, setSearch] = useState<{ open: boolean; query: string }>({ open: false, query: '' })
  const [booting, setBooting] = useState(() => !hasBootSplash())
  const [routeLoading, setRouteLoading] = useState(false)
  const [newsletter, setNewsletter] = useState(false)
  const [welcome, setWelcome] = useState(false)
  const [edition, setEdition] = useState(false)
  const [trends, setTrends] = useState(false)
  const [trendsSeen, setTrendsSeen] = useStoredValue('ma-trends-seen', '0')
  const [welcomeSeen, setWelcomeSeen] = useStoredValue('ma-welcome-seen', '')
  const [cookieSettings, setCookieSettings] = useState(false)
  const [adInfo, setAdInfo] = useState<AdInfo | null>(null)
  const [correction, setCorrection] = useState<{ open: boolean; storyTitle?: string }>({ open: false })
  const [nlSeen, setNlSeen] = useStoredValue('ma-nl-seen', '')
  const { decided: consent, allows } = useConsent()
  // Google's advert script (AdSense), for readers who allowed advertising by Google, and never started on a page kept free of adverts.
  const googleAds = !!ADSENSE_CLIENT && allows('ads') && !isAdFree(pathname)
  useEffect(() => {
    if (googleAds) loadAdSense().catch(() => {})
  }, [googleAds])
  const translationAllowed = allows('translation')
  const first = useRef(true)

  const actions = useMemo<SiteActions>(
    () => ({
      openSearch: (query = '') => setSearch({ open: true, query }),
      openNewsletter: () => setNewsletter(true),
      openWelcome: () => setWelcome(true),
      openEdition: () => setEdition(true),
      openTrends: () => setTrends(true),
      openCookieSettings: () => setCookieSettings(true),
      openAdInfo: setAdInfo,
      openCorrection: (storyTitle) => setCorrection({ open: true, storyTitle }),
    }),
    []
  )

  useEffect(() => {
    dismissBoot()
    initReveal()
    startPwa()
    const t = window.setTimeout(() => setBooting(false), SPLASH_MS)
    // Search is one tap away on every page: fetch its code once the page has settled.
    const idle = window.setTimeout(() => SearchDialog.preload().catch(() => {}), SEARCH_PRELOAD_MS)
    return () => {
      window.clearTimeout(t)
      window.clearTimeout(idle)
    }
  }, [])

  // The page follows the language in its address, once the reader has allowed translation.
  useEffect(() => applyLocale(translationAllowed), [translationAllowed])
  useEffect(() => alternateLinks(), [pathname])
  // Pages and clicks are counted only once the reader has allowed measurement.
  useEngagement(preview === 'live' && allows('measurement'))

  // Page views pace the optional prompts (src/lib/prompts.ts): none on the first of a session.
  useEffect(() => notePageView(pathname), [pathname])

  // Each navigation shows the skeleton for the incoming page while it loads.
  useEffect(() => {
    window.scrollTo(0, 0)
    setSearch((s) => ({ ...s, open: false }))
    if (first.current) {
      first.current = false
      return
    }
    setRouteLoading(true)
    const t = window.setTimeout(() => setRouteLoading(false), ROUTE_MS)
    return () => window.clearTimeout(t)
  }, [pathname])

  // Optional prompts take turns through src/lib/prompts.ts: one a session, after the privacy
  // choice, never on the first page. The welcome (choosing desks shapes the front page) and
  // today's trends are offered on the front page only, never over a story being read; trends
  // only to a returning reader, at most once a day.
  const [welcomeTurn, welcomeDone] = usePromptTurn('welcome', !welcomeSeen && consent && preview === 'live' && !quiet && pathname === '/', WELCOME_AFTER_MS)
  useEffect(() => {
    if (welcomeTurn) setWelcome(true)
  }, [welcomeTurn])

  const trendsRested = Date.now() - Number(trendsSeen) > DAY_MS
  const trendsWanted = trendsRested && consent && preview === 'live' && !quiet && pathname === '/' && visitCount() > 1
  // It offers itself only once there are trends to put in it (TrendsReady, below, finds out).
  const [hasTrends, setHasTrends] = useState(false)
  const [trendsTurn, trendsDone] = usePromptTurn('trends', trendsWanted && hasTrends, TRENDS_AFTER_MS)
  useEffect(() => {
    if (trendsTurn) setTrends(true)
  }, [trendsTurn])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')
      if (e.key === '/' && !typing) {
        e.preventDefault()
        actions.openSearch()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [actions])

  const footerForm = useRef<HTMLFormElement>(null)
  const showSplash = preview === 'splash' || (preview === 'live' && booting)
  const showSkeleton = preview === 'skeleton' || (preview === 'live' && routeLoading)
  const skeleton = <PageSkeleton kind={skeletonFor(pathname)} />
  const popupsAllowed = preview === 'live' && consent
  /** Promotions and offers that rise over the page: never while the reader is commenting (see quiet). */
  const promptsAllowed = popupsAllowed && !quiet
  /** Panels that rise from the bottom wait while one of the site's modals is open. */
  const noModal = !welcome && !newsletter && !edition && !trends
  /**
   * "How are we doing?" is for readers who know the site: back on at least three separate days,
   * or five stories and headlines opened, and never on a first visit. Signed-in readers are asked
   * too (they are the ones who can answer), but not on the pages where they came to write.
   */
  const knowsUs = visitCount() > 1 && (visitDays() >= RATE_DAYS || itemsRead() >= RATE_READS)
  const rateAllowed = popupsAllowed && noModal && knowsUs && !hasRated() && !pathname.startsWith('/account') && pathname !== '/community' && pathname !== '/reviews' && hash !== '#comments'
  /** Bottom sheets on screen: the anchored advert steps aside for them. */
  const sheets = useOtherSheets('alert')

  const headRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = headRef.current
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--head-h', `${Math.round(el.getBoundingClientRect().height)}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <ToastProvider>
      <SiteActionsContext.Provider value={actions}>
        <div className="min-h-[100dvh] bg-white pb-[calc(60px+env(safe-area-inset-bottom))] pt-[var(--safe-top)] font-display text-base text-ink lg:pb-0">
          {/* Fills the notch and status-bar area, so the page never shows through behind it as it scrolls. */}
          <div aria-hidden="true" className="fixed inset-x-0 top-0 z-[57] h-[var(--safe-top)] bg-ink" />
          {showSplash && <BrandSplash />}
          <a href="#content" className="absolute -left-[999px] top-0 z-[99] bg-signal px-3.5 py-2.5 text-ink focus:left-2 focus:top-2">
            Skip to content
          </a>
          {/* The front page and the desks keep loading headlines, so the footer cannot be reached by
              tabbing through the page: the keyboard gets a way straight to it. */}
          <a href="#site-info" className="absolute -left-[999px] top-0 z-[99] bg-signal px-3.5 py-2.5 text-ink focus:left-2 focus:top-2">
            Skip to site information
          </a>
          {/* From 1280px the whole top block stays put: the date bar, the masthead, the live bar and
              any notice. Its height is published as --head-h, and every sticky bar or column in a
              page sits under it by adding --head-x (styles/index.css, lib/head.ts). Below 1280px
              the masthead alone sticks, as before. */}
          <div ref={headRef} className="contents xl:sticky xl:top-[var(--safe-top)] xl:z-30 xl:block xl:bg-white xl:shadow-[0_10px_30px_-14px_rgba(14,20,36,.4)]">
            <Masthead onSearch={() => actions.openSearch()} onSubscribe={actions.openNewsletter} />
            <AppStatusBars />
            <LiveBar />
            <EditionNotice />
            <TranslationBar />
          </div>
          <SearchDialog
            open={search.open}
            query={search.query}
            onQueryChange={(query) => setSearch((s) => ({ ...s, query }))}
            onClose={() => setSearch((s) => ({ ...s, open: false }))}
          />
          {/* Tall enough that the footer starts below the screen: a page still loading its content
              would otherwise show the footer first and then push it away. */}
          <main id="content" tabIndex={-1} className="min-h-[92vh] outline-none" aria-busy={showSkeleton}>
            {/* Pages are code-split: Suspense shows the same skeleton while a page's code downloads. */}
            {showSkeleton ? (
              skeleton
            ) : (
              <Suspense fallback={skeleton}>
                {/* A CSS fade (page-in, styles/index.css), so the page shows before the animation code
                    has loaded. Opacity only: a transform here would break fixed children such as the reading bar. */}
                <div key={pathname} className="page-in">
                  <Outlet />
                </div>
              </Suspense>
            )}
          </main>
          <Footer formRef={footerForm} onSearch={actions.openSearch} onTop={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />

          <NewsletterModal
            open={newsletter || preview === 'newsletter'}
            onClose={() => {
              setNewsletter(false)
              setNlSeen('1')
            }}
          />
          <WelcomeModal
            open={welcome}
            onClose={() => {
              setWelcome(false)
              setWelcomeSeen('1')
              welcomeDone()
            }}
          />
          <TrendsModal
            open={trends}
            onClose={() => {
              setTrends(false)
              setTrendsSeen(String(Date.now()))
              trendsDone()
            }}
          />
          {trendsWanted && <TrendsReady onChange={setHasTrends} />}
          <EditionModal open={edition} onClose={() => setEdition(false)} />
          <AdInfoModal ad={adInfo} onClose={() => setAdInfo(null)} />
          <CorrectionModal open={correction.open} storyTitle={correction.storyTitle} onClose={() => setCorrection((c) => ({ ...c, open: false }))} />
          {preview === 'live' && <ConsentModal settingsOpen={cookieSettings} onSettings={setCookieSettings} />}
          <AnchorAd enabled={HOUSE_ADS && popupsAllowed && !isAdFree(pathname) && sheets.length === 0} />
          <LiveAlert enabled={popupsAllowed} />
          <HousePromo enabled={promptsAllowed && noModal} />
          <LanguageOffer enabled={promptsAllowed && noModal} />
          <PartnerPromo enabled={PARTNER_PROMO && promptsAllowed && noModal && !isAdFree(pathname)} />
          <InstallPrompt enabled={promptsAllowed && noModal} />
          <RatePrompt enabled={rateAllowed} />
          {/* Room for the listening player while it is up, so the page's foot is never under it. */}
          <div aria-hidden="true" className="h-[var(--listen-h,0px)]" />
          <ListenPlayer />
          <MiniPlayer />
          <TabBar />
        </div>
      </SiteActionsContext.Provider>
    </ToastProvider>
  )
}

function skeletonFor(path: string): SkeletonKind {
  if (path === '/') return 'home'
  if (path.startsWith('/story/')) return 'story'
  if (['/brief', '/coming-up', '/live', '/saved', '/how-we-work', '/legal', '/trends', '/search', '/flights', '/reviews', '/video', '/watch'].includes(path) || path.startsWith('/watch/') || path.startsWith('/offers')) return 'page'
  return 'section'
}
