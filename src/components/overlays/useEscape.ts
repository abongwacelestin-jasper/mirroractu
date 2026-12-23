import { useEffect, useRef } from 'react'

import { modalOpen } from '@/lib/prompts'

/**
 * Escape closes a panel that rises over the page (a promotion or an offer). These panels are
 * not modal: they never take focus, so Escape works wherever focus is, except while a modal
 * dialog is open (it takes Escape for itself) or the reader is typing.
 */
export function useEscape(open: boolean, close: () => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || modalOpen()) return
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) return
      closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
}
