import React, { useEffect, useState } from 'react'
import { RightRail } from '@/components/layout/Shell'
import { safeHref } from '@/lib/url'
import { eventContext } from '@/lib/track'
import { Link, Navigate, useParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { AdSlot } from '@/components/ads/AdSlot'
import { CorrectionForm } from '@/components/overlays/CorrectionForm'
import { LiveWire } from '@/components/live/LiveFeed'
import { Modal } from '@/components/overlays/Modal'
import { useToast } from '@/components/overlays/Toast'
import { StoryActions } from '@/components/feed/FeedCard'
import { StoryImage, StoryVideo, hasPhoto } from '@/components/story/StoryImage'
import { ImageCard, Ledger, StoryRows } from '@/components/story/StoryParts'
import { Button, Container, Hl, TextLink, buttonClass } from '@/components/ui'
import { Viz } from '@/components/story/Viz'
import { Comments } from '@/components/comments/Comments'
import { Headlines } from '@/components/feed/Headlines'
import { STORIES, TIERS, VIZ, categoryName, formatDate, isFresh, newestFirst, resolveStory, sectionPath, storyPath } from '@/data'
import { useWire } from '@/live/feed'
import { api } from '@/lib/api'
import { useConsent } from '@/lib/consent'
import { useEdition } from '@/lib/edition'
import { useReadStories, useSavedStories, useTextSize } from '@/lib/store'
import { currentLanguage } from '@/lib/translate'
import { SideBlock } from '@/components/layout/SideBlock'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { CiteDialog, Coins } from '@/components/news/CiteDialog'
import { SITE_ORIGIN } from '@/components/news/ShareSheet'
import { Quote } from 'lucide-react'

export function StoryPage() {
  const { storyId: param } = useParams()
  const { story, canonical } = resolveStory(param)
  const storyId = story?.id
  const [saved, toggleSaved] = useSavedStories()
  const [size, setSize] = useTextSize()
  const [shareOpen, setShareOpen] = useState(false)
  const [citeOpen, setCiteOpen] = useState(false)
  const toast = useToast()
  const [progress, setProgress] = useState(0)
  const [read, markRead] = useReadStories()
  const { allows } = useConsent()
  const [country] = useEdition()

  // Opening a story marks it read: the feed and The Brief use this.
  useEffect(() => {
    if (!story) return
    markRead(story.id)
    // Readership is counted only for readers who allowed measurement. No IP address is stored.
    if (allows('measurement')) api('/events', { body: { type: 'view', storyId: story.id, path: storyPath(story.id), ...eventContext(), country: country.code, lang: currentLanguage() } }).catch(() => {})
  }, [story?.id])
  const liveUpdates = useWire({ storyId, max: 1 }).items.length > 0

  useEffect(() => {
    const onScroll = () => {
      const d = document.documentElement
      const max = d.scrollHeight - d.clientHeight
      setProgress(max > 0 ? Math.min(1, d.scrollTop / max) : 0)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [storyId])

  if (!story) return <NotFoundPage story />
  // An old id link (/story/s-cop31) moves to the readable address.
  if (!canonical) return <Navigate to={storyPath(story.id)} replace />

  const section = story.cats[0]
  const sectionName = categoryName(section)
  const isSaved = saved.includes(story.id)
  const [tierName, tierRule] = TIERS[story.tier]
  // Keep reading: related stories, unread ones first.
  const related = newestFirst(STORIES.filter((s) => s.id !== story.id && s.cats.some((c) => story.cats.includes(c))))
  const upNext = [...related.filter((s) => !read.includes(s.id)), ...related.filter((s) => read.includes(s.id))].slice(0, 4)
  // The rest of Keep reading as picture cards only when they have pictures; otherwise a dated list beside Up next.
  const restPictured = upNext.slice(1).some(hasPhoto)
  const siblings = newestFirst(STORIES.filter((s) => s.cats[0] === section))
  const i = siblings.indexOf(story)
  const newer = siblings[i - 1]
  const older = siblings[i + 1]
  const words = [story.what, story.why, ...story.ok, ...story.un].join(' ').split(/\s+/).length
  const minutes = Math.max(1, Math.round(words / 200))
  const large = size === 'l'
  // How to cite this story: MirrorActu as the group author, its permanent address, version and dates.
  const work = {
    id: story.slug ?? story.id,
    title: story.h,
    authors: [{ literal: 'MirrorActu' }],
    site: 'MirrorActu',
    publisher: 'MirrorActu',
    published: story.d,
    updated: story.updatedAt ?? null,
    version: story.version ?? null,
    url: SITE_ORIGIN + storyPath(story.id),
    lang: 'en',
  }

  return (
    <article>
      <div aria-hidden="true" className="fixed left-0 top-0 z-40 h-[3px] bg-signal" style={{ width: `${progress * 100}%` }} />
      <Container className="pb-12 pt-6 lg:pb-14 lg:pt-9 xl:pt-0">
        <header className="max-w-[1100px]">
          <TextLink to={sectionPath(section)} className="text-sm">{sectionName}</TextLink>
          <h1 className="rise mb-3 mt-2.5 text-[clamp(30px,4.2vw,56px)] leading-[1.02] tracking-[-0.035em] lg:mb-4 lg:mt-3.5 xl:text-[38px] xl:leading-[1.05]">{story.h}</h1>
          <p style={{ '--rise-delay': '100ms' } as React.CSSProperties} className="rise max-w-[36em] font-serif text-[19px] leading-[1.28] text-muted sm:text-[24px] xl:max-w-none xl:text-[21px] xl:leading-[1.32]">{story.st}</p>
        </header>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-y border-b-rule border-t-ink py-2.5 text-[13.5px] lg:mt-6 lg:gap-x-7 lg:py-3 lg:text-[14.5px]">
          <span className="font-semibold">{story.desk.split(' · ')[0]}</span>
          <span>{story.dl ? `Reported ${story.dl}` : `Source date ${formatDate(story.d, true)}`}</span>
          <span>{minutes} min read</span>
          <span>{story.updatedAt ? `Updated ${formatDate(story.updatedAt.slice(0, 10), true)}` : 'Compiled'} from {story.src.length} {story.src.length > 1 ? 'sources' : 'source'}</span>
          <span className="flex w-full items-center justify-between gap-2 lg:ml-auto lg:w-auto">
            <span role="group" aria-label="Text size" className="inline-flex flex-none overflow-hidden rounded-full border border-ink">
              {(['m', 'l'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={size === s}
                  aria-label={s === 'm' ? 'Standard text' : 'Larger text'}
                  onClick={() => setSize(s)}
                  className={twMerge('min-h-10 min-w-10 px-[13px] font-semibold', s === 'l' ? 'border-l border-ink text-[17px]' : 'text-sm', size === s && 'bg-ink text-white')}
                >
                  A
                </button>
              ))}
            </span>
            <span className="flex items-center">
              <button type="button" onClick={() => setCiteOpen(true)} data-track="story:cite" className="flex min-h-10 items-center gap-1.5 rounded-full px-2.5 text-[13.5px] font-semibold text-muted transition-colors duration-150 hover:bg-paper hover:text-ink sm:px-3">
                <Quote className="size-[18px]" aria-hidden="true" /><span className="max-[400px]:sr-only">Cite</span>
              </button>
              <StoryActions story={story} tight onShare={() => setShareOpen(true)} className="-mr-2.5 gap-0 sm:gap-1" />
            </span>
          </span>
        </div>

        <div className="mt-6 grid gap-10 lg:mt-8 lg:grid-cols-12 lg:gap-x-8">
          <div className="min-w-0 lg:col-span-8 xl:col-span-12">
            <StoryImage story={story} eager className="-mx-[18px] mb-6 sm:mx-0 lg:mb-7 [&_figcaption]:px-[18px] sm:[&_figcaption]:px-0" />
            <p className={twMerge('max-w-[34em] leading-[1.5]', large ? 'text-[23px] sm:text-[26px]' : 'text-[19px] sm:text-[22px]')}>{story.what}</p>

            {VIZ[story.id] && VIZ[story.id].k !== 'fig' && <Viz story={story} className="mt-7 max-w-[620px] xl:max-w-none" />}

            <div data-reveal className="mt-8 border-t-2 border-ink pt-5">
              <Ledger confirmed={story.ok} open={story.un} textSize={size} />
            </div>

            <StoryVideo storyId={story.id} className="mt-9" />

            <div data-reveal="left" className="mt-9 border-l-[3px] border-signal pl-5 sm:pl-6">
              <h2 className="mb-2 text-[15px] tracking-normal">Why it matters</h2>
              <p className={twMerge('max-w-[30em] font-serif leading-[1.28]', large ? 'text-[26px] sm:text-[30px]' : 'text-[21px] sm:text-[25px]')}>{story.why}</p>
            </div>

            <AdSlot format="infeed" slot={0} placement={`the ${sectionName} story page, after “Why it matters”`} className="mt-9" />

            <div data-reveal className="mt-9">
              <h2 className="mb-2 text-[22px]">Sources</h2>
              <ol>
                {story.src.map(([role, label, url], n) => (
                  <li key={label} className="grid grid-cols-[28px_1fr] border-t border-rule py-2.5 text-[16px]">
                    <span className="pt-[3px] font-mono text-xs text-muted">{n + 1}</span>
                    <div>
                      <small className="block text-[13.5px] text-muted">{role}</small>
                      {safeHref(url) ? (
                        <a href={safeHref(url)} target="_blank" rel="noopener noreferrer" className="underline decoration-signal decoration-2 underline-offset-4">
                          {label}
                        </a>
                      ) : (
                        label
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {/* Reader comments (components/comments). Plain text, moderated, not verified by us. */}
            <Comments key={story.id} target={{ kind: 'story', id: story.id }} />

            {upNext.length > 0 && (
              <section data-reveal aria-label="Keep reading" className="mt-10 border-t-2 border-ink pt-3">
                <div className="mb-4 flex items-baseline justify-between gap-4">
                  <h2 className="text-[24px] font-extrabold tracking-[-0.03em]">Keep reading</h2>
                  <TextLink to={sectionPath(section)} className="text-[14.5px]">All {sectionName}</TextLink>
                </div>
                {/* Up next beside its picture; with no picture, beside the rest of the list, so neither half is empty. */}
                <div className={twMerge('grid gap-x-7 gap-y-5 sm:grid-cols-2', !(restPictured || upNext.length === 1) && 'xl:grid-cols-1')}>
                  <Link to={storyPath(upNext[0].id)} className={twMerge('group block min-w-0', (restPictured || upNext.length === 1) && 'sm:col-span-2', (restPictured || upNext.length === 1) && hasPhoto(upNext[0]) && 'sm:grid sm:grid-cols-2 sm:gap-x-7 xl:grid-cols-[minmax(0,42%)_minmax(0,1fr)] xl:gap-x-5')}>
                    {hasPhoto(upNext[0]) && <StoryImage story={upNext[0]} caption={false} ratio="aspect-[3/2]" className="mb-3 sm:mb-0" />}
                    <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-signal">Up next</p>
                    <h3 className="mt-1.5 text-[24px] leading-[1.12] xl:text-[22px] xl:leading-[1.16]"><Hl>{upNext[0].h}</Hl></h3>
                    <p className="mt-2 line-clamp-3 text-[15.5px] text-muted">{upNext[0].st}</p>
                    <p className="mt-2.5 flex items-center gap-3 text-[13px] text-muted">
                      <span className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block size-2.5 bg-ink" />{upNext[0].ok.length} confirmed</span>
                      <span className="flex items-center gap-1.5 text-ink"><i aria-hidden="true" className="hatch inline-block size-2.5" />{upNext[0].un.length} still open</span>
                    </p>
                    </div>
                  </Link>
                  {upNext.length > 1 && !restPictured && (
                    <div className="min-w-0 sm:border-l sm:border-rule sm:pl-7 xl:border-l-0 xl:pl-0">
                      <StoryRows stories={upNext.slice(1)} />
                    </div>
                  )}
                </div>
                {upNext.length > 1 && restPictured && (
                  <div className="mt-6 grid gap-x-6 gap-y-6 border-t border-rule pt-5 sm:grid-cols-3">
                    {upNext.slice(1).map((s) => <ImageCard key={s.id} story={s} />)}
                  </div>
                )}
              </section>
            )}

            <nav aria-label={`More in ${sectionName}`} className="mt-8 grid border-t border-rule sm:grid-cols-2 sm:gap-8 xl:grid-cols-1 xl:gap-0">
              {newer ? (
                <Link to={storyPath(newer.id)} className="group block py-4">
                  <small className="mb-1.5 block text-[13.5px] text-muted">Newer in {sectionName}</small>
                  <strong className="text-[19px] font-semibold leading-tight tracking-[-0.01em]"><Hl>{newer.h}</Hl></strong>
                </Link>
              ) : <span />}
              {older ? (
                <Link to={storyPath(older.id)} className="group block border-t border-rule py-4 sm:border-t-0 sm:text-right xl:border-t xl:text-left">
                  <small className="mb-1.5 block text-[13.5px] text-muted">Older in {sectionName}</small>
                  <strong className="text-[19px] font-semibold leading-tight tracking-[-0.01em]"><Hl>{older.h}</Hl></strong>
                </Link>
              ) : <span />}
            </nav>
          </div>

          <RightRail className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8" defaults>
            <SideBlock title="Editorial record">
              <dl className="grid grid-cols-[auto_1fr] gap-x-[18px] gap-y-[9px] pt-2 text-[14.5px]">
                <dt className="text-muted">Topic</dt><dd>{story.sub}</dd>
                <dt className="text-muted">Risk tier</dt><dd><b className="font-semibold">{tierName}</b>. {tierRule}</dd>
                <dt className="text-muted">Version</dt><dd>{(story.version ?? 1) > 1 ? `${story.version}, edited since it was first published` : '1, as first published'}</dd>
                <dt className="text-muted">Permalink</dt><dd className="min-w-0 break-all text-[13.5px]"><a href={work.url} className="underline decoration-rule-strong underline-offset-2 hover:decoration-ink">{work.url.replace('https://', '')}</a></dd>
              </dl>
              <p className="mt-3 text-[13px] text-muted">The permalink always shows the latest version; earlier versions are not kept as separate pages, so cite the version and date. <button type="button" onClick={() => setCiteOpen(true)} className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-4">Cite this story</button></p>
            </SideBlock>
            {liveUpdates && (
              <div className="mb-10 border-t-2 border-ink pt-3">
                <LiveWire storyId={story.id} max={3} title="Live on this story" />
              </div>
            )}
            <AdSlot format="mpu" slot={2} placement={`the ${sectionName} story page, right-hand column`} className="mb-10" />
            {/* An older story: what is being reported on its desk now, by other outlets (labelled). */}
            {!isFresh(story) && <Headlines desk={section} compact title={`${sectionName} now, from other outlets`} />}
            <SideBlock title="Spotted a mistake?">
              <CorrectionToggle key={story.id} storyTitle={story.h} />
            </SideBlock>
            <div className="hidden lg:sticky lg:top-24 lg:block">
              <AdSlot format="halfpage" slot={3} placement={`the ${sectionName} story page, right-hand column`} />
            </div>
          </RightRail>
        </div>
      </Container>
      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} title={story.h} path={storyPath(story.id)} onCopied={(m) => toast(m)} />
      <CiteDialog open={citeOpen} onClose={() => setCiteOpen(false)} work={work} />
      <Coins work={work} />
    </article>
  )
}

function CorrectionToggle({ storyTitle }: { storyTitle: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="pt-2 font-semibold">
        Report a correction <span className="text-signal">{open ? '–' : '+'}</span>
      </button>
      {open && <CorrectionForm storyTitle={storyTitle} />}
    </div>
  )
}

function ShareModal({ open, onClose, title, path, onCopied }: { open: boolean; onClose: () => void; title: string; path: string; onCopied: (m: string) => void }) {
  const url = `https://mirroractu.net${path}`
  const enc = encodeURIComponent
  const targets: [string, string][] = [
    ['WhatsApp', `https://wa.me/?text=${enc(title + ' ' + url)}`],
    ['X', `https://x.com/intent/post?text=${enc(title)}&url=${enc(url)}`],
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`],
    ['Email', `mailto:?subject=${enc(title)}&body=${enc(url)}`],
  ]
  return (
    <Modal open={open} onClose={onClose} title="Share this story">
      <h2 className="pr-8 text-[26px] font-extrabold tracking-[-0.03em]">Share this story</h2>
      <p className="mt-2 font-serif text-xl leading-[1.25] text-muted">{title}</p>
      <div className="mt-6 flex items-center gap-2 border border-rule p-1.5 pl-3.5">
        <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-muted">{url}</span>
        <Button
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url)
              onCopied('Link copied')
            } catch {
              onCopied('Copying is blocked here. Select the link instead.')
            }
          }}
        >
          Copy link
        </Button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {targets.map(([name, href]) => (
          <a key={name} href={href} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: 'line', size: 'sm' })}>
            {name}
          </a>
        ))}
      </div>
      <p className="mt-5 text-[13px] text-muted">Shared links open the full story, with its sources, for free.</p>
    </Modal>
  )
}
