import { useParams } from 'react-router-dom'

import { ClubView } from '@/components/sport/ClubView'
import { WatchStrip } from '@/components/video/WatchStrip'
import { usePageTitle } from '@/components/style/parts'
import { Container } from '@/components/ui'
import { clubSeo } from '@/data/seo'
import { useSport } from '@/live/sport'
import { findClub, useClub } from '@/live/sportClub'
import { useSportAnalytics } from '@/live/sportStats'
import { NotFoundPage } from '@/pages/NotFoundPage'

/*
 * A club's page: /sport/club/<competition>/<club>, opened from the league table on the sport desk.
 * The address names the competition and the club as the scoreboard does, so it can be shared and
 * Back returns to the table. The scoreboard says whether such a club exists; a club it does not
 * list is "Not found". Nothing is shown from sample data.
 */
export function ClubPage() {
  const { comp: compSlug, team: teamSlug } = useParams()
  const sport = useSport()
  const found = sport.status === 'ready' && !sport.board?.sample ? findClub(sport.board, compSlug, teamSlug) : null
  const analytics = useSportAnalytics(found?.comp.id)
  const club = useClub(found?.comp.id, found?.team)
  // The same words the API writes into the page for crawlers (server/src/seo.ts); a club the scoreboard lists may be indexed.
  const seo = found ? clubSeo(found.team, found.comp.name, found.comp.source) : null
  usePageTitle(seo?.title ?? null, seo?.description)

  if (sport.status === 'loading') return <Waiting />
  if (sport.status === 'unavailable') {
    return (
      <Container className="py-16">
        <h1 className="text-[28px] font-extrabold tracking-[-0.03em]">The scoreboard could not be loaded</h1>
        <p className="mt-3 max-w-[60ch] text-[16px] text-muted">This club’s page is built from the live scoreboard, which did not answer. It is asked again by itself; the page fills in when it does.</p>
      </Container>
    )
  }
  if (!found) return <NotFoundPage />
  return (
    <>
      <ClubView key={`${found.comp.id}~${found.team}`} comp={found.comp} team={found.team} analytics={analytics} club={club} />
      {/* The club in video: from its own channel, its competition's and sport broadcasters', where a title names it. Not there with fewer than two. */}
      <WatchStrip sport club={found.team} name={found.team} />
    </>
  )
}

/** The page's shape while the scoreboard is on its way. Nothing pretends to be a figure. */
function Waiting() {
  return (
    <section aria-busy="true" aria-label="Loading the club">
      <div className="bg-ink">
        <Container className="pb-9 pt-6">
          <div className="shimmer-dark h-5 w-44 rounded-[4px]" />
          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-12">
            <div>
              <div className="flex items-center gap-6"><div className="shimmer-dark size-16 rounded-full sm:size-24" /><div className="shimmer-dark h-14 w-2/3 rounded-[4px]" /></div>
              <div className="shimmer-dark mt-7 h-[104px] max-w-[620px] rounded-[4px]" />
            </div>
            <div className="shimmer-dark h-[220px] rounded-[4px]" />
          </div>
        </Container>
      </div>
      <div className="min-h-[60vh] bg-paper">
        <Container className="grid gap-4 py-8 xl:grid-cols-12">
          <div className="shimmer h-[300px] xl:col-span-8" />
          <div className="shimmer h-[300px] xl:col-span-4" />
        </Container>
      </div>
    </section>
  )
}
