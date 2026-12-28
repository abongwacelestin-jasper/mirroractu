/**
 * /community: where readers are talking now (active discussions on our stories and on other
 * outlets' headlines), the community guidelines for comments, and how moderation and appeals work.
 * Readers accept these when they create an account, so the version date matters: change it,
 * and TERMS_VERSION on the server, whenever the rules change.
 */
import React from 'react'
import { MessageSquare } from 'lucide-react'
import { Link } from 'react-router-dom'

import { ActiveDiscussions, useDiscussions } from '@/components/comments/Discussions'
import { OutletIcon, OtherMark, shortAgo } from '@/components/feed/Headlines'
import { StickyRail } from '@/components/layout/StickyRail'
import { Container, Hl, PageHeader, TextLink } from '@/components/ui'
import { useReader } from '@/lib/reader'
import { newsPath, useHeadlines } from '@/live/headlines'

export const GUIDELINES_VERSION = '27 November 2026'

const NOT_ALLOWED: [string, string][] = [
  ['Hate', 'Attacks on people for their ethnicity, nationality, religion, caste, sex, gender identity, sexual orientation, disability or illness. That includes slurs, calls to exclude, and comparing people to animals, vermin or disease.'],
  ['Incitement and threats', 'Calling for, threatening or praising violence against anyone, or encouraging people to break the law against someone.'],
  ['Harassment', 'Targeting a person, including other readers, our journalists and people in the news: insults, pile-ons, sexual comments, following someone from story to story.'],
  ['Personal information', 'Posting anyone’s address, phone number, email, ID or financial details, private photos, or where to find them (doxxing). That includes your own.'],
  ['Election misinformation', 'False claims about when, where or how to vote, who may vote, or that a count was fixed, presented as fact. Disagreeing with a result is allowed; inventing evidence is not.'],
  ['Spam and advertising', 'Promotions, links to sell something, betting, crypto or “earn from home” offers, repeated posts, and posting for someone else in exchange for anything.'],
  ['Illegal content', 'Anything that is against the law, including content that exploits children, terrorist propaganda, and defamation: stating as fact a damaging claim about a real person you cannot back up.'],
  ['Impersonation', 'Pretending to be another person, an organisation, or MirrorActu staff.'],
]

const STEPS: [string, string][] = [
  ['When you post', 'An automatic filter reads every comment first, on our stories and under other outlets’ headlines alike. A comment it lets through appears at once: no one approves it first. A comment with a link, an email address, a phone number, shouting, an insult, a threat or a flagged word waits for a moderator; only you see it while it waits, marked “Pending review”. A comment with words these guidelines never allow is refused when you post it.'],
  ['When readers report', 'Anyone can report a comment. When several different people report the same one, it is hidden until a moderator has read it.'],
  ['When a moderator decides', 'A person on the MirrorActu team decides on every comment the filter held and every comment readers reported, against these guidelines. The only decision a program makes alone is to refuse a comment with words on the never-allowed list, as you post it. When a moderator rejects or removes your comment, we email you the decision and the reason: this is our statement of reasons.'],
  ['Appeals', 'You can appeal each decision once, from the link in that email or from your account page. Where we can, a different moderator looks again. If we put the comment back, we email you.'],
  ['Repeated problems', 'After two rejected comments your account is limited to five comments a day. Moderators can also pause an account for a time, or stop it posting for good, for serious or repeated breaches. Illegal content may be reported to the authorities.'],
]

/**
 * Where readers are talking. With discussions this week, the list of them; with none yet, the
 * newest headlines, each a discussion waiting to start (never an empty box).
 */
function Talk() {
  const { comments } = useReader()
  const active = useDiscussions('active', 10)
  const latest = useHeadlines(undefined, 10)
  if (!comments.enabled) return null
  if (active === null || active.length) return <ActiveDiscussions className="mb-7" />
  const items = (latest?.items ?? []).slice(0, 4)
  if (!items.length) return null
  return (
    <section aria-labelledby="start-talk" className="mb-8 border-t-2 border-ink pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="start-talk" className="text-[24px]">Start a discussion</h2>
        <p className="flex items-center gap-1.5 text-[12.5px] text-muted"><OtherMark /> Today’s headlines from other outlets</p>
      </div>
      <p className="mt-1 max-w-[62ch] text-[15px] text-muted">Every headline has a discussion under it. Here are the newest: add what you know, or ask what is missing.</p>
      <ol className="mt-3 grid gap-x-8 sm:grid-cols-2">
        {items.map((h) => (
          <li key={h.id} className="border-b border-rule">
            <Link to={{ pathname: newsPath(h.id), hash: '#comments' }} className="group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 py-3.5">
              <span className="min-w-0">
                <span className="block text-[16px] font-semibold leading-[1.28] tracking-[-0.008em]" lang={h.lang ?? undefined}><Hl>{h.title}</Hl></span>
                <span className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
                  <OutletIcon h={h} size={13} />
                  <span className="truncate" translate="no">{h.source.name ?? 'Another outlet'}</span>
                  {h.publishedAt && <span className="tabular-nums">{shortAgo(h.publishedAt)}</span>}
                </span>
              </span>
              <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-rule px-2.5 py-1 text-[12.5px] font-semibold transition-colors group-hover:border-ink">
                <MessageSquare aria-hidden="true" className="size-3.5" /> Discuss
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function CommunityPage() {
  return (
    <>
      <PageHeader title="Community guidelines" intro="Comments are for readers to add what they know, disagree, and ask. These are the rules, and how we apply them." />
      <Container className="grid gap-x-10 gap-y-8 pb-12 pt-6 lg:grid-cols-12 lg:pt-8">
        <div className="min-w-0 lg:col-span-8">
          <Talk />

          <p className="border-l-[3px] border-signal bg-paper px-4 py-3 text-[16px]">
            Comments are from readers and are not verified by MirrorActu. They are not our reporting, and a published comment is not a sign that we agree with it or have checked it.
          </p>

          <h2 id="who" data-reveal="left" className="mt-8 scroll-mt-24 border-t-2 border-ink pt-3 text-[24px]">Who can comment</h2>
          <p className="mt-2 max-w-[66ch] text-[16.5px] leading-relaxed">
            Anyone aged 18 or over with a reader account. You sign in with a link we email you, choose a display name, and accept these guidelines and our <TextLink to="/legal">terms and privacy notice</TextLink>. Your email address is never shown. Your display name must not pretend to be someone else, include contact details, or break these rules.
          </p>

          <h2 id="not-allowed" data-reveal="left" className="mt-8 scroll-mt-24 border-t-2 border-ink pt-3 text-[24px]">What is not allowed</h2>
          <dl className="mt-2">
            {NOT_ALLOWED.map(([term, text]) => (
              <div key={term} className="grid gap-1 border-b border-rule py-3 transition-colors duration-150 hover:bg-paper/60 sm:grid-cols-[200px_1fr] sm:gap-6">
                <dt className="font-semibold">{term}</dt>
                <dd className="text-[16px] text-muted">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 max-w-[66ch] text-[16px] text-muted">Robust disagreement, with us or with each other, is welcome. Criticise ideas, decisions and public conduct, not who people are.</p>

          <h2 id="moderation" data-reveal="left" className="mt-8 scroll-mt-24 border-t-2 border-ink pt-3 text-[24px]">How moderation works</h2>
          <ol className="mt-2">
            {STEPS.map(([term, text], n) => (
              <li key={term} className="grid grid-cols-[28px_1fr] border-b border-rule py-3">
                <span className="pt-[3px] font-mono text-xs text-muted">{n + 1}</span>
                <div>
                  <p className="font-semibold">{term}</p>
                  <p className="mt-0.5 text-[16px] text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <aside className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
          <StickyRail>
          <nav aria-label="On this page" className="mb-8 hidden lg:block">
            <h2 className="border-t-2 border-ink pt-3 text-base tracking-normal">On this page</h2>
            <ol className="mt-2 text-[15px]">
              {[['who', 'Who can comment'], ['not-allowed', 'What is not allowed'], ['moderation', 'How moderation works']].map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`} className="group flex items-center gap-2.5 border-l-2 border-rule py-1.5 pl-3.5 text-muted transition-colors duration-150 hover:border-signal hover:text-ink">
                    <span className="motion-safe:transition-transform motion-safe:duration-200 group-hover:translate-x-0.5">{label}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <h2 className="border-t-2 border-ink pt-3 text-base tracking-normal">Your account</h2>
          <ul className="mt-1 text-[15.5px]">
            <li className="border-b border-rule py-3"><TextLink to="/account">Open your account</TextLink><span className="mt-0.5 block text-sm text-muted">Display name, your comments, appeals.</span></li>
            <li className="border-b border-rule py-3"><TextLink to="/account">Download or delete your data</TextLink><span className="mt-0.5 block text-sm text-muted">Everything we hold about your account, at any time.</span></li>
            <li className="py-3"><TextLink to="/how-we-work">How we work</TextLink><span className="mt-0.5 block text-sm text-muted">Our own standards, sources and corrections.</span></li>
          </ul>
          <p className="mt-6 text-[13.5px] text-muted">Version of {GUIDELINES_VERSION}.</p>
          </StickyRail>
        </aside>
      </Container>
    </>
  )
}
