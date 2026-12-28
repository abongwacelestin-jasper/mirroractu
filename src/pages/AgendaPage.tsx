import React from 'react'
import { Link } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { AgendaCounts, AgendaDays, AgendaFilter, AgendaForms, AgendaSkeleton, useAgendaFilter } from '@/components/agenda/AgendaDays'
import { NextUp } from '@/components/agenda/NextUp'
import { KIND_LABEL, dayDate, dayName, zoneName } from '@/components/agenda/model'
import { useAgenda } from '@/components/agenda/useAgenda'
import { Headlines } from '@/components/feed/Headlines'
import { MoreToRead } from '@/components/feed/MoreToRead'
import { Container, PageHeader, TextLink } from '@/components/ui'

/*
 * Coming up: everything the site holds that has a date ahead of it, as one agenda. Fixtures,
 * tonight's television, the forecast for the reader's town, polls about to close and the dates
 * editors set on our stories (src/components/agenda/model.ts says exactly what counts). The
 * nearest timed entry leads with the time left; below it a strip of counts, then the days, each
 * a compact heading over its entries: the forecast across the row, fixtures as cards grouped by
 * competition with each side's place and form, the group's source stated once.
 * Entries that have started are marked, and drop off by themselves. Where the dated list ends,
 * the newest headlines carry on.
 */
export function AgendaPage() {
  const { entries, now, loading } = useAgenda()
  const zone = zoneName()
  const filter = useAgendaFilter(entries)
  const days = new Set(entries.map((e) => e.day))
  const last = entries[entries.length - 1]
  const lastName = last ? dayName(last.day, now) : ''
  const lastDay = lastName === 'Today' || lastName === 'Tomorrow' ? lastName.toLowerCase() : last ? `${lastName} ${dayDate(last.day, now)}` : ''

  return (
    <AgendaForms entries={entries}>
      <PageHeader
        title="Coming up"
        intro="What has a date and a time in the days ahead, each entry with its source. It keeps itself current: what has started is marked, what is over drops off."
        aside={
          entries.length > 0 && (
            <dl className="flex gap-8 text-mirror-light">
              <div className="flex flex-col-reverse">
                <dt className="mt-1.5 text-[13px]">dated entries</dt>
                <dd className="text-[clamp(28px,3vw,44px)] font-bold tabular-nums leading-none tracking-[-0.03em] text-white">{entries.length}</dd>
              </div>
              <div className="flex flex-col-reverse">
                <dt className="mt-1.5 text-[13px]">{days.size === 1 ? 'day' : 'days'} with something on</dt>
                <dd className="text-[clamp(28px,3vw,44px)] font-bold tabular-nums leading-none tracking-[-0.03em] text-white">{days.size}</dd>
              </div>
            </dl>
          )
        }
      />

      {entries.length > 0 && <NextUp entries={entries} now={now} zone={zone} />}

      <Container className="pb-10 pt-5 lg:pb-14 lg:pt-6">
        {entries.length > 0 ? (
          <>
            <AgendaCounts entries={entries} now={now} />
            <AgendaFilter entries={entries} filter={filter} zone={zone} />
            <div className="mt-2 lg:mt-4">
              <AgendaDays entries={filter.shown} now={now} between={<AdSlot format="mpu" slot={0} placement="the Coming up page, between days" />} />
            </div>
            {/* A slower source has not answered yet: the rest of the agenda is on its way, not missing. */}
            {loading && (
              <div className="mt-8">
                <p className="sr-only" role="status">More of the agenda is loading.</p>
                <AgendaSkeleton />
              </div>
            )}
            {!loading && <div className="mt-10 border-t-2 border-ink pt-4 lg:mt-14">
              <p className="text-[17px] font-bold text-ink">{`That is everything with a date so far${filter.kind ? ` under ${KIND_LABEL[filter.kind]}` : ''}, up to ${lastDay}.`}</p>
              <p className="mt-1 max-w-[70ch] text-[15px] text-muted">Later dates appear here by themselves as fixtures are published and forecasts reach further. Nothing on this page is estimated or expected: every entry is a date its source has set.</p>
              <p className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
                {filter.kind && <button type="button" onClick={() => filter.set({ kind: null })} className="font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current">Show everything</button>}
                <TextLink to="/sport">Scores and tables</TextLink>
                <TextLink to="/live">Live now</TextLink>
              </p>
            </div>}
          </>
        ) : loading ? (
          <AgendaSkeleton />
        ) : (
          <>
            {/* No source has a date ahead: say so in a line, say when that changes, and lead with what is new now. */}
            <p className="max-w-[70ch] border-l-2 border-signal pl-4 text-[16px] leading-relaxed text-ink">
              No fixture, forecast, listing or poll with a date ahead has reached us at this moment. This page fills by itself: fixtures as soon as a league publishes them, forecasts every ten minutes, a poll each day. Until then, <Link to="/live" className="font-semibold underline decoration-signal decoration-2 underline-offset-[5px]">what is live now</Link> and the newest headlines.
            </p>
            <div className="mt-8">
              <Headlines lead title="The latest, from other outlets" />
            </div>
          </>
        )}
      </Container>

      <Container>
        <AdSlot format="leaderboard" slot={3} placement="the foot of the Coming up page" className="mb-10" />
      </Container>
      {entries.length > 0 && <MoreToRead id="coming-up" />}
    </AgendaForms>
  )
}
