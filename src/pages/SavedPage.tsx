import React from 'react'
import { Link } from 'react-router-dom'

import { StoryMedia } from '@/components/story/StoryImage'
import { ImageCard, Kicker } from '@/components/story/StoryParts'
import { Container, Hl, PageHeader } from '@/components/ui'
import { BRIEF_IDS, STORIES, Story, getStory, newestFirst, storyPath } from '@/data'
import { useHiddenOutlets, useSavedHeadlines, useSavedStories } from '@/lib/store'
import { HeadlineImage, OtherMark, OutLink, SourceLine } from '@/components/feed/Headlines'
import { newsPath } from '@/live/headlines'
import { useToast } from '@/components/overlays/Toast'
import { X } from 'lucide-react'

export function SavedPage() {
  const [saved] = useSavedStories()
  const [headlines, toggleHeadline] = useSavedHeadlines()
  const [hidden, , unhide] = useHiddenOutlets()
  const toast = useToast()
  const stories = saved.map(getStory).filter(Boolean) as Story[]
  const suggestions = (BRIEF_IDS.length ? BRIEF_IDS.map(getStory).filter(Boolean) as Story[] : newestFirst(STORIES)).slice(0, 4)
  return (
    <>
      <PageHeader title="Saved" intro="Stories and headlines you keep are stored in this browser only." />
      <Container className="pb-[72px] pt-6">
      {stories.length ? (
        <ul>
          {stories.map((s) => (
            <li key={s.id} className="border-t border-rule">
              <Link to={storyPath(s.id)} className="group grid items-start gap-5 py-8 lg:grid-cols-12 lg:gap-x-8">
                <div className="lg:col-span-7">
                  <Kicker story={s} />
                  <h3 className="my-2.5 text-[30px] leading-[1.1]"><Hl>{s.h}</Hl></h3>
                  <p className="max-w-[56ch] text-muted">{s.st}</p>
                </div>
                <div className="lg:col-span-5 lg:col-start-8"><StoryMedia story={s} /></div>
              </Link>
            </li>
          ))}
        </ul>
      ) : !headlines.length ? (
        <div className="border-t border-rule py-14 text-lg text-muted">
          <b className="mb-1.5 block text-2xl text-ink">Nothing saved yet</b>
          Open any story or headline and choose Save to keep it here.{suggestions.length > 0 && ' A few to start with:'}
          {suggestions.length > 0 && (
            <div className="mt-8 grid gap-x-6 gap-y-8 text-base text-ink sm:grid-cols-2 lg:grid-cols-4">
              {suggestions.map((s) => <ImageCard key={s.id} story={s} />)}
            </div>
          )}
        </div>
      ) : null}

      {headlines.length > 0 && (
        <section aria-labelledby="saved-headlines" className="mt-12">
          <span aria-hidden="true" className="mb-3 block h-[3px] w-10 bg-ink" />
          <h2 id="saved-headlines" className="text-[26px] font-bold tracking-[-0.03em]">Headlines from other outlets</h2>
          <p className="mt-1.5 flex items-start gap-2 text-[13px] text-muted"><OtherMark className="mt-[3px]" /> Not MirrorActu reporting. A headline’s page here lasts about two weeks; the link to the outlet keeps working as long as theirs does.</p>
          <ul className="mt-5 border-t border-rule">
            {headlines.map((h) => (
              <li key={h.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-rule py-4 sm:grid-cols-[96px_minmax(0,1fr)_auto]">
                <Link to={newsPath(h.id)} tabIndex={-1} aria-hidden="true" className="hidden sm:block">
                  <HeadlineImage h={{ ...h, description: null }} ratio="aspect-[4/3]" small />
                </Link>
                <div className="min-w-0">
                  <h3 className="text-[18px] font-semibold leading-[1.25] tracking-[-0.01em]">
                    <Link to={newsPath(h.id)} className="group" lang={h.lang ?? undefined}><Hl>{h.title}</Hl></Link>
                  </h3>
                  <div className="mt-1.5 flex items-center gap-2"><SourceLine h={{ ...h, description: null }} small icon /><OutLink h={{ ...h, description: null }} /></div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    toggleHeadline(h)
                    toast('Removed from Saved', { label: 'Undo', onClick: () => toggleHeadline(h) })
                  }}
                  aria-label={`Remove “${h.title}” from Saved`}
                  className="flex size-9 items-center justify-center self-start rounded-full text-muted hover:bg-paper hover:text-ink"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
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
