import React from 'react'
import { Link, LinkProps } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

/** Page-width container: 1440px max, 40/24/18px gutters. */
export function Container({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={twMerge('ma-container mx-auto w-full max-w-[1440px] px-[18px] sm:px-6 lg:px-10', className)} {...rest}>
      {children}
    </div>
  )
}

type ButtonStyle = { variant?: 'solid' | 'line' | 'ink'; size?: 'md' | 'sm'; className?: string }

/**
 * Buttons are pills. Solid: the signal colour, for the one main action of a block. Ink: a dark
 * pill for strong secondary actions on light ground. Line: an outline for everything else.
 */
export function buttonClass({ variant = 'solid', size = 'md', className }: ButtonStyle = {}) {
  return twMerge(
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border font-semibold transition-[color,background-color,border-color,box-shadow] duration-150 ease-out',
    size === 'sm' ? 'px-[15px] py-[7px] text-sm' : 'px-5 py-2.5 text-[15px]',
    variant === 'solid' && 'border-signal bg-signal text-ink hover:border-signal-hover hover:bg-signal-hover',
    variant === 'ink' && 'border-ink bg-ink text-white hover:bg-ink-3',
    variant === 'line' && 'border-rule-strong bg-transparent hover:border-current aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white',
    className
  )
}

export function Button({ variant, size, className, ...rest }: ButtonStyle & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={buttonClass({ variant, size, className })} {...rest} />
}

export function ButtonLink({ variant, size, className, ...rest }: ButtonStyle & LinkProps) {
  return <Link className={buttonClass({ variant, size, className })} {...rest} />
}

/** Inline link with the signal underline. */
export function TextLink({ className, ...rest }: LinkProps) {
  return (
    <Link
      className={twMerge('font-semibold underline decoration-signal decoration-2 underline-offset-[5px] transition-[text-decoration-color] duration-150 hover:decoration-current', className)}
      {...rest}
    />
  )
}

/** A headline inside a `group` link: underlines in signal on hover and keyboard focus. */
export function Hl({ children }: { children: React.ReactNode }) {
  return (
    <span className="decoration-signal decoration-2 underline-offset-[0.16em] group-hover:underline group-focus-visible:underline">
      {children}
    </span>
  )
}

/** A date or time as a small label: tabular figures, sentence case. (The name is historical.) */
export function MonoDate({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={twMerge('whitespace-nowrap text-[12.5px] font-medium tabular-nums tracking-[0.005em]', className)}>{children}</span>
}

/** The live dot: signal, with a slow ring while something is live. Still for reduced motion. */
export function LiveDot({ live = true, className }: { live?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={twMerge('relative inline-flex size-2 flex-none', className)}>
      {live && <span className="absolute inset-0 rounded-full bg-signal opacity-60 motion-safe:animate-ping" />}
      <span className={twMerge('relative size-2 rounded-full', live ? 'bg-signal' : 'bg-faint')} />
    </span>
  )
}

/** Small toggle pill used for filters. */
export function Pill({ selected, className, ...rest }: { selected?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-selected={selected}
      className={twMerge(
        'whitespace-nowrap rounded-full border border-rule px-3.5 py-1.5 text-sm transition-colors duration-150 hover:border-ink',
        selected && 'border-ink bg-ink text-white',
        className
      )}
      {...rest}
    />
  )
}

/**
 * Section heading: a short ink rule (the width of a column, not the page), the title, an optional
 * line under it, and a link on the right.
 */
export function DeskHeading({ title, to, linkLabel, note, id, className }: { title: string; to?: string; linkLabel?: string; note?: React.ReactNode; id?: string; className?: string }) {
  return (
    <div data-reveal="left" className={twMerge('mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 lg:mb-6', className)}>
      <div className="min-w-0">
        <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
        <h2 id={id} className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">{title}</h2>
        {note && <p className="mt-1.5 max-w-[60ch] text-[14.5px] text-muted">{note}</p>}
      </div>
      {to && <TextLink to={to} className="text-[14.5px]">{linkLabel}</TextLink>}
    </div>
  )
}

/**
 * Ink hero for every inner page: the title large, a serif standfirst, room on the right for
 * figures or actions, and the dashed signal axis along its foot.
 */
export function PageHeader({ title, intro, aside, eyebrow }: { title: string; intro?: React.ReactNode; aside?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <section className="relative overflow-hidden bg-ink text-white">
      <Container className="relative grid items-end gap-5 pb-6 pt-6 lg:grid-cols-[1fr_auto] lg:gap-12 lg:pb-9 lg:pt-10 xl:grid-cols-1 xl:items-start xl:gap-5 xl:pb-7 xl:pt-8">
        <div className="min-w-0">
          {eyebrow && <div className="mb-3 text-[13px] text-mirror-light">{eyebrow}</div>}
          <h1 className="rise break-words text-[clamp(38px,5.4vw,80px)] xl:text-[clamp(40px,3.6vw,56px)] font-bold leading-[0.9] tracking-[-0.045em]">{title}</h1>
          {intro && (
            <p style={{ '--rise-delay': '120ms' } as React.CSSProperties} className="rise mt-3 max-w-[40em] font-serif text-[17px] font-light leading-[1.35] text-mirror-light sm:text-[20px]">
              {intro}
            </p>
          )}
        </div>
        {aside && <div style={{ '--rise-delay': '200ms' } as React.CSSProperties} className="rise min-w-0">{aside}</div>}
      </Container>
      <div aria-hidden="true" className="axis-x draw-x h-0.5" />
    </section>
  )
}
