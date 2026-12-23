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
try {
  const edition = await api<FullEdition>('/bootstrap', { timeoutMs: 4000 })
  if (!DEMO || edition.stories?.length) {
    hydrate(edition, 'api')
    hydrateTopics(edition.trendTopics)
    if (!ADMIN_ONLY) save(edition)
  } else hydrateTopics(sampleTopics)
  setApiOnline(true)
} catch {
  setApiOnline(false)
  const last = DEMO ? null : saved()
  if (DEMO) hydrateTopics(sampleTopics)
  else if (last) {
    hydrate(last.edition, 'saved', last.at)
    hydrateTopics(last.edition.trendTopics)
  } else unreachable = !ADMIN_ONLY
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
