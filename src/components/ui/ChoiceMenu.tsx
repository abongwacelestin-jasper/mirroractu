import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

export type Choice = { value: string; label: string; /** e.g. a count, shown after the label */ note?: string | number }

/**
 * One choice from several, as a dropdown: for phones, where a row of buttons or tabs would
 * run off the side of the screen. It looks like the site's own control and opens the device's
 * native picker (a real <select> laid over the button), so it is reachable by touch, keyboard
 * and screen reader with no extra code.
 *
 * Typical use: render the button row from `sm:` up and this below it:
 *   <ChoiceMenu className="sm:hidden" label="Show" value={tab} options={tabs} onChange={setTab} />
 *   <div className="hidden sm:flex">…buttons…</div>
 */
export function ChoiceMenu({ label, value, options, onChange, className, tone = 'light', mark }: {
  /** What is being chosen, read by screen readers and shown small before the value. */
  label: string
  value: string
  options: Choice[]
  onChange: (value: string) => void
  className?: string
  /** 'dark' on ink backgrounds. */
  tone?: 'light' | 'dark'
  /** Something small after the label, e.g. a dot saying a choice has news. */
  mark?: ReactNode
}) {
  const current = options.find((o) => o.value === value) ?? options[0]
  const text = (o: Choice) => (o.note !== undefined && o.note !== '' ? `${o.label} (${o.note})` : o.label)
  return (
    <label
      className={twMerge(
        'relative flex h-11 w-full min-w-0 items-center gap-2 rounded-[10px] border px-3.5 text-[15px] font-semibold focus-within:ring-2 focus-within:ring-signal',
        tone === 'dark' ? 'border-white/20 bg-white/5 text-white' : 'border-rule bg-white text-ink',
        className
      )}
    >
      <span className={twMerge('flex-none text-[13px] font-medium', tone === 'dark' ? 'text-mirror-light' : 'text-muted')}>{label}</span>
      {mark}
      <span className="min-w-0 flex-1 truncate">{current ? text(current) : ''}</span>
      <ChevronDown aria-hidden="true" className={twMerge('size-4 flex-none', tone === 'dark' ? 'text-mirror-light' : 'text-muted')} />
      <select
        aria-label={label}
        value={current?.value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{text(o)}</option>
        ))}
      </select>
    </label>
  )
}
