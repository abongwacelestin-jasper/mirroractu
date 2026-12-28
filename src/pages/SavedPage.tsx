import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { useToast } from '@/components/overlays/Toast'
import { BecauseYouSaved } from '@/components/saved/BecauseYouSaved'
import { FirstVisit } from '@/components/saved/FirstVisit'
import { SavedList } from '@/components/saved/SavedList'
import { StoryMedia } from '@/components/story/StoryImage'
import { Kicker, OursMark } from '@/components/story/StoryParts'
import { Container, Hl, PageHeader } from '@/components/ui'
import { Story, getStory, storyPath } from '@/data'
import { useHiddenOutlets, useSavedHeadlines, useSavedStories } from '@/lib/store'
import { ago } from '@/live/webTrends'

/*
 * Saved (/saved): what the reader kept, newest saved first, and under it "Because you saved":
 * fresh headlines chosen from it. Before anything is saved the page shows how saving works beside
 * the edition's newest headlines, each one press from being kept.
 */
export function SavedPage() {
  const [saved] = useSavedStories()
  const [headlines] = useSavedHeadlines()
  const [hidden, , unhide] = useHiddenOutlets()
  const toast = useToast()
  const stories = saved.map(getStory).filter(Boolean) as Story[]
  const count = stories.length + headlines.length

  // Opened with nothing saved: the page keeps its first-visit shape while the reader saves from it,
  // until they ask for the list. A list that arrives whole (a signed-in reader's, from their account) shows at once.
  const [starting, setStarting] = useState(count === 0)
  const before = useRef(count)
  useEffect(() => {
    if (starting && count - before.current > 1) setStarting(false)
    before.current = count
  }, [count])
  const first = starting || count === 0

  const outlets = new Set(headlines.map((h) => h.source.name).filter(Boolean)).size
  const last = headlines.reduce((a, h) => (h.savedAt > a ? h.savedAt : a), '')

  return (
    <>
      <PageHeader
        title="Saved"
        intro="What you keep is stored in this browser, and with your account when you are signed in."
        aside={
          !first ? (
            <dl className="flex gap-x-7 border-l-2 border-signal pl-4 sm:gap-x-9">
              <Figure label={count === 1 ? 'Item saved' : 'Items saved'} value={String(count)} />
              {outlets > 1 && <Figure label="Outlets" value={String(outlets)} />}
              {last && <Figure label="Last saved" value={ago(last)} small />}
            </dl>
          ) : undefined
        }
      />
      <Container className="pb-14 pt-7 lg:pt-9">
        {first ? (
          <FirstVisit
            count={count}
            onShow={() => {
              setStarting(false)
              window.scrollTo({ top: 0, behavior: 'auto' })
              document.getElementById('content')?.focus({ preventScroll: true })
            }}
          />
        ) : (
          <>
            {stories.length > 0 && (
              <section aria-labelledby="saved-stories" className={headlines.length ? 'mb-10 lg:mb-12' : undefined}>
                <div className="border-b-2 border-ink pb-3">
                  <span aria-hidden="true" className="mb-2 block h-[3px] w-10 bg-signal" />
                  <h2 id="saved-stories" className="text-[clamp(26px,2.6vw,36px)] font-bold leading-[1.05] tracking-[-0.03em]">
                    Your saved stories
                    <span className="ml-2.5 align-[0.2em] text-[15px] font-semibold tabular-nums tracking-normal text-muted">{stories.length}</span>
                  </h2>
                  <p className="mt-1.5 flex items-center gap-2 text-[13px] text-muted"><OursMark label /></p>
                </div>
                <ul>
                  {stories.map((s) => (
                    <li key={s.id} className="border-b border-rule">
                      <Link to={storyPath(s.id)} className="group grid items-start gap-4 py-5 lg:grid-cols-12 lg:gap-x-8">
                        <div className="lg:col-span-7">
                          <Kicker story={s} />
                          <h3 className="my-2 text-[24px] leading-[1.12]"><Hl>{s.h}</Hl></h3>
                          <p className="max-w-[56ch] text-muted">{s.st}</p>
                        </div>
                        <div className="lg:col-span-4 lg:col-start-9"><StoryMedia story={s} /></div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {headlines.length > 0 && <SavedList headlines={headlines} />}
            <BecauseYouSaved saved={headlines} stories={saved} />
          </>
        )}

        {hidden.length > 0 && (
          <section aria-labelledby="hidden-outlets" className="mt-12 rounded-[var(--radius-media)] bg-paper p-5 sm:p-6">
            <h2 id="hidden-outlets" className="text-[19px] font-bold tracking-[-0.015em]">Outlets you hid</h2>
            <p className="mt-1 text-[14px] text-muted">Their headlines are left out of every list on this browser. Show one again to bring it back.</p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {hidden.map((name) => (
                <li key={name}>
                  <button type="button" onClick={() => { unhide(name); toast(`${name} shown again`) }} className="inline-flex items-center gap-2 rounded-full border border-rule-strong bg-white py-1.5 pl-3.5 pr-2.5 text-[14px] font-semibold hover:border-ink">
                    <span translate="no">{name}</span><span className="text-[12.5px] font-normal text-muted">Show again</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Container>
    </>
  )
}

/** A figure in the page's header: the number large, what it counts under it. */
function Figure({ label, value, small = false }: { label: string; value: string; small?: boolean }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1.5 text-[12.5px] text-mirror-light">{label}</dt>
      <dd className={small ? 'flex h-[34px] items-end text-[17px] font-semibold leading-tight text-white' : 'text-[34px] font-bold leading-none tracking-[-0.03em] tabular-nums text-white'}>{value}</dd>
    </div>
  )
}
