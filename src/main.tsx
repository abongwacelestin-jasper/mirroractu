/**
 * Entry point of the real website. index.html loads this file.
 * Serve with a fallback to index.html so deep links such as /story/<slug> load.
 */
// First, before any other module runs: take a sign-in token out of the address bar.
import '@/lib/signinToken'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

import '@/styles/index.css'
import { App } from '@/App'
import { Edition, hydrate } from '@/data'
import { TrendTopic, hydrateTopics } from '@/data/trends'
import { api, setApiOnline } from '@/lib/api'
import { readConsent } from '@/lib/consent'
import { DEMO } from '@/lib/demo'
import { watchForApi } from '@/lib/online'
import { startSync } from '@/lib/sync'
import { localeFromPath, redirectToPreferredLanguage } from '@/lib/translate'
import { Unreachable } from '@/components/layout/EditionNotice'

const ADMIN_ONLY = import.meta.env.VITE_APP_TARGET === 'admin'

// The language is the first part of the address (/fr/trends). The router is mounted on it,
// so every link inside the site keeps the reader in their language.
const { base } = ADMIN_ONLY ? { base: '' } : localeFromPath()

// A reader who chose another language (and allowed translation) is sent to it from any address
// that has no language in it. Nothing else runs while the browser moves there.
if (!ADMIN_ONLY && redirectToPreferredLanguage(!!readConsent()?.translation)) {
  await new Promise(() => {})
}

type FullEdition = Edition & { trendTopics?: TrendTopic[] }
const SAVED_KEY = 'ma-edition'

/** The last edition that loaded, kept so a reader who goes offline still has something true to read. */
function save(edition: FullEdition) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ at: edition.generatedAt ?? new Date().toISOString(), edition }))
  } catch {
    /* storage full or blocked: nothing saved */
  }
}
function saved(): { at: string; edition: FullEdition } | null {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null')
    return v && Array.isArray(v.edition?.stories) ? v : null
  } catch {
    return null
  }
}

// Load today's edition from the API before the first render (the logo splash is showing).
// Demo mode starts from the bundled sample and keeps it while the database is empty.
// Production never shows invented content: with no API and nothing saved, it says so.
let unreachable = false
let sampleTopics: TrendTopic[] | undefined
// The sample is imported only behind DEMO, so a production build does not contain it at all.
if (DEMO) sampleTopics = await (await import('@/data/sample')).loadSample()
// How long the splash waits for today's edition before it shows the one saved on this device.
const QUICK_MS = 4000
// A browser with nothing saved to read has nothing else to show, so it keeps waiting this long
// before saying the site cannot be reached. (A slow moment on a phone network is often more than four seconds.)
const PATIENT_MS = 15000
const last = DEMO ? null : saved()
const ask = () => api<FullEdition>('/bootstrap', { timeoutMs: DEMO || ADMIN_ONLY ? QUICK_MS : PATIENT_MS })
const started = Date.now()
// A request refused at once (a dropped connection, a gateway error) is asked once more after a
// moment: that is usually a blip, and the reader would otherwise be told they are offline.
const request = ask().catch((e) => {
  if (DEMO || ADMIN_ONLY || Date.now() - started > 2500) throw e
  return new Promise<void>((done) => window.setTimeout(done, 1200)).then(ask)
})
const LATE = Symbol('late')
let edition: FullEdition | null = null
// The first request, when it is slow rather than refused: still on its way after the quick wait.
let arriving: Promise<FullEdition> | null = null
try {
  // A saved edition with no stories in it is nothing to read either: wait for the live one just the same.
  const first = last?.edition.stories.length ? await Promise.race([request, new Promise<typeof LATE>((done) => window.setTimeout(done, QUICK_MS, LATE))]) : await request
  if (first === LATE) arriving = request
  else edition = first
} catch {
  /* refused or timed out: handled below */
}
if (edition) {
  if (!DEMO || edition.stories?.length) {
    hydrate(edition, 'api')
    hydrateTopics(edition.trendTopics)
    if (!ADMIN_ONLY) save(edition)
  } else hydrateTopics(sampleTopics)
  setApiOnline(true)
} else {
  setApiOnline(false)
  if (DEMO) hydrateTopics(sampleTopics)
  else if (last) {
    hydrate(last.edition, 'saved', last.at)
    hydrateTopics(last.edition.trendTopics)
  } else unreachable = !ADMIN_ONLY
  // Keep asking, so one slow answer does not leave the reader offline for the whole visit.
  if (!DEMO && !ADMIN_ONLY) watchForApi(arriving)
}

// A signed-in reader's saves, follows, tuning and streak are kept with their account too. Signed out, nothing is sent.
if (!ADMIN_ONLY) startSync()

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {unreachable ? (
      <Unreachable />
    ) : (
      <BrowserRouter basename={base || undefined}>
        <App />
      </BrowserRouter>
    )}
  </React.StrictMode>
)
