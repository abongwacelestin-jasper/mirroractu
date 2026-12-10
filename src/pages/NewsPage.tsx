import React, { useEffect } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { twMerge } from 'tailwind-merge'

import { Credit, HeadlineCard, HeadlineImage, HeadlineRow, OtherMark, OutletIcon } from '@/components/feed/Headlines'
import { TrendingList } from '@/components/feed/WebTrends'
import { PulseList } from '@/components/live/Pulse'
import { OursMark } from '@/components/story/StoryParts'
import { StickyRail } from '@/components/ui/StickyRail'
import { Container, Hl, MonoDate, TextLink } from '@/components/ui'
import { CategoryId, getCategory, isFresh, newestFirst, sectionPath, STORIES, storyDate, storyPath } from '@/data'
import { getCountry } from '@/data/geo'
import { ago } from '@/live/webTrends'
import { useHeadlineItem } from '@/live/headlines'
import { SideBlock } from '@/pages/SectionPage'
import { NotFoundPage } from '@/pages/NotFoundPage'

const fullTime = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso))
  } catch {
    return iso
  }
}
const domainOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

/**
 * A headline from another outlet, on MirrorActu: /news/:id. What the outlet published about it
 * (headline, its own short description, picture, time), where it came from (desk, country), a
 * clear button to the full story at the outlet, the same event from other outlets, more from the
 * desk and the country, and our own stories on the desk. Never the article's text. Labelled as not
 * our reporting; search engines are told not to index it and that the outlet's page is the
 * original (server/src/seo.ts writes the same for the first load).
 */
export function NewsPage() {
  const { itemId } = useParams()
  const data = useHeadlineItem(itemId)

  // The outlet's article is the original: say so to search engines that run scripts, while this page is open.
  useEffect(() => {
    if (!data) return
    const link = document.createElement('link')
    link.rel = 'canonical'
    link.href = data.item.url
    link.dataset.newsCanonical = ''
    // After the layout's own head updates for this address (they run after this page's effects).
    const t = window.setTimeout(() => {
      document.head.querySelectorAll('link[rel="canonical"]').forEach((l) => l.remove())
      document.head.appendChild(link)
      document.title = `${data.item.title} (${data.item.source.name ?? 'another outlet'}) | MirrorActu`
    }, 0)
    return () => {
      window.clearTimeout(t)
      link.remove()
    }
  }, [data])

  if (data === undefined) return <NewsSkeleton />
  if (data === null) return <NotFoundPage />

  const { item, from, related, coverage } = data
  const outlet = item.source.name ?? 'the outlet'
  const domain = domainOf(item.source.url) ?? domainOf(item.url)
  const place = item.country && getCountry(item.country).code === item.country ? getCountry(item.country) : null
  const desks = data.desks.map((d) => getCategory(d)).filter((c): c is NonNullable<ReturnType<typeof getCategory>> => !!c)
  const desk = desks[0]
  // Our own stories on the same desks, or about the same country: newest first.
  const ours = newestFirst(STORIES.filter((s) => s.cats.some((c) => data.desks.includes(c)) || (place && (s.countries ?? []).includes(place.code)))).slice(0, 3)
  const fromCountry = data.country

  // Live data that belongs to the desk, for the side column.
  const deskId = desk?.id
  const liveKinds: ('fx' | 'weather' | 'sport' | 'trend')[] =
    deskId === 'business' ? ['fx'] : deskId === 'sport' ? ['sport'] : deskId === 'climate' ? ['weather'] : deskId === 'africa' ? ['fx', 'weather'] : ['weather', 'fx']
  const published = item.publishedAt ? fullTime(item.publishedAt) : null

  return (
    <article>
      {/* The outlet's headline, set as ours would be, with who published it and when, on the stage. */}
      <header className="bg-ink text-white">
        <Container className="pb-9 pt-7 lg:pb-14 lg:pt-11">
          <nav aria-label="Where this headline is from" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px] text-mirror-light">
            <span className="inline-flex items-center gap-2 font-semibold text-white"><OtherMark dark /> From other outlets</span>
            {desks.map((c) => (
              <Link key={c.id} to={sectionPath(c.id as CategoryId)} className="font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:text-white">{c.name}</Link>
            ))}
            {place && <span>{place.name}</span>}
            {!desk && !place && <span>{from.name}</span>}
          </nav>

          <div className={item.image ? 'mt-6 grid gap-x-12 gap-y-8 lg:mt-8 lg:grid-cols-12' : 'mt-6 lg:mt-8'}>
            <div className={item.image ? 'min-w-0 lg:col-span-7' : 'min-w-0'}>
              <h1 className={twMerge('font-bold tracking-[-0.04em] text-white', item.image ? 'text-[clamp(32px,4.2vw,60px)] leading-[1]' : 'max-w-[20ch] text-[clamp(36px,6vw,84px)] leading-[0.96]')} lang={item.lang ?? undefined}>
                {item.title}
              </h1>

              {/* Who published it, and when. */}
              <div className="mt-7 flex flex-wrap items-center gap-x-8 gap-y-4 border-t border-rule-dark pt-5 lg:mt-9">
                <span className="flex min-w-0 items-center gap-3">
                  <OutletIcon h={item} size={40} dark className="rounded-md" />
                  <span className="min-w-0 leading-tight">
                    <b className="block text-[16px] font-semibold" translate="no">{outlet}</b>
                    {domain && <a href={item.source.url ?? item.url} target="_blank" rel="noopener noreferrer nofollow" className="text-[13px] text-mirror underline-offset-2 hover:text-white hover:underline" translate="no">{domain}</a>}
                  </span>
                </span>
                {item.publishedAt && (
                  <span className="text-[13.5px] leading-tight">
                    <span className="block text-mirror">Published</span>
                    <time dateTime={item.publishedAt} title={published ?? undefined} className="font-semibold">{ago(item.publishedAt)}</time>
                    <span className="hidden text-mirror sm:inline">, {published}</span>
                  </span>
                )}
                <span className="text-[13.5px] leading-tight">
                  <span className="block text-mirror">Found here</span>
                  <time dateTime={item.firstSeen} className="font-semibold">{ago(item.firstSeen)}</time>
                </span>
              </div>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  data-track="headline:out"
                  className="group inline-flex items-center justify-center gap-2.5 rounded-full bg-signal py-3 pl-6 pr-5 text-[16px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover"
                >
                  <span>Read the full story at <span translate="no">{outlet}</span></span>
                  <ArrowUpRight className="size-[18px] transition-transform duration-200 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
                </a>
                <span className="text-[13px] text-mirror">Opens {domain ?? 'their site'} in a new tab.</span>
              </div>
            </div>

            {item.image && (
              <figure className="-mx-[18px] min-w-0 sm:mx-0 lg:col-span-5">
                <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="group block" aria-label={`Picture from ${outlet}: open the original`}>
                  <HeadlineImage h={item} ratio="aspect-[4/3]" dark eager credit={false} className="rounded-none sm:rounded-[var(--radius-media)]" />
                </a>
                <figcaption className="mt-2 px-[18px] text-[12.5px] text-mirror sm:px-0">
                  Image: <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-signal decoration-2 underline-offset-[3px] hover:text-white" translate="no">{outlet}</a>, shown from {outlet}’s own site.
                </figcaption>
              </figure>
            )}
          </div>
        </Container>
        <div aria-hidden="true" className="axis-x draw-x h-0.5" />
      </header>

      <Container className="pb-16 pt-8 lg:pb-24 lg:pt-12">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-x-10">
          <div className="min-w-0 lg:col-span-8">
            {/* Not ours: said before anything else the outlet wrote. */}
            <p className="flex items-start gap-3 rounded-[var(--radius-media)] bg-paper px-4 py-3.5 text-[14px] text-muted">
              <OtherMark className="mt-[4px]" />
              <span><b className="font-semibold text-ink">Not MirrorActu reporting.</b> This is {outlet}’s headline{item.description ? ' and its own short summary, as they published them' : ', as they published it'}. We have not checked it. The full story is on {outlet}’s site. <Link to="/how-we-work" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">How we work</Link></span>
            </p>

            {item.description ? (
              <section aria-label={`What ${outlet} says`} className="mt-9">
                <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-normal text-muted">
                  <OutletIcon h={item} size={16} /> <span>What <span translate="no">{outlet}</span> says</span>
                </h2>
                <blockquote cite={item.url} className="mt-3 max-w-[36em] border-l-[3px] border-ink pl-5 font-serif text-[22px] leading-[1.45] sm:pl-6 sm:text-[26px]" lang={item.lang ?? undefined}>
                  {item.description}
                </blockquote>
              </section>
            ) : (
              <p className="mt-9 max-w-[52ch] font-serif text-[20px] leading-[1.5] text-muted sm:text-[22px]">
                <span translate="no">{outlet}</span> shared its headline without a summary. The full story, with everything the outlet reported, is on {domain ?? 'its site'}.
              </p>
            )}

            {coverage.length > 0 && (
              <section aria-labelledby="coverage" data-reveal className="mt-14">
                <span aria-hidden="true" className="mb-3 block h-[3px] w-10 bg-ink" />
                <h2 id="coverage" className="text-[26px] font-bold tracking-[-0.03em]">The same story, from other outlets</h2>
                <p className="mt-1.5 text-[14px] text-muted">Headlines that look like the same event, newest first. Compare how each outlet tells it.</p>
                <ul className="mt-3 border-t border-rule">{coverage.map((h) => <HeadlineRow key={h.id} h={h} thumb />)}</ul>
              </section>
            )}

            {related.length > 0 && (
              <section aria-labelledby="related" data-reveal className="mt-14">
                <span aria-hidden="true" className="mb-3 block h-[3px] w-10 bg-ink" />
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 id="related" className="text-[26px] font-bold tracking-[-0.03em]">More from {desk ? desk.name : from.name}</h2>
                  {desk && <TextLink to={sectionPath(desk.id as CategoryId)} className="text-[14.5px]">All {desk.name}</TextLink>}
                </div>
                <div className="mt-6 grid gap-x-7 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                  {related.slice(0, 6).map((h) => <HeadlineCard key={h.id} h={h} />)}
                </div>
                {related.length > 6 && <ul className="mt-8 grid border-t border-rule md:grid-cols-2 md:gap-x-10">{related.slice(6).map((h) => <HeadlineRow key={h.id} h={h} thumb />)}</ul>}
              </section>
            )}

            {fromCountry.length > 0 && place && (
              <section aria-labelledby="country" data-reveal className="mt-14">
                <span aria-hidden="true" className="mb-3 block h-[3px] w-10 bg-ink" />
                <h2 id="country" className="text-[26px] font-bold tracking-[-0.03em]">More from {place.name}</h2>
                <div className="mt-6 grid gap-x-7 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                  {fromCountry.slice(0, 3).map((h) => <HeadlineCard key={h.id} h={h} />)}
                </div>
                {fromCountry.length > 3 && <ul className="mt-8 grid border-t border-rule md:grid-cols-2 md:gap-x-10">{fromCountry.slice(3).map((h) => <HeadlineRow key={h.id} h={h} thumb />)}</ul>}
              </section>
            )}

            <Credit list={{ credit: data.credit, fetchedAt: null, stale: false }} className="mt-10" />
          </div>

          <aside className="min-w-0 lg:col-span-4">
            <StickyRail offset={92} from={1024}>
              <SideBlock title="About this page">
                <dl className="grid grid-cols-[auto_1fr] gap-x-[18px] gap-y-2 pt-2 text-[14px]">
                  <dt className="text-muted">Reported by</dt><dd translate="no">{outlet}</dd>
                  {desks.length > 0 && <><dt className="text-muted">Desk</dt><dd>{desks.map((c) => c.name).join(', ')}</dd></>}
                  {place && <><dt className="text-muted">Country</dt><dd>{place.name}</dd></>}
                  <dt className="text-muted">Checked by us</dt><dd>No. This is another outlet’s reporting.</dd>
                  <dt className="text-muted">Found</dt><dd>Via {data.credit.name}, <time dateTime={item.firstSeen}>{ago(item.firstSeen)}</time></dd>
                </dl>
                <p className="mt-3 text-[13px] text-muted">We show other outlets’ headlines and their own short summaries so you can see what is being reported, and link to the original for the full story.</p>
              </SideBlock>

              {ours.length > 0 && (
                <SideBlock title={`From MirrorActu${desk ? `, ${desk.name}` : ''}`}>
                  <ul>
                    {ours.map((s) => (
                      <li key={s.id} className="border-b border-rule last:border-b-0">
                        <Link to={storyPath(s.id)} className="group block py-3">
                          <span className="flex items-center gap-2"><OursMark /><MonoDate className={isFresh(s) ? 'text-signal-deep' : 'text-muted'}>{storyDate(s, true)}</MonoDate></span>
                          <span className="mt-1 block text-[16px] font-semibold leading-snug"><Hl>{s.h}</Hl></span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </SideBlock>
              )}

              <PulseList kinds={liveKinds} title={desk ? `Live on ${desk.name}` : 'Live now'} />
              <TrendingList max={5} />

              <AdSlot format="mpu" slot={2} placement="a headline page from another outlet, right-hand column" className="mb-10" />
            </StickyRail>
          </aside>
        </div>
      </Container>
    </article>
  )
}

function NewsSkeleton() {
  return (
    <div className="bg-ink" aria-busy="true" aria-label="Loading">
      <Container className="pb-14 pt-7 lg:pt-11">
        <div className="h-5 w-48 animate-pulse rounded-full bg-ink-2" />
        <div className="mt-8 h-14 w-full max-w-[900px] animate-pulse rounded bg-ink-2" />
        <div className="mt-3 h-14 w-2/3 max-w-[700px] animate-pulse rounded bg-ink-2" />
        <div className="mt-10 h-12 w-72 animate-pulse rounded-full bg-ink-2" />
      </Container>
    </div>
  )
}
