import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { NotOurs } from '@/components/feed/Headlines'
import { CATEGORIES, categoryName, CategoryId, sectionPath } from '@/data'
import type { Headline } from '@/live/headlines'

import { GroupCard, PicCard, QueryChip, Rise } from './SearchVisuals'

/** A related headline from the search API: on the same subjects, the newest on the closest desk, or simply the newest. */
export type RelatedHit = Headline & { desks?: string[]; why: 'subject' | 'desk' | 'latest' }
export type Related = { subjects: string[]; desk: string | null; items: RelatedHit[] }

const isDesk = (s: string | null | undefined): s is CategoryId => CATEGORIES.some((c) => c.id === s)

/**
 * After a short answer: headlines from other outlets to read on, so a search never ends on one
 * card above an empty page. Same subjects first (each subject also starts a search of its own),
 * then the newest on the desk closest to the search. Always labelled as other outlets' headlines.
 */
export function ReadOn({ related, go, onOpen, pool, className }: { related: Related; go: (q: string) => void; onOpen: () => void; pool: Headline[]; className?: string }) {
  const subject = related.items.filter((h) => h.why === 'subject')
  const fresh = related.items.filter((h) => h.why !== 'subject')
  const desk = isDesk(related.desk) ? related.desk : null
  // Rows of three on wider screens: a short last row reads as something missing.
  const rows = fresh.length >= 3 ? fresh.slice(0, fresh.length - (fresh.length % 3)) : fresh
  const picFor = (q: string) => {
    const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)
    return [...subject, ...pool].find((h) => h.image && words.every((w) => h.title.toLowerCase().includes(w)))
  }
  const card = (h: RelatedHit) => ({ lead: { ...h, titleHl: h.title, snippet: h.description, desks: h.desks ?? [] }, more: [], outlets: h.source.name ? [h.source.name] : [] })
  const deskOf = (h: RelatedHit) => {
    const d = (h.desks ?? []).find(isDesk)
    return d ? categoryName(d) : null
  }
  let disclosed = false
  const disclose = () => (disclosed ? null : ((disclosed = true), <NotOurs small className="mt-1.5" />))

  return (
    <div className={twMerge('space-y-12', className)}>
      {subject.length > 0 && (
        <section aria-labelledby="read-on-subject" className="border-t-2 border-ink pt-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <h2 id="read-on-subject" className="text-[22px] font-bold leading-tight tracking-[-0.02em]">Follow the story</h2>
            {related.subjects.length > 0 && (
              <div className="flex min-w-0 flex-wrap items-center gap-2" aria-label="Search these subjects">
                {related.subjects.map((s) => <QueryChip key={s} q={s} h={picFor(s)} go={go} />)}
              </div>
            )}
          </div>
          {disclose()}
          <ol className="mt-5 grid gap-x-7 gap-y-5 sm:grid-cols-2 sm:gap-y-9 xl:grid-cols-1 xl:gap-y-5 xl:[&>li:last-child>article]:border-b-0 xl:[&>li:last-child>article]:pb-0">
            {subject.map((h, i) => <Rise key={h.id} i={i}><GroupCard g={card(h)} desk={deskOf(h)} onOpen={onOpen} /></Rise>)}
          </ol>
        </section>
      )}

      {rows.length > 0 && (
        <section aria-labelledby="read-on-fresh" className="border-t-2 border-ink pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="read-on-fresh" className="text-[22px] font-bold leading-tight tracking-[-0.02em]">
              {desk ? `Latest on the ${categoryName(desk)} desk` : 'Latest headlines'}
            </h2>
            {desk && (
              <Link to={sectionPath(desk)} className="text-[14px] font-semibold underline decoration-signal decoration-2 underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-10 pointer-coarse:items-center">
                Open the {categoryName(desk)} desk
              </Link>
            )}
          </div>
          {disclose()}
          <ul className="mt-5 grid gap-x-6 gap-y-5 border-t border-rule pt-5 sm:grid-cols-3 sm:gap-y-8 sm:border-t-0 sm:pt-0 xl:grid-cols-1 xl:gap-y-4">
            {rows.map((h, i) => (
              <Rise key={h.id} i={i} className="border-b border-rule pb-5 last:border-b-0 sm:border-b-0 sm:pb-0 xl:border-b xl:pb-4 xl:last:border-b-0 xl:last:pb-0">
                <PicCard h={h} />
              </Rise>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
