import React, { useState } from 'react'
import { MailCheck } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Modal } from '@/components/overlays/Modal'
import { buttonClass } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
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

  const close = () => {
    onClose()
    // Start fresh next time, but keep the address in case they need to try again.
    window.setTimeout(() => {
      setState('idle')
      setMessage('')
    }, 300)
  }

  return (
    <Modal open={open} onClose={close} title="Sign in to MirrorActu">
      {state === 'sent' ? (
        <div aria-live="polite">
          <p className="pop flex size-12 items-center justify-center rounded-full bg-ink text-white"><MailCheck className="size-6" /></p>
          <h2 className="mt-4 pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Check your email</h2>
          <p className="mt-2 text-[16px] text-muted">
            If <b className="text-ink" translate="no">{email}</b> can receive email, a sign-in link is on its way. It works once, for 15 minutes. Open it on this device.
          </p>
          <p className="mt-3 text-[14px] text-muted">Nothing after a few minutes? Look in your spam folder, or ask again in two minutes.</p>
          <button type="button" onClick={close} className={buttonClass({ size: 'sm', className: 'mt-5' })}>Done</button>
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
            <input type="checkbox" checked={over18} onChange={(e) => setOver18(e.target.checked)} className="mt-1 size-4 flex-none accent-ink" />
            <span>I am 18 or over.</span>
          </label>
          <label className="mt-2.5 flex gap-3 text-[14.5px]">
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-1 size-4 flex-none accent-ink" />
            <span>
              I accept the <Link to="/legal" target="_blank" className="font-semibold underline decoration-signal underline-offset-2">terms and privacy notice</Link> and the{' '}
              <Link to="/community" target="_blank" className="font-semibold underline decoration-signal underline-offset-2">community guidelines</Link>.
            </span>
          </label>
          <label className="mt-2.5 flex gap-3 text-[14.5px] text-muted">
            <input type="checkbox" checked={subscribe} onChange={(e) => setSubscribe(e.target.checked)} className="mt-1 size-4 flex-none accent-ink" />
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
