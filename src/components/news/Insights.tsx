import React from 'react'
import { ArrowUpRight, Lock, MessageCircle, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OutletIcon } from '@/components/feed/Headlines'
import { BackgroundItem, MONEY, WEATHERY, useMoneyLine, useWeatherLine } from '@/components/news/NewsSections'
import { LiveDot } from '@/components/ui'
import { getCountry } from '@/data/geo'
import { Headline, HeadlineDetails, HeadlineItemAnswer, newsPath, Signal } from '@/live/headlines'
import { ago, useTrendDetail, WebList } from '@/live/webTrends'
import { numberFormat } from '@/lib/intl'
import { safeHref } from '@/lib/url'

/*
 * Insights: what the data says about one report from another outlet, as one panel on its page
 * (/news/:id). A strip of the figures a reader looks for first, then one row per question, each
 * naming where its answer comes from:
 *
 *   Across outlets   how many outlets report the same event, who had it first and who is newest,
 *                    on a small time line, and the languages and countries of that coverage
 *                    (the headlines MirrorActu keeps: the item answer's `coverage`);
 *   Is it trending   searches and Wikipedia reading that match the headline (`signals`), where
 *                    each is trending and, for a Wikipedia article, its daily readers
 *                    (GET /web-trends/detail), and the country's live figures when relevant;
 *   The article      the publisher's own metadata: byline, section, times, length, access, tags;
 *   Readers here     likes, dislikes and comments on MirrorActu;
 *   Background       Wikipedia's summaries, with their licence.
 *
 * Nothing is written here about the story itself: only counts, times and what the sources say.
 * A row with nothing real to show is not there; the publisher's rows arrive with `details`.
 */

const nf = numberFormat('en-GB')
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const dayClock = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const longTime = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const safe = (f: Intl.DateTimeFormat, iso: string) => {
  try {
    return f.format(new Date(iso))
  } catch {
    return iso
  }
}
const plural = (n: number, one: string, many = `${one}s`) => `${nf.format(n)} ${n === 1 ? one : many}`
/** "3 minutes", "2 hours", "1 hour 20 minutes", "4 days": a length of time in words. */
export function lengthOf(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60000))
  if (m < 60) return plural(m, 'minute')
  if (m < 48 * 60) {
    const h = Math.floor(m / 60)
    const rest = m % 60
    return rest && h < 6 ? `${plural(h, 'hour')} ${plural(rest, 'minute')}` : plural(Math.round(m / 60), 'hour')
  }
  return plural(Math.round(m / 1440), 'day')
}
export const languageName = (code: string | null) => {
  if (!code) return null
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code.split('-')[0]) ?? code
  } catch {
    return code
  }
}
/** Count each value, most frequent first. */
function tally(values: (string | null | undefined)[]): [string, number][] {
  const m = new Map<string, number>()
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
}

type Desk = { id: string; name: string }

export function Insights({ item, outlet, domain, coverage, details, byline, tags, desks, place, listCountry, credit, comments, onCite, className }: {
  item: HeadlineItemAnswer['item']
  outlet: string
  domain: string | null
  /** The same event at other outlets (already without the outlets the reader hid). */
  coverage: Headline[]
  /** `undefined` while the API reads the publisher's page; null when it has nothing. */
  details: HeadlineDetails | null | undefined
  byline: string | null
  tags: string[]
  desks: Desk[]
  place: { code: string; name: string } | null
  /** The country of the list the headline came from, when it has none of its own. */
  listCountry: string | null
  credit: { name: string; url: string }
  /** Published comments in the discussion below; null until known. */
  comments: number | null
  onCite: () => void
  className?: string
}) {
  const meta = details?.publisher.status === 'ok' ? details.publisher : null
  const signals = details?.signals ?? []
  const background = details?.background ?? []
  const reactions = details?.reactions ?? null

  // The country's live figures, when the headline is about money or weather.
  const live = place ?? (listCountry ? getCountry(listCountry) : null)
  const liveCode = live && live.code !== 'INT' ? live.code : null
  const desk = desks[0]?.id ?? null
  const money = useMoneyLine(liveCode && (desk === 'business' || MONEY.test(item.title)) ? liveCode : null)
  const weather = useWeatherLine(liveCode && (desk === 'climate' || WEATHERY.test(item.title)) ? liveCode : null)

  // The story across outlets, oldest first: only reports whose time of publication is known.
  const timed = [item as Headline, ...coverage].filter((h) => !!h.publishedAt).sort((a, b) => new Date(a.publishedAt!).getTime() - new Date(b.publishedAt!).getTime())
  const outlets = new Set([item as Headline, ...coverage].map((h) => h.source.name ?? h.url)).size
  const across = coverage.length > 0 && outlets > 1
  const first = timed[0]

  const likes = reactions?.up ?? 0
  const dislikes = reactions?.down ?? 0
  const said = comments ?? 0
  const response = likes + dislikes + said > 0

  const updatedAfter = meta?.modifiedAt && item.publishedAt ? new Date(meta.modifiedAt).getTime() - new Date(item.publishedAt).getTime() : 0

  // The figures a reader looks for first: only the ones that are known, four at most.
  const figures: { label: string; value: React.ReactNode; sub: React.ReactNode }[] = []
  if (across) figures.push({ label: 'Reporting this', value: plural(outlets, 'outlet'), sub: `${plural(timed.length, 'report')} found so far` })
  if (across && first?.publishedAt) figures.push({ label: 'First report', value: first.id === item.id ? 'This one' : ago(first.publishedAt), sub: <span translate="no">{first.source.name ?? 'Another outlet'}</span> })
  if (signals.length) figures.push({ label: 'Trending', value: plural(signals.length, 'match', 'matches'), sub: [...new Set(signals.map((s) => s.label))].join(', ') })
  if (meta?.readMinutes) figures.push({ label: 'Length', value: `${meta.readMinutes} min read`, sub: meta.words ? `About ${nf.format(Math.round(meta.words / 10) * 10)} words` : `At ${outlet}` })
  if (response) figures.push({ label: 'Readers here', value: plural(likes, 'like'), sub: [dislikes ? plural(dislikes, 'dislike') : null, plural(said, 'comment')].filter(Boolean).join(', ') })
  if (!across && item.publishedAt && figures.length < 4) figures.unshift({ label: 'Published', value: ago(item.publishedAt), sub: safe(dayClock, item.publishedAt) })
  if (updatedAfter > 2 * 60000 && figures.length < 4) figures.push({ label: 'Updated', value: `${lengthOf(updatedAfter)} later`, sub: `By ${outlet}` })
  const strip = figures.slice(0, 4)

  const trending = signals.length > 0 || !!money || !!weather

  return (
    <section aria-labelledby="insights" className={twMerge('overflow-hidden rounded-[var(--radius-media)] border border-rule bg-white', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b-2 border-ink px-4 pb-2.5 pt-3 sm:px-5">
        <h2 id="insights" className="text-[21px] font-bold leading-tight tracking-[-0.025em]">Insights</h2>
        <p className="text-[12.5px] text-muted">Counts, times and sources about this report. Not a judgement of it.</p>
      </div>

      {strip.length >= 2 && (
        <dl className={twMerge('grid grid-cols-2 gap-px border-b border-rule bg-rule', strip.length === 3 ? 'sm:grid-cols-3' : strip.length === 4 && 'sm:grid-cols-4', strip.length === 3 && 'max-sm:[&>div:last-child]:col-span-2')}>
          {strip.map((f) => (
            <div key={f.label} className="min-w-0 bg-white px-4 py-3 sm:px-5">
              <dt className="text-[12px] font-semibold text-muted">{f.label}</dt>
              <dd className="mt-0.5 min-w-0">
                <span className="block text-[21px] font-bold leading-[1.15] tracking-[-0.025em] tabular-nums text-ink sm:text-[23px]">{f.value}</span>
                <span className="mt-0.5 block truncate text-[12.5px] text-muted">{f.sub}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}

      {across && (
        <Row id="insight-outlets" title="Across outlets" first={strip.length < 2} source={<>From the headlines MirrorActu keeps, via <a href={credit.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">{credit.name}</a>. Matched by their wording.</>}>
          <Across current={item} all={[item as Headline, ...coverage]} timed={timed} outlets={outlets} />
        </Row>
      )}

      {trending && (
        <Row id="insight-trending" title="Is it trending" first={strip.length < 2 && !across} source="Live lists that match this headline. They show interest, not whether it is true.">
          <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 [&>li:only-child]:col-span-full">
            {signals.map((s) => <SignalItem key={s.source + s.title} s={s} />)}
            {money && <li className="min-w-0">{money}</li>}
            {weather && <li className="min-w-0">{weather}</li>}
          </ul>
        </Row>
      )}

      <Row
        id="insight-article"
        title="The article"
        first={strip.length < 2 && !across && !trending}
        source={meta ? <>From {outlet}’s own page{meta.fetchedAt ? <>, read <time dateTime={meta.fetchedAt}>{ago(meta.fetchedAt)}</time></> : ''}.</> : details === undefined ? <span className="flex items-center gap-2"><span className="size-2 flex-none animate-pulse rounded-full bg-signal motion-reduce:animate-none" aria-hidden="true" /> Reading {outlet}’s page…</span> : <>From the headline feed, via {credit.name}.</>}
      >
        <dl className="grid gap-x-8 sm:grid-cols-2">
          <Fact term="Outlet">
            <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">
              <OutletIcon h={item} size={14} />
              <span translate="no">{meta?.siteName ?? outlet}</span>
              {domain && <a href={safeHref(item.source.url) ?? item.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 break-all font-normal text-muted underline-offset-2 hover:underline" translate="no">{domain}</a>}
            </span>
          </Fact>
          {byline && <Fact term="Byline"><span translate="no">{byline}</span></Fact>}
          {meta?.section && <Fact term="Section"><span translate="no">{meta.section}</span></Fact>}
          {item.publishedAt && <Fact term="Published"><time dateTime={item.publishedAt}>{safe(longTime, item.publishedAt)}</time></Fact>}
          {meta?.modifiedAt && updatedAfter > 2 * 60000 && (
            <Fact term="Updated">
              {`${lengthOf(updatedAfter)} after publication`}
              <time dateTime={meta.modifiedAt} className="block font-normal text-muted">{safe(dayClock, meta.modifiedAt)}</time>
            </Fact>
          )}
          {meta?.readMinutes && <Fact term="Length">{`About ${meta.readMinutes} min to read`}{meta.words ? <span className="font-normal text-muted">{`, ${nf.format(Math.round(meta.words / 10) * 10)} words`}</span> : null}</Fact>}
          {meta && (
            <Fact term="Access" tone={meta.paywalled ? 'signal' : undefined}>
              {meta.paywalled ? <span className="inline-flex items-center gap-1.5"><Lock className="size-3.5" aria-hidden="true" /> {`Marked as paywalled by ${outlet}`}</span> : <span className="font-normal">{`${outlet} does not mark it as paywalled`}</span>}
            </Fact>
          )}
          {item.lang && <Fact term="Language">{languageName(meta?.lang ?? item.lang)}</Fact>}
          {place && <Fact term="Country">{place.name}</Fact>}
          {desks.length > 0 && (
            <Fact term="Desk">
              <span className="flex flex-wrap gap-x-3">{desks.map((c) => <Link key={c.id} to={`/${c.id}`} className="underline decoration-signal decoration-2 underline-offset-[3px]">{c.name}</Link>)}</span>
            </Fact>
          )}
          <Fact term="Found here"><span className="font-normal">Via {credit.name}, </span><time dateTime={item.firstSeen}>{ago(item.firstSeen)}</time></Fact>
        </dl>
        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[13px] text-muted">{`${outlet}’s tags`}</span>
            {tags.slice(0, 8).map((t) => <span key={t} className="rounded-full bg-paper px-2.5 py-1 text-[12.5px] font-semibold text-ink" translate="no">{t}</span>)}
          </div>
        )}
        <p className="mt-3 text-[13px]">
          <button type="button" onClick={onCite} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current">Cite the original article</button>
        </p>
      </Row>

      {response && (
        <Row id="insight-readers" title="Readers here" source="Counted on MirrorActu only.">
          <Response likes={likes} dislikes={dislikes} comments={comments} />
        </Row>
      )}

      {background.length > 0 && (
        <Row id="insight-background" title="Background" source="Context from Wikipedia, not about this story in particular. Check the date of anything that changes.">
          <div className={twMerge('grid gap-x-8 gap-y-4', background.length > 1 && 'sm:grid-cols-2')}>
            {background.map((b) => <BackgroundItem key={b.title} b={b} heading="h4" />)}
          </div>
        </Row>
      )}
    </section>
  )
}

/** One question and its answer: the question and where the answer comes from on the left, the answer on the right. */
function Row({ id, title, source, first = false, children }: { id: string; title: string; source?: React.ReactNode; first?: boolean; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className={twMerge('grid gap-x-7 gap-y-2.5 px-4 py-4 sm:px-5 md:grid-cols-[10.5rem_minmax(0,1fr)]', !first && 'border-t border-rule')}>
      <div className="min-w-0">
        <h3 id={id} className="flex items-center gap-2 text-[15.5px] font-bold leading-snug tracking-[-0.012em]">
          <span aria-hidden="true" className="block h-[3px] w-3 flex-none bg-signal" />
          {title}
        </h3>
        {source && <div className="mt-1 max-w-[60ch] text-[12px] leading-[1.42] text-muted">{source}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

function Fact({ term, tone, children }: { term: string; tone?: 'signal'; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 border-b border-rule py-[7px] text-[13.5px] leading-[1.4]">
      <dt className="text-muted">{term}</dt>
      <dd className={twMerge('min-w-0 break-words font-semibold', tone === 'signal' && 'text-signal-deep')}>{children}</dd>
    </div>
  )
}

/* ---------- Across outlets ---------- */

function Across({ current, all, timed, outlets }: { current: Headline; all: Headline[]; timed: Headline[]; outlets: number }) {
  const first = timed[0]
  const last = timed[timed.length - 1]
  const t0 = first ? new Date(first.publishedAt!).getTime() : 0
  const t1 = last ? new Date(last.publishedAt!).getTime() : 0
  const span = t1 - t0
  const sameDay = !!first && !!last && new Date(t0).toDateString() === new Date(t1).toDateString()
  const at = (iso: string) => safe(sameDay ? clock : dayClock, iso)
  const name = (h: Headline) => h.source.name ?? 'another outlet'
  const langs = tally(all.map((h) => languageName(h.lang)))
  const places = tally(all.map((h) => (h.country && getCountry(h.country).code === h.country ? getCountry(h.country).name : null)))
  const rows = Math.ceil(timed.length / 2)
  return (
    <>
      <p className="max-w-[62ch] text-[15px] leading-[1.5] text-ink">
        <b className="font-semibold">{`${nf.format(outlets)} outlets`}</b> are reporting what looks like the same event.
        {first && last && span >= 60000 && (
          <>
            {' '}<b className="font-semibold" translate="no">{first.id === current.id ? 'This report' : name(first)}</b>{first.id === current.id ? ` from ${name(first)} was the first found` : ' had it first'};{' '}
            {last.id === current.id ? 'this report is the newest' : <>the newest is from <b className="font-semibold" translate="no">{name(last)}</b></>}, {lengthOf(span)} later.
          </>
        )}
      </p>

      {/* When each outlet published, on the logo's dashed axis. The list under it says the same in words. */}
      {timed.length > 1 && span >= 60000 && (
        <div aria-hidden="true" className="mt-4">
          <div className="relative mx-[7px] h-[18px]">
            <span className="axis-x absolute inset-x-0 top-[8px] h-[2px]" />
            {timed.map((h) => {
              const here = h.id === current.id
              return (
                <span
                  key={h.id}
                  style={{ left: `${((new Date(h.publishedAt!).getTime() - t0) / span) * 100}%` }}
                  className={twMerge('absolute top-[9px] block -translate-x-1/2 -translate-y-1/2 rounded-full', here ? 'z-[1] size-[13px] bg-signal ring-[3px] ring-signal-wash' : 'size-[11px] border-2 border-ink bg-white')}
                />
              )
            })}
          </div>
          <div className="mt-1 flex justify-between gap-4 text-[11.5px] tabular-nums text-muted">
            <span>{`First, ${at(first.publishedAt!)}`}</span>
            <span>{`Newest, ${at(last.publishedAt!)}`}</span>
          </div>
        </div>
      )}

      <ol className="mt-2.5 grid gap-x-8 sm:grid-flow-col sm:grid-cols-2" style={{ gridTemplateRows: `repeat(${rows}, auto)` }}>
        {timed.map((h, i) => {
          const here = h.id === current.id
          const mark = here ? 'This page' : i === 0 ? 'First' : i === timed.length - 1 ? 'Newest' : null
          return (
            <li key={h.id} className="flex min-w-0 items-center gap-2 border-b border-rule py-[7px] text-[13.5px] leading-[1.35]">
              <time dateTime={h.publishedAt!} title={safe(longTime, h.publishedAt!)} className="w-[3.1rem] flex-none tabular-nums text-muted">{safe(clock, h.publishedAt!)}</time>
              <OutletIcon h={h} size={14} />
              {here ? (
                <span className="min-w-0 truncate font-semibold" translate="no">{name(h)}</span>
              ) : (
                <Link to={newsPath(h.id)} data-track="news:coverage" title={h.title} className="min-w-0 truncate font-semibold decoration-signal decoration-2 underline-offset-[3px] hover:underline" translate="no">
                  {name(h)}<span className="sr-only">{`: ${h.title}`}</span>
                </Link>
              )}
              {mark && <span className={twMerge('ml-auto flex-none text-[12px] font-semibold', here ? 'text-signal-deep' : 'text-muted')}>{mark}{here && i === 0 ? ', first' : here && i === timed.length - 1 ? ', newest' : ''}</span>}
            </li>
          )
        })}
      </ol>

      {(langs.length > 0 || places.length > 0) && (
        <dl className="mt-3 flex flex-wrap gap-x-7 gap-y-1 text-[13px]">
          {langs.length > 0 && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{langs.length === 1 ? 'Language' : 'Languages'}</dt>
              <dd className="font-semibold">{langs.map(([l, n]) => (langs.length === 1 ? l : `${l} ${n}`)).join(', ')}</dd>
            </div>
          )}
          {places.length > 0 && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{places.length === 1 ? 'Country' : 'Countries'}</dt>
              <dd className="font-semibold">{places.map(([p, n]) => (places.length === 1 ? p : `${p} ${n}`)).join(', ')}</dd>
            </div>
          )}
        </dl>
      )}
    </>
  )
}

/* ---------- Is it trending ---------- */

const TREND_SOURCES = ['google', 'gdelt', 'wikimedia']

/** One list this headline matches: what the list says, where else it is trending and, for a Wikipedia article, its readers by day. */
function SignalItem({ s }: { s: Signal }) {
  const known = TREND_SOURCES.includes(s.source)
  const detail = useTrendDetail((known ? s.source : 'google') as WebList['source'], s.title, known)
  // Where it is trending, by each country's own figure; the signal's own place is already said.
  const places = (detail?.places ?? []).filter((p) => p.code && p.code !== s.place).slice(0, 4)
  const here = (detail?.places ?? []).find((p) => p.code === s.place)
  const views = detail?.views && detail.views.days.length >= 3 ? detail.views : null
  const extra = detail ? [detail.outlets ? plural(detail.outlets, 'outlet') : null, detail.reports ? plural(detail.reports, 'report') : null, detail.startedAt ? `trending since ${ago(detail.startedAt)}` : null].filter(Boolean).join(', ') : ''
  return (
    <li className="min-w-0">
      <p className="flex items-center gap-2 text-[12px] font-semibold text-signal-deep">
        <LiveDot live={false} className="[&>span]:bg-signal" /> {s.label}{s.place !== 'worldwide' ? `, ${getCountry(s.place).name}` : ', worldwide'}
      </p>
      <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${s.source}`} className="group mt-1 flex items-start gap-1.5 text-[16px] font-semibold leading-snug first-letter:uppercase">
        <span className="decoration-signal decoration-2 underline-offset-4 group-hover:underline" translate="no">{s.title}</span>
        <ArrowUpRight className="mt-0.5 size-4 flex-none text-muted" aria-hidden="true" />
      </a>
      <p className="mt-0.5 text-[13px] leading-[1.45] text-ink">{here?.note || s.note}{extra ? <span className="text-muted">{`, ${extra}`}</span> : null}</p>
      {places.length > 0 && (
        <p className="mt-1 text-[12.5px] leading-[1.45] text-muted">
          Also trending in{' '}
          {places.map((p, i) => (
            <React.Fragment key={p.code}>{i > 0 && ', '}<b className="font-semibold text-ink">{p.name}</b>{p.note ? ` (${p.note})` : ''}</React.Fragment>
          ))}
          {(detail?.places.length ?? 0) > places.length + (here ? 1 : 0) ? ` and ${nf.format((detail?.places.length ?? 0) - places.length - (here ? 1 : 0))} more` : ''}
        </p>
      )}
      {views && <Readers title={detail?.wiki?.title ?? s.title} days={views.days} credit={views.credit} />}
      <p className="mt-1 text-[12px] text-muted">Source: <a href={s.credit.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">{s.credit.name}</a></p>
    </li>
  )
}

/** A Wikipedia article's readers by day, as a small line: the shape of the interest, with its peak and latest day in words. */
function Readers({ title, days, credit }: { title: string; days: { date: string; views: number }[]; credit: { name: string; url: string } }) {
  const W = 240
  const H = 46
  const pad = 5
  const max = Math.max(...days.map((d) => d.views), 1)
  const x = (i: number) => pad + (i / (days.length - 1)) * (W - 2 * pad)
  const y = (v: number) => H - pad - (v / max) * (H - 2 * pad)
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.views).toFixed(1)}`).join(' ')
  const peakAt = days.reduce((best, d, i) => (d.views > days[best].views ? i : best), 0)
  const peak = days[peakAt]
  const latest = days[days.length - 1]
  const day = (iso: string) => safe(shortDay, `${iso}T00:00:00Z`)
  const words = `Daily readers of the Wikipedia article “${title}” over ${days.length} days, ${day(days[0].date)} to ${day(latest.date)}: the most on ${day(peak.date)}, ${nf.format(peak.views)}; ${nf.format(latest.views)} on the latest day.`
  return (
    <figure className="mt-2.5 rounded-[var(--radius-media)] border border-rule px-3 py-2.5">
      <figcaption className="text-[12px] font-semibold text-muted">{`Readers of the Wikipedia article, by day (${days.length} days)`}</figcaption>
      <div className="mt-1.5 flex flex-wrap items-end gap-x-4 gap-y-1.5">
        <svg role="img" aria-label={words} viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="h-[46px] w-[240px] max-w-full flex-none overflow-visible">
          <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} stroke="var(--color-rule-strong)" strokeWidth="1" />
          <path d={line} fill="none" stroke="var(--color-ink)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
          {peakAt !== days.length - 1 && <circle cx={x(peakAt)} cy={y(peak.views)} r="3" fill="#fff" stroke="var(--color-ink)" strokeWidth="1.75" />}
          <circle cx={x(days.length - 1)} cy={y(latest.views)} r="3.5" fill="var(--color-signal)" stroke="#fff" strokeWidth="1.5" />
        </svg>
        <dl className="flex gap-x-5 text-[12px] leading-[1.3] text-muted">
          <div>
            <dt>{`Most, ${day(peak.date)}`}</dt>
            <dd className="text-[15px] font-bold tabular-nums text-ink">{nf.format(peak.views)}</dd>
          </div>
          <div>
            <dt>{`Latest, ${day(latest.date)}`}</dt>
            <dd className="text-[15px] font-bold tabular-nums text-ink">{nf.format(latest.views)}</dd>
          </div>
        </dl>
      </div>
      <p className="mt-1.5 text-[11.5px] text-muted">People only, not bots. Source: <a href={credit.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">{credit.name}</a></p>
    </figure>
  )
}

/* ---------- Readers here ---------- */

function Response({ likes, dislikes, comments }: { likes: number; dislikes: number; comments: number | null }) {
  const votes = likes + dislikes
  const share = votes ? Math.round((likes / votes) * 100) : 0
  return (
    <div>
      <ul className="flex flex-wrap gap-x-7 gap-y-2 text-[14px]">
        <li className="flex items-center gap-2"><ThumbsUp className="size-4 text-muted" aria-hidden="true" /><b className="text-[17px] font-bold tabular-nums">{nf.format(likes)}</b> {likes === 1 ? 'like' : 'likes'}</li>
        <li className="flex items-center gap-2"><ThumbsDown className="size-4 text-muted" aria-hidden="true" /><b className="text-[17px] font-bold tabular-nums">{nf.format(dislikes)}</b> {dislikes === 1 ? 'dislike' : 'dislikes'}</li>
        {comments !== null && (
          <li className="flex items-center gap-2">
            <MessageCircle className="size-4 text-muted" aria-hidden="true" /><b className="text-[17px] font-bold tabular-nums">{nf.format(comments)}</b>
            <a href="#comments" className="underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current">{comments === 1 ? 'comment' : 'comments'}</a>
          </li>
        )}
      </ul>
      {votes > 1 && (
        <div className="mt-2.5 max-w-[26rem]">
          <div aria-hidden="true" className="flex h-[6px] gap-[2px] overflow-hidden rounded-full">
            {likes > 0 && <span className="block bg-ink" style={{ width: `${share}%` }} />}
            {dislikes > 0 && <span className="block bg-faint" style={{ width: `${100 - share}%` }} />}
          </div>
          <p className="mt-1 text-[12.5px] text-muted">{`${share}% of ${nf.format(votes)} reactions are likes.`}</p>
        </div>
      )}
    </div>
  )
}
