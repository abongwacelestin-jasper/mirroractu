import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { HeadlineImage, SourceLine } from '@/components/feed/Headlines'
import { markShown } from '@/components/home/shown'
import { useToast } from '@/components/overlays/Toast'
import { Container, Hl, TextLink } from '@/components/ui'
import { useEdition } from '@/lib/edition'
import { useHeadlineItem } from '@/live/headlines'
import { Poll, usePolls, votePoll } from '@/live/timeline'

/*
 * Today's question: the newest open poll for the edition, answered in place. On the left the
 * headline it is about (its picture, outlet and age); on the right the question and its answers,
 * which become the readers' shares once this reader has voted. One vote per device, as on For
 * you. Left out when no poll is open.
 */
export function TodaysQuestion() {
  const [country] = useEdition()
  const [polls, replace] = usePolls(country.code)
  const poll = polls.find((p) => !p.closed)
  if (!poll) return null
  return <Question poll={poll} onVoted={replace} />
}

function closesIn(iso: string) {
  const h = Math.round((Date.parse(iso) - Date.now()) / 3600_000)
  if (h < 1) return 'Closes within the hour'
  return h < 24 ? `Closes in ${h} ${h === 1 ? 'hour' : 'hours'}` : `Closes in ${Math.round(h / 24)} ${Math.round(h / 24) === 1 ? 'day' : 'days'}`
}

function Question({ poll, onVoted }: { poll: Poll; onVoted: (p: Poll) => void }) {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const about = useHeadlineItem(poll.about?.kind === 'headline' ? poll.about.id : undefined)
  const h = about?.item ?? null
  useEffect(() => markShown([h?.id]), [h?.id])
  const voted = poll.mine !== null
  const vote = async (i: number) => {
    if (busy) return
    setBusy(true)
    try {
      onVoted(await votePoll(poll.id, i))
    } catch {
      toast('Your vote did not save. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const pct = (n: number) => (poll.total ? Math.round((n / poll.total) * 100) : 0)
  const leading = Math.max(...poll.counts)

  return (
    <section aria-labelledby="todays-question" className="bg-paper py-9 lg:py-12">
      <Container className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:gap-x-14">
        <div className="min-w-0">
          <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
          <h2 id="todays-question" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Today’s question</h2>
          <p className="mt-1.5 max-w-[46ch] text-[14.5px] text-muted">{poll.kind === 'pulse' ? 'Asked each day about the headline readers are following most. One vote per device; you can change it.' : 'Asked by our editors. One vote per device; you can change it.'}</p>
          {poll.about && (
            <Link to={poll.about.path} data-track="question:about" className="group mt-5 grid grid-cols-[112px_minmax(0,1fr)] items-start gap-x-4 border-t border-rule-strong pt-4 sm:grid-cols-[168px_minmax(0,1fr)] lg:mt-6">
              {h ? <HeadlineImage h={h} ratio="aspect-[4/3]" small={!h.image} credit={false} /> : <span aria-hidden="true" className="plate block aspect-[4/3] rounded-[var(--radius-media)]" />}
              <span className="min-w-0">
                <span className="block text-[12.5px] font-semibold text-muted">The headline it is about</span>
                <span className="mt-1 block text-[17px] font-bold leading-[1.2] tracking-[-0.015em] text-ink sm:text-[19px]" lang={h?.lang ?? undefined}><Hl>{poll.about.title}</Hl></span>
                {h && <span className="mt-1.5 block"><SourceLine h={h} icon /></span>}
              </span>
            </Link>
          )}
        </div>

        <div className="min-w-0 rounded-[10px] border-2 border-ink bg-white p-5 sm:p-7">
          <p className="font-serif text-[clamp(25px,2.6vw,36px)] leading-[1.14] tracking-[-0.012em] text-ink">{poll.question}</p>
          <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {poll.options.map((o, i) => (
              <li key={i}>
                {voted ? (
                  <div className={twMerge('relative overflow-hidden rounded-[6px] border px-4 py-3', poll.mine === i ? 'border-ink' : 'border-rule')}>
                    <span aria-hidden="true" className={twMerge('absolute inset-y-0 left-0 motion-safe:transition-[width] motion-safe:duration-700 motion-safe:ease-[var(--ease-out-strong)]', poll.counts[i] === leading && leading > 0 ? 'bg-signal/30' : 'bg-paper-2')} style={{ width: `${pct(poll.counts[i])}%` }} />
                    <span className="relative flex items-center justify-between gap-3 text-[16px]">
                      <span className={poll.mine === i ? 'font-bold text-ink' : 'text-ink'}>{poll.mine === i ? `${o} (your vote)` : o}</span>
                      <span className="font-semibold tabular-nums text-ink">{`${pct(poll.counts[i])}%`}</span>
                    </span>
                  </div>
                ) : (
                  <button type="button" disabled={busy} onClick={() => vote(i)} data-track="question:vote" className="w-full rounded-[6px] border border-rule-strong px-4 py-3 text-left text-[16px] font-semibold text-ink transition-colors duration-150 hover:border-ink hover:bg-paper disabled:opacity-60">
                    {o}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted" aria-live="polite">
            <span className="tabular-nums">{poll.total === 0 ? 'No votes yet: yours would be the first' : `${poll.total.toLocaleString('en-GB')} ${poll.total === 1 ? 'vote' : 'votes'}`}</span>
            <span>{closesIn(poll.closesAt)}</span>
            {voted && <button type="button" className="font-semibold text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink" onClick={() => onVoted({ ...poll, mine: null })}>Change my vote</button>}
            <TextLink to="/for-you" className="ml-auto text-[13px]">More on For you</TextLink>
          </p>
        </div>
      </Container>
    </section>
  )
}
