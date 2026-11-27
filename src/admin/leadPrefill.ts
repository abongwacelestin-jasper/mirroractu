/**
 * "Start a story" from a news lead (see leads.tsx). Only where the lead came from travels to the
 * new-story form: its link as a source entry, the source's name and date, and the suggested desk
 * and countries. Never the lead's title or text: a story started from a lead is reported again
 * from scratch, in our own words.
 */
import { CATEGORIES, CategoryId } from '@/data'

export type LeadForStory = { id: number; link: string; source_name: string | null; published_at: string | null; found_at: string; desk: string; countries: string[] }

/** The query string that opens the new-story form from a lead. */
export function leadStoryQuery(lead: LeadForStory) {
  const p = new URLSearchParams({ new: '1', lead: String(lead.id), srcLink: lead.link })
  if (lead.source_name) p.set('srcName', lead.source_name)
  p.set('srcDate', (lead.published_at ?? lead.found_at).slice(0, 10))
  if (CATEGORIES.some((c) => c.id === lead.desk)) p.set('desk', lead.desk)
  if (lead.countries.length) p.set('countries', lead.countries.slice(0, 12).join(','))
  return p.toString()
}

export type StoryPrefill = { cats: CategoryId[]; desk: string; countries: string[]; src: string[][] }

/** What the new-story form starts with when opened from a lead, or null. */
export function prefillFromLead(params: URLSearchParams): StoryPrefill | null {
  if (!params.get('lead')) return null
  const link = params.get('srcLink') ?? ''
  if (!/^https?:\/\//i.test(link)) return null
  const cat = CATEGORIES.find((c) => c.id === params.get('desk'))
  const name = (params.get('srcName') ?? '').slice(0, 60)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.get('srcDate') ?? '') ? new Date(`${params.get('srcDate')}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''
  const countries = (params.get('countries') ?? '').split(',').filter((c) => /^[A-Z]{2}$/.test(c))
  return {
    cats: cat ? [cat.id] : ['world'],
    desk: cat ? `${cat.name} desk` : 'World desk',
    countries,
    src: [['First reported by', [name || 'Another outlet', date].filter(Boolean).join(', ').slice(0, 200), link.slice(0, 500)], ['', '', ''], ['', '', '']],
  }
}
