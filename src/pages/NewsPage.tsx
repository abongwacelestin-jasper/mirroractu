import React, { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Lock } from 'lucide-react'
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
import { useHeadlineDetails, useHeadlineItem, useVisibleHeadlines } from '@/live/headlines'
import { CiteDialog, Coins } from '@/components/news/CiteDialog'
import { NewsActionBar, ReportDialog, useSpeech } from '@/components/news/NewsActions'
import { AtAGlance, BackgroundSection, CoverageTimeline, Fact, MostLiked, WhyNow } from '@/components/news/NewsSections'
import { SITE_ORIGIN, ShareSheet, shareOrOpen } from '@/components/news/ShareSheet'
import { Work, parseName } from '@/lib/cite'
import { useTextSize } from '@/lib/store'
import { SideBlock } from '@/pages/SectionPage'
import { NotFoundPage } from '@/pages/NotFoundPage'

const fullTime = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso))
  } catch {
    return iso
  }
}
const languageName = (code: string | null) => {
  if (!code) return null
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code.split('-')[0]) ?? code
  } catch {
    return code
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
 * A headline from another outlet, on MirrorActu: /news/:id. Everything we may show about it, and
 * never the article's text:
 *   - what the outlet published (headline, its own summary, picture, time) and a clear button to
 *     the full story at the outlet, with a paywall notice when the outlet declares one;
 *   - At a glance: outlet, bylines, times, section, read time, language, country, desk, tags,
 *     when we found it and how many outlets report it (the publisher's own metadata, read from
 *     its page's <head> by the API: server/src/headlines/publisher.ts);
 *   - Why this is in the news: matching searches and Wikipedia reading, and the country's live
 *     figures when relevant; Coverage: the same story across outlets as a timeline;
 *   - Background: Wikipedia's summaries (CC BY-SA 4.0) of the country and names in the headline;
 *   - actions: like/dislike (counted), save, share (with a QR code), listen, cite (the original
 *     article), follow, hide the outlet, report a problem.
 * Labelled as not our reporting; search engines are told not to index it and that the outlet's
 * page is the original (server/src/seo.ts writes the same for the first load).
 */
export function NewsPage() {
  const { itemId } = useParams()
  const data = useHeadlineItem(itemId)
  const details = useHeadlineDetails(itemId)
  const [size] = useTextSize()
  const [shareOpen, setShareOpen] = useState(false)
  const [citeOpen, setCiteOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const meta = details?.publisher.status === 'ok' ? details.publisher : null
  const summary = details?.publisher.description ?? data?.item.description ?? null
  const speech = useSpeech(data ? `${data.item.title}. ${summary ?? ''}` : '', data?.item.lang ?? null)
  const work: Omit<Work, 'accessed'> | null = useMemo(() => {
    if (!data) return null
    const outlet = data.item.source.name ?? domainOf(data.item.url) ?? 'Unknown outlet'
    return {
      id: `news-${data.item.id}`,
      title: data.item.title,
      authors: meta?.authors.length ? meta.authors.map(parseName) : [{ literal: outlet }],
      site: meta?.siteName ?? outlet,
      publisher: outlet,
      published: data.item.publishedAt ?? meta?.publishedAt ?? null,
      updated: meta?.modifiedAt ?? null,
      url: meta?.canonical ?? data.item.url,
      lang: data.item.lang,
    }
  }, [data, meta])
  const coverageAll = useVisibleHeadlines(data?.coverage ?? [])
  const relatedAll = useVisibleHeadlines(data?.related ?? [])
  const countryAll = useVisibleHeadlines(data?.country ?? [])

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

  const { from } = data
  const related = relatedAll
  const coverage = coverageAll
  // The publisher's own picture when GNews sent none (shown only where pictures are on).
  const item = !data.item.image && meta?.image && data.images ? { ...data.item, image: meta.image } : data.item
  const outlet = item.source.name ?? 'the outlet'
  const domain = domainOf(item.source.url) ?? domainOf(item.url)
  const place = item.country && getCountry(item.country).code === item.country ? getCountry(item.country) : null
  const desks = data.desks.map((d) => getCategory(d)).filter((c): c is NonNullable<ReturnType<typeof getCategory>> => !!c)
  const desk = desks[0]
  // Our own stories on the same desks, or about the same country: newest first.
  const ours = newestFirst(STORIES.filter((s) => s.cats.some((c) => data.desks.includes(c)) || (place && (s.countries ?? []).includes(place.code)))).slice(0, 3)
  const fromCountry = countryAll

  // Live data that belongs to the desk, for the side column.
  const deskId = desk?.id
  const liveKinds: ('fx' | 'weather' | 'sport' | 'trend')[] =
    deskId === 'business' ? ['fx'] : deskId === 'sport' ? ['sport'] : deskId === 'climate' ? ['weather'] : deskId === 'africa' ? ['fx', 'weather'] : ['weather', 'fx']
  const published = item.publishedAt ? fullTime(item.publishedAt) : null
  const byline = meta?.authors.length ? meta.authors.join(', ').replace(/, ([^,]*)$/, ' and $1') : null
  const outlets = new Set([item, ...coverage].map((h) => h.source.name ?? h.url)).size
  const updated = meta?.modifiedAt && item.publishedAt && new Date(meta.modifiedAt).getTime() - new Date(item.publishedAt).getTime() > 10 * 60000 ? meta.modifiedAt : null
  const facts: Fact[] = [
    { term: 'Outlet', value: <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2"><OutletIcon h={item} size={16} /><span translate="no">{meta?.siteName ?? outlet}</span>{domain && <a href={item.source.url ?? item.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 break-all font-normal text-muted underline-offset-2 hover:underline" translate="no">{domain}</a>}</span> },
    { term: 'Byline', value: byline ? <span translate="no">{byline}</span> : <span className="font-normal text-muted">{details === undefined ? 'Looking…' : 'Not given'}</span> },
    ...(item.publishedAt ? [{ term: 'Published', value: <time dateTime={item.publishedAt}>{published}</time> }] : []),
    ...(updated ? [{ term: 'Updated', value: <time dateTime={updated}>{fullTime(updated)}</time> }] : []),
    ...(meta?.section ? [{ term: 'Section', value: <span translate="no">{meta.section}</span> }] : []),
    ...(meta?.readMinutes ? [{ term: 'Read time', value: `About ${meta.readMinutes} min at ${outlet}` }] : []),
    ...(item.lang ? [{ term: 'Language', value: languageName(meta?.lang ?? item.lang) }] : []),
    ...(place ? [{ term: 'Country', value: place.name }] : []),
    ...(desks.length ? [{ term: 'Desk', value: <span className="flex flex-wrap gap-x-3">{desks.map((c) => <Link key={c.id} to={sectionPath(c.id as CategoryId)} className="underline decoration-signal decoration-2 underline-offset-4">{c.name}</Link>)}</span> }] : []),
    ...(meta?.paywalled ? [{ term: 'Access', value: `Paywalled at ${outlet}`, tone: 'signal' as const }] : []),
    ...(meta?.keywords.length ? [{ term: 'Tags', value: <span className="font-normal" translate="no">{meta.keywords.slice(0, 6).join(', ')}</span> }] : []),
    { term: 'Found on MirrorActu', value: <span>Via {data.credit.name}, <time dateTime={item.firstSeen}>{ago(item.firstSeen)}</time></span> },
    { term: 'Coverage', value: outlets > 1 ? `${outlets} outlets reporting this` : 'Only this outlet so far' },
  ]
  const share = () => shareOrOpen(item.title, `/news/${item.id}`, () => setShareOpen(true))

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
                {byline ? (
                  <span className="min-w-0 text-[13.5px] leading-tight">
                    <span className="block text-mirror">By</span>
                    <span className="font-semibold" translate="no">{byline}</span>
                  </span>
                ) : (
                  <span className="text-[13.5px] leading-tight">
                    <span className="block text-mirror">Found here</span>
                    <time dateTime={item.firstSeen} className="font-semibold">{ago(item.firstSeen)}</time>
                  </span>
                )}
                {meta?.readMinutes && (
                  <span className="text-[13.5px] leading-tight">
                    <span className="block text-mirror">Length</span>
                    <span className="font-semibold">{meta.readMinutes} min read</span>
                  </span>
                )}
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
                {meta?.paywalled ? (
                  <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-white"><Lock className="size-3.5 text-signal" aria-hidden="true" /> Paywalled at <span translate="no">{outlet}</span>: you may need a subscription.</span>
                ) : (
                  <span className="text-[13px] text-mirror">Opens {domain ?? 'their site'} in a new tab.</span>
                )}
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

      {/* What a reader can do with it. */}
      <div className="border-b border-rule bg-white">
        <Container className="py-2.5">
          <NewsActionBar
            item={item}
            reactions={details?.reactions}
            speech={speech}
            onShare={share}
            onCite={() => setCiteOpen(true)}
            onReport={() => setReportOpen(true)}
            desk={desk ? { id: desk.id, name: desk.name } : null}
            place={place ? { code: place.code, name: place.name } : null}
          />
        </Container>
      </div>

      <Container className="pb-16 pt-8 lg:pb-24 lg:pt-12">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-x-10">
          <div className="min-w-0 lg:col-span-8">
            {/* Not ours: said before anything else the outlet wrote. */}
            <p className="flex items-start gap-3 rounded-[var(--radius-media)] bg-paper px-4 py-3.5 text-[14px] text-muted">
              <OtherMark className="mt-[4px]" />
              <span><b className="font-semibold text-ink">Not MirrorActu reporting.</b> This is {outlet}’s headline{summary ? ' and its own short summary, as they published them' : ', as they published it'}. We have not checked it. The full story is on {outlet}’s site. <Link to="/how-we-work" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">How we work</Link></span>
            </p>

            {summary ? (
              <section aria-label={`What ${outlet} says`} className="mt-9">
                <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-normal text-muted">
                  <OutletIcon h={item} size={16} /> <span>What <span translate="no">{outlet}</span> says</span>
                </h2>
                <blockquote cite={item.url} className={twMerge('mt-3 max-w-[36em] border-l-[3px] border-ink pl-5 font-serif leading-[1.45] sm:pl-6', size === 'l' ? 'text-[25px] sm:text-[30px]' : 'text-[22px] sm:text-[26px]')} lang={item.lang ?? undefined}>
                  {summary}
                </blockquote>
                <p className="mt-3 pl-5 text-[13px] text-muted sm:pl-6">
                  {details?.publisher.description && details.publisher.description !== item.description ? `${outlet}’s own preview of the article, from its page.` : `${outlet}’s own summary, as published.`}{' '}
                  <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">The full story is at {outlet}</a>
                </p>
              </section>
            ) : (
              <p className="mt-9 max-w-[52ch] font-serif text-[20px] leading-[1.5] text-muted sm:text-[22px]">
                <span translate="no">{outlet}</span> shared its headline without a summary. The full story, with everything the outlet reported, is on {domain ?? 'its site'}.
              </p>
            )}

            <AtAGlance facts={facts} className="mt-14" />
            {details === undefined && <p className="mt-3 flex items-center gap-2 text-[13px] text-muted"><span className="size-2 animate-pulse rounded-full bg-signal" aria-hidden="true" /> Reading {outlet}’s page for its byline and details…</p>}

            {details && (
              <div className="mt-14">
                <WhyNow signals={details.signals} title={item.title} country={item.country ?? data.from.country} desk={desk?.id ?? null} />
              </div>
            )}

            {coverage.length > 0 && (
              <div data-reveal className="mt-14">
                <CoverageTimeline current={item} others={coverage} />
              </div>
            )}

            {details && details.background.length > 0 && (
              <div data-reveal className="mt-14">
                <BackgroundSection items={details.background} />
              </div>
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
                <p className="pt-1 text-[14px] text-muted">We show other outlets’ headlines, their own short summaries and facts about the article, so you can see what is being reported. The full story is always at the outlet. We have not checked it.</p>
                <p className="mt-3 text-[14px]"><button type="button" onClick={() => setCiteOpen(true)} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Cite the original article</button></p>
              </SideBlock>

              <MostLiked exclude={item.id} />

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

      {work && <Coins work={work} />}
      <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} title={item.title} path={`/news/${item.id}`} note={<>Shared links open this page on MirrorActu, which links to {outlet}’s original.</>} />
      {work && <CiteDialog open={citeOpen} onClose={() => setCiteOpen(false)} work={work} origin={{ outlet, viaUrl: `${SITE_ORIGIN}/news/${item.id}` }} />}
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} id={item.id} title={item.title} />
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
