import React from 'react'

/** A titled block in a page's side column (desk pages, stories, headline pages). */
export function SideBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div data-reveal className="mb-10">
      <span aria-hidden="true" className="mb-2.5 block h-[3px] w-8 bg-ink" />
      <h2 className="mb-1.5 text-[17px] tracking-[-0.01em]">{title}</h2>
      {children}
    </div>
  )
}

/** A small rounded label (desk pages, Coming up). */
export function Chip({ children }: { children: React.ReactNode }) {
  return <span className="justify-self-start whitespace-nowrap rounded-full border border-rule px-2.5 py-[3px] text-[12.5px] text-muted">{children}</span>
}
