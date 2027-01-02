import React, { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { StickyRail } from '@/components/layout/StickyRail'
import { Container, PageHeader, TextLink } from '@/components/ui'
import { STORIES, storyPath } from '@/data'
import { MEDIA } from '@/data/media'
import { ADVERTISERS, AIRLINES, FLIGHT_GALLERY, offerPath, offersPath } from '@/data/offers'
import { useSiteActions } from '@/lib/actions'
import { OFFERS } from '@/lib/features'
import { eraseStoredData, storedData } from '@/lib/store'

/*
 * The legal page. Everything said here about what is collected is true of the code as it
 * stands. Details only the publisher can supply are left as visible placeholders in square
 * brackets (see <Fill>): fill each one in before launch, and have the whole page reviewed.
 */

/** A detail the publisher must supply. Shown highlighted so it cannot be missed. */
function Fill({ children }: { children: string }) {
  return <mark className="bg-signal/25 px-1 font-semibold text-ink">[{children}]</mark>
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t-2 border-ink pt-3.5 [&+&]:mt-9">
      <h2 data-reveal="left" className="text-[24px] tracking-[-0.02em]">{title}</h2>
      <div className="mt-3 space-y-3 text-[16px] leading-relaxed [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
    </section>
  )
}

type Row = { what: string; data: React.ReactNode; why: string; basis: string; kept: React.ReactNode }

const ROWS: Row[] = [
  {
    what: 'Morning email',
    data: 'Your email address, the country edition and language you signed up from, where on the site you signed up, and when you confirmed or unsubscribed. We also log each email we send you (address, subject, whether it was delivered).',
    why: 'To send the newsletter you asked for, and to stop sending if an address bounces or reports spam.',
    basis: 'Your consent, given when you confirm from the email we send. Withdraw it at any time with the unsubscribe link in every edition.',
    kept: 'Until you unsubscribe. An address never confirmed is deleted after 30 days. After you unsubscribe the address is kept, marked as unsubscribed, so it is never emailed again; ask us to remove it completely. The email log is kept 90 days.',
  },
  {
    what: 'Corrections',
    data: 'What you tell us, the story it is about, and your email address if you choose to give one.',
    why: 'To check and correct our reporting, and to reply to you if you asked.',
    basis: 'Our legitimate interest in accurate reporting.',
    kept: <>For one year after we have dealt with your report, then deleted. A report we are still checking is kept until it is dealt with.</>,
  },
  ...(OFFERS
    ? [
        {
          what: 'Advertiser enquiries',
          data: 'Your email address and the offer you asked about.',
          why: 'To pass your enquiry on and confirm we received it.',
          basis: 'Your request (steps you asked us to take).',
          kept: <>Until your enquiry has been dealt with, then deleted by our staff.</>,
        },
      ]
    : []),
  {
    what: 'Reader account and comments',
    data: 'Your email address, the display name you choose, the comments you post and when, your confirmation that you are 18 or over and that you accepted the terms and community guidelines (which version, and when), reports you make, and moderation decisions about your comments. While you are signed in: the stories and headlines you saved, the desks you follow, what For you has learned you read, and your For you streak. A one-way hash of your IP address is stored with each comment.',
    why: 'To let you sign in and comment, to keep what you saved and follow with you on every device you sign in on, to moderate comments, and to prevent spam and abuse. The IP hash lets moderators link abusive comments without storing the address itself.',
    basis: 'The agreement you accept when you create an account (the terms), and our legitimate interest in keeping the comments safe. Some moderation records are kept to meet legal duties about illegal content.',
    kept: 'Until you delete your account. The IP hash is erased after 90 days. Sign-in links expire after 15 minutes and sign-in sessions after 90 days. When you delete a comment its text is removed within 30 days.',
  },
  {
    what: 'Readership measurement (only if you allow it)',
    data: 'Pages and stories opened, for how long, whether you were active and how far down you read; what is pressed, and things done on the site by name only (for example “listened”, “saved”, “voted in a poll”, “signed up to the newsletter”: never what you typed, chose or heard); what is searched for; the site you came from (its name only) and the campaign of a tagged link; your country and language; and the kind of device (such as “phone, Android, Chrome”). The pages of one visit are linked by a random code that ends with the tab or after half an hour. Your browser keeps the dates of your first and latest visit and sends only “days since the last visit” and “week of the first visit”, so that readers can be counted once over a week or a month and as new or returning; no code links one visit to the next. Within a day, readers are also counted with a code that changes every day and cannot be turned back into an IP address. Crawlers, monitoring and staff devices are left out.',
    why: 'So editors know which stories are useful, and to rank Trends.',
    basis: 'Your consent, through Cookie settings. Withdraw it at any time.',
    kept: 'Each event is deleted after 90 days. Daily totals made from them (for example “312 visits from Rwanda on 3 March”), which contain no visit or reader codes, are kept for about two years.',
  },
  {
    what: 'Delivering the site',
    data: 'Your IP address and browser details, as every website receives them.',
    why: 'To send you the pages, keep the service secure and limit abuse (for example too many requests from one address).',
    basis: 'Our legitimate interest in running a secure website.',
    kept: <>Not written to our database. Server logs are kept by our hosting provider for up to 30 days.</>,
  },
]

const PROCESSORS: [string, React.ReactNode][] = [
  ['Resend (resend.com)', 'Sends our emails: the morning edition, confirmations, sign-in links and replies about corrections.'],
  [ 'Hosting', 'Railway Corporation (railway.com) runs our servers and database, in its US East region (Virginia, United States).'],
  ['Google, only if you allow it', <>Google AdSense chooses and measures adverts (Cookie settings: Advertising by Google). When you allow it, Google and its advertising partners use cookies to show you adverts based on your earlier visits to this and other websites. <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">How Google uses information from sites that use its services</a>; you can switch off personalised adverts in <a href="https://adssettings.google.com/" target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Google’s Ads Settings</a>, or here at any time in Cookie settings. Google Translate receives the page text when you read in another language (Cookie settings: Translation by Google).</>],
  ['YouTube (Google), only if you allow it', <>Plays broadcasters’ videos in its own player, only once you have allowed it (Cookie settings: Video by YouTube). See <a href="#video" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Video from YouTube</a>.</>],
]

export function LegalPage() {
  const { openCookieSettings, openCorrection } = useSiteActions()
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' })
  }, [hash])
  const pictures = STORIES.filter((s) => MEDIA[s.id]).map((s) => ({ key: s.id, to: storyPath(s.id), label: s.h, m: MEDIA[s.id] }))
  if (OFFERS) {
    // Pictures on the advertiser offers pages, without repeating one already listed.
    const flightPictures = [...AIRLINES.map((a) => ({ key: a.id, to: '/offers/flights#airlines', label: a.name, m: a.image })), ...FLIGHT_GALLERY.map((m) => ({ key: m.src, to: '/offers/flights#airlines', label: m.alt, m }))]
    const seen = new Set(pictures.map((p) => p.m.src))
    for (const a of ADVERTISERS) {
      for (const x of [{ key: a.id, to: offersPath(a.category), label: a.name, m: a.image }, ...a.offers.map((o) => ({ key: o.id, to: offerPath(a, o), label: o.title, m: o.image }))]) {
        if (!seen.has(x.m.src)) {
          seen.add(x.m.src)
          pictures.push(x)
        }
      }
    }
    pictures.push(...flightPictures)
  }

  return (
    <>
      <PageHeader title="Legal and contact" intro="Who publishes MirrorActu, what we collect about readers and why, your rights, and how to reach us." />
      <Container className="grid gap-x-10 gap-y-8 pb-12 pt-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <Section id="publisher" title="Who publishes MirrorActu">
            <dl className="grid gap-x-6 text-[15.5px] sm:grid-cols-[auto_1fr] sm:gap-y-2 max-sm:[&>dd]:mb-3 max-sm:[&>dt]:text-[13.5px]">
              <dt className="text-muted">Publisher</dt><dd translate="no">MirrorActu</dd>
              <dt className="text-muted">Registered address</dt><dd>RDB Building, Kigali, Rwanda</dd>
              <dt className="text-muted">Registration</dt><dd>Registration with the Rwanda Development Board (RDB) is in progress. The registration number will be shown here as soon as it is issued.</dd>
              <dt className="text-muted">Founder</dt><dd translate="no">Celestine Abongwa</dd>
              <dt className="text-muted">Responsible editor</dt><dd translate="no">Celestine Abongwa</dd>
              <dt className="text-muted">Hosting</dt><dd>Railway Corporation, San Francisco, California, United States (railway.com). Servers in US East (Virginia, United States).</dd>
            </dl>
          </Section>

          <Section id="privacy" title="Privacy notice">
            <p>
              MirrorActu is responsible (the “controller”) for the personal data described here. Questions and requests about your data go to{' '}
              <a href="mailto:devpthegoodmorningdewpubteam@gmail.com" translate="no" className="font-semibold underline decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere]">devpthegoodmorningdewpubteam@gmail.com</a>.
            </p>
            <p>
              Reading MirrorActu needs no account, and nothing optional runs before you choose in Cookie settings. What follows is everything we collect, why, and for how long.
            </p>
            <div className="!mt-5 space-y-5">
              {ROWS.map((r) => (
                <div key={r.what} className="border-t border-rule pt-3">
                  <h3 className="text-[18px] font-semibold tracking-[-0.01em]">{r.what}</h3>
                  <dl className="mt-2 grid gap-x-5 gap-y-1.5 text-[15px] sm:grid-cols-[120px_1fr]">
                    <dt className="text-muted">What</dt><dd>{r.data}</dd>
                    <dt className="text-muted">Why</dt><dd>{r.why}</dd>
                    <dt className="text-muted">Legal basis</dt><dd>{r.basis}</dd>
                    <dt className="text-muted">How long</dt><dd>{r.kept}</dd>
                  </dl>
                </div>
              ))}
            </div>
            <h3 className="!mt-8 text-[18px] font-semibold">In your browser</h3>
            <p>
              Your preferences (saved stories, followed desks, edition, text size, your privacy choice and the like) are kept in your own browser; they are listed under{' '}
              <a href="#your-data" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Your data</a>. While you are signed in to a reader account, your saved stories and headlines, followed desks, what For you has learned and your streak are also kept with your account, so they follow you to another device; signed out, none of it is sent to us. If you sign in, a cookie keeps you signed in.
              The site also keeps a copy of the last edition it loaded, so it can still be read offline.
            </p>
            <h3 className="!mt-8 text-[18px] font-semibold">Who else handles it</h3>
            <ul>
              {PROCESSORS.map(([name, text]) => (
                <li key={name}><b className="font-semibold">{name}</b>: {text}</li>
              ))}
            </ul>
            <p>We do not sell personal data. Some of these services may process data outside your country: our servers and database are in the United States (Railway, Virginia); Resend sends our emails from the United States; and Google and YouTube, only if you allow them, process data in the United States and the other countries where they operate. Each works under its own published data-processing terms, and we send them no more than the service needs.</p>
            <h3 id="video" className="!mt-8 scroll-mt-24 text-[18px] font-semibold">Video from YouTube</h3>
            <p>
              The Video desk shows news broadcasters’ own videos from YouTube. To list them, MirrorActu uses YouTube API Services: our server asks YouTube for the public details of those broadcasters’ latest videos (title, time, length, picture)
              and keeps them only while they are current, never longer than 30 days without asking again. Nothing about you is sent to YouTube for this. The small pictures of the videos are loaded from YouTube’s picture servers, as other outlets’
              pictures are loaded from theirs.
            </p>
            <p>
              Nothing else comes from YouTube until you allow “Video by YouTube”, which you are asked the first time you press play. A video then plays in YouTube’s own player, loaded from youtube-nocookie.com (YouTube’s privacy-enhanced mode): when you press play, and by itself when you scroll to one among the headlines, with its sound where your browser allows that (“Mute” on a video takes the sound away, and the “Autoplay” switch on any video turns this off; it is also off when your device asks for reduced motion or to save data). From the moment a player loads YouTube, a Google
              service, receives your IP address, your browser details and what you watch, may store cookies or similar data on your device, and may show its own adverts in the player. How Google uses that information is set out in the{' '}
              <a href="http://www.google.com/policies/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Google Privacy Policy</a>. You can withdraw the
              permission at any time in <button type="button" onClick={openCookieSettings} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Cookie settings</button>; every video also has a link to watch it on YouTube instead.
            </p>
            <h3 className="!mt-8 text-[18px] font-semibold">Reviews of MirrorActu</h3>
            <p>If you rate or review MirrorActu, your star rating, what you wrote, the date and your country edition are public on <TextLink to="/reviews">Reader reviews</TextLink>, shown with your display name (or “A reader” if you have not chosen one). You need a reader account to send one. You can change or delete your review there at any time.</p>
            <h3 className="!mt-8 text-[18px] font-semibold">Age</h3>
            <p>Reader accounts and comments are only for people aged 18 or over. You confirm your age when you create an account.</p>
            <h3 className="!mt-8 text-[18px] font-semibold">Your rights</h3>
            <p>You can ask to see, correct, export or delete your personal data, object to or restrict how we use it, and withdraw consent at any time. Most of this you can do yourself:</p>
            <ul>
              <li>Reader account: change your display name, download a copy of your profile and comments, or delete your account on <TextLink to="/account">your account page</TextLink>.</li>
              <li>Morning email: the unsubscribe link at the foot of every edition.</li>
              <li>Readership measurement, Google adverts, translation and YouTube video: <button type="button" onClick={openCookieSettings} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Cookie settings</button>.</li>
              <li>Anything in your browser: <a href="#your-data" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Your data</a>, below.</li>
              <li>Anything else, including corrections you sent: write to <a href="mailto:devpthegoodmorningdewpubteam@gmail.com" translate="no" className="font-semibold underline decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere]">devpthegoodmorningdewpubteam@gmail.com</a>. We answer within one month.</li>
            </ul>
            <p>You also have the right to complain to a data protection authority: in Rwanda, the Data Protection and Privacy Office of the National Cyber Security Authority (<a href="https://dpo.gov.rw" target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">dpo.gov.rw</a>), or the authority of the country where you live.</p>
            <p className="text-[14px] text-muted">Last updated 2 January 2027.</p>
          </Section>

          <Section id="terms" title="Terms of use">
            <p>These terms apply to mirroractu.net and its app (“the site”), published by MirrorActu. By using the site you agree to them. If you do not agree, please do not use the site.</p>
            <h3 className="pt-2 text-[17px] font-semibold tracking-[-0.01em]">What the site is</h3>
            <p>MirrorActu publishes its own reporting and, clearly marked as such, headlines, short excerpts, scores, trends and videos from other publishers and services, each with a link to its source. Material marked “Not MirrorActu reporting” belongs to the publisher named beside it; we have not checked it and are not responsible for it. Following a link to another website is at your own choice, under that website’s terms.</p>
            <h3 className="pt-2 text-[17px] font-semibold tracking-[-0.01em]">Using the site</h3>
            <ul>
              <li>The site is free to read for personal, non-commercial use.</li>
              <li>Do not copy, republish or sell our reporting, design or data in bulk, or collect it by automated means, without our written permission. Short quotations with a link back are welcome.</li>
              <li>Do not try to disrupt the site, get around its security, or use it to break the law or to harm anyone.</li>
              <li>The name MirrorActu and its logo are ours and may not be used in a way that suggests we endorse you.</li>
            </ul>
            <h3 className="pt-2 text-[17px] font-semibold tracking-[-0.01em]">Accounts, comments and likes</h3>
            <p>If you create an account, keep your sign-in link and email secure; you are responsible for what is done through it. What you post stays yours, and you give us permission to show it on the site. We may remove a comment or close an account that breaks the community guidelines or these terms.</p>
            <h3 className="pt-2 text-[17px] font-semibold tracking-[-0.01em]">Advertising</h3>
            <p>The site carries advertising, always labelled. Adverts may be chosen by Google, only if you allow it in Cookie settings. Advertisers have no say over our reporting, and an advert is not our endorsement of a product. Anything you buy from an advertiser is between you and that advertiser.</p>
            <h3 className="pt-2 text-[17px] font-semibold tracking-[-0.01em]">Accuracy and liability</h3>
            <p>We work to be accurate and we correct our mistakes in the open: use “Report a correction” on any story. The site is nonetheless provided as it is. News, scores, weather, travel and market information can be late or wrong and is not professional advice; do not rely on it alone for decisions about money, health, safety or the law. To the extent the law allows, MirrorActu is not liable for loss that results from using the site or from material published by others.</p>
            <h3 className="pt-2 text-[17px] font-semibold tracking-[-0.01em]">Copyright complaints</h3>
            <p>If you believe something on the site infringes your rights, write to <a href="mailto:devpthegoodmorningdewpubteam@gmail.com" translate="no" className="font-semibold underline decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere]">devpthegoodmorningdewpubteam@gmail.com</a> with the page address and what is yours. We look at every such request and remove what should not be there.</p>
            <h3 className="pt-2 text-[17px] font-semibold tracking-[-0.01em]">Changes and governing law</h3>
            <p>We may change the site and these terms; the date below shows the latest version, and using the site after a change means you accept it. These terms are governed by the laws of the Republic of Rwanda, and its courts have jurisdiction, without taking away any protection the law of your own country gives you as a consumer.</p>
            <p className="text-[14px] text-muted">Last updated 2 January 2027.</p>
            <p>
              Comments must follow the <TextLink to="/community">community guidelines</TextLink>. Comments are from readers and are not verified by MirrorActu.
            </p>
            <p>
              The Video desk uses YouTube API Services and YouTube’s player. By watching a video there you agree to be bound by the{' '}
              <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">YouTube Terms of Service</a>. The videos are the broadcasters’
              own; MirrorActu does not host, edit or verify them.
            </p>
          </Section>

          <Section id="contact" title="Contact">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[15.5px]">
              <dt className="text-muted">Newsroom</dt><dd><a href="mailto:devpthegoodmorningdewpubteam@gmail.com" translate="no" className="font-semibold underline decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere]">devpthegoodmorningdewpubteam@gmail.com</a></dd>
              <dt className="text-muted">Corrections</dt><dd><button type="button" onClick={() => openCorrection()} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Report a correction</button></dd>
              <dt className="text-muted">Privacy</dt><dd><a href="mailto:devpthegoodmorningdewpubteam@gmail.com" translate="no" className="font-semibold underline decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere]">devpthegoodmorningdewpubteam@gmail.com</a></dd>
              <dt className="text-muted">Advertising</dt><dd><a href="mailto:devpthegoodmorningdewpubteam@gmail.com" translate="no" className="font-semibold underline decoration-signal decoration-2 underline-offset-4 [overflow-wrap:anywhere]">devpthegoodmorningdewpubteam@gmail.com</a></dd>
              <dt className="text-muted">Post</dt><dd>MirrorActu, RDB Building, Kigali, Rwanda</dd>
            </dl>
          </Section>
        </div>
        <aside className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
          <StickyRail>
            <nav aria-label="On this page" className="mb-8 hidden lg:block">
              <h2 className="border-t-2 border-ink pt-3 text-base tracking-normal">On this page</h2>
              <ol className="mt-2 text-[15px]">
                {[['publisher', 'Who publishes MirrorActu'], ['privacy', 'Privacy notice'], ['terms', 'Terms of use'], ['contact', 'Contact'], ['your-data', 'Your data'], ['credits', 'Picture credits']].map(([id, label]) => (
                  <li key={id}>
                    <a href={`#${id}`} className="group flex items-center border-l-2 border-rule py-1.5 pl-3.5 text-muted transition-colors duration-150 hover:border-signal hover:text-ink">
                      <span className="motion-safe:transition-transform motion-safe:duration-200 group-hover:translate-x-0.5">{label}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
            <h2 className="border-t-2 border-ink pt-3 text-base tracking-normal">Things you can do now</h2>
            <ul className="mt-1 text-[15.5px]">
              <li className="border-b border-rule py-3"><button type="button" onClick={openCookieSettings} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Change cookie settings</button><span className="mt-0.5 block text-sm text-muted">Readership measurement, Google adverts and translation, on or off.</span></li>
              <li className="border-b border-rule py-3"><TextLink to="/account">Your reader account</TextLink><span className="mt-0.5 block text-sm text-muted">Export or delete your profile and comments.</span></li>
              <li className="border-b border-rule py-3"><button type="button" onClick={() => openCorrection()} className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Report a correction</button><span className="mt-0.5 block text-sm text-muted">An editor checks every report against the sources.</span></li>
              <li className="border-b border-rule py-3"><TextLink to="/how-we-work">Read how we work</TextLink><span className="mt-0.5 block text-sm text-muted">Sources, sign-off, AI, corrections and advertising.</span></li>
              <li className="border-b border-rule py-3"><a href="#your-data" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">See or erase your browser data</a><span className="mt-0.5 block text-sm text-muted">What this site keeps in your browser.</span></li>
              <li className="py-3"><a href="#credits" className="font-semibold underline decoration-signal decoration-2 underline-offset-4">Picture credits</a><span className="mt-0.5 block text-sm text-muted">Whose pictures appear here, and under which licence.</span></li>
            </ul>
          </StickyRail>
        </aside>
      </Container>

      <YourData />

      <section id="credits" className="scroll-mt-24 bg-paper py-9 lg:py-10">
        <Container>
          <h2 className="text-[28px]">Picture credits</h2>
          <div className="mt-2 max-w-[70ch] space-y-2 text-muted">
            <p>
              Pictures beside other outlets’ headlines belong to those outlets. They load from the outlet’s own site, carry its name on the picture, and are never copied to ours.
            </p>
            <p>
              {pictures.length > 0
                ? <>Photographs on our own stories{OFFERS ? ' and advertiser offers' : ''} are file photos from Wikimedia Commons, used under the licence shown. They illustrate a subject and were not taken at the events reported. Each links to its original, where the full licence terms are given.</>
                : 'Photographs on our own stories are listed here with their maker and licence as soon as a story that uses one is published.'}
            </p>
          </div>
          {pictures.length > 0 && <ul className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
            {pictures.map(({ key, to, label, m }) => {
              return (
                <li data-reveal key={key} className="grid grid-cols-[96px_minmax(0,1fr)] gap-4 border-t border-rule pt-4">
                  <Link to={to} aria-label={label}><img src={m.src} alt="" loading="lazy" className="aspect-[3/2] w-full object-cover" /></Link>
                  <div className="text-[13.5px] leading-snug">
                    <p className="font-semibold">{m.alt}</p>
                    <p className="mt-1 text-muted">{m.credit} · {m.licence}</p>
                    <a href={m.page} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block underline underline-offset-2 hover:text-ink">Original on Wikimedia Commons</a>
                  </div>
                </li>
              )
            })}
          </ul>}
        </Container>
      </section>
    </>
  )
}

const LABELS: Record<string, string> = {
  'ma-consent': 'Your privacy choice',
  'ma-country': 'Country edition you chose',
  'ma-country-geo': 'Country found by lookup',
  'ma-place': 'Your town: the one you chose, or the listed town nearest your device when you pressed "Use my location" (never your exact position)',
  'ma-follow': 'Desks you follow (also kept with your account when you are signed in)',
  'ma-affinity': 'What For you has learned you read most (desks and outlets; also kept with your account when you are signed in)',
  'ma-streak': 'Days in a row you opened For you (also kept with your account when you are signed in)',
  'ma-feed-seen': 'Where you left off in For you',
  'ma-desk-use': 'Which desks you open most, the order they are shown in at the top of the page, and the desks you pinned (never sent to us)',
  'ma-desk-seen': 'The newest headlines you had seen on each desk, so only later ones are counted as new (never sent to us)',
  'ma-saved': 'Saved stories (also kept with your account when you are signed in)',
  'ma-liked': 'Liked stories',
  'ma-read': 'Stories you have opened',
  'ma-hidden': 'Stories hidden from your feed',
  'ma-saved-headlines': 'Saved headlines from other outlets (also kept with your account when you are signed in)',
  'ma-sync': 'When you saved, followed or removed each item, so your devices agree (only when you are signed in)',
  'ma-hidden-outlets': 'Outlets hidden from your headlines',
  'ma-reactions': 'Headlines you liked or disliked',
  'ma-device': 'Random id for likes without an account (only a hash is sent)',
  'ma-watch-seen': 'Videos you have watched on Watch, so new ones come first (never sent to us)',
  'ma-watch-follow': 'Broadcasters you follow on Watch (never sent to us)',
  'ma-video-autoplay': 'Whether videos may start by themselves',
  'ma-video-sound': 'Whether videos that start by themselves play with sound',
  'ma-seen': 'The dates of your first and latest visit, kept only if you allow readership measurement (only “days since” and “week of first visit” are sent)',
  'ma-staff': 'Set on staff devices so their visits are not counted',
  'ma-size': 'Text size',
  'ma-feed-tab': 'Feed tab last used',
  'ma-searches': 'Recent searches',
  'ma-welcome-seen': 'Welcome shown',
  'ma-nl-seen': 'Newsletter prompt shown',
  'ma-trends-seen': 'Trends popup last shown',
  'ma-promo-seen': 'MirrorActu promo last shown',
  'ma-alerts-muted': 'Live alerts muted',
  'ma-prompt-at': 'When an offer or promotion last appeared (they are spaced out)',
  'ma-visits': 'Number of visits, so offers wait until you have looked around',
  'ma-prompt-log': 'When each offer last appeared, so they take turns',
  'ma-days': 'Number of separate days you visited',
  'ma-reads': 'Number of stories and headlines you opened',
  'ma-lang-asked': 'When the language offer last appeared',
  'ma-rate-asked': 'When you last closed “How are we doing?”',
  'ma-rated': 'You have rated MirrorActu, so we do not ask again',
  'ma-review-draft': 'A review you started before signing in',
  'ma-lang-pref': 'Language you chose',
  'ma-edition': 'Last edition loaded, for reading offline',
  'ma-airport': 'Airport you chose on the Flights page',
}

const describe = (value: string) => {
  try {
    const v = JSON.parse(value)
    if (Array.isArray(v)) return `${v.length} ${v.length === 1 ? 'item' : 'items'}`
    if (v && typeof v === 'object' && 'at' in v) return `${'edition' in v ? 'Saved' : 'Chosen'} ${new Date(v.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
    // Any other record (the desks' markers, the prompt log): say that it is kept, not its raw contents.
    if (v && typeof v === 'object') return 'Kept'
  } catch {
    /* plain text */
  }
  // "3:2026-12-27" (a count and the day it was last added to): the count.
  if (/^\d+:\d{4}-\d\d-\d\d$/.test(value)) return value.split(':')[0]
  return /^\d{12,}$/.test(value) ? new Date(Number(value)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : value || 'Set'
}

/**
 * What this site keeps in the reader's browser, in the open: a copy to download, and one
 * button to erase it all. Data on our servers is covered by the privacy notice above.
 */
function YourData() {
  const [data, setData] = useState(storedData)
  const [confirming, setConfirming] = useState(false)
  const keys = Object.keys(data).sort()

  const download = () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), site: 'MirrorActu', data }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'mirroractu-my-data.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <section id="your-data" className="scroll-mt-24 border-t border-rule py-9 lg:py-10">
      <Container className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <h2 className="text-[28px]">Your data</h2>
          <p className="mt-2 text-muted">
            Your choices on this site live in this browser, listed here. You can take a copy or erase them. When you are signed in, your saved items, followed desks, For you tuning and streak are also kept with your account. Your newsletter subscription and reader account are kept on our servers: see the privacy notice above.
          </p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <button type="button" onClick={download} disabled={!keys.length} className="rounded-full border-2 border-ink px-4 py-2 text-[14.5px] font-semibold transition-colors hover:bg-paper disabled:opacity-40">Download a copy</button>
            {confirming ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    eraseStoredData()
                    setData({})
                    setConfirming(false)
                  }}
                  className="rounded-full border-2 border-signal bg-signal px-4 py-2 text-[14.5px] font-semibold text-ink"
                >
                  Yes, erase everything
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="px-2 text-[14.5px] text-muted hover:text-ink">Cancel</button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} disabled={!keys.length} className="rounded-full border-2 border-ink px-4 py-2 text-[14.5px] font-semibold transition-colors hover:bg-paper disabled:opacity-40">Erase everything</button>
            )}
          </div>
          {confirming && <p className="mt-3 text-[13.5px] text-muted">This removes your saved stories, likes, followed desks, edition and privacy choice from this browser. You will be asked for your privacy choice again. If you are signed in, what is kept with your account comes back on your next visit; to remove that too, delete your account.</p>}
        </div>
        <div className="min-w-0 lg:col-span-8">
          {keys.length ? (
            // One real column on phones (grid-cols-1), so a long stored value is cut short and never widens the page.
            <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
              {keys.map((k) => (
                <div key={k} className="flex min-w-0 items-baseline justify-between gap-4 border-t border-rule py-2.5 text-[14.5px]">
                  <dt className="min-w-0">{LABELS[k] ?? k}</dt>
                  <dd className="min-w-0 max-w-[45%] flex-none truncate text-right text-muted tabular-nums">{describe(data[k])}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="border-t border-rule py-4 text-muted">Nothing is stored in this browser.</p>
          )}
        </div>
      </Container>
    </section>
  )
}
