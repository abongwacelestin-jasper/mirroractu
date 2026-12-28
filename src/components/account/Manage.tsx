/**
 * Settings on /account that work with or without an account: edition and language, text size,
 * the morning email, live alerts, the privacy choice, and what this browser holds (a copy to
 * download, and erasing it). Every control here changes something real; none is decorative.
 */
import React, { useState } from 'react'
import { Download, Trash2 } from 'lucide-react'

import { Button, TextLink } from '@/components/ui'
import { useSiteActions } from '@/lib/actions'
import { PURPOSES, useConsent } from '@/lib/consent'
import { useEdition } from '@/lib/edition'
import { eraseStoredData, storedData, useStoredValue, useTextSize } from '@/lib/store'
import { currentLanguage, getLanguage } from '@/lib/translate'

function Row({ label, value, children }: { label: string; value: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-t border-rule py-3 first:border-t-0 sm:grid-cols-[11rem_1fr_auto]">
      <dt className="col-span-2 text-[13px] text-muted sm:col-span-1 sm:text-[14.5px]">{label}</dt>
      <dd className="m-0 min-w-0 text-[15px]">{value}</dd>
      {children && <dd className="m-0 flex flex-wrap justify-end gap-2">{children}</dd>}
    </div>
  )
}

export function Preferences({ subscriber }: { subscriber: boolean | null }) {
  const [country] = useEdition()
  const { openEdition, openCookieSettings, openNewsletter } = useSiteActions()
  const [size, setSize] = useTextSize()
  const [muted, setMuted] = useStoredValue('ma-alerts-muted', '')
  const { decided, allows } = useConsent()
  const language = getLanguage(currentLanguage())
  const allowed = PURPOSES.filter((p) => allows(p.id)).map((p) => p.name)

  return (
    <section aria-labelledby="account-settings" className="min-w-0 border-t-2 border-ink pt-3">
      <h2 id="account-settings" className="text-[22px]">Settings</h2>
      <p className="mt-1 text-[13.5px] text-muted">These are kept in this browser and apply to this device.</p>
      <dl className="mt-3">
        <Row label="Edition and language" value={<><b className="font-semibold">{country.name}</b>, <span translate="no">{language.name}</span></>}>
          <Button size="sm" variant="line" onClick={openEdition}>Change</Button>
        </Row>
        <Row label="Text size in stories" value={size === 'l' ? 'Larger' : 'Standard'}>
          <div role="group" aria-label="Text size in stories" className="flex gap-1.5">
            <Button size="sm" variant="line" aria-pressed={size === 'm'} onClick={() => setSize('m')}>Standard</Button>
            <Button size="sm" variant="line" aria-pressed={size === 'l'} onClick={() => setSize('l')}>Larger</Button>
          </div>
        </Row>
        <Row label="Breaking news alerts" value={muted ? 'Off: no alert appears while you read' : 'On: a confirmed update appears while you read'}>
          <Button size="sm" variant="line" onClick={() => setMuted(muted ? '' : '1')}>{muted ? 'Turn on' : 'Turn off'}</Button>
        </Row>
        <Row
          label="Morning email"
          value={subscriber === true ? 'Confirmed subscriber at your account’s address' : subscriber === false ? 'Not subscribed at your account’s address' : 'One email each morning, confirmed by a link we send you'}
        >
          {subscriber !== true && <Button size="sm" variant="line" onClick={openNewsletter}>Subscribe</Button>}
        </Row>
        <Row label="Privacy choice" value={!decided ? 'Not made yet: nothing optional is on' : allowed.length ? `Allowed: ${allowed.join(', ')}` : 'Everything optional is off'}>
          <Button size="sm" variant="line" onClick={openCookieSettings}>Cookie settings</Button>
        </Row>
      </dl>
    </section>
  )
}

/** What this browser holds for the site: how much, a copy as a file, and erasing it. */
export function BrowserData({ signedIn }: { signedIn: boolean }) {
  const [count, setCount] = useState(() => Object.keys(storedData()).length)
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState(false)

  const download = () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), site: 'MirrorActu', data: storedData() }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'mirroractu-my-data.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <section aria-labelledby="browser-data" className="min-w-0 border-t-2 border-ink pt-3">
      <h2 id="browser-data" className="text-[22px]">What this browser holds</h2>
      <p className="mt-2 text-[15px] text-muted">
        {count ? <><b className="font-semibold text-ink">{count} {count === 1 ? 'item' : 'items'}.</b> Saved stories and headlines, likes, followed desks, what For you has learned, your streak, the edition and your privacy choice are all kept here.</> : 'Nothing is stored in this browser.'}{' '}
        <TextLink to="/legal#your-data">See each one</TextLink>
      </p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Button variant="line" size="sm" disabled={!count} onClick={download} className="disabled:opacity-40"><Download className="size-4" />Download a copy</Button>
        {!confirming && <Button variant="line" size="sm" disabled={!count} onClick={() => { setConfirming(true); setDone(false) }} className="disabled:opacity-40"><Trash2 className="size-4" />Erase it</Button>}
      </div>
      {confirming && (
        <div role="alertdialog" aria-labelledby="erase-q" aria-describedby="erase-d" className="mt-3 border-l-[3px] border-signal bg-paper px-4 py-3">
          <p id="erase-q" className="text-[15px] font-semibold">Erase everything this browser holds for MirrorActu?</p>
          <p id="erase-d" className="mt-1 text-[14px] text-muted">
            Your saved items, likes, followed desks, For you tuning, streak, edition and privacy choice are removed from this browser, and the figures on this page start again. You will be asked for your privacy choice again.{' '}
            {signedIn ? 'You stay signed in: what is kept with your account comes back on your next visit. To remove that too, delete your account.' : 'This cannot be undone.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              autoFocus
              onClick={() => {
                eraseStoredData()
                setCount(Object.keys(storedData()).length)
                setConfirming(false)
                setDone(true)
              }}
            >
              Yes, erase it
            </Button>
            <Button size="sm" variant="line" onClick={() => setConfirming(false)}>Keep it</Button>
          </div>
        </div>
      )}
      <p role="status" className="mt-2 min-h-5 text-[14px] text-muted">{done ? 'Erased from this browser.' : ''}</p>
    </section>
  )
}
