/*
 * MirrorActu service worker: makes the site installable and readable offline.
 *
 * What is saved on the device, and how it is refreshed:
 *   page shell          network first, saved copy if offline          (always the latest when online)
 *   /assets/*           saved copy first (file names change when their contents do)
 *   /media/*, fonts     saved copy first, refreshed in the background
 *   /api/v1 read calls  network first, saved copy if offline          (the last edition stays readable)
 *
 * Never saved: the staff dashboard and sign-in, anything that changes data, the live wire
 * stream, anything from Google's advertising or translation services, and anything from YouTube
 * (its player, its pictures, and the Video desk's lists of its videos). Nor any API answer
 * the server marks `private` or `no-store` (anything about one reader), nor what was searched for.
 * The page empties the saved API answers when a reader signs out (src/lib/reader.ts).
 *
 * __BUILD_ID__ is replaced when the site is built, so each deploy gets fresh caches.
 */
const BUILD = '__BUILD_ID__'
const SHELL = `ma-shell-${BUILD}`
const ASSETS = `ma-assets-${BUILD}`
const MEDIA = 'ma-media-v1'
// v2: editions cached before demo content was removed from production must not come back offline.
// v4: answers saved before private ones were left out (a reader's own review, vote, town, searches) are dropped.
const DATA = 'ma-data-v4'
const KEEP = [SHELL, ASSETS, MEDIA, DATA]
const PRECACHE = ['/', '/offline.html', '/brand/mark.svg', '/favicon.svg', '/manifest.webmanifest', '/icons/icon-192.png']
const MEDIA_MAX = 80
// Saved API answers, oldest dropped first: enough for the edition and the pages last read.
const DATA_MAX = 150
/** True when the server said this answer is for one reader only, or must not be kept. */
const personal = (response) => /\b(no-store|private)\b/i.test(response.headers.get('Cache-Control') || '')

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('ma-') && !KEEP.includes(n)).map((n) => caches.delete(n)))).then(() => self.clients.claim())
  )
})

// The page asks the waiting worker to take over when the reader taps "Refresh".
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting()
})

/**
 * Save a copy of a response. Callers pass `response.clone()`, taken before the original is
 * handed to the page: a response can only be read once, and by the time the cache has opened
 * the page has usually read it already.
 */
const put = async (cacheName, request, copy) => {
  if (!copy || copy.status !== 200 || copy.type === 'opaque') return
  if (cacheName === DATA && personal(copy)) return
  const cache = await caches.open(cacheName)
  await cache.put(request, copy)
  const max = cacheName === MEDIA ? MEDIA_MAX : cacheName === DATA ? DATA_MAX : 0
  if (max) {
    const keys = await cache.keys()
    if (keys.length > max) await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)))
  }
}

const networkFirst = async (request, cacheName, fallbackUrl) => {
  try {
    const response = await fetch(request)
    put(cacheName, request, response.clone()).catch(() => {})
    return response
  } catch {
    return (await caches.match(request)) || (fallbackUrl && (await caches.match(fallbackUrl))) || Response.error()
  }
}

const cacheFirst = async (request, cacheName, refresh) => {
  const cached = await caches.match(request)
  if (cached) {
    if (refresh) fetch(request).then((r) => put(cacheName, request, r)).catch(() => {})  // nothing else reads this one
    return cached
  }
  const response = await fetch(request)
  put(cacheName, request, response.clone()).catch(() => {})
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  // Fonts from Google Fonts are safe to keep; everything else off-site is left alone.
  if (url.origin !== location.origin) {
    if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) event.respondWith(cacheFirst(request, MEDIA, true))
    return
  }

  if (url.pathname.startsWith('/api/')) {
    // Staff pages, sign-in and the live stream are never cached. Video needs range requests.
    // Nor are answers that are personal (an email link's token, where the reader is) or internal.
    // Reader accounts too: who is signed in, their own comments and their data stay off the device.
    // Nor a reader's own review or vote, their town, or anything searched for (the words are in the address).
    // Nor the Video desk's lists: YouTube's data is shown fresh or not at all, and a video cannot play offline anyway.
    if (/\/(admin|auth|account|subscription|geo|place|seo|hooks|video)\b/.test(url.pathname) || /\/(comments\/mine|reviews\/mine|reaction|search)$/.test(url.pathname) || url.pathname.endsWith('/wire/stream')) return
    event.respondWith(networkFirst(request, DATA))
    return
  }
  if (request.headers.has('range')) return

  if (request.mode === 'navigate') {
    if (url.pathname.startsWith('/admin')) return
    // Every page is the same app shell, so the saved front page stands in for any address.
    event.respondWith(
      fetch(request)
        .then((response) => {
          put(SHELL, '/', response.clone()).catch(() => {})
          return response
        })
        .catch(async () => (await caches.match('/')) || (await caches.match('/offline.html')))
    )
    return
  }

  if (url.pathname.startsWith('/assets/')) return event.respondWith(cacheFirst(request, ASSETS, false))
  if (/^\/(media|brand|icons)\//.test(url.pathname) && !/\.(webm|mp4)$/.test(url.pathname)) return event.respondWith(cacheFirst(request, MEDIA, true))
})
