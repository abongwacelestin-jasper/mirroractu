import React, { useState } from 'react'
import { detectCountry } from '@/lib/edition'
import { Link } from 'react-router-dom'
import { m as motion, useReducedMotion } from 'framer-motion'

import { useSiteActions } from '@/lib/actions'
import { TARGET } from '@/lib/target'
import { OFFERS } from '@/lib/features'
import { ApiError, api } from '@/lib/api'
import { useEdition } from '@/lib/edition'
import { usePlace } from '@/lib/place'
import { useVideoReady } from '@/live/video'
import { CATEGORIES, SEARCH_TOPICS, sectionPath } from '@/data'
import { Container } from '@/components/ui'
import { ReviewStrip, ReviewsFootLink } from '@/components/reviews/ReviewStrip'


type Props = { formRef: React.RefObject<HTMLFormElement>; onSearch: (q?: string) => void; onTop: () => void }

const reveal = {
  hidden: { opacity: 0, y: 14 },
  shown: (i: number) => ({ opacity: 1, y: 0, transition: { duration: 0.45, delay: 0.05 + i * 0.06, ease: [0.23, 1, 0.32, 1] } }),
}

export function Footer({ formRef, onSearch, onTop }: Props) {
  const { openCookieSettings, openCorrection, openEdition } = useSiteActions()
  const [country] = useEdition()
  const { place } = usePlace()
  const hasVideo = useVideoReady()
  const still = useReducedMotion()
  const anim = (i: number) => (still ? {} : { variants: reveal, custom: i, initial: 'hidden', whileInView: 'shown', viewport: { once: true, margin: '-40px' } })
  return (
    <footer id="site-info" tabIndex={-1} className="relative overflow-hidden border-t border-rule-dark bg-ink text-mirror outline-none">
      {/* The house axis, drawn in as the footer arrives. */}
      <motion.i
        aria-hidden="true"
        className="absolute inset-x-0 top-0 block h-px origin-left bg-[repeating-linear-gradient(90deg,var(--color-signal)_0_6px,transparent_6px_12px)]"
        initial={still ? false : { scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1] }}
      />
      <Container>
        <div className="grid items-center gap-6 border-b border-rule-dark py-6 lg:grid-cols-[1fr_auto] lg:gap-10">
          <motion.div {...anim(0)} className="flex min-w-0 flex-col gap-x-6 gap-y-2 sm:flex-row sm:items-center">
            <Link to="/" aria-label="MirrorActu home" className="group whitespace-nowrap text-[38px] font-extrabold leading-none tracking-[-0.04em] text-white">
              <span translate="no">Mirror<b className="inline-block font-extrabold text-signal transition-transform duration-300 ease-out group-hover:-translate-y-0.5">Actu</b></span>
            </Link>
            <div className="min-w-0 sm:border-l sm:border-rule-dark sm:pl-6">
              <p className="font-serif text-[18px] leading-tight text-white">
                Today, reflected. <span className="text-mirror">Tomorrow, remembered.</span>
              </p>
              <p className="mt-1 flex items-center gap-2 text-[12.5px]">
                <i className="size-1.5 animate-pulse rounded-full bg-dew" />
                Powered by <b className="font-medium text-mirror-light">TheGoodMorningDewPub</b>
              </p>
            </div>
          </motion.div>
          <motion.div {...anim(1)} className="min-w-0 lg:w-[440px]">
            <SignupForm formRef={formRef} />
          </motion.div>
        </div>

        {/* What readers rate MirrorActu, once the API has reviews (nothing is drawn before). */}
        <ReviewStrip tone="dark" />
        <div className={`py-1 sm:grid sm:grid-cols-3 sm:gap-x-8 sm:gap-y-6 sm:py-6 ${SEARCH_TOPICS.length > 0 ? 'lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr]' : 'lg:grid-cols-[2fr_1fr_1fr_1fr]'}`}>
          <motion.div {...anim(2)}>
            <Column title="Sections" defaultOpen wide>
              {CATEGORIES.map((c) => <li key={c.id}><FootLink to={sectionPath(c.id)}>{c.name}</FootLink></li>)}
            </Column>
          </motion.div>
          {/* Topics come from the edition (Edition > topics in the dashboard), so nothing stale is listed. */}
          {SEARCH_TOPICS.length > 0 && (
            <motion.div {...anim(3)}>
              <Column title="In the news">
                {SEARCH_TOPICS.slice(0, 6).map(([label, q]) => (
                  <li key={q}><FootButton onClick={() => onSearch(q)}>{label}</FootButton></li>
                ))}
              </Column>
            </motion.div>
          )}
          <motion.div {...anim(4)}>
            <Column title="Read">
              <li><FootLink to="/trends">Today’s trends</FootLink></li>
              <li><FootLink to="/brief">The Brief</FootLink></li>
              <li><FootLink to="/coming-up">Coming up</FootLink></li>
              <li><FootLink to="/live">Live data</FootLink></li>
              <li><FootLink to="/flights">Flights live</FootLink></li>
              {/* Only while the Video desk has videos for this edition. */}
              {hasVideo && <li><FootLink to="/watch">Watch</FootLink></li>}
              {hasVideo && <li><FootLink to="/video">Video</FootLink></li>}
              <li><FootLink to="/community">Community</FootLink></li>
              <li><FootLink to="/saved">Saved stories</FootLink></li>
              {OFFERS && <li><FootLink to="/offers">Offers (advertising)</FootLink></li>}
              <li><FootButton onClick={() => onSearch()}>Search</FootButton></li>
            </Column>
          </motion.div>
          <motion.div {...anim(5)}>
            <Column title="Trust">
              <li><FootLink to="/how-we-work">How we work</FootLink></li>
              <li><FootLink to="/how-we-work#sources">Sources and attribution</FootLink></li>
              <li><FootLink to="/how-we-work#corrections">Corrections</FootLink></li>
              <li><FootButton onClick={() => openCorrection()}>Report a correction</FootButton></li>
              <li><FootLink to="/how-we-work#ai">Do we use AI?</FootLink></li>
              <li><FootLink to="/how-we-work#advertising">Advertising</FootLink></li>
            </Column>
          </motion.div>
          <motion.div {...anim(6)}>
            <Column title="Company">
              <li><FootLink to="/how-we-work">About MirrorActu</FootLink></li>
              <ReviewsFootLink className={linkClass} />
              <li><FootLink to="/legal">Contact</FootLink></li>
              <li><FootLink to="/legal#credits">Picture credits</FootLink></li>
              <li><FootButton onClick={() => window.dispatchEvent(new Event('ma:install'))}>Get the app</FootButton></li>
              {/* Development only: in production the dashboard is a separate site and is not advertised here. */}
              {TARGET === 'all' && <li><FootLink to="/admin">Staff sign-in</FootLink></li>}
            </Column>
          </motion.div>
        </div>

        <div className="flex flex-col gap-x-6 gap-y-1 border-t border-rule-dark py-4 text-[14px] sm:flex-row sm:gap-y-3 sm:text-[13px] sm:flex-wrap sm:items-center">
          <span>© 2026 TheGoodMorningDewPub</span>
          <button type="button" onClick={openEdition} className="group flex min-h-10 items-center gap-1.5 text-left sm:min-h-0 text-mirror-light hover:text-white">
            <span className="rounded-full border border-rule-dark px-2 py-0.5 text-[12px] font-semibold text-white transition-colors group-hover:border-signal">{country.name}{place && place.country === country.code ? ` · ${place.city}` : ''}</span>
            Change edition, town or language
          </button>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-5 sm:ml-auto sm:gap-y-2">
            <FootLink to="/legal">Privacy</FootLink>
            <FootLink to="/legal">Terms</FootLink>
            <FootLink to="/legal">Accessibility</FootLink>
            <FootButton onClick={openCookieSettings}>Cookie settings</FootButton>
          </nav>
          <button
            type="button"
            onClick={onTop}
            aria-label="Back to top"
            className="group flex items-center gap-2 self-start mt-2 min-h-10 rounded-full border border-rule-dark py-1.5 pl-3.5 pr-2 text-[13px] font-semibold text-white sm:mt-0 sm:min-h-0 transition-colors duration-150 hover:border-signal sm:self-auto"
          >
            Top
            <span className="grid size-6 place-items-center rounded-full bg-white/[0.08] transition-all duration-300 ease-out group-hover:-translate-y-0.5 group-hover:bg-signal group-hover:text-ink">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="size-3.5" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </span>
          </button>
        </div>
      </Container>
    </footer>
  )
}

const linkClass =
  'relative inline-block text-left transition-colors duration-150 hover:text-white max-sm:py-[9px] max-sm:after:bottom-[7px] after:absolute after:-bottom-0.5 after:left-0 after:h-px after:w-full after:origin-left after:scale-x-0 after:bg-signal after:transition-transform after:duration-300 after:ease-out hover:after:scale-x-100 focus-visible:after:scale-x-100'

function FootLink({ to, children }: { to: string; children: React.ReactNode }) {
  return <Link to={to} className={linkClass}>{children}</Link>
}

function FootButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={linkClass}>{children}</button>
}

/** A link column: always open from 640px up, an accordion on phones. */
function Column({ title, defaultOpen = false, wide = false, children }: { title: string; defaultOpen?: boolean; wide?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="min-w-0 border-b border-rule-dark sm:border-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between py-3.5 text-[15px] font-semibold text-white sm:pointer-events-none sm:mb-3 sm:py-0 sm:text-[11.5px] sm:uppercase sm:tracking-[0.12em] sm:text-mirror-light"
      >
        {title}
        <span aria-hidden="true" className={`text-xl font-normal text-mirror transition-transform duration-200 sm:hidden ${open ? 'rotate-45' : ''}`}>+</span>
      </button>
      <ul className={`${open ? 'grid' : 'hidden'} gap-x-6 pb-3 text-[15px] sm:grid sm:gap-y-2 sm:pb-0 sm:text-[14px] ${wide ? 'grid-cols-2 lg:grid-cols-3' : ''}`}>{children}</ul>
    </div>
  )
}

function SignupForm({ formRef }: { formRef: React.RefObject<HTMLFormElement> }) {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  return (
    <form
      ref={formRef}
      noValidate
      className="min-w-0"
      onSubmit={async (e) => {
        e.preventDefault()
        setMessage(await subscribe(email, 'footer'))
      }}
    >
      <h4 className="mb-2 text-[15px] font-semibold text-white">Get the morning email <span className="font-normal text-mirror max-sm:block"><span className="max-sm:hidden">· </span>one a day, free · </span><Link to="/newsletter" className="font-normal text-mirror-light underline decoration-signal underline-offset-[3px] hover:text-white">See a preview</Link></h4>
      <EmailField value={email} onChange={setEmail} />
      {message && <p role="status" className="mt-2 text-[13px] text-mirror-light">{message}</p>}
    </form>
  )
}

/** The reader's edition, so the morning email can lead with trends for their country. */
const storedCountry = () => {
  try {
    const code = localStorage.getItem('ma-country') || localStorage.getItem('ma-country-geo') || detectCountry()
    return /^[A-Z]{2}$/.test(code) ? code : undefined
  } catch {
    return undefined
  }
}

/** What subscribe() returns when the sign-up went through. Compare with this, not with the wording. */
export const SUBSCRIBED =
  'Check your inbox. If this address is new we have sent a confirmation email: open it and press “Confirm my address”. If you were already subscribed, we have emailed you to say so. It can take a minute, and may be in your spam folder.'

/** Sign an address up for the morning email. Returns the sentence to show the reader (SUBSCRIBED on success). */
export async function subscribe(email: string, source: string): Promise<string> {
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) return 'Enter an email address such as name@example.com.'
  try {
    await api('/subscribe', { body: { email: email.trim(), source, country: storedCountry(), lang: document.documentElement.lang || 'en' } })
    return SUBSCRIBED
  } catch (e) {
    return e instanceof ApiError ? e.message : 'Something went wrong. Try again.'
  }
}

export function EmailField({ value, onChange, submitLabel = 'Sign up' }: { value: string; onChange: (v: string) => void; submitLabel?: string }) {
  return (
    <div className="flex max-w-[460px] rounded-full bg-white p-[5px] focus-within:ring-[3px] focus-within:ring-signal">
      <input
        type="email"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="you@example.com"
        aria-label="Email address"
        className="min-w-0 flex-1 bg-transparent px-[18px] py-[11px] text-base text-ink outline-none"
      />
      <button type="submit" className="rounded-full border border-signal bg-signal px-5 py-2.5 text-[15px] font-semibold text-ink transition-colors duration-150 hover:bg-signal-hover">
        {submitLabel}
      </button>
    </div>
  )
}
