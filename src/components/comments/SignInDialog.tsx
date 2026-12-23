import React, { useState } from 'react'
import { MailCheck } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Modal } from '@/components/overlays/Modal'
import { buttonClass } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { currentReader, refreshReader } from '@/lib/reader'
import { useToast } from '@/components/overlays/Toast'
import { currentLanguage } from '@/lib/translate'

/**
 * Sign in or create a reader account: an email address, two declarations, and a link sent by
 * email. The answer is the same whether or not the address already has an account.
 */
export function SignInDialog({ open, onClose, next, reason }: { open: boolean; onClose: () => void; next?: string; reason?: string }) {
  const [email, setEmail] = useState('')
  const [over18, setOver18] = useState(false)
  const [terms, setTerms] = useState(false)
  const [subscribe, setSubscribe] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [message, setMessage] = useState('')
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)
  const [codeMessage, setCodeMessage] = useState('')
  const toast = useToast()

  const close = () => {
    onClose()
    // Start fresh next time, but keep the address in case they need to try again.
    window.setTimeout(() => {
      setState('idle')
      setMessage('')
      setCode('')
      setCodeMessage('')
    }, 300)
  }

  return (
    <Modal open={open} onClose={close} title="Sign in to MirrorActu">
      {state === 'sent' ? (
        <div aria-live="polite">
          <p className="pop flex size-12 items-center justify-center rounded-full bg-ink text-white"><MailCheck className="size-6" /></p>
          <h2 className="mt-4 pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Check your email</h2>
          <p className="mt-2 text-[16px] text-muted">
            If <b className="text-ink" translate="no">{email}</b> can receive email, a sign-in link and a 6-digit code are on their way. Both work once, for 15 minutes.
          </p>
          {/* The code signs in this browser even when the email app opens links in a browser of its own. */}
          <form
            noValidate
            className="mt-5 border-t border-rule pt-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const c = code.replace(/\D/g, '')
              if (c.length !== 6) return setCodeMessage('The code has 6 digits.')
              setChecking(true)
              setCodeMessage('')
              try {
                await api('/account/verify-code', { body: { email: email.trim(), code: c } })
                await refreshReader()
                const name = currentReader()?.displayName
                toast(name ? `Signed in as ${name}.` : "You're signed in. Choose a display name to start commenting.", undefined, 6000)
                close()
              } catch (err) {
                setCodeMessage(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
              } finally {
                setChecking(false)
              }
            }}
          >
            <label htmlFor="ma-signin-code" className="block text-sm font-semibold">Type the code from the email</label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="ma-signin-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="w-[9.5em] border border-ink/35 bg-white px-3 py-2.5 font-mono text-[18px] tracking-[0.2em]"
              />
              <button type="submit" disabled={checking} className={buttonClass({ className: 'disabled:opacity-60' })}>{checking ? 'Checking…' : 'Sign in'}</button>
            </div>
            <p role="status" className="mt-2 min-h-5 text-sm text-signal">{codeMessage}</p>
          </form>
          <p className="mt-1 text-[14px] text-muted">Or press the button in the email. If your email app opens it in its own browser, use the code here instead. Nothing after a few minutes? Look in your spam folder, or ask again in two minutes.</p>
          <button type="button" onClick={close} className={buttonClass({ size: 'sm', variant: 'line', className: 'mt-4' })}>Close</button>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault()
            if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setMessage('Enter an email address such as name@example.com.')
            if (!over18) return setMessage('You must be 18 or over to have a reader account.')
            if (!terms) return setMessage('Accept the terms and community guidelines to continue.')
            setState('sending')
            setMessage('')
            try {
              await api('/account/signin', { body: { email: email.trim(), next: next ?? location.pathname, subscribe, acceptTerms: true, over18: true, lang: currentLanguage() } })
              setState('sent')
            } catch (err) {
              setState('idle')
              setMessage(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
            }
          }}
        >
          <h2 className="pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Sign in</h2>
          <p className="mt-2 text-[16px] text-muted">{reason ?? 'Join the conversation under our stories.'} We email you a link: there is no password.</p>
          <label htmlFor="ma-signin-email" className="mt-5 block text-sm font-semibold">Email address</label>
          <input id="ma-signin-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5 w-full border border-ink/35 bg-white px-3 py-2.5 text-[15px]" />
          <label className="mt-4 flex gap-3 text-[14.5px]">
            <input type="checkbox" checked={over18} onChange={(e) => setOver18(e.target.checked)} className="mt-0.5 size-5 flex-none accent-ink" />
            <span>I am 18 or over.</span>
          </label>
          <label className="mt-2.5 flex gap-3 text-[14.5px]">
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-0.5 size-5 flex-none accent-ink" />
            <span>
              I accept the <Link to="/legal" target="_blank" className="font-semibold underline decoration-signal underline-offset-2">terms and privacy notice</Link> and the{' '}
              <Link to="/community" target="_blank" className="font-semibold underline decoration-signal underline-offset-2">community guidelines</Link>.
            </span>
          </label>
          <label className="mt-2.5 flex gap-3 text-[14.5px] text-muted">
            <input type="checkbox" checked={subscribe} onChange={(e) => setSubscribe(e.target.checked)} className="mt-0.5 size-5 flex-none accent-ink" />
            <span>Also send me the morning email. (We send a separate email to confirm.)</span>
          </label>
          <button type="submit" disabled={state === 'sending'} className={buttonClass({ className: 'mt-5 disabled:opacity-60' })}>
            {state === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
          </button>
          <p role="status" className="mt-2.5 min-h-5 text-sm text-signal">{message}</p>
        </form>
      )}
    </Modal>
  )
}
