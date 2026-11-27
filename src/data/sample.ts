/**
 * Demo mode only: put the bundled sample edition (snapshot.ts) on screen. main.tsx imports
 * this module only behind the DEMO flag (lib/demo.ts), so a production build leaves it, and
 * the sample stories with it, out of the bundle. The site labels it "Sample data".
 */
import * as raw from '@/data/snapshot'
import { Story, hydrate } from '@/data'
import type { TrendTopic } from '@/data/trends'

export function loadSample(): TrendTopic[] {
  const s = raw as any
  hydrate(
    {
      stories: s.S as Story[],
      viz: s.V,
      agenda: s.AGENDA,
      keyFigures: s.KEY,
      epl: s.EPL,
      nba: s.NBA,
      searchTopics: s.TOPICS,
      brief: s.BRIEF,
      frontPage: s.FRONT_PAGE,
    },
    'sample'
  )
  return s.TREND_TOPICS as TrendTopic[]
}
