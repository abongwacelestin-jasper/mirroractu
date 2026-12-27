import { headExtra } from '@/lib/head'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { safeHref } from '@/lib/url'
import { ArrowUpRight, Lock, Play } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { twMerge } from 'tailwind-merge'

import { Credit, HeadlineImage, HeadlineRow, OtherMark, OutletIcon } from '@/components/feed/Headlines'
import { TrendingList } from '@/components/feed/WebTrends'
import { PulseList } from '@/components/live/Pulse'
import { OursMark } from '@/components/story/StoryParts'
import { StickyRail } from '@/components/layout/StickyRail'
import { Container, Hl, MonoDate, TextLink } from '@/components/ui'
import { CategoryId, getCategory, isFresh, newestFirst, sectionPath, STORIES, storyDate, storyPath } from '@/data'
import { getCountry } from '@/data/geo'
import { ago } from '@/live/webTrends'
import { useHeadlineDetails, useHeadlineItem, useVisibleHeadlines } from '@/live/headlines'
import { noteHeadlineOpened } from '@/lib/useDeskNav'
import { Comments } from '@/components/comments/Comments'
import { MostDiscussed } from '@/components/comments/Discussions'
import { CiteDialog, Coins } from '@/components/news/CiteDialog'
import { NewsActionBar, ReportDialog, usePageListen } from '@/components/news/NewsActions'
import { trackOf } from '@/live/listen'
import { AtAGlance, BackgroundSection, CoverageTimeline, Fact, MostLiked, SectionHead, WhyNow } from '@/components/news/NewsSections'
import { SITE_ORIGIN, ShareSheet, shareOrOpen } from '@/components/news/ShareSheet'
import { Work, parseName } from '@/lib/cite'
import { useTextSize } from '@/lib/store'
import { SideBlock } from '@/components/layout/SideBlock'
import { NotFoundPage } from '@/pages/NotFoundPage'

const fullTime = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso))
  } catch {
    return iso
  }
}
const shortTime = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso))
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
 * A headline from another outlet, on MirrorActu: /news/:id. Everything we may show about it. The
 * article's full text only for an outlet that has given its permission (the API sends `body` for
 * those alone: server/src/headlines/lists.ts, fullTextAllowed); it is then set as a reading view,
 * credited and linked to the original. For every other outlet, never the full text:
 *   - what the outlet published (headline, its own summary, picture, time), a short excerpt of
 *     the opening of its report when the feed carries one (quoted, credited, capped by the API:
 *     server/src/headlines/lists.ts, excerptOf) and, directly under it, a clear button to the
 *     full story at the outlet, with a paywall notice when the outlet declares one;
 *   - At a glance: outlet, bylines, times, section, read time, language, country, desk, tags,
 *     when we found it and how many outlets report it (the publisher's own metadata, read from
 *     its page's <head> by the API: server/src/headlines/publisher.ts);
 *   - Why this is in the news: matching searches and Wikipedia reading, and the country's live
 *     figures when relevant; Coverage: the same story across outlets as a timeline;
 *   - Background: Wikipedia's summaries (CC BY-SA 4.0) of the country and names in the headline;
 *   - actions: like/dislike (counted), save, share (with a QR code), listen, cite (the original
 *     article), follow, hide the outlet, report a problem;
 *   - Discussion: MirrorActu readers' threaded comments on the outlet's report, moderated like
 *     comments on our stories (components/comments). Never in the server-rendered copy.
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
  /** Comments in the discussion below; null until known, or when comments are off */
  const [discussion, setDiscussion] = useState<number | null>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  const meta = details?.publisher.status === 'ok' ? details.publisher : null
  const summary = details?.publisher.description ?? data?.item.description ?? null
  // What Listen reads: the headline, the outlet, then the article in full where the outlet allows it, otherwise the summary and excerpt.
  const listenTrack = useMemo(() => (data ? trackOf(data.item, summary) : null), [data, summary])
  const speech = usePageListen(listenTrack)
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

  // The masthead's desks: this headline is no longer new on its desks, and they count as a little more used (kept in this browser only).
  const openedId = data?.item.id
  useEffect(() => {
    if (data) noteHeadlineOpened(data.item.id, data.desks)
  }, [openedId])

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

  // The action bar is pinned once the marker above it passes under the masthead (58px on wide screens, the whole top block from 1280px).
  const ready = !!data
  useEffect(() => {
    const el = sentinel.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const top = 58 + headExtra()
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < top + 2), { rootMargin: `-${top + 1}px 0px 0px 0px` })
    io.observe(el)
    return () => io.disconnect()
  }, [ready])

  if (data === undefined) return <NewsSkeleton />
  if (data === null) return <NotFoundPage />

  const { from } = data
  const related = relatedAll
  const coverage = coverageAll
  // The publisher's own picture when GNews sent none (shown only where pictures are on).
  const item = !data.item.image && meta?.image && data.images ? { ...data.item, image: meta.image } : data.item
  const outlet = item.source.name ?? 'the outlet'
  const domain = domainOf(safeHref(item.source.url) ?? null) ?? domainOf(item.url)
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
  // Some publishers put their publishing system's own fields in the keywords ("content-type: Default",
  // "contentId: 69be…"): those are not tags a reader can use, so they are left out, as are very long ones.
  const tags = (meta?.keywords ?? []).filter((k) => k.length <= 40 && !/^[\w-]+\s*:/.test(k) && !/[0-9a-f]{8}-[0-9a-f]{4}/i.test(k) && !/(…|\.\.\.)$/.test(k))
  const facts: Fact[] = [
    { term: 'Outlet', value: <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5"><OutletIcon h={item} size={14} /><span translate="no">{meta?.siteName ?? outlet}</span>{domain && <a href={safeHref(item.source.url) ?? item.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 break-all font-normal text-muted underline-offset-2 hover:underline" translate="no">{domain}</a>}</span> },
    { term: 'Byline', value: byline ? <span translate="no">{byline}</span> : <span className="font-normal text-muted">{details === undefined ? 'Looking…' : 'Not given'}</span> },
    ...(item.publishedAt ? [{ term: 'Published', value: <time dateTime={item.publishedAt} title={published ?? undefined}>{shortTime(item.publishedAt)}</time> }] : []),
    ...(updated ? [{ term: 'Updated', value: <time dateTime={updated} title={fullTime(updated)}>{shortTime(updated)}</time> }] : []),
    ...(meta?.section ? [{ term: 'Section', value: <span translate="no">{meta.section}</span> }] : []),
    ...(meta?.readMinutes ? [{ term: 'Read time', value: `About ${meta.readMinutes} min at ${outlet}` }] : []),
    ...(item.lang ? [{ term: 'Language', value: languageName(meta?.lang ?? item.lang) }] : []),
    ...(place ? [{ term: 'Country', value: place.name }] : []),
    ...(desks.length ? [{ term: 'Desk', value: <span className="flex flex-wrap gap-x-3">{desks.map((c) => <Link key={c.id} to={sectionPath(c.id as CategoryId)} className="underline decoration-signal decoration-2 underline-offset-[3px]">{c.name}</Link>)}</span> }] : []),
    ...(meta?.paywalled ? [{ term: 'Access', value: `Paywalled at ${outlet}`, tone: 'signal' as const }] : []),
    ...(tags.length ? [{ term: 'Tags', value: <span className="font-normal" translate="no">{tags.slice(0, 6).join(', ')}</span> }] : []),
    { term: 'Found on MirrorActu', value: <span>Via {data.credit.name}, <time dateTime={item.firstSeen}>{ago(item.firstSeen)}</time></span> },
    { term: 'Coverage', value: outlets > 1 ? `${outlets} outlets reporting this` : 'Only this outlet so far' },
  ]
  const share = () => shareOrOpen(item.title, `/news/${item.id}`, () => setShareOpen(true))
  // The opening of the outlet's report, cut short by the API. When it opens with the summary's own
  // words (many outlets' summary is their first sentence), the summary is not shown twice.
  // The whole article, for an outlet that allows it: it takes the excerpt's place.
  const body = data.item.body?.trim() || null
  const bodyParas = body ? body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : []
  const bodyMinutes = body ? Math.max(1, Math.round(body.split(/\s+/).length / 230)) : 0
  const excerpt = body ? null : data.item.excerpt?.trim() || null
  const flat = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const excerptCovers = !!(body ?? excerpt) && !!summary && flat(body ?? excerpt ?? '').includes(flat(summary.replace(/…$/, '')).slice(0, 90))
  const glanceNote = `From ${outlet}’s page`
  const glanceFooter = <button type="button" onClick={() => setCiteOpen(true)} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">Cite the original article</button>

  return (
    <article>
      {/* The outlet's headline, set as ours would be, with who published it and when, on the stage. */}
      <header className="bg-ink text-white">
        <Container className="pb-6 pt-5 lg:pb-8 lg:pt-6">
          <nav aria-label="Where this headline is from" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-mirror-light">
            <span className="inline-flex items-center gap-2 font-semibold text-white"><OtherMark dark /> From other outlets</span>
            {desks.map((c) => (
              <Link key={c.id} to={sectionPath(c.id as CategoryId)} className="font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:text-white">{c.name}</Link>
            ))}
            {place && <span>{place.name}</span>}
            {!desk && !place && <span>{from.name}</span>}
          </nav>

          <div className={item.image ? 'mt-4 grid gap-x-10 gap-y-5 lg:mt-5 lg:grid-cols-12 lg:items-start' : 'mt-4 lg:mt-5'}>
            <div className={item.image ? 'min-w-0 lg:col-span-8' : 'min-w-0'}>
              <h1 className={twMerge('text-balance font-bold tracking-[-0.035em] text-white', item.image ? 'max-w-[30ch] text-[clamp(28px,3.1vw,46px)] leading-[1.04]' : 'max-w-[28ch] text-[clamp(30px,3.8vw,54px)] leading-[1.02]')} lang={item.lang ?? undefined}>
                {item.title}
              </h1>

              {/* Who published it, and when. */}
              <div className="mt-4 flex flex-wrap items-center gap-x-7 gap-y-3 border-t border-rule-dark pt-3.5 lg:mt-5">
                <span className="flex min-w-0 items-center gap-2.5">
                  <OutletIcon h={item} size={32} dark className="rounded-md" />
                  <span className="min-w-0 leading-tight">
                    <b className="block text-[15px] font-semibold" translate="no">{outlet}</b>
                    {domain && <a href={safeHref(item.source.url) ?? item.url} target="_blank" rel="noopener noreferrer nofollow" className="text-[12.5px] text-mirror underline-offset-2 hover:text-white hover:underline" translate="no">{domain}</a>}
                  </span>
                </span>
                {item.publishedAt && (
                  <span className="text-[13px] leading-tight">
                    <span className="block text-mirror">Published</span>
                    <time dateTime={item.publishedAt} title={published ?? undefined} className="font-semibold">{ago(item.publishedAt)}</time>
                    <span className="hidden text-mirror sm:inline">, {shortTime(item.publishedAt)}</span>
                  </span>
                )}
                {byline ? (
                  <span className="min-w-0 text-[13px] leading-tight">
                    <span className="block text-mirror">By</span>
                    <span className="font-semibold" translate="no">{byline}</span>
                  </span>
                ) : (
                  <span className="text-[13px] leading-tight">
                    <span className="block text-mirror">Found here</span>
                    <time dateTime={item.firstSeen} className="font-semibold">{ago(item.firstSeen)}</time>
                  </span>
                )}
                {meta?.readMinutes && (
                  <span className="text-[13px] leading-tight">
                    <span className="block text-mirror">Length</span>
                    <span className="font-semibold">{meta.readMinutes} min read</span>
                  </span>
                )}
              </div>

              <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4 lg:mt-5">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  data-track="headline:out"
                  className="group inline-flex items-center justify-center gap-2 rounded-full bg-signal py-2.5 pl-5 pr-4 text-[15px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover"
                >
                  <span>Read the full story at<span translate="no">{` ${outlet}`}</span></span>
                  <ArrowUpRight className="size-[17px] transition-transform duration-200 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
                </a>
                {meta?.paywalled ? (
                  <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-white"><Lock className="size-3.5 text-signal" aria-hidden="true" /> {`Paywalled at ${outlet}: you may need a subscription.`}</span>
                ) : (
                  <span className="text-[12.5px] text-mirror">Opens {domain ?? 'their site'} in a new tab.</span>
                )}
              </div>
            </div>

            {item.image && (
              <figure className="-mx-[18px] min-w-0 sm:mx-0 lg:col-span-4">
                <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="group block" aria-label={`Picture from ${outlet}: open the original`}>
                  <HeadlineImage h={item} ratio="aspect-[16/10]" dark eager credit={false} className="rounded-none sm:rounded-[var(--radius-media)]" />
                </a>
                <figcaption className="mt-1.5 px-[18px] text-[12px] text-mirror sm:px-0">
                  Image: <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-signal decoration-2 underline-offset-[3px] hover:text-white">{outlet}</a>{` (shown from ${outlet}’s own site)`}
                </figcaption>
              </figure>
            )}
          </div>
        </Container>
        <div aria-hidden="true" className="axis-x draw-x h-0.5" />
      </header>

      {/* What a reader can do with it: pinned under the masthead on wide screens, with the headline once the top has scrolled away. */}
      <div ref={sentinel} aria-hidden="true" className="h-0" />
      <div className={twMerge('z-20 border-b border-rule bg-white/95 backdrop-blur-sm lg:sticky lg:top-[58px] xl:top-[calc(58px+var(--head-x))]', stuck && 'lg:shadow-[0_8px_20px_-14px_rgba(14,20,36,.45)]')}>
        <Container className="py-1.5">
          <NewsActionBar
            item={item}
            reactions={details?.reactions}
            speech={speech}
            onShare={share}
            onCite={() => setCiteOpen(true)}
            onReport={() => setReportOpen(true)}
            discussion={{ count: discussion, onOpen: () => document.getElementById('comments')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
            desk={desk ? { id: desk.id, name: desk.name } : null}
            place={place ? { code: place.code, name: place.name } : null}
            middle={
              <p aria-hidden={!stuck} className={twMerge('flex min-w-0 items-center gap-2 text-[13.5px] transition-opacity duration-200', stuck ? 'opacity-100' : 'pointer-events-none opacity-0')}>
                <OtherMark className="flex-none" />
                <b className="flex-none font-semibold" translate="no">{outlet}</b>
                <span className="truncate text-muted" lang={item.lang ?? undefined}>{item.title}</span>
              </p>
            }
          />
        </Container>
      </div>

      <Container className="pb-12 pt-6 lg:pb-16 lg:pt-7">
        <div className="grid gap-9 lg:grid-cols-12 lg:gap-x-10">
          <div className="min-w-0 lg:col-span-8">
            {/* Not ours, and what the outlet says: one block, the disclosure first. */}
            <section aria-labelledby="outlet-says" className="overflow-hidden rounded-[var(--radius-media)] border border-rule">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-rule bg-paper px-4 py-2 sm:px-5">
                <p className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink"><OtherMark /> Not MirrorActu reporting</p>
                <h2 id="outlet-says" className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold tracking-normal text-muted">
                  <OutletIcon h={item} size={14} /> <span>{`What ${outlet} says`}</span>
                </h2>
              </div>
              <div className="px-4 pb-3.5 pt-4 sm:px-5">
                {summary && !excerptCovers ? (
                  <blockquote cite={item.url} className={twMerge('max-w-[40em] border-l-[3px] border-ink pl-4 font-serif leading-[1.45]', size === 'l' ? 'text-[22px] sm:text-[25px]' : 'text-[19px] sm:text-[21px]')} lang={item.lang ?? undefined}>
                    {summary}
                  </blockquote>
                ) : excerpt || body ? null : (
                  <p className="max-w-[52ch] font-serif text-[18px] leading-[1.5] text-muted sm:text-[19px]">
                    {`${outlet} shared its headline without a summary. The full story, with everything the outlet reported, is on ${domain ?? 'its site'}.`}
                  </p>
                )}
                {/* The outlet's whole article, where it allows that: a reading view, credited above and below, linked to the original. */}
                {body && (
                  <div className={summary && !excerptCovers ? 'mt-5 border-t border-rule pt-4' : ''}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-semibold text-muted">
                      <OutletIcon h={item} size={14} />
                      <span>{`The full article, from ${outlet}${byline ? `, by ${byline}` : ''}`}</span>
                      {item.publishedAt && <span className="font-normal">{`· published ${shortTime(item.publishedAt)}`}</span>}
                      <span className="font-normal">{`· ${bodyMinutes} min read`}</span>
                    </div>
                    {speech && speech.state === 'idle' && (
                      <button
                        type="button"
                        onClick={speech.press}
                        data-track="news:listen:article"
                        className="mt-3 inline-flex items-center gap-2.5 rounded-full border border-rule-strong py-1.5 pl-1.5 pr-4 text-[14px] font-semibold text-ink transition-colors duration-150 hover:border-ink"
                      >
                        <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-full bg-ink text-white"><Play className="size-3.5 translate-x-px" fill="currentColor" /></span>
                        <span>{`Listen to this article, about ${speech.minutes} min`}</span>
                      </button>
                    )}
                    <div lang={item.lang ?? undefined} className={twMerge('mt-4 max-w-[38em] space-y-[1.05em] font-serif leading-[1.62] text-ink [overflow-wrap:anywhere]', size === 'l' ? 'text-[20.5px] sm:text-[22.5px]' : 'text-[18px] sm:text-[19.5px]')}>
                      {bodyParas.map((p, i) => <p key={i} className={i === 0 ? 'first-letter:float-left first-letter:mr-2 first-letter:mt-[0.08em] first-letter:font-display first-letter:text-[3.1em] first-letter:font-bold first-letter:leading-[0.82] first-letter:text-ink' : undefined}>{p}</p>)}
                    </div>
                    <div className="mt-6 flex flex-col gap-2 border-t border-rule pt-4 sm:flex-row sm:items-center sm:gap-4">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        data-track="headline:out:article"
                        className="group inline-flex items-center justify-center gap-2 rounded-full bg-ink py-2.5 pl-5 pr-4 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3"
                      >
                        <span>Read the original at<span translate="no">{` ${outlet}`}</span></span>
                        <ArrowUpRight className="size-[17px] text-signal transition-transform duration-200 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
                      </a>
                      <span className="text-[12.5px] text-muted">{`Reporting and words by ${outlet}. Their page, on ${domain ?? 'their site'}, has their pictures and any later updates.`}</span>
                    </div>
                  </div>
                )}
                {/* The opening of the outlet's report, quoted and credited, with the way to the rest directly under it. */}
                {excerpt && (
                  <figure className={summary && !excerptCovers ? 'mt-5 border-t border-rule pt-4' : ''}>
                    <figcaption className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-semibold text-muted">
                      <OutletIcon h={item} size={14} />
                      <span>{`From ${outlet}${item.publishedAt ? `, published ${shortTime(item.publishedAt)}` : ''}`}</span>
                      <span className="font-normal">{`· an excerpt, about ${Math.max(1, Math.round(excerpt.length / 100) * 100)} characters of their report`}</span>
                    </figcaption>
                    <blockquote cite={item.url} className={twMerge('mt-2.5 max-w-[40em] space-y-[0.8em] border-l-[3px] border-ink pl-4 font-serif leading-[1.55] text-ink', size === 'l' ? 'text-[20px] sm:text-[22px]' : 'text-[17.5px] sm:text-[19px]')} lang={item.lang ?? undefined}>
                      {excerpt.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}
                    </blockquote>
                    <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        data-track="headline:out:excerpt"
                        className="group inline-flex items-center justify-center gap-2 rounded-full bg-ink py-2.5 pl-5 pr-4 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-ink-3"
                      >
                        <span>Read the full story at<span translate="no">{` ${outlet}`}</span></span>
                        <ArrowUpRight className="size-[17px] text-signal transition-transform duration-200 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
                      </a>
                      <span className="text-[12.5px] text-muted">{meta?.paywalled ? `Paywalled at ${outlet}: you may need a subscription.` : `The rest is on ${domain ?? 'their site'}, which opens in a new tab.`}</span>
                    </div>
                  </figure>
                )}
                <p className="mt-3 text-[12.5px] leading-[1.5] text-muted">
                  {`This is ${outlet}’s headline${body ? ' and its article in full, as they published them, shown here with their permission' : excerpt ? (summary && !excerptCovers ? ', its own short summary and the opening of its report, as they published them' : ' and the opening of its report, as they published them') : summary ? ' and its own short summary, as they published them' : ', as they published it'}${summary && details?.publisher.description && details.publisher.description !== item.description ? ' (the summary is the preview on its page)' : ''}. We have not checked it. `}
                  <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px]">{body ? 'The original is at' : 'The full story is at'} {outlet}</a>.{' '}
                  <Link to="/how-we-work" className="font-semibold text-ink underline decoration-rule-strong decoration-2 underline-offset-[3px] hover:decoration-signal">How we work</Link>
                </p>
              </div>
            </section>

            {/* Phones and tablets: the facts come straight after the summary. */}
            <AtAGlance id="glance-inline" facts={facts} note={glanceNote} footer={glanceFooter} className="mt-6 lg:hidden" />
            {details === undefined && <p className="mt-3 flex items-center gap-2 text-[12.5px] text-muted"><span className="size-2 animate-pulse rounded-full bg-signal" aria-hidden="true" /> Reading {outlet}’s page for its byline and details…</p>}

            {details && (
              <div className="mt-8 empty:hidden">
                <WhyNow signals={details.signals} title={item.title} country={item.country ?? data.from.country} desk={desk?.id ?? null} />
              </div>
            )}

            {coverage.length > 0 && (
              <div data-reveal className="mt-8">
                <CoverageTimeline current={item} others={coverage} />
              </div>
            )}

            {details && details.background.length > 0 && (
              <div data-reveal className="mt-8">
                <BackgroundSection items={details.background} />
              </div>
            )}

            {/* MirrorActu readers' discussion of the outlet's report (components/comments). */}
            <Comments key={item.id} target={{ kind: 'headline', id: item.id, outlet }} onTotal={setDiscussion} />

            {related.length > 0 && (
              <section aria-labelledby="related" data-reveal className="mt-8">
                <SectionHead id="related" title={`More from ${desk ? desk.name : from.name}`} action={desk && <TextLink to={sectionPath(desk.id as CategoryId)} className="text-[13.5px]">All {desk.name}</TextLink>} />
                <ul className="mt-2 grid md:grid-cols-2 md:gap-x-8">{related.map((h) => <HeadlineRow key={h.id} h={h} thumb dense />)}</ul>
              </section>
            )}

            {fromCountry.length > 0 && place && (
              <section aria-labelledby="country" data-reveal className="mt-8">
                <SectionHead id="country" title={`More from ${place.name}`} />
                <ul className="mt-2 grid md:grid-cols-2 md:gap-x-8">{fromCountry.map((h) => <HeadlineRow key={h.id} h={h} thumb dense />)}</ul>
              </section>
            )}

            <Credit list={{ credit: data.credit, fetchedAt: null, stale: false }} className="mt-6" />
          </div>

          <aside className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
            {/* Follows the scroll: sticks under the masthead and the action bar, or scrolls until its foot shows. */}
            <StickyRail offset={124} className="[&>*]:mb-8">
              <AtAGlance facts={facts} note={glanceNote} footer={glanceFooter} className="max-lg:hidden" />

              <MostLiked exclude={item.id} />
              <MostDiscussed exclude={item.id} />

              {ours.length > 0 && (
                <SideBlock title={`From MirrorActu${desk ? `, ${desk.name}` : ''}`}>
                  <ul>
                    {ours.map((s) => (
                      <li key={s.id} className="border-b border-rule last:border-b-0">
                        <Link to={storyPath(s.id)} className="group block py-2.5">
                          <span className="flex items-center gap-2"><OursMark /><MonoDate className={isFresh(s) ? 'text-signal-deep' : 'text-muted'}>{storyDate(s, true)}</MonoDate></span>
                          <span className="mt-1 block text-[15.5px] font-semibold leading-snug"><Hl>{s.h}</Hl></span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </SideBlock>
              )}

              <PulseList kinds={liveKinds} title={desk ? `Live on ${desk.name}` : 'Live now'} />
              <TrendingList max={5} />

              <AdSlot format="mpu" slot={2} placement="a headline page from another outlet, right-hand column" />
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
