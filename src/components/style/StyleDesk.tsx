import React from 'react'

import { ArchiveShelf } from '@/components/style/ArchiveShelf'
import { IngredientShelf } from '@/components/style/IngredientShelf'
import { ProductLookup } from '@/components/style/ProductLookup'
import { isStyleDesk } from '@/live/styleApi'

/*
 * What the Lifestyle, Fashion and Beauty desks have beyond their headlines, from open sources,
 * each section under its source's credit. Two places on a desk page (src/pages/SectionPage.tsx):
 *
 *   slot="top"    under the desk's header, above its headlines
 *                   Fashion, Lifestyle   From the archive (The Met's Open Access collection)
 *                   Beauty               In the bottle (Open Beauty Facts, Wikipedia)
 *   slot="foot"   under the desk's headlines
 *                   Beauty               Check a label (Open Beauty Facts), then From the archive
 *
 * Every section leaves itself out when its source has nothing, so any other desk, or a day when
 * a source is down, renders nothing here at all.
 */
export function StyleDesk({ desk, slot }: { desk: string; slot: 'top' | 'foot' }) {
  if (!isStyleDesk(desk)) return null
  if (slot === 'top') return desk === 'beauty' ? <IngredientShelf /> : <ArchiveShelf desk={desk} />
  return desk === 'beauty' ? (
    <>
      <ProductLookup />
      <ArchiveShelf desk="beauty" className="border-t" />
    </>
  ) : null
}
