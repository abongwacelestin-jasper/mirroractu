import React, { useEffect } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { AdSlot } from '@/components/ads/AdSlot'
import { Credit, HeadlineCard, HeadlineImage, HeadlineRow, OutletMark } from '@/components/feed/Headlines'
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

  return (
    <article>
      <Container className="pb-16 pt-7 lg:pb-24 lg:pt-12">
        <nav aria-label="Where this headline is from" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
          <span className="rounded-full bg-signal px-2.5 py-[3px] text-[12.5px] font-semibold text-ink">From other outlets</span>
          {desks.map((c) => <TextLink key={c.id} to={sectionPath(c.id as CategoryId)}>{c.name}</TextLink>)}
          {place && <span className="text-muted">{place.name}</span>}
          {!desk && !place && <span className="text-muted">{from.name}</span>}
        </nav>

        <header className="mt-4 max-w-[1100px] lg:mt-6">
          <h1 className="text-[clamp(30px,4.6vw,62px)] leading-[1.03] tracking-[-0.035em]" lang={item.lang ?? undefined}>{item.title}</h1>
        </header>

        {/* Who published it, and when. */}
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-b-rule border-t-ink py-3 text-[14px] lg:mt-7">
          <span className="flex min-w-0 items-center gap-2.5">
            <Favicon url={item.source.url ?? item.url} name={item.source.name} />
            <span className="min-w-0">
              <b className="block font-semibold" translate="no">{outlet}</b>
              {domain && <a href={item.source.url ?? item.url} target="_blank" rel="noopener noreferrer nofollow" className="block text-[12.5px] text-muted underline-offset-2 hover:underline" translate="no">{domain}</a>}
            </span>
          </span>
          {item.publishedAt && <span>Published <time dateTime={item.publishedAt} title={fullTime(item.publishedAt)}>{ago(item.publishedAt)}</time><span className="hidden text-muted sm:inline"> · {fullTime(item.publishedAt)}</span></span>}
          <span className="text-muted">Updated here <time dateTime={item.lastSeen}>{ago(item.lastSeen)}</time></span>
        </div>

        <div className="mt-6 grid gap-10 lg:mt-10 lg:grid-cols-12 lg:gap-x-8">
          <div className="min-w-0 lg:col-span-8">
            {/* Not ours: said before anything else the outlet wrote. */}
            <p className="mb-6 border-l-[3px] border-signal bg-paper px-4 py-3 text-[15px]">
              <b>Not MirrorActu reporting.</b> This is {outlet}’s headline and its own short summary, as they published them. We have not checked it. The full story is on {outlet}’s site.
            </p>

            {item.image ? (
              <figure className="-mx-[18px] sm:mx-0">
                <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="block" aria-label={`Picture from ${outlet}: open the original`}>
                  <HeadlineImage h={item} ratio="aspect-[16/9]" eager credit={false} />
                </a>
                <figcaption className="mt-2 px-[18px] text-[12.5px] text-muted sm:px-0">
                  Image: <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-signal decoration-2 underline-offset-[3px]" translate="no">{outlet}</a>. Shown from {outlet}’s own site.
                </figcaption>
              </figure>
            ) : (
              <div className="flex items-center gap-5 border-y border-rule py-6">
                <OutletMark name={item.source.name} className="size-20 flex-none text-[28px]" />
                <p className="text-[15px] text-muted">Reported by <b className="text-ink" translate="no">{outlet}</b>{place ? `, about ${place.name}` : ''}.</p>
              </div>
            )}

            {item.description && (
              <section aria-label={`What ${outlet} says`} className="mt-8">
                <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">What {outlet} says</h2>
                <blockquote cite={item.url} className="max-w-[34em] font-serif text-[22px] leading-[1.35] sm:text-[25px]" lang={item.lang ?? undefined}>
                  {item.description}
                </blockquote>
              </section>
            )}

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                data-track="headline:out"
                className="inline-flex items-center justify-center gap-2 rounded-full border border-signal bg-signal px-6 py-3 text-[16px] font-semibold text-ink transition-colors hover:bg-signal-hover"
              >
                Read the full story at <span translate="no">{outlet}</span>
                <ArrowUpRight className="size-[18px]" aria-hidden="true" />
              </a>
              <span className="text-[13px] text-muted">Opens {domain ?? 'their site'} in a new tab.</span>
            </div>

            {coverage.length > 0 && (
              <section aria-labelledby="coverage" data-reveal className="mt-14 border-t-2 border-ink pt-4">
                <h2 id="coverage" className="text-[24px] font-extrabold tracking-[-0.03em]">The same story, from other outlets</h2>
                <p className="mt-1 text-[14px] text-muted">Headlines that look like the same event, newest first. Compare how each outlet tells it.</p>
                <ul className="mt-3 border-t border-rule">{coverage.map((h) => <HeadlineRow key={h.id} h={h} thumb />)}</ul>
              </section>
            )}

            {related.length > 0 && (
              <section aria-labelledby="related" data-reveal className="mt-14 border-t-2 border-ink pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 id="related" className="text-[24px] font-extrabold tracking-[-0.03em]">More from {desk ? desk.name : from.name}</h2>
                  {desk && <TextLink to={sectionPath(desk.id as CategoryId)} className="text-[14.5px]">All {desk.name}</TextLink>}
                </div>
                <div className="mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                  {related.slice(0, 6).map((h) => <HeadlineCard key={h.id} h={h} />)}
                </div>
                {related.length > 6 && <ul className="mt-6 border-t border-rule">{related.slice(6).map((h) => <HeadlineRow key={h.id} h={h} />)}</ul>}
              </section>
            )}

            {fromCountry.length > 0 && place && (
              <section aria-labelledby="country" data-reveal className="mt-14 border-t-2 border-ink pt-4">
                <h2 id="country" className="text-[24px] font-extrabold tracking-[-0.03em]">More from {place.name}</h2>
                <div className="mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                  {fromCountry.slice(0, 3).map((h) => <HeadlineCard key={h.id} h={h} />)}
                </div>
                {fromCountry.length > 3 && <ul className="mt-6 border-t border-rule">{fromCountry.slice(3).map((h) => <HeadlineRow key={h.id} h={h} />)}</ul>}
              </section>
            )}

            <Credit list={{ credit: data.credit, fetchedAt: null, stale: false }} className="mt-10" />
          </div>

          <aside className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
            <SideBlock title="About this page">
              <dl className="grid grid-cols-[auto_1fr] gap-x-[18px] gap-y-[9px] pt-2 text-[14.5px]">
                <dt className="text-muted">Reported by</dt><dd translate="no">{outlet}</dd>
                {desks.length > 0 && <><dt className="text-muted">Desk</dt><dd>{desks.map((c) => c.name).join(', ')}</dd></>}
                {place && <><dt className="text-muted">Country</dt><dd>{place.name}</dd></>}
                <dt className="text-muted">Checked by us</dt><dd>No. This is another outlet’s reporting.</dd>
                <dt className="text-muted">Found</dt><dd>Via {data.credit.name}, <time dateTime={item.firstSeen}>{ago(item.firstSeen)}</time></dd>
              </dl>
              <p className="mt-3 text-[13.5px] text-muted">We show other outlets’ headlines and their own short summaries so you can see what is being reported, and link to the original for the full story. <Link to="/how-we-work" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">How we work</Link></p>
            </SideBlock>

            {ours.length > 0 && (
              <SideBlock title={`From MirrorActu${desk ? ` · ${desk.name}` : ''}`}>
                <ul>
                  {ours.map((s) => (
                    <li key={s.id} className="border-b border-rule">
                      <Link to={storyPath(s.id)} className="group block py-3">
                        <MonoDate className={isFresh(s) ? 'text-signal' : 'text-muted'}>{storyDate(s, true)}</MonoDate>
                        <span className="mt-1 block text-[16px] font-semibold leading-snug"><Hl>{s.h}</Hl></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </SideBlock>
            )}

            <AdSlot format="mpu" slot={2} placement="a headline page from another outlet, right-hand column" className="mb-10" />
          </aside>
        </div>
      </Container>
    </article>
  )
}

/** The outlet's own icon, from its site; its initials if there is none. */
function Favicon({ url, name }: { url: string; name: string | null }) {
  const [failed, setFailed] = React.useState(false)
  let src: string | null = null
  try {
    src = `${new URL(url).origin}/favicon.ico`
  } catch {
    src = null
  }
  if (!src || failed) return <OutletMark name={name} className="size-8 flex-none rounded-full text-[11px]" />
  return <img src={src} alt="" width={32} height={32} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-8 flex-none rounded-full border border-rule bg-white object-contain p-1" />
}

function NewsSkeleton() {
  return (
    <Container className="pb-16 pt-7 lg:pt-12" aria-busy="true" aria-label="Loading">
      <div className="h-6 w-40 animate-pulse rounded-full bg-paper" />
      <div className="mt-6 h-14 w-full max-w-[900px] animate-pulse bg-paper" />
      <div className="mt-3 h-14 w-2/3 max-w-[700px] animate-pulse bg-paper" />
      <div className="mt-8 aspect-[16/9] w-full max-w-[860px] animate-pulse bg-paper" />
    </Container>
  )
}
