import React, { useEffect } from 'react'

import { EDITION } from '@/data'
import { DEMO } from '@/lib/demo'
import { dismissBoot } from '@/lib/boot'
import { mayReloadUnasked, useApiBack } from '@/lib/online'
import { Container } from '@/components/ui'

const when = (iso?: string) => {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
  } catch {
    return iso
  }
}

/**
 * A strip under the masthead that says when the edition on screen is not today's live one:
 * the sample edition of demo mode, or the last edition this browser saved while the API is
 * out of reach.
 */
export function EditionNotice() {
  // Demo mode (development or VITE_DEMO): the API may serve the seeded sample edition too.
  if (EDITION.source === 'sample' || DEMO) {
    return (
      <div role="note" className="border-b border-signal/40 bg-signal/15 text-ink">
        <Container className="py-2 text-[13.5px]">
          <b className="font-semibold">Sample data.</b> This is a demonstration edition for development and review. None of it is current news.
        </Container>
      </div>
    )
  }
  if (EDITION.source === 'saved') return <SavedNotice />
  return null
}

/**
 * The saved edition is on screen because the API did not answer in time. Once it answers again
 * (src/lib/online.ts) the live edition loads by itself if the reader has not started using the
 * page; otherwise the strip says it is ready and leaves the moment to them.
 */
function SavedNotice() {
  const back = useApiBack()
  useEffect(() => {
    if (back && mayReloadUnasked()) window.location.reload()
  }, [back])
  return (
    <div role="status" className="border-b border-rule bg-paper text-ink">
      <Container className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-[13.5px]">
        {back ? (
          <span>
            <b className="font-semibold">Back online.</b> The latest edition is ready.
          </span>
        ) : (
          <span>
            <b className="font-semibold">Offline.</b> You are reading the edition saved on this device{EDITION.savedAt ? `, last updated ${when(EDITION.savedAt)}` : ''}. We keep trying to reconnect.
          </span>
        )}
        <button type="button" onClick={() => window.location.reload()} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">
          {back ? 'Load it now' : 'Try again'}
        </button>
      </Container>
    </div>
  )
}

/** The whole page, when the API cannot be reached and this browser has no saved edition. */
export function Unreachable() {
  useEffect(() => dismissBoot(), [])
  // Nothing is on screen to lose: as soon as the API answers, load the site.
  const back = useApiBack()
  useEffect(() => {
    if (back) window.location.reload()
  }, [back])
  return (
    <main className="flex min-h-[100dvh] items-center bg-white font-display text-ink">
      <Container className="max-w-[640px] py-20">
        <p className="kicker text-muted">MirrorActu</p>
        <h1 className="mt-3 text-[clamp(32px,6vw,52px)] font-extrabold leading-none tracking-[-0.035em]">Can’t reach MirrorActu</h1>
        <p className="mt-4 text-[17px] text-muted">
          We could not load today’s edition. Check your connection. This page keeps trying and opens by itself as soon as MirrorActu answers.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-7 rounded-full bg-ink px-6 py-3 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-ink-2"
        >
          Retry
        </button>
      </Container>
    </main>
  )
}
