import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, m as motion, useReducedMotion } from 'framer-motion'
import { twMerge } from 'tailwind-merge'

const EASE = [0.23, 1, 0.32, 1] as const

/**
 * Accessible dialog: Escape and the backdrop close it, focus moves in on open, stays inside
 * while it is open and returns on close. The page behind does not scroll.
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  className,
  tone = 'light',
  center = false,
  dismissible = true,
  lively = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  className?: string
  tone?: 'light' | 'dark'
  /** Centre on every screen. By default a dialog is a bottom sheet on phones. */
  center?: boolean
  /** False for a choice that must be made: no close button, Escape and the backdrop do nothing. */
  dismissible?: boolean
  /** Arrives from further below and settles with a little spring, for a dialog that opens by itself. */
  lively?: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  // Reduced motion: the plain, short fade for every dialog.
  const spring = useReducedMotion() ? false : lively
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const dismissRef = useRef(dismissible)
  dismissRef.current = dismissible

  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      // With one dialog open over another (sign-in over a form), only the top one answers the keys.
      const all = document.querySelectorAll('[aria-modal="true"]')
      if (all.length > 1 && all[all.length - 1] !== panel.current) return
      if (e.key === 'Escape') return dismissRef.current && closeRef.current()
      if (e.key !== 'Tab' || !panel.current) return
      // Keep Tab inside the dialog.
      const items = panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, textarea, select, [tabindex]:not([tabindex="-1"])')
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || active === panel.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    // The page behind must not scroll while a dialog is open.
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      before?.focus?.()
    }
  }, [open])

  // Rendered on <body>: a dialog opened from inside a transformed or animated block (such as the
  // comments on a story) would otherwise be positioned relative to that block, not the window.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
          onClick={(e) => e.target === e.currentTarget && dismissible && onClose()}
          className={twMerge('fixed inset-0 z-[60] flex justify-center bg-ink/60 backdrop-blur-[3px] sm:items-center sm:p-6', center ? 'items-center p-3' : 'items-end p-0')}
        >
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            initial={spring ? { opacity: 0, scale: 0.92, y: 36 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: spring ? 16 : 8 }}
            transition={spring ? { type: 'spring', stiffness: 380, damping: 30, mass: 0.9, opacity: { duration: 0.2 } } : { duration: 0.24, ease: EASE }}
            className={twMerge(
              // dvh: the height left by the phone's browser bars. Bottom sheets keep their foot clear of
              // the home indicator on notched phones.
              'relative max-h-[92dvh] w-full overflow-auto overscroll-contain p-6 shadow-[0_30px_60px_-20px_rgba(14,20,36,.5)] outline-none sm:max-w-[520px] sm:p-9',
              !center && 'pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:rounded-t-[14px] sm:pb-9',
              tone === 'dark' ? 'bg-ink text-white' : 'bg-white text-ink',
              className
            )}
          >
            {dismissible && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                // Sticky in the corner, so a long dialog scrolled on a phone can still be closed. No
                // negative top margin: a sticky box cannot rise above its container's content, so it was
                // drawn lower than the room the float kept for it and the first lines ran under it.
                className={twMerge(
                  'sticky top-0 z-10 float-right -mr-3 ml-2 flex size-11 items-center justify-center rounded-full text-2xl transition-colors duration-150 sm:-mr-5',
                  tone === 'dark' ? 'bg-ink/85 text-mirror hover:bg-white/10 hover:text-white' : 'bg-white/85 text-muted hover:bg-ink/5 hover:text-ink'
                )}
              >
                ×
              </button>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}
