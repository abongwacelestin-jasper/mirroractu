import React, { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown } from 'lucide-react'

import { OtherMark } from '@/components/feed/Headlines'
import { newsPath } from '@/live/headlines'
import { TrendDetail, WebList, WebTrend, ago, useTrendDetail } from '@/live/webTrends'

const num = (n: number) => n.toLocaleString('en')
const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const dayTime = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
  } catch {
    return iso
  }
}
const day = (date: string, weekday = false) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { ...(weekday ? { weekday: 'short' } : {}), day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
  } catch {
    return date
  }
}

/** What the list itself already says about a trend, for an API that has no detail for it (yet). */
function fromItem(source: WebList['source'], item: WebTrend, list: WebList): TrendDetail {
  return {
    source,
    label: list.label,
    credit: list.credit,
    title: item.title,
    url: item.url,
    fetchedAt: list.fetchedAt,
    weight: source === 'gdelt' ? 0 : (item.weight ?? 0),
    startedAt: item.startedAt ?? null,
    outlets: item.outlets ?? null,
    reports: item.reports ?? null,
    places: [],
    articles: item.headline ? [item.headline] : [],
    onSite: [],
    wiki: null,
    views: null,
  }
}

/**
 * "More on this trend": a disclosure under a trend that shows everything its source returned
 * about it (GET /api/v1/web-trends/detail, asked for when opened): the figure and where it is
 * trending with each place's own figure, when it began, the articles the source lists for it,
 * other outlets' headlines kept on MirrorActu about it and, for a Wikipedia reading, Wikipedia's
 * summary and the article's daily views. Every block names its provider and its age, and none
 * appears without data. Nothing here is MirrorActu reporting, and nothing is worked out by us
 * beyond adding the places up and comparing two days of views.
 */
export function TrendMore({ list, item, dark = false, className = '', lead = false, onOpenChange }: { list: WebList; item: WebTrend; dark?: boolean; className?: string; /** The list's leading trend: a button of its own weight. In a row, a quiet text control. */ lead?: boolean; /** Told when it opens or closes (a pinned panel lets go while one is open). */ onOpenChange?: (open: boolean) => void }) {
  const [open, setOpenState] = useState(false)
  const setOpen = (f: (o: boolean) => boolean) => {
    const next = f(open)
    setOpenState(next)
    onOpenChange?.(next)
  }
  const id = useId()
  const got = useTrendDetail(list.source, item.title, open)
  const detail = got === null ? fromItem(list.source, item, list) : got
  const muted = dark ? 'text-mirror' : 'text-muted'
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        data-track={`webtrend:${list.source}:more`}
        className={
          lead
            ? `inline-flex min-h-9 items-center gap-1 rounded-full py-1.5 pl-4 pr-3 text-[13.5px] font-semibold ring-1 transition-colors duration-150 ${dark ? 'text-white ring-white/25 hover:ring-white' : 'text-ink ring-rule-strong hover:ring-ink'} ${open ? (dark ? 'bg-white/10' : 'bg-paper-2') : ''}`
            : `-my-1 inline-flex min-h-8 items-center gap-0.5 text-[12.5px] font-semibold underline-offset-[3px] transition-colors duration-150 hover:underline ${dark ? 'text-mirror-light hover:text-white' : 'text-muted hover:text-ink'} ${open ? (dark ? '!text-white' : '!text-ink') : ''}`
        }
      >
        {open ? 'Less on this trend' : 'More on this trend'}
        <ChevronDown className={`size-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className={`mt-3 rounded-[6px] p-4 text-left sm:p-5 ${dark ? 'bg-white/[0.06] ring-1 ring-white/10' : 'bg-white ring-1 ring-rule'}`}>
          {detail === undefined ? (
            <p className={`flex items-center gap-2 text-[13px] ${muted}`} aria-busy="true"><span className="size-2 animate-pulse rounded-full bg-signal" aria-hidden="true" /> {`Asking ${list.credit.name}’s list for more…`}</p>
          ) : (
            <Detail d={detail} dark={dark} />
          )}
        </div>
      )}
    </div>
  )
}

function Block({ title, note, dark, children }: { title: string; note?: string; dark: boolean; children: React.ReactNode }) {
  return (
    <section className={`border-t pt-3.5 first:border-t-0 first:pt-0 ${dark ? 'border-white/10' : 'border-rule'}`}>
      <h5 className={`text-[12.5px] font-bold tracking-[0.01em] ${dark ? 'text-white' : 'text-ink'}`}>{title}</h5>
      {note && <p className={`mt-0.5 text-[12px] leading-snug ${dark ? 'text-mirror' : 'text-muted'}`}>{note}</p>}
      <div className="mt-2.5">{children}</div>
    </section>
  )
}

function Detail({ d, dark }: { d: TrendDetail; dark: boolean }) {
  const ink = dark ? 'text-white' : 'text-ink'
  const muted = dark ? 'text-mirror' : 'text-muted'
  const link = `font-semibold underline decoration-signal decoration-2 underline-offset-[3px] ${ink}`
  const age = d.fetchedAt ? ago(d.fetchedAt) : ''
  const places = d.places.filter((p) => p.code)
  const unit = d.source === 'google' ? 'searches' : d.source === 'wikimedia' ? 'views' : 'outlets'
  // The headline figure, in the source's own measure. Google's are floors ("2,000+"), so the sum is "at least".
  const figure =
    d.source === 'google' && d.weight > 0
      ? places.length > 1
        ? `At least ${num(d.weight)} searches across ${places.length} countries`
        : `${num(d.weight)}+ searches${places[0] ? ` in ${places[0].name}` : ''}`
      : d.source === 'wikimedia' && d.weight > 0
        ? d.places.some((p) => !p.code)
          ? `${num(d.weight)} views yesterday, worldwide`
          : places.length > 1
          ? `${num(d.weight)} views yesterday across ${places.length} countries’ readers`
          : `${num(d.weight)} views yesterday${places[0] ? ` from ${places[0].name}` : ''}`
        : d.source === 'gdelt' && d.outlets
          ? `${num(d.outlets)} ${d.outlets === 1 ? 'outlet' : 'outlets'}${d.reports && d.reports > d.outlets ? `, ${num(d.reports)} reports` : ''} in the last 24 hours`
          : null
  const top = Math.max(1, ...places.map((p) => p.weight))
  const showPlaces = places.length > 1 && d.source !== 'gdelt'

  return (
    <div className="space-y-3.5">
      {(figure || d.startedAt) && (
        <section>
          {figure && <p className={`text-[19px] font-extrabold leading-tight tracking-[-0.02em] tabular-nums ${ink}`}>{figure}</p>}
          <p className={`mt-1 text-[12.5px] leading-snug ${muted}`}>
            {`${d.startedAt ? `Trending since ${dayTime(d.startedAt)} (${ago(d.startedAt)}). ` : ''}${d.source === 'google' ? 'Google gives a floor, not an exact count.' : d.source === 'wikimedia' ? 'Counted by Wikimedia for the last full day.' : 'Counted by GDELT from the reports it indexed.'}`}
          </p>
        </section>
      )}

      {showPlaces && (
        <Block dark={dark} title="Where it is trending" note={`Each country’s own figure from its ${d.credit.name} list.`}>
          <ul className="space-y-2">
            {places.map((p) => (
              <li key={p.code} className="grid grid-cols-[minmax(0,34%)_minmax(0,1fr)_auto] items-center gap-x-3 text-[13px]">
                <span className={`truncate font-semibold ${ink}`}>{p.name}</span>
                <span aria-hidden="true" className={`block h-[6px] rounded-full ${dark ? 'bg-white/10' : 'bg-paper-2'}`}>
                  <span className={`block h-full rounded-full ${dark ? 'bg-signal' : 'bg-ink'}`} style={{ width: `${Math.max(3, Math.round((p.weight / top) * 100))}%` }} />
                </span>
                <span className={`min-w-[3.4em] text-right tabular-nums ${ink}`} title={p.fetchedAt ? `${p.note}, list updated ${ago(p.fetchedAt)}` : p.note}>
                  <b className="font-semibold">{`${compact(p.weight)}${d.source === 'google' ? '+' : ''}`}</b>
                  <span className="sr-only">{` ${unit}`}</span>
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {d.views && <Views views={d.views} dark={dark} />}

      {d.wiki && (
        <Block dark={dark} title={`What Wikipedia says${d.wiki.description ? `: ${d.wiki.description}` : ''}`}>
          <blockquote cite={d.wiki.url} className={`border-l-[3px] pl-3.5 font-serif text-[15.5px] leading-[1.5] ${dark ? 'border-signal text-mirror-light' : 'border-ink text-ink'}`}>{d.wiki.extract}</blockquote>
          <p className={`mt-2 text-[12px] ${muted}`}>
            From <a href={d.wiki.url} target="_blank" rel="noopener noreferrer nofollow" className={link} translate="no">{`Wikipedia: ${d.wiki.title}`}</a>, licensed{' '}
            <a href={d.wiki.licence.url} target="_blank" rel="noopener noreferrer nofollow license" className="underline underline-offset-2">{d.wiki.licence.name}</a>.
          </p>
        </Block>
      )}

      {d.articles.length > 0 && (
        <Block
          dark={dark}
          title={d.source === 'gdelt' ? 'Who is reporting it' : 'Articles behind the search'}
          note={d.source === 'gdelt' ? 'One report per outlet, newest first, as GDELT indexed them. Each opens the outlet’s site.' : 'The news items Google lists for this search. Each opens the outlet’s site.'}
        >
          <ul>
            {d.articles.map((a) => (
              <li key={a.url} className={`border-b py-2.5 first:pt-0 last:border-b-0 last:pb-0 ${dark ? 'border-white/10' : 'border-rule'}`}>
                <p className={`flex flex-wrap items-center gap-x-2 text-[12px] ${muted}`}>
                  {a.publisher && <b className={`font-semibold ${ink}`} translate="no">{a.publisher}</b>}
                  {a.seenAt && <time dateTime={a.seenAt}>{`seen ${ago(a.seenAt)}`}</time>}
                  {a.lang && a.lang.toLowerCase() !== 'english' && <span>{a.lang}</span>}
                </p>
                <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${d.source}:article`} className={`mt-0.5 block text-[15px] font-semibold leading-snug decoration-signal decoration-2 underline-offset-4 hover:underline ${ink}`} translate="no">
                  {a.title}
                  <ArrowUpRight className={`ml-0.5 inline size-3.5 -translate-y-px ${muted}`} aria-label="(opens another site)" />
                </a>
                {a.snippet && <p className={`mt-1 text-[13.5px] leading-snug ${muted}`} translate="no">{a.snippet}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {d.onSite.length > 0 && (
        <Block dark={dark} title="Headlines about it on MirrorActu" note="From other outlets, each with its own page here: the outlet’s summary, an excerpt and the link to the full story.">
          <ul>
            {d.onSite.map((h) => (
              <li key={h.id} className={`border-b py-2.5 first:pt-0 last:border-b-0 last:pb-0 ${dark ? 'border-white/10' : 'border-rule'}`}>
                <p className={`flex flex-wrap items-center gap-x-2 text-[12px] ${muted}`}>
                  <OtherMark dark={dark} />
                  {h.source.name && <b className={`font-semibold ${ink}`} translate="no">{h.source.name}</b>}
                  {h.publishedAt && <time dateTime={h.publishedAt}>{ago(h.publishedAt)}</time>}
                </p>
                <Link to={newsPath(h.id)} data-track="webtrend:onsite" className={`mt-0.5 block text-[15px] font-semibold leading-snug decoration-signal decoration-2 underline-offset-4 hover:underline ${ink}`} lang={h.lang ?? undefined}>{h.title}</Link>
                {h.description && <p className={`mt-1 line-clamp-3 text-[13.5px] leading-snug ${muted}`} lang={h.lang ?? undefined}>{h.description}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}

      <p className={`border-t pt-3 text-[12px] leading-snug ${muted} ${dark ? 'border-white/10' : 'border-rule'}`}>
        Source: <a href={d.url} target="_blank" rel="noopener noreferrer nofollow" data-track={`webtrend:${d.source}`} className={link}>{d.credit.name}</a>
        {`${age ? `, list updated ${age}` : ''}. Not MirrorActu reporting; we have not checked it.`}
      </p>
    </div>
  )
}

/**
 * The article's daily views as columns: one series, one colour, the latest day picked out. The
 * day under the pointer (or keyboard focus) is read out below; a table carries the same figures
 * for screen readers.
 */
function Views({ views, dark }: { views: NonNullable<TrendDetail['views']>; dark: boolean }) {
  const days = views.days
  const [at, setAt] = useState(days.length - 1)
  const top = Math.max(1, ...days.map((x) => x.views))
  const last = days[days.length - 1]
  const before = days[days.length - 2]
  const shown = days[Math.min(at, days.length - 1)]
  const change = before && before.views > 0 ? Math.round(((last.views - before.views) / before.views) * 100) : null
  const ink = dark ? 'text-white' : 'text-ink'
  const muted = dark ? 'text-mirror' : 'text-muted'
  return (
    <Block
      dark={dark}
      title={`Views a day, last ${days.length} days`}
      note={`${num(last.views)} on ${day(last.date)}${change === null ? '' : change === 0 ? ', the same as the day before' : `, ${change > 0 ? 'up' : 'down'} ${num(Math.abs(change))}% on the day before`}. People only, not bots, on ${views.project}.`}
    >
      <div className="flex h-[72px] items-end gap-[2px]" role="group" aria-label="Daily views" onMouseLeave={() => setAt(days.length - 1)}>
        {days.map((x, i) => (
          <button
            key={x.date}
            type="button"
            tabIndex={i === at ? 0 : -1}
            onMouseEnter={() => setAt(i)}
            onFocus={() => setAt(i)}
            onKeyDown={(e) => {
              const to = e.key === 'ArrowRight' ? Math.min(days.length - 1, i + 1) : e.key === 'ArrowLeft' ? Math.max(0, i - 1) : -1
              if (to < 0) return
              e.preventDefault()
              setAt(to)
              ;(e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus()
            }}
            aria-label={`${day(x.date, true)}: ${num(x.views)} views`}
            className="group flex h-full min-w-0 flex-1 items-end outline-none"
          >
            <span
              className={`block w-full rounded-t-[3px] transition-opacity duration-100 group-focus-visible:ring-2 group-focus-visible:ring-signal ${i === days.length - 1 ? (dark ? 'bg-signal' : 'bg-signal-deep') : dark ? 'bg-white/35' : 'bg-ink/30'} ${i === at ? 'opacity-100' : 'opacity-80'} ${i === at && i !== days.length - 1 ? (dark ? '!bg-white/70' : '!bg-ink/70') : ''}`}
              style={{ height: `${Math.max(3, Math.round((x.views / top) * 100))}%` }}
            />
          </button>
        ))}
      </div>
      <div className={`mt-1 flex items-baseline justify-between gap-3 border-t pt-1 text-[12px] tabular-nums ${muted} ${dark ? 'border-white/20' : 'border-rule-strong'}`}>
        <span>{day(days[0].date)}</span>
        <span className={`font-semibold ${ink}`} aria-live="polite">{`${day(shown.date, true)}: ${num(shown.views)} views`}</span>
        <span>{day(last.date)}</span>
      </div>
      <table className="sr-only">
        <caption>{`Daily views of the article on ${views.project}`}</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Views</th></tr></thead>
        <tbody>{days.map((x) => <tr key={x.date}><th scope="row">{day(x.date, true)}</th><td>{num(x.views)}</td></tr>)}</tbody>
      </table>
      <p className={`mt-2 text-[12px] ${muted}`}>
        Source: <a href={views.credit.url} target="_blank" rel="noopener noreferrer nofollow" className={`font-semibold underline decoration-signal decoration-2 underline-offset-[3px] ${ink}`}>{views.credit.name}</a>
        {`, days in UTC, up to ${day(last.date)}.`}
      </p>
    </Block>
  )
}
