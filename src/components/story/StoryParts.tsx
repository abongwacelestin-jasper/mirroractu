import React from 'react'
import { m as motion, useReducedMotion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Story, VIZ, categoryName, storyDate, storyPath } from '@/data'
import { Hl, MonoDate } from '@/components/ui'
import { StoryImage, hasPhoto } from '@/components/story/StoryImage'
import { Viz, VizTone } from '@/components/story/Viz'

/**
 * Our own reporting carries the logo's mark, solid: a reader can tell it at a glance from other
 * outlets' headlines, which carry the scan-line mark (OtherMark in feed/Headlines).
 */
export function OursMark({ dark = false, label = false, className }: { dark?: boolean; label?: boolean; className?: string }) {
  return (
    <span className={twMerge('inline-flex items-center gap-1.5', className)}>
      <img src={dark ? '/brand/mark.svg' : '/brand/mark-on-light.svg'} alt="" aria-hidden="true" width={14} height={14} className="size-3.5 flex-none" draggable={false} />
      <span className={label ? '' : 'sr-only'}>MirrorActu</span>
    </span>
  )
}

/** Our mark, the section name and the date, above a headline. */
export function Kicker({ story, dark = false, className }: { story: Story; dark?: boolean; className?: string }) {
  return (
    <div className={twMerge('flex items-center gap-2.5 text-[13px] font-semibold', className)}>
      <OursMark dark={dark} />
      <span>{categoryName(story.cats[0])}</span>
      <MonoDate className={twMerge('font-normal', dark ? 'text-mirror' : 'text-muted')}>{storyDate(story)}</MonoDate>
    </div>
  )
}

const HEADLINE = {
  xl: 'text-[30px] leading-[1.06] tracking-[-0.03em] sm:text-[38px] xl:text-[36px]',
  lg: 'text-[30px] leading-[1.14]',
  md: 'text-[25px] leading-[1.14] xl:text-[22px] xl:leading-[1.16]',
}

export function StoryCard({
  story,
  size = 'md',
  withViz = false,
  vizTone = 'paper',
  standfirst = true,
  row = false,
}: {
  story: Story
  /** From 1280px, one row of the column: the story's picture on the left, the text beside it. */
  row?: boolean
  size?: keyof typeof HEADLINE
  withViz?: boolean
  vizTone?: VizTone
  standfirst?: boolean
}) {
  const chart = withViz && !!VIZ[story.id]
  // In a row the picture sits beside the text from 1280px; a chart keeps the full width above it.
  const beside = row && size !== 'xl' && !chart && hasPhoto(story)
  return (
    <Link data-reveal to={storyPath(story.id)} className={twMerge('group block', beside && 'xl:grid xl:grid-cols-[minmax(0,34%)_minmax(0,1fr)] xl:items-start xl:gap-x-5')}>
      {chart ? (
        <Viz story={story} tone={vizTone} className="mb-[22px]" />
      ) : beside ? (
        <StoryImage story={story} linkCredit={false} caption={withViz} ratio="aspect-[16/9] xl:aspect-[3/2]" className={twMerge('xl:[&_figcaption]:hidden', withViz ? 'mb-[22px] xl:mb-0' : 'hidden xl:block')} />
      ) : (
        // A lead in a row layout keeps its picture across the column from 1280px, also when the charts are left out.
        (withViz || (row && hasPhoto(story))) && <StoryImage story={story} linkCredit={false} className={twMerge('mb-[22px] xl:mb-5', !withViz && 'hidden xl:block')} />
      )}
      <div className="min-w-0">
        <Kicker story={story} className="mb-2.5" />
        <h3 className={HEADLINE[size]}>
          <Hl>{story.h}</Hl>
        </h3>
        {standfirst && <p className={twMerge('mt-2.5 max-w-[56ch] text-muted', size === 'xl' ? 'text-lg' : 'text-base')}>{story.st}</p>}
      </div>
    </Link>
  )
}

/** Compact dated list of headlines. */
export function StoryRows({ stories, showDate = true }: { stories: Story[]; showDate?: boolean }) {
  return (
    <ul>
      {stories.map((s) => (
        <li key={s.id} className="border-t border-rule last:border-b">
          <Link
            to={storyPath(s.id)}
            className={twMerge('group grid items-baseline gap-3.5 py-[15px]', showDate ? 'grid-cols-[62px_1fr]' : 'grid-cols-1')}
          >
            {showDate && <MonoDate className="text-muted">{storyDate(s)}</MonoDate>}
            <strong className="text-[16.5px] font-semibold leading-[1.3] tracking-[-0.01em]">
              <Hl>{s.h}</Hl>
            </strong>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/**
 * The mirror: what is confirmed on one side, what is still open on the other,
 * split by the dashed signal axis. Collapses to a stack on phones.
 */
export function Ledger({
  confirmed,
  open,
  dark = false,
  textSize,
  stacked = false,
}: {
  confirmed: string[]
  open: string[]
  dark?: boolean
  textSize?: 'm' | 'l'
  /** Always one column, for narrow slots. */
  stacked?: boolean
}) {
  const reduce = useReducedMotion()
  const rule = dark ? 'border-rule-dark' : 'border-rule'
  const item = twMerge('border-t pt-3 leading-[1.45]', rule, textSize === 'l' ? 'text-xl' : textSize === 'm' ? 'text-[17px]' : 'text-base')
  return (
    <div className={twMerge('grid grid-cols-1', !stacked && 'sm:grid-cols-[1fr_33px_1fr] xl:grid-cols-1')}>
      <div>
        <h2 className="mb-3.5 flex items-center gap-2.5 text-[15px] font-semibold tracking-normal">
          <i className="inline-block size-3.5 bg-current" />
          Confirmed
        </h2>
        <ul className="grid gap-3">
          {confirmed.map((x) => <li key={x} className={item}>{x}</li>)}
        </ul>
      </div>

      <motion.div
        aria-hidden="true"
        initial={reduce ? false : { scaleY: 0, opacity: 0 }}
        animate={{ scaleY: 1, opacity: 1 }}
        transition={{ duration: 0.3, delay: 0.1, ease: [0.23, 1, 0.32, 1] }}
        className={twMerge('axis-x relative my-[30px] h-0.5 origin-left', !stacked && 'sm:axis-y sm:my-0 sm:h-auto sm:w-0.5 sm:origin-top sm:justify-self-center xl:axis-x xl:my-[26px] xl:h-0.5 xl:w-auto xl:origin-left xl:justify-self-stretch')}
      >
        <span className={twMerge('absolute -top-1.5 left-0 size-3.5 rounded-full bg-signal', !stacked && 'sm:-left-1.5 sm:top-0 xl:-top-1.5 xl:left-0')} />
      </motion.div>

      <div className={dark ? 'text-mirror' : 'text-muted'}>
        <h2 className={twMerge('mb-3.5 flex items-center gap-2.5 text-[15px] font-semibold tracking-normal', dark ? 'text-white' : 'text-ink')}>
          <i className="hatch inline-block size-3.5" />
          Still open
        </h2>
        <ul className="grid gap-3">
          {open.map((x) => <li key={x} className={item}>{x}</li>)}
        </ul>
      </div>
    </div>
  )
}

/** Picture-led card: photo (or data graphic), kicker and headline. Used in grids of suggestions. */
export function ImageCard({ story, standfirst = false }: { story: Story; standfirst?: boolean }) {
  return (
    <Link data-reveal="zoom" to={storyPath(story.id)} className="group block">
      {VIZ[story.id] && !hasPhoto(story) ? <Viz story={story} className="mb-3.5" /> : <StoryImage story={story} caption={false} ratio="aspect-[3/2]" className="mb-3.5" />}
      <Kicker story={story} />
      <h3 className="mt-2 text-[20px] leading-[1.18] xl:text-[17px] xl:leading-[1.22]"><Hl>{story.h}</Hl></h3>
      {standfirst && <p className="mt-2 text-[15px] text-muted">{story.st}</p>}
    </Link>
  )
}
