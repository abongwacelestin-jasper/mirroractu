import React, { useMemo, useState } from 'react'
import { Check, Copy, QrCode } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { Modal } from '@/components/overlays/Modal'
import { useToast } from '@/components/overlays/Toast'
import { qrPath } from '@/lib/qr'

export const SITE_ORIGIN = 'https://mirroractu.net'

/** The page's address as a QR code, drawn as one SVG path. */
export function QrSvg({ text, className, label }: { text: string; className?: string; label: string }) {
  const qr = useMemo(() => {
    try {
      return qrPath(text)
    } catch {
      return null
    }
  }, [text])
  if (!qr) return null
  return (
    <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={label} className={className} shapeRendering="crispEdges">
      <rect width={qr.size} height={qr.size} fill="#fff" />
      <path d={qr.d} fill="#0e1424" />
    </svg>
  )
}

/** Share where the device has its own sheet; otherwise open ours. */
export async function shareOrOpen(title: string, url: string, open: () => void) {
  if (typeof navigator !== 'undefined' && navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title, url })
      return
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return
    }
  }
  open()
}

/**
 * Our share sheet: the link to copy, the usual places, and a QR code for showing the page to
 * someone across the table. The address shared is always our page (`path`).
 */
export function ShareSheet({ open, onClose, title, path, note }: { open: boolean; onClose: () => void; title: string; path: string; note?: React.ReactNode }) {
  const url = SITE_ORIGIN + path
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState(false)
  const enc = encodeURIComponent
  const targets: [string, string][] = [
    ['WhatsApp', `https://wa.me/?text=${enc(`${title} ${url}`)}`],
    ['X', `https://x.com/intent/post?text=${enc(title)}&url=${enc(url)}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`],
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`],
    ['Telegram', `https://t.me/share/url?url=${enc(url)}&text=${enc(title)}`],
    ['Email', `mailto:?subject=${enc(title)}&body=${enc(`${title}\n\n${url}`)}`],
  ]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      toast('Link copied')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast('Copying is blocked here. Select the link instead.')
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Share">
      <h2 className="pr-8 text-[26px] font-bold tracking-[-0.03em]">Share</h2>
      <p className="mt-2 line-clamp-3 font-serif text-[19px] leading-[1.3] text-muted">{title}</p>
      <div className="mt-6 flex items-center gap-2 rounded-full border border-rule-strong p-1.5 pl-4">
        <input readOnly value={url} aria-label="Link to this page" onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 truncate bg-transparent text-[13.5px] text-muted outline-none" />
        <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-ink-3">
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <ul className="mt-4 grid grid-cols-3 gap-2">
        {targets.map(([name, href]) => (
          <li key={name}>
            <a href={href} target="_blank" rel="noopener noreferrer" data-track={`share:${name.toLowerCase()}`} className="flex h-11 items-center justify-center rounded-full border border-rule-strong text-[13.5px] font-semibold transition-colors hover:border-ink">
              {name}
            </a>
          </li>
        ))}
      </ul>
      <div className="mt-5 border-t border-rule pt-4">
        <button type="button" aria-expanded={qr} onClick={() => setQr(!qr)} className="inline-flex items-center gap-2 text-[14px] font-semibold">
          <QrCode className="size-4" aria-hidden="true" /> {qr ? 'Hide the QR code' : 'Show a QR code'}
        </button>
        <div className={twMerge('grid transition-[grid-template-rows] duration-300 ease-[var(--ease-out-strong)] motion-reduce:transition-none', qr ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
          <div className="overflow-hidden">
            <div className="flex items-center gap-5 p-px pt-4">
              <QrSvg text={url} label={`QR code for ${url}`} className="size-40 flex-none rounded-[var(--radius-media)] ring-1 ring-rule" />
              <p className="text-[13.5px] text-muted">Point a phone’s camera at the code to open this page.</p>
            </div>
          </div>
        </div>
      </div>
      {note && <p className="mt-5 text-[13px] text-muted">{note}</p>}
    </Modal>
  )
}
