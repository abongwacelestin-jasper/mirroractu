/**
 * "On TV tonight" for the Culture section: tonight's broadcast highlights in the reader's edition,
 * then a few of today's streaming releases. From TVmaze, through our API only.
 *
 * Hidden entirely when listings are switched off or there are none for the edition. TVmaze's data
 * is CC BY-SA 4.0: the block always credits "TV data: TVmaze" with a link, and every show links to
 * its TVmaze page. In demo mode a labelled sample stands in.
 */
import { Freshness } from '@/components/live/LiveHub'
import { MonoDate } from '@/components/ui'
import { useEdition } from '@/lib/edition'
import { ago } from '@/live/webTrends'
import { TvListing, useTv } from '@/live/tv'

const external = { target: '_blank', rel: 'noopener noreferrer' } as const
const linkClass = 'underline decoration-rule underline-offset-2 hover:decoration-current'

/** "S2 E5 · The Bride's Chamber" */
function detail(l: TvListing) {
  const se = l.season !== undefined && l.number !== undefined ? `S${l.season} E${l.number}` : ''
  return [l.channel, se, l.episode].filter(Boolean).join(' · ')
}

function Row({ l, sample }: { l: TvListing; sample?: boolean }) {
  const name = <span className="decoration-signal decoration-2 underline-offset-[5px] group-hover:underline group-focus-visible:underline">{l.show}</span>
  return (
    <li className="border-b border-rule">
      <div className="grid grid-cols-[52px_1fr_auto] items-start gap-3 py-[11px]">
        <MonoDate className="pt-[3px] font-medium text-ink">{l.time ?? 'Today'}</MonoDate>
        <div className="min-w-0">
          {sample ? (
            <span className="text-[15.5px] leading-[1.3]">{l.show}</span>
          ) : (
            <a href={l.showUrl} {...external} className="group text-[15.5px] leading-[1.3]">
              {name}
              <span className="sr-only"> (TVmaze, opens in a new tab)</span>
            </a>
          )}
          <p className="mt-0.5 truncate text-[13px] text-muted">{detail(l)}</p>
        </div>
        {l.image ? <img src={l.image} alt={`${l.show}, picture from TVmaze`} loading="lazy" decoding="async" width={36} height={50} className="h-[50px] w-9 flex-none bg-paper object-cover" /> : <span />}
      </div>
    </li>
  )
}

export function TvTonight() {
  const [edition] = useEdition()
  const { status, board } = useTv(edition.code)
  if (status !== 'ready' || !board || (!board.tonight.length && !board.streaming.length)) return null
  const sample = !!board.sample
  const streaming = board.streaming.slice(0, 5)

  return (
    <section data-reveal className="mb-10" aria-labelledby="tv-tonight">
      <h2 id="tv-tonight" className="mb-1.5 border-t-2 border-ink pt-3 text-base tracking-normal">
        On TV tonight{edition.code !== 'INT' ? ` in ${edition.name}` : ''}
        {sample ? ' (sample data)' : ''}
      </h2>
      <div className="mb-2 mt-2.5">
        {sample ? <Freshness state="stale">Sample data, not real listings</Freshness> : board.fetchedAt ? <Freshness>Listings updated {ago(board.fetchedAt)}</Freshness> : null}
      </div>

      {board.tonight.length > 0 && (
        <ul>
          {board.tonight.map((l) => (
            <Row key={`b${l.id}`} l={l} sample={sample} />
          ))}
        </ul>
      )}

      {streaming.length > 0 && (
        <>
          <h3 className="mt-5 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">New on streaming today</h3>
          <ul>
            {streaming.map((l) => (
              <Row key={`w${l.id}`} l={l} sample={sample} />
            ))}
          </ul>
        </>
      )}

      <p className="mt-3 text-[13px] text-muted">
        {sample ? (
          'Sample listings for development. Not a real schedule.'
        ) : (
          <>
            TV data:{' '}
            <a href={board.credit.url} {...external} className={linkClass}>
              {board.credit.name}
            </a>{' '}
            (
            <a href={board.credit.licenceUrl} {...external} className={linkClass}>
              {board.credit.licence}
            </a>
            ). Times are local. Schedules can change.
          </>
        )}
      </p>
    </section>
  )
}
