import React, { useEffect, useRef, useState } from 'react'
import { MailCheck } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Modal } from '@/components/overlays/Modal'
import { buttonClass } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { currentReader, refreshReader } from '@/lib/reader'
import { useToast } from '@/components/overlays/Toast'
import { currentLanguage } from '@/lib/translate'

/** The API sends no second email to an address it wrote to less than two minutes ago. */
const RESEND_AFTER_S = 120
const EMAIL = /^\S+@\S+\.\S+$/

type Errors = { email?: string; over18?: string; terms?: string }
const PROBLEM = {
  email: 'Enter an email address such as name@example.com.',
  over18: 'You must be 18 or over to have a reader account.',
  terms: 'Accept the terms and community guidelines to continue.',
}

const field = 'w-full border bg-white px-3 py-3 text-[16px] sm:py-2.5 sm:text-[15px]'
const link = 'font-semibold underline decoration-signal underline-offset-2'

/**
 * Sign in or create a reader account. It is one form for both: an email address and two
 * declarations, then a link and a 6-digit code sent by email. There is no password, and the answer
 * is the same whether or not the address already has an account.
 *
 * Each field says what is wrong beside it, the first one wrong takes the focus, and every message
 * is announced. The dialog (Modal) keeps the keyboard inside and returns focus when it closes.
 */
export function SignInDialog({ open, onClose, next, reason }: { open: boolean; onClose: () => void; next?: string; reason?: string }) {
  const [email, setEmail] = useState('')
  const [over18, setOver18] = useState(false)
  const [terms, setTerms] = useState(false)
  const [subscribe, setSubscribe] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [errors, setErrors] = useState<Errors>({})
  const [message, setMessage] = useState('')
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)
  const [codeMessage, setCodeMessage] = useState('')
  /** When the last email was asked for, and the seconds left before another can be. */
  const [sentAt, setSentAt] = useState(0)
  const [wait, setWait] = useState(0)
  const [resent, setResent] = useState('')
  const toast = useToast()
  const emailRef = useRef<HTMLInputElement>(null)
  const over18Ref = useRef<HTMLInputElement>(null)
  const termsRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)

  const close = () => {
    onClose()
    // Start fresh next time, but keep the address in case they need to try again.
    window.setTimeout(() => {
      setState('idle')
      setMessage('')
      setErrors({})
      setCode('')
      setCodeMessage('')
      setResent('')
    }, 300)
  }

  // The email is on its way: the code field is the next thing to use.
  useEffect(() => {
    if (state === 'sent') codeRef.current?.focus()
  }, [state])

  useEffect(() => {
    if (state !== 'sent' || !sentAt) return
    const tick = () => setWait(Math.max(0, RESEND_AFTER_S - Math.floor((Date.now() - sentAt) / 1000)))
    tick()
    const t = window.setInterval(tick, 1000)
    return () => window.clearInterval(t)
  }, [state, sentAt])

  const request = () => api('/account/signin', { body: { email: email.trim(), next: next ?? location.pathname, subscribe, acceptTerms: true, over18: true, lang: currentLanguage() } })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const found: Errors = {}
    if (!EMAIL.test(email.trim())) found.email = PROBLEM.email
    if (!over18) found.over18 = PROBLEM.over18
    if (!terms) found.terms = PROBLEM.terms
    setErrors(found)
    setMessage('')
    if (found.email) return emailRef.current?.focus()
    if (found.over18) return over18Ref.current?.focus()
    if (found.terms) return termsRef.current?.focus()
    setState('sending')
    try {
      await request()
      setSentAt(Date.now())
      setState('sent')
    } catch (err) {
      setState('idle')
      // The API's own word on the address goes beside the address.
      if (err instanceof ApiError && err.status === 400 && err.message === PROBLEM.email) {
        setErrors({ email: err.message })
        emailRef.current?.focus()
      } else setMessage(err instanceof ApiError ? (err.status === 429 ? 'Too many tries from here. Wait ten minutes, then ask again.' : err.message) : 'Something went wrong. Try again.')
    }
  }

  const verify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (code.length !== 6) {
      setCodeMessage('The code has 6 digits.')
      return codeRef.current?.focus()
    }
    setChecking(true)
    setCodeMessage('')
    try {
      await api('/account/verify-code', { body: { email: email.trim(), code } })
      await refreshReader()
      const name = currentReader()?.displayName
      toast(name ? `Signed in as ${name}.` : "You're signed in. Choose a display name to start commenting.", undefined, 6000)
      close()
    } catch (err) {
      setCodeMessage(err instanceof ApiError ? (err.status === 429 ? 'Too many tries from here. Wait ten minutes, then ask for a new email.' : err.message) : 'Something went wrong. Try again.')
      codeRef.current?.focus()
    } finally {
      setChecking(false)
    }
  }

  const resend = async () => {
    setResent('')
    try {
      await request()
      setSentAt(Date.now())
      setCode('')
      setCodeMessage('')
      setResent('Sent again. Use the newest email: the code in an older one may no longer work.')
    } catch (err) {
      setResent(err instanceof ApiError ? (err.status === 429 ? 'Too many tries from here. Wait ten minutes, then ask again.' : err.message) : 'Something went wrong. Try again.')
    }
  }

  const waitText = `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}`

  return (
    <Modal open={open} onClose={close} title={state === 'sent' ? 'Check your email' : 'Sign in or create an account'}>
      {state === 'sent' ? (
        <div>
          <p aria-hidden="true" className="pop flex size-12 items-center justify-center rounded-full bg-ink text-white"><MailCheck className="size-6" /></p>
          <h2 className="mt-4 pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Check your email</h2>
          <p role="status" className="mt-2 text-[16px] text-muted">
            If <b translate="no" className="text-ink [overflow-wrap:anywhere]">{email.trim()}</b> can receive email, a sign-in link and a 6-digit code are on their way. Both work once, for 15 minutes.
          </p>
          {/* The code signs in this browser even when the email app opens links in a browser of its own. */}
          <form noValidate className="mt-5 border-t border-rule pt-4" onSubmit={verify}>
            <label htmlFor="ma-signin-code" className="block text-sm font-semibold">Type the code from the email</label>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <input
                ref={codeRef}
                id="ma-signin-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                value={code}
                // Digits only, however it was typed or pasted ("123 456", "123-456").
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                  if (codeMessage) setCodeMessage('')
                }}
                aria-invalid={codeMessage ? true : undefined}
                aria-describedby="ma-signin-code-msg"
                className={`w-[9.5em] min-w-0 flex-1 border bg-white px-3 py-2.5 font-mono text-[18px] tracking-[0.2em] sm:flex-none ${codeMessage ? 'border-signal-deep' : 'border-ink/35'}`}
              />
              <button type="submit" disabled={checking} className={buttonClass({ className: 'disabled:opacity-60' })}>{checking ? 'Checking…' : 'Sign in'}</button>
            </div>
            <p id="ma-signin-code-msg" role="alert" className="mt-2 min-h-5 text-sm font-medium text-signal-deep">{codeMessage}</p>
          </form>
          <p className="mt-1 text-[14px] text-muted">Or press the button in the email. If your email app opens it in a browser of its own, type the code here instead.</p>

          <div className="mt-5 border-t border-rule pt-4">
            <h3 className="text-[15px] font-semibold tracking-normal">Nothing has arrived?</h3>
            <p className="mt-1 text-[14px] text-muted">Give it a few minutes and look in your spam folder. We can send another once two minutes have passed.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={wait > 0} onClick={resend} className={buttonClass({ size: 'sm', variant: 'line', className: 'tabular-nums disabled:opacity-60' })}>
                {wait > 0 ? <>Send again in <span aria-hidden="true">{waitText}</span><span className="sr-only">{wait > 60 ? 'about two minutes' : 'under a minute'}</span></> : 'Send again'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setState('idle')
                  setCode('')
                  setCodeMessage('')
                  setResent('')
                }}
                className={buttonClass({ size: 'sm', variant: 'line' })}
              >
                Use a different address
              </button>
            </div>
            <p role="status" className="mt-2 min-h-5 text-sm text-muted">{resent}</p>
          </div>
        </div>
      ) : (
        <form noValidate onSubmit={submit}>
          <h2 className="pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Sign in or create an account</h2>
          <p className="mt-2 text-[16px] text-muted">{reason ?? 'Join the conversation under our stories.'} It is the same form for both. We email you a link: there is no password.</p>

          <label htmlFor="ma-signin-email" className="mt-5 block text-sm font-semibold">Email address</label>
          <input
            ref={emailRef}
            id="ma-signin-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (errors.email && EMAIL.test(e.target.value.trim())) setErrors((x) => ({ ...x, email: undefined }))
            }}
            // Checked on leaving the field, once something has been typed: not while typing.
            onBlur={() => email.trim() && !EMAIL.test(email.trim()) && setErrors((x) => ({ ...x, email: PROBLEM.email }))}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby="ma-signin-email-hint ma-signin-email-err"
            className={`mt-1.5 ${field} ${errors.email ? 'border-signal-deep' : 'border-ink/35'}`}
          />
          <p id="ma-signin-email-err" role="alert" className="text-sm font-medium text-signal-deep">{errors.email && <span className="mt-1.5 block">{errors.email}</span>}</p>
          <p id="ma-signin-email-hint" className="mt-1.5 text-[13px] text-muted">Used to sign you in and to tell you of a moderator’s decision on your own comments. Never shown to other readers.</p>

          <fieldset className="mt-4 border-0 p-0">
            <legend className="sr-only">Declarations</legend>
            <label className="flex min-h-11 items-start gap-3 py-1.5 text-[14.5px]">
              <input
                ref={over18Ref}
                type="checkbox"
                checked={over18}
                onChange={(e) => {
                  setOver18(e.target.checked)
                  if (e.target.checked) setErrors((x) => ({ ...x, over18: undefined }))
                }}
                aria-invalid={errors.over18 ? true : undefined}
                aria-describedby="ma-signin-18-err"
                className="mt-0.5 size-5 flex-none accent-ink"
              />
              <span>I am 18 or over.</span>
            </label>
            <p id="ma-signin-18-err" role="alert" className="pl-8 text-sm font-medium text-signal-deep">{errors.over18}</p>
            <label className="flex min-h-11 items-start gap-3 py-1.5 text-[14.5px]">
              <input
                ref={termsRef}
                type="checkbox"
                checked={terms}
                onChange={(e) => {
                  setTerms(e.target.checked)
                  if (e.target.checked) setErrors((x) => ({ ...x, terms: undefined }))
                }}
                aria-invalid={errors.terms ? true : undefined}
                aria-describedby="ma-signin-terms-err"
                className="mt-0.5 size-5 flex-none accent-ink"
              />
              <span>
                I accept the <Link to="/legal" target="_blank" className={link}>terms and privacy notice</Link> and the{' '}
                <Link to="/community" target="_blank" className={link}>community guidelines</Link> <span className="text-muted">(each opens in a new tab)</span>.
              </span>
            </label>
            <p id="ma-signin-terms-err" role="alert" className="pl-8 text-sm font-medium text-signal-deep">{errors.terms}</p>
            <label className="flex min-h-11 items-start gap-3 py-1.5 text-[14.5px] text-muted">
              <input type="checkbox" checked={subscribe} onChange={(e) => setSubscribe(e.target.checked)} className="mt-0.5 size-5 flex-none accent-ink" />
              <span>Also send me the morning email. Optional: we send a separate email to confirm it.</span>
            </label>
          </fieldset>

          <button type="submit" disabled={state === 'sending'} className={buttonClass({ className: 'mt-4 w-full disabled:opacity-60 sm:w-auto' })}>
            {state === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
          </button>
          <p role="alert" className="mt-2.5 min-h-5 text-sm font-medium text-signal-deep">{message}</p>

          <div className="mt-2 grid gap-x-8 gap-y-4 border-t border-rule pt-4 text-[13.5px] sm:grid-cols-2">
            <div>
              <h3 className="text-[14px] font-semibold tracking-normal">What happens next</h3>
              <ol className="m-0 mt-1.5 list-none space-y-1 p-0 text-muted">
                {['We email you a link and a 6-digit code. Both work once, for 15 minutes.', 'Press the link, or type the code here.', 'The first time, choose the name shown with your comments.'].map((t, i) => (
                  <li key={t} className="flex gap-2"><span aria-hidden="true" className="w-3 flex-none font-semibold tabular-nums text-ink">{i + 1}</span><span>{t}</span></li>
                ))}
              </ol>
            </div>
            <div>
              <h3 className="text-[14px] font-semibold tracking-normal">What we keep</h3>
              <p className="mt-1.5 text-muted">Your email address, your display name and your comments. While you are signed in, also your saved items, followed desks, For you tuning and streak, so another device can pick them up. You can download or delete all of it from your account page.</p>
            </div>
          </div>
        </form>
      )}
    </Modal>
  )
}
