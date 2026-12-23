/**
 * /newsletter: the morning email's own page, linkable from anywhere. The time it arrives is set
 * large, in the reader's edition's own time zone, beside the sign-up form; next to it, the email
 * as it would look if it left now, built from what is live on the site (our stories from the last
 * day first, then other outlets' headlines, labelled, exactly as the real email fills itself:
 * server/src/mail/schedule.ts). Nothing on this page is sample content.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { Link } from 'react-router-dom'

import { EmailField, SUBSCRIBED, subscribe } from '@/components/layout/Footer'
import { NotOurs, OtherMark } from '@/components/feed/Headlines'
import { RightRail } from '@/components/layout/Shell'
import { Container, TextLink } from '@/components/ui'
import { STORIES, categoryName, newestFirst, storyPath } from '@/data'
import { TIMEZONE_COUNTRY } from '@/data/geo'
import { newsPath, useHeadlines } from '@/live/headlines'
import { apiOnline } from '@/lib/api'
import { useEdition } from '@/lib/edition'

/** Matches the email: eight items, our own first. */
const SIZE = 8
/** Readers without an edition get the international one at 06:30 in Lagos (UTC+1). */
const DEFAULT_ZONE = 'Africa/Lagos'
const ZONE: Record<string, string> = {}
for (const [zone, code] of Object.entries(TIMEZONE_COUNTRY)) ZONE[code] ??= zone

const city = (zone: string) => zone.split('/').pop()!.replace(/_/g, ' ')

/** "today" before 06:30 in that zone, otherwise "tomorrow". */
function nextMorning(zone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((p) => [p.type, p.value]))
  const minutes = Number(parts.hour) * 60 + Number(parts.minute)
  return minutes < 6 * 60 + 30 ? 'Today' : 'Tomorrow'
}

type Item = { key: string; title: string; to: string; label: string; summary: string | null; outside: boolean }

/** The edition as it would be built now: our stories of the last day or so, then outside headlines to fill it. */
function usePreview(): { items: Item[]; loading: boolean } {
  const list = useHeadlines(undefined, 16)
  // Wait a few seconds for the headlines at most: offline or failing, the preview simply steps aside.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 6000)
    return () => clearTimeout(t)
  }, [])
  return useMemo(() => {
    const since = new Date(Date.now() - 36 * 3600_000).toISOString().slice(0, 10)
    const own: Item[] = newestFirst(STORIES.filter((s) => s.d >= since))
      .slice(0, SIZE)
      .map((s) => ({ key: s.id, title: s.h, to: storyPath(s.id), label: categoryName(s.cats[0]), summary: s.why || s.st, outside: false }))
    const outside: Item[] = []
    for (const h of list?.configured ? list.items : []) {
      if (own.length + outside.length >= SIZE) break
      if (!h.source.name) continue
      outside.push({ key: h.id, title: h.title, to: newsPath(h.id), label: `Reported by ${h.source.name}`, summary: h.description, outside: true })
    }
    return { items: [...own, ...outside], loading: apiOnline && !waited && !list && own.length < SIZE }
  }, [list, waited])
}

export function NewsletterLanding() {
  const [country] = useEdition()
  const zone = ZONE[country.code] ?? DEFAULT_ZONE
  const [when, setWhen] = useState(() => nextMorning(zone))
  useEffect(() => {
    setWhen(nextMorning(zone))
    const t = setInterval(() => setWhen(nextMorning(zone)), 60_000)
    return () => clearInterval(t)
  }, [zone])
  const { items, loading } = usePreview()
  const showPreview = loading || items.length > 0

  return (
    <>
      <section className="relative overflow-hidden bg-ink text-white">
        {/* First light: a low dew-coloured glow rising from the foot of the hero, the hour the email lands. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-[60%] bg-[radial-gradient(120%_70%_at_20%_100%,rgb(242_180_65/0.16),transparent_70%)]" />
        <Container className={`relative grid gap-10 pb-12 pt-8 lg:pb-16 lg:pt-14 xl:pb-12 xl:pt-11 ${showPreview ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-14 xl:grid-cols-1' : ''}`}>
          <div className="min-w-0">
            <h1 className="rise text-[15px] font-semibold text-mirror-light">The MirrorActu morning email</h1>
            <p className="rise mt-5 text-[clamp(20px,2.2vw,28px)] font-semibold leading-tight tracking-[-0.02em] text-mirror-light" style={{ '--rise-delay': '60ms' } as React.CSSProperties}>
              {when}, in your inbox at
            </p>
            <p className="rise font-display text-[clamp(96px,17vw,210px)] font-bold xl:text-[clamp(120px,11vw,168px)] leading-[0.82] tracking-[-0.06em] text-dew [font-variant-numeric:tabular-nums]" style={{ '--rise-delay': '120ms' } as React.CSSProperties}>
              <time dateTime="06:30">06:30</time>
            </p>
            <p className="rise mt-3 font-serif text-[clamp(22px,2.4vw,30px)] font-light leading-snug text-white" style={{ '--rise-delay': '180ms' } as React.CSSProperties}>
              {city(zone)} time{country.code === 'INT' ? '' : `, for the ${country.name} edition`}.
            </p>
            <p className="mt-6 max-w-[46ch] text-[17px] leading-relaxed text-mirror-light">
              Eight stories before breakfast: what happened, what is confirmed, what is still open, and why it matters to you. One email a day, free.
            </p>
            <SignUp />
          </div>

          {/* From 1280px the preview moves to the shell's right rail, beside the hero. */}
          {showPreview && (
            <RightRail className="rise min-w-0" style={{ '--rise-delay': '260ms' } as React.CSSProperties} defaults>
              <Preview items={items} loading={loading} edition={country.code === 'INT' ? null : country.name} />
            </RightRail>
          )}
        </Container>
        <div aria-hidden="true" className="axis-x draw-x h-0.5" />
      </section>

      <Container className="py-12 lg:py-16 xl:pb-12 xl:pt-10">
        <dl className="grid gap-x-12 gap-y-8 md:grid-cols-2 xl:gap-x-10">
          {[
            ['What is in it', 'Our own stories from the last day first, each built the same way: what happened, what we know, what we do not know yet, why it matters. On a quiet morning, the freshest headlines from other newsrooms fill it, each clearly marked with the outlet that published it.'],
            ['When it arrives', 'At 06:30 every day, in the time zone of the edition you sign up from. Readers outside our country editions get the international edition at 06:30 West Africa time.'],
            ['What it costs', 'Nothing. No advertising emails from other companies, and we never sell or share your address.'],
            ['Leaving', 'Every edition has a one-tap unsubscribe link at the foot. Your mail program’s own Unsubscribe button works too.'],
          ].map(([t, d]) => (
            <div key={t} className="border-l-2 border-ink pl-5">
              <dt className="text-[19px] font-bold tracking-[-0.02em]">{t}</dt>
              <dd className="mt-2 text-[16px] leading-relaxed text-muted">{d}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-10 max-w-[62ch] text-[15px] text-muted">
          How we decide what goes in, and how we correct mistakes: <TextLink to="/how-we-work">How we work</TextLink>. Your data: <TextLink to="/legal">Privacy</TextLink>.
        </p>
      </Container>
    </>
  )
}

function SignUp() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'error' | 'done'>('idle')
  const [message, setMessage] = useState('')
  if (state === 'done')
    return (
      <div role="status" className="pop mt-8 max-w-[52ch] border-l-[3px] border-dew pl-5">
        <p className="flex items-center gap-2.5 text-[20px] font-bold"><Check className="size-5 text-dew" /> Check your inbox</p>
        <p className="mt-2 text-[15.5px] leading-relaxed text-mirror-light">{message}</p>
      </div>
    )
  return (
    <form
      noValidate
      className="mt-8"
      onSubmit={async (e) => {
        e.preventDefault()
        if (state === 'busy') return
        setState('busy')
        const result = await subscribe(email, 'newsletter-page')
        setMessage(result)
        setState(result === SUBSCRIBED ? 'done' : 'error')
      }}
    >
      <EmailField value={email} onChange={setEmail} submitLabel="Sign up" />
      <p role="status" className="mt-2.5 min-h-5 text-sm text-signal">{state === 'error' ? message : ''}</p>
      <p className="text-[13px] text-mirror">We send one email to confirm the address first. Nothing else until you do.</p>
    </form>
  )
}

/** The email as it would look if it left now: the same header, the same order, the same labels. */
function Preview({ items, loading, edition }: { items: Item[]; loading: boolean; edition: string | null }) {
  const date = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  const hasOutside = items.some((i) => i.outside)
  const firstOutside = items.findIndex((i) => i.outside)
  return (
    <figure className="overflow-hidden rounded-[6px] bg-white text-ink shadow-[0_30px_80px_-30px_rgb(0_0_0/0.7)] ring-1 ring-white/10 xl:!p-0">
      <figcaption className="flex items-center justify-between gap-3 bg-ink-2 px-5 py-2.5 text-[12.5px] text-mirror">
        <span>If it left now{edition ? `, ${edition} edition` : ''}</span>
        <span>{date}</span>
      </figcaption>
      <div className="flex items-center justify-between bg-ink px-5 py-3.5">
        <span className="text-[20px] font-extrabold tracking-[-0.035em] text-white" translate="no">Mirror<span className="text-signal">Actu</span></span>
        <span className="text-[12px] text-mirror">Today, reflected</span>
      </div>
      <div aria-hidden="true" className="h-[3px] bg-signal" />
      <div className="max-h-[560px] overflow-y-auto px-5 pb-5 pt-4 [scrollbar-width:thin]">
        {loading && !items.length ? (
          <div aria-hidden="true" className="grid gap-5 py-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i}>
                <div className="shimmer h-3 w-24 bg-paper-2" />
                <div className="shimmer mt-2 h-5 w-[92%] bg-paper-2" />
                <div className="shimmer mt-1.5 h-4 w-[70%] bg-paper-2" />
              </div>
            ))}
          </div>
        ) : (
          <ol>
            {items.map((it, i) => (
              <li key={it.key}>
                {i === firstOutside && (
                  <div className={i > 0 ? 'mt-2 border-t border-rule pt-4' : ''}>
                    <p className="text-[13px] font-bold">From other newsrooms</p>
                    <NotOurs small className="mt-1.5" />
                  </div>
                )}
                <Link to={it.to} className={`group block border-b border-rule py-3.5 last:border-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal ${i === 0 && !it.outside ? 'pt-1' : ''}`}>
                  <span className={`flex items-center gap-2 text-[12px] font-semibold ${it.outside ? 'text-muted' : 'text-signal-deep'}`}>
                    {it.outside && <OtherMark />}
                    {it.label}
                  </span>
                  <span className={`mt-1 block group-hover:underline group-hover:decoration-signal group-hover:underline-offset-[3px] ${i === 0 && !it.outside ? 'font-serif text-[26px] leading-[1.1]' : 'text-[16.5px] font-bold leading-snug tracking-[-0.015em]'}`}>{it.title}</span>
                  {it.summary && <span className="mt-1 line-clamp-2 block text-[14px] leading-snug text-muted">{it.summary}</span>}
                </Link>
              </li>
            ))}
          </ol>
        )}
      </div>
      {hasOutside && <p className="border-t border-rule bg-paper px-5 py-2.5 text-[12px] text-muted">In the email, each outside headline links to its page here and to the original at the outlet.</p>}
    </figure>
  )
}
