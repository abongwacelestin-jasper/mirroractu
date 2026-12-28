import React, { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { AD_FORMATS, AdSlot, AdTag } from '@/components/ads/AdSlot'
import { OtherMark } from '@/components/feed/Headlines'
import { Freshness } from '@/components/live/LiveHub'
import { BrowserVsSent, CommentPath, HeadlineJourney, MirrorFigure, StoryAnatomy, TrendAssembly } from '@/components/standards/figures'
import { Figure, Legend, More, Point, STANDARDS_CSS, Section, Sub, Tick, WithFigure, focusSection, useActiveSection } from '@/components/standards/parts'
import { OursMark } from '@/components/story/StoryParts'
import { Button, ButtonLink, Container, Hl, TextLink } from '@/components/ui'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { CountUp } from '@/components/ui/CountUp'
import { EDITION, STORIES, Story, TIERS, Tier, newestFirst, storyPath } from '@/data'
import { useHeadlinesState } from '@/live/headlines'
import { ago, useWebTrends } from '@/live/webTrends'
import { useSiteActions } from '@/lib/actions'
import { PURPOSES } from '@/lib/consent'
import { HOUSE_ADS } from '@/lib/features'

/**
 * How we work (/how-we-work): what MirrorActu is, what on it is ours and what is not, and how
 * each part is made.
 *
 * Two rules for this page:
 *  - It says only what the site does. Each drawing (components/standards/figures.tsx) names the
 *    code it explains; the legends beside them are written from that code. Wherever the site has
 *    the fact itself, the page shows that instead of a sentence about it: how many stories of our
 *    own are on the site now, which service the headlines and the trend lists came from and how
 *    old they are, the review tiers, the consent purposes and the advert formats, each taken
 *    from the same constant or answer the rest of the site uses.
 *  - It reads without script: the sections and their text are plain markup, the longer detail
 *    is in native <details>, and the jump links are ordinary links to ids.
 *
 * Other pages link to #sources, #ai, #corrections, #advertising and #live-data: keep those ids.
 */

/* ---------- Content ---------- */

const NAV: [string, string][] = [
  ['read', 'How to read MirrorActu'],
  ['headlines', 'Other outlets’ headlines'],
  ['stories', 'Our own stories'],
  ['ai', 'Do we use AI?'],
  ['trends', 'Trend lists'],
  ['corrections', 'Corrections'],
  ['comments', 'Readers’ comments'],
  ['live-data', 'Live data and credits'],
  ['privacy', 'Your data'],
  ['advertising', 'Advertising'],
  ['cite', 'How to cite us'],
  ['faq', 'Questions'],
  ['contact', 'Act and contact'],
]

const PRINCIPLES: [string, string][] = [
  ['Confirmed and still open, side by side', 'Every story separates what is established from what is not yet known.'],
  ['One to three sources, each with a role', 'Each source is labelled with the part it plays, and linked where there is a link to give.'],
  ['Editors write and publish our stories', 'A story under our mark is written and published by an editor in the newsroom’s dashboard, never by a program.'],
  ['No AI-written text', 'Nothing on the site is written or summarised by an AI model. Lists and figures are gathered by ordinary programs from the sources named beside them.'],
  ['Changes show', 'Editing a story raises its version number and its updated date. Both are shown on the story.'],
  ['Adverts are labelled', 'Every advert is tagged and framed apart from reporting. Coverage is not for sale.'],
]

const HEADLINE_STEPS: [string, React.ReactNode][] = [
  ['The outlet publishes', 'The article is written, edited and published by the outlet, on its own site. MirrorActu has no part in it.'],
  ['A news index lists it', 'GNews, a service that indexes news outlets, lists the headline with the outlet’s own short description, the address of its picture, a link, the outlet’s name and the time.'],
  ['Our server keeps the list', 'MirrorActu’s server asks GNews for lists of headlines; your browser never contacts GNews. If a request fails, the last good list stays on the site, with its age, for up to 36 hours.'],
  ['The page’s own details', 'The first time a headline’s page is opened here, our server reads what the outlet’s page says about its article: byline, section, tags, times, its preview summary (500 characters at most) and whether it declares a paywall. It obeys the outlet’s robots.txt and asks one site at most once every ten seconds.'],
  ['The article’s text stays with the outlet', 'The words are counted to say how many minutes the article takes to read, and thrown away. The text is not stored. A short opening excerpt is quoted, with credit, only when the listing carries one. The whole article appears here only if that outlet has given MirrorActu its permission.'],
  ['The page on MirrorActu', <>Marked <b className="font-semibold text-ink">Not MirrorActu reporting</b>. It shows the outlet’s headline and summary as the outlet published them, its picture loaded from the outlet’s own address rather than copied, and a button to the full article at the outlet. We have not checked what it says.</>],
]

const STORY_PARTS: [string, React.ReactNode][] = [
  ['Our mark', 'Only a story reported by MirrorActu’s editors carries the MirrorActu mark, with its desk and date.'],
  ['Its record', 'When the story was last updated, its risk tier and its version number. Version 1 is the story as first published.'],
  ['Confirmed', 'What is established, one statement to a line.'],
  ['Still open', 'What is not yet known, set beside it, so a story never implies more than its sources support.'],
  ['Sources', 'At least one and at most three. Each is labelled with the part it plays, and links to the source where there is a link to give.'],
  ['Report a correction', 'On every story. It goes straight to the newsroom.'],
]

/** How a story of our own is made and changed: server/src/routes/admin.ts (the story form and its rules, POST and PUT /stories) and auth.ts (the staff log). */
const PUBLISH_STEPS: [string, string][] = [
  ['An editor writes it', 'Signed in to the newsroom’s dashboard, an editor fills in the story: headline, what happened, what is confirmed, what is still open, why it matters, its desk and its risk tier. The form does not save a story without at least one confirmed statement and one source.'],
  ['The editor publishes it', 'A story appears on the site when an editor marks it published. It starts at version 1. No program publishes a story.'],
  ['An edit replaces it', 'When an editor changes a story, the new text takes the place of the old, the version number goes up by one and the updated date changes. The story keeps the same address, even if its headline changes.'],
  ['The newsroom’s log notes it', 'Each time a story is created, changed or deleted, the staff log records who did it and when, with the headline and the version number. Only an administrator can delete a story.'],
]

/** The tier is a label on a story (data/index.ts). What it changes is in the code named beside each line below. */
const TIER_COVERS: Record<Tier, string> = { high: 'Sensitive subjects', medium: 'General news', low: 'Routine data' }
const TIER_EFFECTS: [string, string][] = [
  ['It is shown', 'Each story names its risk tier in its editorial record, beside the story.'],
  ['It shapes The Brief', 'When no editor has chosen The Brief, it is the newest high and medium stories of the last 48 hours. Low-tier stories are left out.'],
]

const AI_FACTS: [string, string][] = [
  ['Our own stories', 'Written and published by editors in the newsroom’s dashboard. No program drafts, rewrites or publishes them.'],
  ['Headlines, trend lists and figures', 'Gathered automatically from the sources named beside them, by ordinary programs that ask for a list and show it. The words you read are the source’s own: there are no AI-written summaries.'],
  ['Ranking and filtering', 'Done by fixed rules you can read on this page: a source’s own order, counts of outlets or views, a block list for trend entries, and word lists for the first look at a comment. Not by an AI model.'],
  ['Two things a machine does, and says so', 'If you choose another language, the page is translated by Google Translate and labelled as machine translation. Listen reads a page aloud with your own device’s voices.'],
]

const TREND_STEPS: [string, React.ReactNode][] = [
  ['Google Trends', 'Its daily feed of trending searches, country by country. The list keeps Google’s own order, fastest rising first.'],
  ['The GDELT Project', 'An index of world news. For a country’s last 24 hours of articles, the stories that the most separate outlets are reporting.'],
  ['Wikipedia', 'The most-read articles of the day before, from Wikimedia’s public page-view counts.'],
  ['Our server asks, not your browser', 'Each call is a plain request from our server for a public list. Nothing about any reader is sent to these services, and looking at a list does not make your browser contact them.'],
  ['On the page', 'The lists stay separate. Each names its source and says how old it is, and the section is marked Not MirrorActu reporting: we have not checked the lists. Entries on our block list (adult and betting terms, and words the newsroom adds) are left out. If a source fails, the last good list stays, with its age.'],
]

const CORRECTION_STEPS: [string, string][] = [
  ['Report', 'Anyone can report a mistake from any story, or from this page.'],
  ['Received', 'The report is saved and emailed to the newsroom. If you leave an address, you get an acknowledgement with a reference.'],
  ['Check', 'An editor checks the report against the story’s sources.'],
  ['Correct', 'The editor edits the story. The version number goes up by one and the updated date changes, and both are shown on the story.'],
]

const COMMENT_STEPS: [string, React.ReactNode][] = [
  ['You post', 'Signed in, under one of our stories or under another outlet’s headline. The same rules apply to both.'],
  ['The automatic filter reads it', 'A program checks every comment against word lists and patterns before it is shown. It can only do three things: let it through, flag it, or refuse it. It is not an AI model.'],
  ['Published at once', 'A comment the filter lets through appears straight away, whoever wrote it and whatever the story. No one approves it first. It is shown as plain text, never as HTML.'],
  ['Flagged and held for a person', 'A comment with a link, an email address, a phone number, shouting, an insult, a threat, an adult or betting name, or a word the newsroom has listed waits for a moderator. Until then only you see it, marked “Pending review”.'],
  ['Refused', 'A comment with words that are never acceptable here, such as unambiguous slurs and sexual spam, is refused by the filter when you post it, and you are told why.'],
  ['Reported by readers', 'Anyone can report a comment. When several different readers report the same published comment, it is hidden until a moderator has read it.'],
  ['A person decides, and you can appeal', 'A moderator on the MirrorActu team decides on every held and reported comment: publish it, reject it or remove it. You can appeal a rejection or a removal once.'],
]

const DATA_STEPS: [string, React.ReactNode][] = [
  ['Kept in your browser', 'Saved stories, likes, reading history, your edition, your text size, the outlets you hid and your cookie choice live in your browser. You can download or erase them.'],
  ['Readership counts, only if you allow them', 'With “Readership measurement” on, the site counts pages opened, time and scroll depth, and named actions. No IP address is stored, the pages of one visit are linked by a random code that ends with the visit, and nothing is sent when your browser sends Global Privacy Control.'],
  ['Your account, if you sign in', 'Signed in, saved stories, followed desks and your For you habits are also kept with your account, so you find them on another device. Signed out, they are not sent to a server.'],
  ['Google and YouTube, only if you allow each', 'Google adverts, Google Translate and YouTube’s video player each load only after you allow that purpose. Until then: no Google adverts, the English original, and a link to watch on YouTube.'],
]

const ETHICS: [string, string][] = [
  ['You choose first', 'Nothing optional runs before you decide. Deny is one tap and the same size as Accept, and no box is ticked for you.'],
  ['Your choice does not last for ever', 'We ask again after six months, and you can change it any time under Cookie settings.'],
  ['We honour Global Privacy Control', 'If your browser sends the signal, advertising by Google stays off unless you switch it on.'],
  ['Machine translation is labelled', 'A translated page says so, credits Google, and offers the English original in one tap.'],
  ['No invented numbers', 'Trends are ranked by our coverage and, only for readers who allowed measurement, what is being opened. We show no like or view counts we cannot stand behind.'],
  ['Pictures are what they say', 'On our own stories, photographs are file photos from Wikimedia Commons and the caption says so, with the author and the licence. Other outlets’ pictures are theirs, loaded from their own sites.'],
  ['Motion is optional', 'Animation switches off if your device asks for reduced motion.'],
]

const AD_RULES = [
  'Every advert carries a solid “Advertisement” tag and names who paid for it, or says that it was chosen by Google.',
  'Paid items inside story lists are tagged “Sponsored” and framed differently from stories.',
  'Sponsors cannot buy coverage, see stories before they publish or change what is reported.',
  'Adverts never appear inside the Confirmed and Still open lists, between search results or between the updates of the live wire.',
  HOUSE_ADS ? 'This page and the legal page carry no advertising. The example below is a specimen.' : 'This page and the legal page carry no advertising.',
]

type FreshState = 'fresh' | 'stale' | 'off'
const FRESH_LEGEND: [FreshState, string, string][] = [
  ['fresh', 'Within its window', 'The provider delivered on time. The label gives the date of the data.'],
  ['stale', 'Stale', 'The provider missed its window. The figure stays visible with its age, never shown as current.'],
  ['off', 'No provider', 'No provider is connected, so no figure is shown at all.'],
]
const MODULES: [string, string, FreshState, string][] = [
  ['The wire', 'MirrorActu desks', 'fresh', 'Each update shows the time it was filed'],
  ['Football and basketball', 'A sports data provider, named beside each table', 'fresh', 'Shown only when a provider is connected, with the time it was fetched'],
  ['TV listings', 'TVmaze (CC BY-SA 4.0), credited and linked beside the listings', 'fresh', 'Shown only when switched on and TVmaze has listings for your edition, with the time they were fetched'],
  ['Exchange rates', 'open.er-api.com', 'fresh', 'The source updates once a day and we ask it again every three hours. A built-in reference table stands in if it cannot be reached, and says so'],
  ['Weather', 'MET Norway (CC BY 4.0), credited beside the forecast', 'fresh', 'For your edition’s city, refreshed when MET issues a new forecast. Older than three hours is marked stale'],
  ['Commodities and markets', 'None connected', 'off', 'No figures are shown'],
  ['Global temperature', 'None connected', 'off', 'No figure is shown'],
]

const FAQ: [string, string][] = [
  ['Why do stories have a “Still open” list?', 'Because most news is unfinished when it is first reported. Listing what is not yet known stops a story implying more than its sources support.'],
  ['How many sources does a story need?', 'At least one and at most three: the story form will not save otherwise. Each is labelled with the part it plays, such as primary record or independent corroboration.'],
  ['Does AI write MirrorActu stories?', 'No. Our stories are written and published by editors. Other outlets’ headlines and summaries are shown in the outlets’ own words, and no AI model writes or summarises anything on the site. A page you read in another language is translated by Google Translate, and says so.'],
  ['Can advertisers influence coverage?', 'No. Adverts and sponsored items are labelled and kept apart from reporting, and sponsors cannot buy favourable coverage.'],
  ['How do I report a mistake?', 'Use “Report a correction” on any story or on this page. It goes straight to the newsroom. When a story is edited, its version number and updated date change, and both are shown on it.'],
  ['Will stories stay online?', 'We mean to keep our own reporting online. A story keeps the same address even when its headline is edited, and only an administrator can delete one.'],
  ['Why do some figures carry a stale warning?', 'Each data module has a freshness window. When a provider misses it, the figure stays visible with its age so nobody mistakes it for current.'],
  ['Where are my saved stories kept?', 'In your browser. If you sign in to a reader account, saved stories and followed sections are also kept with your account, so you find them on another device. Signed out, they are not sent to a server.'],
  ['Where do the figures and headlines come from?', 'Every figure names its provider and says how old it is. Headlines from other outlets are marked “Not MirrorActu reporting” and link to the original. Where a provider is not connected, the page says so instead of showing a number.'],
]

/** What is and is not connected. Each part also says so on screen where it appears. */
const STATUS: [string, string, FreshState][] = [
  ['Morning email', 'You are subscribed only after you confirm from the email we send. Every edition has a one-click unsubscribe.', 'fresh'],
  ['Corrections desk', 'Reports go straight to the newsroom. Leave an email address if you would like an answer.', 'fresh'],
  ['The wire', 'Filed by our desks and delivered to every open page as it happens.', 'fresh'],
  ['Markets, commodities, climate figures', 'No provider is connected, so none are shown.', 'off'],
  ['Advertising', 'Adverts are always labelled. Google adverts load only if you allow them.', 'fresh'],
]

/* ---------- Figures drawn from the stories on the site ---------- */

function useFigures() {
  const all = STORIES
  const count = (fn: (s: Story) => number) => all.reduce((n, s) => n + fn(s), 0)
  const citations = count((s) => s.src.length)
  const byTier = (t: Tier) => newestFirst(all.filter((s) => s.tier === t))
  return {
    /** True when the answer came from the newsroom's own API, so "none" really means none. */
    known: EDITION.source === 'api',
    stories: all.length,
    citations,
    linked: count((s) => s.src.filter((x) => x[2]).length),
    perStory: all.length ? (citations / all.length).toFixed(1) : '0',
    edited: all.filter((s) => (s.version ?? 1) > 1).length,
    multi: all.filter((s) => s.src.length > 1).length,
    tiers: { low: byTier('low'), medium: byTier('medium'), high: byTier('high') },
  }
}

/* ---------- Page ---------- */

export function StandardsPage() {
  const { hash } = useLocation()
  const { openCorrection, openCookieSettings } = useSiteActions()
  const f = useFigures()
  const active = useActiveSection(NAV.map(([id]) => id))
  const { list: headlines, settled } = useHeadlinesState()
  const trendLevels = useWebTrends()
  // One row per outside source, whichever level's list was fetched last.
  const trendSources = [...new Map(trendLevels.flatMap((l) => l.lists).sort((a, b) => (a.fetchedAt ?? '').localeCompare(b.fetchedAt ?? '')).map((l) => [l.source, l])).values()]


  const jump = (id: string) => {
    history.replaceState(null, '', `#${id}`)
    document.getElementById(id)?.scrollIntoView({ block: 'start' })
    focusSection(id)
  }
  const n = (id: string) => NAV.findIndex(([x]) => x === id) + 1
  const title = (id: string) => NAV.find(([x]) => x === id)![1]
  const headlinesOn = !!headlines?.configured && headlines.items.length > 0

  // A link to a place in the page (#corrections). The live lines above it arrive a moment after
  // the page and move it down, so the place is found again when they do, unless the reader has
  // already started scrolling for themselves.
  const touched = useRef(false)
  useEffect(() => {
    const touch = () => { touched.current = true }
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
    events.forEach((e) => window.addEventListener(e, touch, { passive: true, once: true }))
    return () => events.forEach((e) => window.removeEventListener(e, touch))
  }, [])
  useEffect(() => {
    if (!hash || touched.current) return
    const el = document.getElementById(hash.slice(1))
    el?.scrollIntoView()
    if (el?.tagName === 'SECTION') focusSection(el.id)
  }, [hash, headlinesOn, trendSources.length])

  return (
    <>
      <style>{STANDARDS_CSS}</style>

      {/* ---------- Opening ---------- */}
      <section aria-labelledby="standards-title" className="relative overflow-hidden bg-ink text-white">
        <Container className="grid items-center gap-x-12 gap-y-7 pb-8 pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:pb-11 lg:pt-10">
          <div className="min-w-0">
            <h1 id="standards-title" className="rise text-[clamp(38px,5.4vw,80px)] font-bold leading-[0.9] tracking-[-0.045em]">How we work</h1>
            <p style={{ '--rise-delay': '120ms' } as React.CSSProperties} className="rise mt-4 max-w-[34em] font-serif text-[18px] font-light leading-[1.38] text-mirror-light sm:text-[21px]">
              MirrorActu shows two kinds of news and never blurs them: stories reported by our own editors, and headlines from other outlets, shown as they published them and marked as theirs. This page shows how each is made, and how to tell them apart.
            </p>
            {/* What is on the site right now, from the site's own answers. Two fixed rows, so nothing moves when they arrive. */}
            <dl style={{ '--rise-delay': '200ms' } as React.CSSProperties} className="rise mt-6 grid max-w-[40rem] gap-x-8 border-t border-rule-dark text-[14.5px] sm:grid-cols-2">
              <div className="min-h-[68px] border-b border-rule-dark py-3 sm:border-b-0">
                <dt className="flex items-center gap-2 font-semibold"><OursMark dark /> By our own editors</dt>
                <dd className="mt-1 text-mirror-light">
                  {!f.known ? 'Shown on each story, under our mark.' : f.stories ? `${f.stories} ${f.stories === 1 ? 'story' : 'stories'} on the site now.` : 'No stories on the site right now.'}
                </dd>
              </div>
              <div className="min-h-[68px] py-3">
                <dt className="flex items-center gap-2 font-semibold"><OtherMark dark /> From other outlets</dt>
                <dd className="mt-1 text-mirror-light">
                  {headlinesOn ? <>Headlines via <span translate="no">{headlines!.credit.name}</span>{headlines!.fetchedAt ? `, updated ${ago(headlines!.fetchedAt)}` : ''}.</> : settled ? 'Marked “Not MirrorActu reporting” wherever they appear.' : 'Checking the latest list…'}
                </dd>
              </div>
            </dl>
          </div>
          <Figure dark className="lg:mx-0 lg:justify-self-end" caption="The mirror the site is named for: what is confirmed on one side of the axis, what is still open on the other.">
            <MirrorFigure />
          </Figure>
        </Container>
        <div aria-hidden="true" className="axis-x draw-x h-0.5" />
      </section>

      {/* Section nav: one dropdown below 1024px, a sticky column from there. */}
      <nav aria-label="On this page" className="sticky top-[calc(90px+var(--safe-top))] z-[5] border-b border-rule bg-white px-[18px] py-2 sm:px-6 lg:hidden">
        <ChoiceMenu label="On this page" value={active} options={NAV.map(([id, label]) => ({ value: id, label }))} onChange={jump} />
      </nav>

      <Container className="grid grid-cols-[minmax(0,1fr)] gap-x-12 pb-14 lg:grid-cols-[218px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ol className="sticky top-[92px] pt-10 xl:top-[calc(92px+var(--head-x))]">
            {NAV.map(([id, label], k) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  onClick={() => window.setTimeout(() => focusSection(id), 0)}
                  aria-current={active === id ? 'true' : undefined}
                  className="grid grid-cols-[26px_1fr] items-baseline border-l-2 border-rule py-[6px] pl-3.5 text-[14.5px] leading-snug text-muted transition-colors duration-150 hover:text-ink aria-[current]:border-signal aria-[current]:font-semibold aria-[current]:text-ink"
                >
                  <span className="font-mono text-[11px] tabular-nums">{String(k + 1).padStart(2, '0')}</span>
                  {label}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="min-w-0">
          {/* ---------- 1. How to read ---------- */}
          <Section n={n('read')} id="read" title={title('read')} lede="MirrorActu is a news and live-information service from TheGoodMorningDewPub. Everything on it carries one of two marks. Look for the mark before you read.">
            <div className="grid gap-y-6 md:grid-cols-[minmax(0,1fr)_33px_minmax(0,1fr)]">
              <div>
                <h3 className="flex items-center gap-2.5 text-[19px] font-semibold tracking-[-0.015em]"><img src="/brand/mark-on-light.svg" alt="" width={22} height={22} className="size-[22px] flex-none" draggable={false} /> MirrorActu reporting</h3>
                <p className="mt-2.5 text-[16px]">A story reported by our own editors. It sets out what is confirmed and what is still open, lists its sources, and shows its version.</p>
                <p className="mt-2.5 text-[15px] text-muted">
                  {!f.known
                    ? 'Each one carries the MirrorActu mark above its headline.'
                    : f.stories
                      ? `${f.stories} ${f.stories === 1 ? 'story is' : 'stories are'} on the site now, each with the MirrorActu mark above its headline.`
                      : 'There are none on the site right now. Until there are, every news item you see here is another outlet’s headline, and says so.'}
                </p>
              </div>
              <div aria-hidden="true" className="axis-x relative h-0.5 md:axis-y md:h-auto md:w-0.5 md:justify-self-center">
                <span className="absolute -top-1.5 left-0 size-3.5 rounded-full bg-signal md:-left-1.5 md:top-0" />
              </div>
              <div>
                <h3 className="flex items-center gap-2.5 text-[19px] font-semibold tracking-[-0.015em]"><OtherMark className="size-[18px]" /> Not MirrorActu reporting</h3>
                <p className="mt-2.5 text-[16px]">Another outlet’s headline, as that outlet published it. We have not checked it. It opens a page here with the outlet’s own summary and a button to the original.</p>
                <p className="mt-2.5 text-[15px] text-muted">The same mark sits on trend lists made by outside sources and on broadcasters’ videos. Readers’ comments are not our reporting either.</p>
              </div>
            </div>

            <Sub className="mt-10">What we hold ourselves to</Sub>
            <ul className="mt-3 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
              {PRINCIPLES.map(([t, d]) => <Point key={t} title={t}>{d}</Point>)}
            </ul>
          </Section>

          {/* ---------- 2. Other outlets' headlines ---------- */}
          <Section n={n('headlines')} id="headlines" title={title('headlines')} lede="Most of what you see in the news lists is other outlets’ work. We show the headline and say whose it is; the article stays with the outlet that wrote it.">
            <WithFigure figure={<Figure caption="A headline reaches MirrorActu through a news index and the outlet page’s own description of its article. The article’s text is not taken."><HeadlineJourney /></Figure>}>
              <Legend items={HEADLINE_STEPS} />
              <p className="mt-4 text-[15px] text-muted">
                Where a headline’s page gives background on a country or a name, it is Wikipedia’s own summary, credited and linked.
              </p>
              {headlinesOn && (
                <p className="mt-3 flex items-start gap-2.5 text-[15px]">
                  <OtherMark className="mt-[5px]" />
                  <span>Now on the site: headlines via <a href={headlines!.credit.url} target="_blank" rel="noopener noreferrer" translate="no" className="font-semibold underline decoration-signal decoration-2 underline-offset-[5px]">{headlines!.credit.name}</a>{headlines!.fetchedAt ? `, list updated ${ago(headlines!.fetchedAt)}` : ''}.</span>
                </p>
              )}
            </WithFigure>
          </Section>

          {/* ---------- 3. Our own stories ---------- */}
          <Section n={n('stories')} id="stories" title={title('stories')} lede="A story under the MirrorActu mark is built the same way every time, so you can see at a glance what is known, what is not, and where it comes from.">
            {f.known && f.stories === 0 && (
              <p className="mb-6 flex items-start gap-3 bg-paper px-4 py-3.5 text-[15px]">
                <img src="/brand/mark-on-light.svg" alt="" width={16} height={16} className="mt-[3px] size-4 flex-none" draggable={false} />
                <span><b className="font-semibold">These are the rules for our own stories.</b> <span className="text-muted">No story by our editors is on the site right now, so there is no live example to show.</span></span>
              </p>
            )}
            <WithFigure figure={<Figure caption="Every MirrorActu story has the same parts: mark, headline, record, Confirmed beside Still open, up to three sources, and a way to report a mistake."><StoryAnatomy /></Figure>}>
              <Legend items={STORY_PARTS} />
            </WithFigure>

            <Sub className="mt-10">How a story is published and changed</Sub>
            <p className="mt-1.5 max-w-[62ch] text-[16px] text-muted">Editors do this by hand, in the newsroom’s dashboard. No program writes or publishes a story.</p>
            <ol className="mt-4 grid gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
              {PUBLISH_STEPS.map(([name, text], k) => (
                <li key={name} className="border-t-2 border-ink pt-3">
                  <b className="text-[17px] font-semibold"><span className="mr-2 font-mono text-xs font-normal text-muted">{k + 1}</span>{name}</b>
                  <p className="mt-1.5 text-[14.5px] text-muted">{text}</p>
                </li>
              ))}
            </ol>

            <Sub className="mt-10">The risk tier</Sub>
            <p className="mt-1.5 max-w-[62ch] text-[16px] text-muted">A label the editor gives each story: high for sensitive subjects, medium for general news, low for routine data. It is a label, not a gate: the site does not use it to decide who may publish.</p>
            {f.stories > 0 && (
              <>
                <div role="img" aria-label={`Stories by tier: ${f.tiers.high.length} high, ${f.tiers.medium.length} medium, ${f.tiers.low.length} low`} className="mb-1 mt-4 flex h-3 max-w-[46rem] gap-0.5 text-ink">
                  {(['high', 'medium', 'low'] as Tier[]).map((t) => <i key={t} style={{ flex: f.tiers[t].length }} className={twMerge('block', tierMark(t))} />)}
                </div>
                <p className="text-[13.5px] text-muted">Share of the {f.stories} stories on the site today, by tier.</p>
              </>
            )}
            <div className="mt-4 grid gap-x-10 gap-y-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <ul className="self-start border-b border-rule">
                {(['high', 'medium', 'low'] as Tier[]).map((t) => (
                  <li key={t} className="border-t border-rule py-3">
                    <p className="flex items-center gap-2.5">
                      <i aria-hidden="true" className={twMerge('block size-3.5 flex-none text-ink', tierMark(t))} />
                      <b className="text-[17px] font-semibold">{TIERS[t][0]}</b>
                      <span className="text-[15px] text-muted">{TIER_COVERS[t]}</span>
                      {f.stories > 0 && <span className="ml-auto text-[14px] text-muted tabular-nums">{f.tiers[t].length} now</span>}
                    </p>
                    {f.tiers[t][0] && (
                      <Link to={storyPath(f.tiers[t][0].id)} className="group mt-1 block text-[14px] text-muted">
                        Example: <span className="text-ink"><Hl>{f.tiers[t][0].h}</Hl></span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
              <div>
                <h4 className="text-[15px] font-semibold tracking-normal">What the tier changes</h4>
                <ul className="mt-2 grid gap-x-8 sm:grid-cols-3 md:grid-cols-1 xl:grid-cols-3">
                  {TIER_EFFECTS.map(([t, d]) => <Point key={t} title={t}>{d}</Point>)}
                </ul>
              </div>
            </div>

            <Sub id="sources" className="mt-10">Sources</Sub>
            <p className="mt-1.5 max-w-[62ch] text-[16px] text-muted">Each story lists its sources and the part each one plays.</p>
            {f.citations > 0 && (
              <dl className="mt-4 grid max-w-[560px] grid-cols-3 gap-4 border-t border-ink pt-3.5">
                <Stat value={f.citations} label="sources cited" />
                <Stat value={f.perStory} label="per story, average" />
                <Stat value={f.linked} label="you can open" />
              </dl>
            )}
            <ul className="mt-4 max-w-[46rem] text-[15.5px]">
              {[
                'At least one source and at most three: the story form will not save otherwise.',
                'Each source is labelled with its role.',
                'A source links out where there is a link to give.',
                'We do not add a source only to reach three.',
                ...(f.stories ? [`${f.multi} of ${f.stories} stories rest on more than one source.`] : []),
              ].map((x) => <Tick key={x}>{x}</Tick>)}
            </ul>
          </Section>

          {/* ---------- 4. AI ---------- */}
          <Section n={n('ai')} id="ai" title={title('ai')} lede="No. Nothing on MirrorActu is written or summarised by an AI model. Here is what does the work instead.">
            <ul className="grid gap-x-8 sm:grid-cols-2">
              {AI_FACTS.map(([t, d]) => <Point key={t} title={t}>{d}</Point>)}
            </ul>
          </Section>


          {/* ---------- 5. Trend lists ---------- */}
          <Section n={n('trends')} id="trends" title={title('trends')} lede="“Trending on the web” is not an editor’s judgement. It is three public lists from outside sources, shown side by side under their own names.">
            <WithFigure figure={<Figure caption="Three outside sources, one request each from our server, three separate lists on the page, each under its source’s name."><TrendAssembly /></Figure>}>
              <Legend items={TREND_STEPS} />
              {trendSources.length > 0 && (
                <>
                  <Sub className="mt-7 !text-[16px]">The lists on the site now</Sub>
                  <ul className="mt-2 border-b border-rule text-[15px]">
                    {trendSources.map((l) => (
                      <li key={l.source} className="grid gap-x-4 border-t border-rule py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <span><b className="font-semibold">{l.label}</b> <span className="text-muted">· {l.about}</span></span>
                        <span className="text-[14px] text-muted">
                          <a href={l.credit.url} target="_blank" rel="noopener noreferrer" translate="no" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">{l.credit.name}</a>
                          {l.fetchedAt ? `, ${ago(l.fetchedAt)}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="mt-4"><TextLink to="/trends">Open Trends</TextLink></p>
            </WithFigure>
          </Section>

          {/* ---------- 6. Corrections ---------- */}
          <Section n={n('corrections')} id="corrections" title={title('corrections')} lede="Tell us about a mistake and it goes straight to the newsroom. When a story is edited, its version number and its updated date change, and both are shown on the story.">
            <ol className="grid gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
              {CORRECTION_STEPS.map(([name, text], k) => (
                <li key={name} className="border-t border-ink pt-3">
                  <b className="text-[17px] font-semibold"><span className="mr-2 font-mono text-xs font-normal text-muted">{k + 1}</span>{name}</b>
                  <p className="mt-1 text-[14.5px] text-muted">{text}</p>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 bg-paper px-5 py-4">
              <p className="max-w-[60ch] text-[15px]">
                <b className="font-semibold">What an edit leaves behind.</b>{' '}
                <span className="text-muted">The corrected text replaces the earlier text: earlier versions cannot be opened, and the site does not add a note saying what changed. The version number and the updated date tell you that a story has changed.</span>{' '}
                {f.stories > 0 && <span className="text-muted">{f.edited ? `${f.edited} of ${f.stories} stories have been edited since they were first published. ` : 'No story has been edited since it was first published. '}</span>}
                <span className="text-muted">A mistake in another outlet’s article is that outlet’s to correct; tell us if a headline here no longer matches the original.</span>
              </p>
              <Button size="sm" onClick={() => openCorrection()}>Report a correction</Button>
            </div>
          </Section>


          {/* ---------- 7. Comments ---------- */}
          <Section n={n('comments')} id="comments" title={title('comments')} lede="Comments are readers’ own words. A comment appears as soon as you post it unless the automatic filter flags or refuses it. A person decides on flagged and reported comments, and you can appeal.">
            <WithFigure figure={<Figure caption="The automatic filter publishes a comment at once, holds it for a moderator, or refuses it. Readers’ reports send a published comment back to a moderator."><CommentPath /></Figure>}>
              <Legend items={COMMENT_STEPS} />
              <p className="mt-4"><TextLink to="/community">Read the community rules</TextLink></p>
            </WithFigure>
          </Section>

          {/* ---------- 8. Live data ---------- */}
          <Section n={n('live-data')} id="live-data" title={title('live-data')} lede="Every figure names its provider and says how old it is. Old data is flagged, never hidden.">
            <ul className="grid gap-x-8 sm:grid-cols-3">
              {FRESH_LEGEND.map(([state, name, text]) => (
                <li key={state} className="border-t border-ink py-3.5">
                  <Freshness state={state}><b className="font-semibold text-ink">{name}</b></Freshness>
                  <p className="mt-1.5 text-[14.5px] text-muted">{text}</p>
                </li>
              ))}
            </ul>
            <ul className="mt-4 border-b border-rule text-[15px] sm:hidden">
              {MODULES.map(([module, provider, state, note]) => (
                <li key={module} className="border-t border-rule py-3">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="font-semibold">{module}</b><span className="text-[14px] text-muted">{provider}</span></p>
                  <p className="mt-1 text-[14.5px]"><Freshness state={state}>{note}</Freshness></p>
                </li>
              ))}
            </ul>
            <div className="mt-4 hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[520px] border-collapse text-[14.5px]">
                <thead>
                  <tr className="text-left text-[13px] text-muted">
                    {['Module', 'Provider', 'State now'].map((h) => <th key={h} scope="col" className="pb-1.5 pr-4 font-medium">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {MODULES.map(([module, provider, state, note]) => (
                    <tr key={module} className="border-t border-rule">
                      <th scope="row" className="whitespace-nowrap py-2.5 pr-4 text-left font-semibold">{module}</th>
                      <td className="py-2.5 pr-4 text-muted">{provider}</td>
                      <td className="py-2.5"><Freshness state={state}>{note}</Freshness></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 max-w-[62ch] text-[15px] text-muted">Other outlets’ headlines, the trend lists and broadcasters’ videos name their source in the same way, beside the list itself.</p>
            <p className="mt-4"><TextLink to="/live">Open live data</TextLink></p>
          </Section>

          {/* ---------- 9. Your data ---------- */}
          <Section n={n('privacy')} id="privacy" title={title('privacy')} lede="Most of what the site knows about your reading never leaves your browser. What does leave it waits for your permission.">
            <WithFigure figure={<Figure caption="Your browser on the left of the axis. Each line that crosses it passes a switch that is off until you turn it on."><BrowserVsSent /></Figure>}>
              <Legend items={DATA_STEPS} />
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Button size="sm" onClick={openCookieSettings}>Cookie settings</Button>
                <ButtonLink to="/legal#your-data" size="sm" variant="line">See or erase your data</ButtonLink>
              </div>
            </WithFigure>

            <More className="mt-8" summary={`The ${PURPOSES.length} things you can allow, in the words of the cookie settings`}>
              <dl className="grid gap-x-10 gap-y-5 md:grid-cols-2">
                {PURPOSES.map((p) => (
                  <div key={p.id}>
                    <dt className="text-[16px] font-semibold">{p.name}</dt>
                    <dd className="mt-1 text-[14.5px] text-muted">{p.about}</dd>
                  </div>
                ))}
              </dl>
            </More>

            <Sub className="mt-10">What we promise about how the site treats you</Sub>
            <p className="mt-1.5 max-w-[62ch] text-[16px] text-muted">Each of these is built into the site, not just written here.</p>
            <ul className="mt-3 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
              {ETHICS.map(([t, d]) => <Point key={t} title={t}>{d}</Point>)}
            </ul>
          </Section>

          {/* ---------- 10. Advertising ---------- */}
          <Section n={n('advertising')} id="advertising" title={title('advertising')} lede="Adverts and sponsored items are labelled and kept apart from reporting. Sponsors cannot buy favourable coverage.">
            <ul className="max-w-[46rem] text-[15.5px]">{AD_RULES.map((x) => <Tick key={x}>{x}</Tick>)}</ul>
            <More className="mt-8" summary="Every advert format, where it appears and how it is labelled">
              {/* Phones: one row per format, stacked, so the label column is never cut off. */}
              <ul className="border-b border-rule text-[15px] sm:hidden">
                {[...Object.values(AD_FORMATS).map((a) => ({ name: a.name, size: a.size, where: a.where, tag: a.tag as string | undefined })), { name: 'Anchor', size: '320 × 50', where: 'Bottom edge of the screen on phones and tablets. Can be closed.', tag: undefined }].map((a) => (
                  <li key={a.name} className="border-t border-rule py-3">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
                      <span><b className="font-semibold">{a.name}</b> <span className="ml-1 text-[13.5px] text-muted tabular-nums">{a.size}</span></span>
                      {a.tag ? <AdTag>{a.tag}</AdTag> : <AdTag />}
                    </p>
                    <p className="mt-1 text-[14.5px] text-muted">{a.where}</p>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[560px] border-collapse text-[14.5px]">
                  <thead>
                    <tr className="text-left text-[13px] text-muted">
                      {['Format', 'Size', 'Where it appears', 'Label'].map((h) => <th key={h} scope="col" className="pb-1.5 pr-4 font-medium">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.values(AD_FORMATS).map((a) => (
                      <tr key={a.name} className="border-t border-rule align-top">
                        <th scope="row" className="whitespace-nowrap py-2.5 pr-4 text-left font-semibold">{a.name}</th>
                        <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums">{a.size}</td>
                        <td className="py-2.5 pr-4 text-muted">{a.where}</td>
                        <td className="py-2.5"><AdTag>{a.tag}</AdTag></td>
                      </tr>
                    ))}
                    <tr className="border-t border-rule align-top">
                      <th scope="row" className="whitespace-nowrap py-2.5 pr-4 text-left font-semibold">Anchor</th>
                      <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums">320 × 50</td>
                      <td className="py-2.5 pr-4 text-muted">Bottom edge of the screen on phones and tablets. Can be closed.</td>
                      <td className="py-2.5"><AdTag /></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </More>
            {HOUSE_ADS && <p className="mb-2 mt-7 text-[13.5px] font-semibold">Specimen: what every advert looks like</p>}
            {HOUSE_ADS && <AdSlot format="leaderboard" slot={0} placement="How we work, as a specimen" />}
          </Section>

          {/* ---------- 11. Cite ---------- */}
          <Section n={n('cite')} id="cite" title="How to cite MirrorActu" lede="For essays, papers and theses. Every story and every headline page has a Cite button with the formats below, ready to copy or download.">
            <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
              <div>
                <Sub>Formats</Sub>
                <p className="mt-1 text-[15px] text-muted">APA 7, MLA 9, Chicago (notes and bibliography, and author-date), Harvard, IEEE and Vancouver as text; BibTeX, RIS and CSL-JSON files for Zotero, Mendeley, EndNote and LaTeX. The date you read it is filled in as today; change it if you read it earlier. Zotero’s browser connector also finds each story on the page by itself.</p>
              </div>
              <div>
                <Sub>Our stories</Sub>
                <p className="mt-1 text-[15px] text-muted">Cite MirrorActu as the author and publisher, with the story’s permanent address (<span className="font-mono text-[13px]">mirroractu.net/story/…</span>). That address always shows the latest version. Earlier versions are not kept, so the citation gives the version number and the date you read it.</p>
              </div>
              <div>
                <Sub>Headlines from other outlets</Sub>
                <p className="mt-1 text-[15px] text-muted">Pages marked <i>Not MirrorActu reporting</i> show another outlet’s headline. Cite that outlet’s original article, not our page: the Cite button there does exactly that, with the outlet’s byline when it gives one. You can add “Found via MirrorActu” as a note if your style asks where you found it.</p>
              </div>
              <div>
                <Sub>The pattern</Sub>
                <p className="mt-1 font-serif text-[16px] leading-[1.5]">MirrorActu. (Year, Month Day). <i>Headline as published</i>. https://mirroractu.net/story/…</p>
                <p className="mt-1 text-[13px] text-muted">APA 7, as the Cite button writes it, with the story’s own date, headline and address. Check your institution’s style guide for the final word.</p>
              </div>
            </div>
          </Section>

          {/* ---------- 12. Questions ---------- */}
          <Section n={n('faq')} id="faq" title="Questions readers ask">
            <div className="max-w-[52rem] border-b border-rule">
              {FAQ.map(([q, a], k) => (
                <details key={q} open={k === 0} className="group border-t border-rule">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3.5 text-[17px] font-semibold">
                    <span>{q}</span>
                    <span aria-hidden="true" className="flex-none font-normal text-signal-deep group-open:hidden">+</span>
                    <span aria-hidden="true" className="hidden flex-none font-normal text-signal-deep group-open:inline">–</span>
                  </summary>
                  <p className="max-w-[70ch] pb-4 text-[15.5px] text-muted">{a}</p>
                </details>
              ))}
            </div>
          </Section>

          {/* ---------- 13. Act ---------- */}
          <Section n={n('contact')} id="contact" title={title('contact')} lede="Four things you can do from here.">
            <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-4">
              <Action title="Report a mistake" text="In one of our stories, or in how a headline is shown here. It goes straight to the newsroom."><Button size="sm" onClick={() => openCorrection()}>Report a correction</Button></Action>
              <Action title="Change what you allow" text="Readership measurement, Google adverts, translation and YouTube video, each on its own switch."><Button size="sm" variant="line" onClick={openCookieSettings}>Cookie settings</Button></Action>
              <Action title="Read the community rules" text="What is welcome in the comments, how moderation works and how to appeal."><ButtonLink size="sm" variant="line" to="/community">Community rules</ButtonLink></Action>
              <Action title="Write to us" text="Who publishes MirrorActu, the privacy notice, the terms and how to reach us."><ButtonLink size="sm" variant="line" to="/legal#contact">Legal and contact</ButtonLink></Action>
            </ul>

            <Sub className="mt-10">What is connected today</Sub>
            <p className="mt-1.5 max-w-[62ch] text-[16px] text-muted">A part that is not connected says so on screen where it would appear.</p>
            <dl className="mt-3 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
              {STATUS.map(([t, d, state]) => (
                <div key={t} className="border-t border-rule py-3">
                  <dt><Freshness state={state}><b className="font-semibold text-ink">{t}</b></Freshness></dt>
                  <dd className="mt-1 text-[14.5px] text-muted">{d}</dd>
                </div>
              ))}
            </dl>
          </Section>
        </div>
      </Container>
    </>
  )
}

/* ---------- Parts ---------- */

const tierMark = (t: Tier) => (t === 'high' ? 'bg-ink' : t === 'medium' ? 'hatch-x' : 'ring-1 ring-inset ring-ink')

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div>
      <dd className="text-[34px] font-extrabold leading-none tracking-[-0.04em] tabular-nums"><CountUp value={value} /></dd>
      <dt className="mt-1.5 text-[13.5px] text-muted">{label}</dt>
    </div>
  )
}

function Action({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col border-t-2 border-ink py-4">
      <b className="text-[17px] font-semibold">{title}</b>
      <span className="mb-4 mt-1 block text-[14.5px] text-muted">{text}</span>
      <span className="mt-auto">{children}</span>
    </li>
  )
}

/** Plain table used by the legal page. */
export function SimpleTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="mt-3.5 overflow-x-auto">
      <table className="w-full border-collapse text-base">
        <thead>
          <tr>{head.map((h) => <th key={h} className="py-1 pr-4 text-left text-[13px] font-medium text-muted">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-t border-rule align-top">
              {r.map((cell, i) => (
                <td key={i} className={i === 0 ? 'whitespace-nowrap py-3.5 pr-4 font-semibold' : 'py-3.5 pr-4'}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
