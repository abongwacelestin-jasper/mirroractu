import React, { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { OutletIcon, shortAgo } from '@/components/feed/Headlines'
import { isShown, markShown } from '@/components/home/shown'
import { Container, Hl, TextLink } from '@/components/ui'
import { CATEGORIES } from '@/data'
import { Headline, newsPath, useDeskTops } from '@/live/headlines'
import { ago } from '@/live/webTrends'

/*
 * In pictures: the newest headline with a picture from each desk, as a mosaic on the ink ground.
 * One large tile and four around it; every tile is whole at every width, and names its desk, its
 * outlet (whose picture it is) and its age. Pictures are the outlets' own, shown from their
 * addresses. A picture that does not load gives its place to the next headline; with fewer than
 * three pictures the section is left out.
 */

type Tile = Headline & { desk: string; deskName: string }

/*
 * Where each tile sits. Up to 1024px: the first across both columns, the others two by two below
 * it (one by one on the narrowest phones; with three: each across). From 1024px a mosaic on four columns: the first 2×2, four 1×1
 * beside it (with three: two wide ones stacked beside it).
 */
const FIRST = 'col-span-2 aspect-[4/3] sm:aspect-[16/9] lg:row-span-2 lg:aspect-auto'
const SMALL = 'max-[379px]:col-span-2 max-[379px]:aspect-[16/10] aspect-[2/3] sm:aspect-[4/3] lg:aspect-auto'
const WIDE = 'col-span-2 aspect-[16/9] lg:aspect-auto'

export function InPictures() {
  const tops = useDeskTops()
  const [params] = useSearchParams()
  const [broken, setBroken] = useState<string[]>([])

  const tiles = useMemo(() => {
    const desks = CATEGORIES.map((c) => ({ c, items: tops?.desks[c.id]?.items ?? [] })).filter((d) => d.items.length)
    // The desk open in "Every desk" shows its own headlines there, in full.
    const open = params.get('desk') ?? desks[0]?.c.id
    const out: Tile[] = []
    const seen = new Set<string>()
    for (let round = 0; round < 3; round++)
      for (const d of desks) {
        const h = d.items[round]
        if (!h || d.c.id === open || !h.image || seen.has(h.id) || broken.includes(h.id) || isShown(h.id)) continue
        seen.add(h.id)
        out.push({ ...h, desk: d.c.id, deskName: d.c.name })
      }
    return out.length >= 5 ? out.slice(0, 5) : out.length >= 3 ? out.slice(0, 3) : []
  }, [tops, broken, params])

  const ids = tiles.map((t) => t.id).join(',')
  useEffect(() => markShown(ids.split(',')), [ids])
  if (!tiles.length) return null
  const newest = Object.values(tops?.desks ?? {}).map((d) => d.fetchedAt).filter(Boolean).sort().at(-1) ?? null

  return (
    <section aria-labelledby="in-pictures" className="bg-ink py-9 text-white lg:py-12">
      <Container>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 lg:mb-6">
          <div className="min-w-0">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-signal" />
            <h2 id="in-pictures" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">In pictures</h2>
            <p className="mt-1.5 max-w-[60ch] text-[14.5px] text-mirror">{`The newest picture from each desk. Other outlets’ headlines and pictures, not MirrorActu reporting${newest ? `; updated ${ago(newest)}` : ''}.`}</p>
          </div>
          <TextLink to="/for-you" className="text-[14.5px] text-white">See the whole timeline</TextLink>
        </div>
        <ul className={twMerge('grid grid-cols-2 gap-2.5 md:gap-3 lg:grid-cols-4', tiles.length === 5 ? 'lg:auto-rows-[clamp(190px,17vw,250px)]' : 'lg:auto-rows-[clamp(160px,15vw,220px)]')}>
          {tiles.map((t, i) => (
            <li key={t.id} className={twMerge('min-w-0', i === 0 ? FIRST : tiles.length === 3 ? WIDE : SMALL)}>
              <PictureTile t={t} big={i === 0} onFail={() => setBroken((b) => [...b, t.id])} />
            </li>
          ))}
        </ul>
      </Container>
    </section>
  )
}

function PictureTile({ t, big, onFail }: { t: Tile; big: boolean; onFail: () => void }) {
  return (
    <Link to={newsPath(t.id)} data-track="pictures:open" lang={t.lang ?? undefined} className="group relative block size-full overflow-hidden rounded-[var(--radius-media)] bg-ink-2 focus-visible:outline-offset-2">
      <img
        src={t.image!}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={onFail}
        className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-[var(--ease-out-strong)] motion-safe:group-hover:scale-[1.03]"
      />
      <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(to_top,rgb(14_20_36/0.94)_0%,rgb(14_20_36/0.72)_34%,rgb(14_20_36/0)_68%)]" />
      <span className="absolute left-2 top-2 max-w-[calc(100%-16px)] truncate rounded-[3px] bg-ink/70 px-1.5 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm" translate="no">{`Image: ${t.source.name ?? 'the outlet'}`}</span>
      <span className={twMerge('absolute inset-x-0 bottom-0 block', big ? 'p-4 sm:p-6' : 'p-3 sm:p-3.5')}>
        <span className="block text-[12.5px] font-semibold text-signal">{t.deskName}</span>
        <span className={twMerge('mt-1 block font-bold tracking-[-0.02em] text-white', big ? 'line-clamp-3 max-w-[24ch] text-[22px] leading-[1.1] sm:text-[clamp(24px,2.3vw,34px)] sm:leading-[1.05]' : 'line-clamp-5 text-[15px] leading-[1.2] sm:line-clamp-3 sm:text-[17px] lg:text-[16.5px]')}>
          <Hl>{t.title}</Hl>
        </span>
        <span className="mt-2 flex min-w-0 items-center gap-1.5 text-[12.5px] text-mirror-light">
          <OutletIcon h={t} size={14} dark />
          <span className="truncate" translate="no">{t.source.name ?? 'Another outlet'}</span>
          {t.publishedAt && <time dateTime={t.publishedAt} className="flex-none tabular-nums text-mirror">{shortAgo(t.publishedAt)}</time>}
        </span>
      </span>
    </Link>
  )
}
