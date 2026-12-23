import React from 'react'
import { Link } from 'react-router-dom'

import { HeadlineRow, NotOurs } from '@/components/feed/Headlines'
import { OursMark, StoryRows } from '@/components/story/StoryParts'
import { RightRail } from '@/components/layout/Shell'
import { ButtonLink, Container, PageHeader } from '@/components/ui'
import { CATEGORIES, STORIES, newestFirst, sectionPath } from '@/data'
import { useHeadlines } from '@/live/headlines'

/** `story`: the address was a story's, and no story is published there (removed, unpublished or mistyped). */
export function NotFoundPage({ story = false }: { story?: boolean }) {
  // Somewhere to go next: the edition's newest headlines (other outlets, labelled), our latest stories (dated), every desk.
  const edition = useHeadlines(undefined, 25)
  const fresh = (edition?.items ?? []).slice(0, 8)
  const ours = newestFirst(STORIES).slice(0, 4)
  // In the rail its headings drop their rule: each block is a panel there.
  const side = (
    <>
      {ours.length > 0 && (
        <section aria-labelledby="nf-ours" data-reveal className="mb-8">
          <h2 id="nf-ours" className="flex items-center gap-2 border-t-2 border-ink pt-3 text-[20px] xl:border-t-0 xl:pt-0">Latest stories <OursMark /></h2>
          <div className="mt-2"><StoryRows stories={ours} /></div>
        </section>
      )}
      <nav aria-labelledby="nf-desks" data-reveal>
        <h2 id="nf-desks" className="border-t-2 border-ink pt-3 text-[20px] xl:border-t-0 xl:pt-0">Desks</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <li key={c.id}>
              <Link to={sectionPath(c.id)} className="inline-flex min-h-10 items-center rounded-full border border-rule px-3.5 py-1.5 text-[14px] font-semibold transition-colors duration-150 hover:border-ink hover:bg-ink hover:text-white">{c.name}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
  return (
    <>
      <PageHeader
        title={story ? 'Story not available' : 'Not found'}
        intro={story ? `There is no MirrorActu story at this address. It may have been removed, or the link may be mistyped.${fresh.length ? ' Here is what is new instead.' : ''}` : 'There is no page at this address. It may have moved, or the link may be mistyped.'}
        aside={<ButtonLink to="/">Go to the front page</ButtonLink>}
      />
      <Container className="grid gap-x-10 gap-y-8 pb-12 pt-6 lg:grid-cols-12 xl:pt-4">
        {fresh.length > 0 && (
          <section aria-labelledby="nf-latest" data-reveal className="min-w-0 lg:col-span-8 xl:col-span-12">
            <h2 id="nf-latest" className="border-t-2 border-ink pt-3 text-[20px]">The latest from other outlets</h2>
            <div className="mt-1.5"><NotOurs small /></div>
            <ul className="mt-2 grid border-t border-rule md:grid-cols-2 md:gap-x-8 xl:grid-cols-1">
              {fresh.map((h) => <HeadlineRow key={h.id} h={h} thumb dense />)}
            </ul>
          </section>
        )}
        {/* Beside the latest headlines: our own stories and the desks, in the shell's right rail from 1280px. */}
        {fresh.length > 0 ? (
          <RightRail className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8" defaults>{side}</RightRail>
        ) : (
          <div className="min-w-0 lg:col-span-12 xl:[&_h2]:border-t-2 xl:[&_h2]:pt-3">{side}</div>
        )}
      </Container>
    </>
  )
}
