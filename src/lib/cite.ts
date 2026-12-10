/**
 * Citations: one description of a work, written out in the styles researchers use (APA 7, MLA 9,
 * Chicago notes-bibliography and author-date, Harvard, IEEE, Vancouver) and in the files reference
 * managers read (BibTeX, RIS, CSL-JSON), plus the COinS string Zotero detects in a page.
 *
 * No dependencies and no browser APIs: the site's Cite dialog uses it, server/src/seo.ts reads the
 * same names for the reference-manager tags in <head>, and server/src/headlines/check.ts tests it.
 *
 * A headline from another outlet is cited as the ORIGINAL article (the outlet's title, bylines,
 * date and address), never as our page; our address can be added as a note ("Found via MirrorActu").
 */

/** A person (family and given names) or a group, cited as written ("Bangkok Post"). */
export type Name = { family: string; given?: string } | { literal: string }

export type Work = {
  title: string
  authors: Name[]
  /** The website or publication: "Bangkok Post", "MirrorActu". */
  site: string
  publisher?: string
  /** ISO date or date-time. Null: no date (n.d.). */
  published: string | null
  updated?: string | null
  url: string
  /** yyyy-mm-dd */
  accessed: string
  version?: number | null
  note?: string | null
  lang?: string | null
  /** For BibTeX keys and CSL ids. */
  id: string
}

export type StyleId = 'apa' | 'mla' | 'chicago-note' | 'chicago-bib' | 'chicago-ad' | 'harvard' | 'ieee' | 'vancouver'
export type FileId = 'bibtex' | 'ris' | 'csl'

export const STYLES: { id: StyleId; name: string; edition: string }[] = [
  { id: 'apa', name: 'APA', edition: '7th edition' },
  { id: 'mla', name: 'MLA', edition: '9th edition' },
  { id: 'chicago-bib', name: 'Chicago', edition: 'Notes and bibliography, bibliography entry' },
  { id: 'chicago-note', name: 'Chicago note', edition: 'Notes and bibliography, first note' },
  { id: 'chicago-ad', name: 'Chicago author-date', edition: '17th edition' },
  { id: 'harvard', name: 'Harvard', edition: 'Cite Them Right' },
  { id: 'ieee', name: 'IEEE', edition: 'Online sources' },
  { id: 'vancouver', name: 'Vancouver', edition: 'NLM / ICMJE' },
]
export const FILES: { id: FileId; name: string; ext: string; mime: string }[] = [
  { id: 'bibtex', name: 'BibTeX', ext: 'bib', mime: 'application/x-bibtex' },
  { id: 'ris', name: 'RIS', ext: 'ris', mime: 'application/x-research-info-systems' },
  { id: 'csl', name: 'CSL-JSON', ext: 'json', mime: 'application/vnd.citationstyles.csl+json' },
]

/* ---------- Names ---------- */

const PARTICLES = new Set(['van', 'von', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'dos', 'das', 'du', 'la', 'le', 'ter', 'ten', 'bin', 'ibn', 'al', 'el', 'af', 'zu'])
const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv)$/i

/**
 * A byline as a name: "Jane Q. Doe", "Doe, Jane", "Ludwig van Beethoven". A single word, or
 * anything that looks like an organisation, stays a group name.
 */
export function parseName(raw: string): Name {
  const s = raw.replace(/\s+/g, ' ').trim()
  if (!s) return { literal: '' }
  if (/\b(news|agency|press|staff|desk|reporters?|correspondents?|editors?|team|bureau|ltd|inc|times|post|reuters|afp|ap)\b/i.test(s) && !s.includes(',')) return { literal: s }
  if (s.includes(',')) {
    const [family, given] = s.split(',').map((x) => x.trim())
    if (family && given && !SUFFIX.test(given)) return { family, given }
  }
  const parts = s.split(' ')
  if (parts.length === 1) return { literal: s }
  let end = parts.length - 1
  if (SUFFIX.test(parts[end]) && end > 1) end--
  let start = end
  while (start - 1 > 0 && PARTICLES.has(parts[start - 1].toLowerCase())) start--
  return { family: parts.slice(start).join(' '), given: parts.slice(0, start).join(' ') }
}

const isGroup = (n: Name): n is { literal: string } => 'literal' in n
const familyOf = (n: Name) => (isGroup(n) ? n.literal : n.family)
/** "Jean-Paul Quentin" → ["J.-P.", "Q."] */
const initialsOf = (given: string | undefined) =>
  (given ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((g) => g.split('-').map((p) => (p.replace(/\.$/, '').length === 1 && p.endsWith('.') ? p : `${[...p][0]?.toUpperCase() ?? ''}.`)).join('-'))
const listJoin = (items: string[], and: string, serial = true) =>
  items.length <= 1 ? (items[0] ?? '') : items.length === 2 ? `${items[0]} ${and} ${items[1]}` : `${items.slice(0, -1).join(', ')}${serial ? ',' : ''} ${and} ${items[items.length - 1]}`

/* ---------- Dates ---------- */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MLA_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.']
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const IEEE_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.']

/** Year, month (1–12) and day of an ISO date or date-time, in UTC. Null for no date. */
export function dateParts(iso: string | null | undefined): [number, number, number] | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(iso)
  return Number.isFinite(t.getTime()) ? [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()] : null
}
const pad = (n: number) => String(n).padStart(2, '0')
const sentence = (s: string) => (/[.?!…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)
/** A title inside quotation marks with the punctuation that follows it inside too (US styles). */
const quoted = (title: string, after: '.' | ',') => (/[?!]$/.test(title) ? `“${title}”` : `“${title.replace(/[.…]$/, '')}${after}”`)
const bareUrl = (u: string) => u.replace(/^https?:\/\//, '')
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/* ---------- Styles ---------- */

function apa(w: Work) {
  const names = w.authors.map((n) => (isGroup(n) ? n.literal : `${n.family}, ${initialsOf(n.given).join(' ')}`.trim().replace(/,$/, '')))
  const authorList = names.length > 20 ? `${names.slice(0, 19).join(', ')}, . . . ${names[names.length - 1]}` : names.length > 1 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : names[0]
  const d = dateParts(w.published)
  const date = d ? `(${d[0]}, ${MONTHS[d[1] - 1]} ${d[2]})` : '(n.d.)'
  const groupIsSite = w.authors.length === 1 && isGroup(w.authors[0]) && sameName(w.authors[0].literal, w.site)
  const title = sentence(w.title)
  const retrieved = d ? '' : `Retrieved ${longDate(w.accessed, 'mdy')}, from `
  if (!authorList) return `${title} ${date}. ${w.site}. ${retrieved}${w.url}`
  return `${sentence(authorList)} ${date}. ${title} ${groupIsSite ? '' : `${w.site}. `}${retrieved}${w.url}`
}

function longDate(iso: string | null | undefined, order: 'mdy' | 'dmy' | 'mla' | 'ieee' | 'van') {
  const d = dateParts(iso)
  if (!d) return ''
  const [y, m, day] = d
  if (order === 'mdy') return `${MONTHS[m - 1]} ${day}, ${y}`
  if (order === 'dmy') return `${day} ${MONTHS[m - 1]} ${y}`
  if (order === 'mla') return `${day} ${MLA_MONTHS[m - 1]} ${y}`
  if (order === 'ieee') return `${IEEE_MONTHS[m - 1]} ${day}, ${y}`
  return `${y} ${SHORT[m - 1]} ${day}`
}

function mla(w: Work) {
  const a = w.authors
  const first = a[0]
  const firstName = first ? (isGroup(first) ? first.literal : `${first.family}, ${first.given ?? ''}`.trim().replace(/,$/, '')) : ''
  const second = a[1] ? (isGroup(a[1]) ? a[1].literal : `${a[1].given ?? ''} ${a[1].family}`.trim()) : ''
  const groupIsSite = a.length === 1 && isGroup(a[0]) && sameName(a[0].literal, w.site)
  const author = !first || groupIsSite ? '' : a.length === 1 ? firstName : a.length === 2 ? `${firstName}, and ${second}` : `${firstName}, et al`
  const date = longDate(w.published, 'mla')
  const parts = [author ? sentence(author) : '', quoted(w.title, '.'), `${w.site},${date ? ` ${date},` : ''} ${bareUrl(w.url)}.`, `Accessed ${longDate(w.accessed, 'mla')}.`]
  return parts.filter(Boolean).join(' ')
}

function chicagoNames(a: Name[], invertFirst: boolean) {
  const shown = a.length > 10 ? a.slice(0, 7) : a
  const names = shown.map((n, i) => (isGroup(n) ? n.literal : i === 0 && invertFirst ? `${n.family}, ${n.given ?? ''}`.trim().replace(/,$/, '') : `${n.given ?? ''} ${n.family}`.trim()))
  return a.length > 10 ? `${names.join(', ')}, et al` : listJoin(names, 'and')
}

function chicagoBib(w: Work) {
  const groupIsSite = w.authors.length === 1 && isGroup(w.authors[0]) && sameName(w.authors[0].literal, w.site)
  const author = w.authors.length ? chicagoNames(w.authors, true) : ''
  const date = longDate(w.published, 'mdy')
  const lead = author ? `${sentence(author)} ` : ''
  const site = groupIsSite ? '' : `${w.site}, `
  const when = date ? `${date}. ` : `Accessed ${longDate(w.accessed, 'mdy')}. `
  return `${lead}${quoted(w.title, '.')} ${site}${when}${w.url}.`.replace(', Accessed', '. Accessed')
}

function chicagoNote(w: Work) {
  const author = w.authors.length ? (w.authors.length > 3 ? `${chicagoNames([w.authors[0]], false)} et al.` : chicagoNames(w.authors, false)) : ''
  const groupIsSite = w.authors.length === 1 && isGroup(w.authors[0]) && sameName(w.authors[0].literal, w.site)
  const date = longDate(w.published, 'mdy')
  const rest = [groupIsSite ? '' : w.site, date || `accessed ${longDate(w.accessed, 'mdy')}`, w.url].filter(Boolean)
  // The title carries its own comma, inside the quotation marks.
  return `1. ${author && !groupIsSite ? `${author}, ` : ''}${quoted(w.title, ',')} ${rest.join(', ')}.`
}

function chicagoAuthorDate(w: Work) {
  const d = dateParts(w.published)
  const author = w.authors.length ? chicagoNames(w.authors, true) : w.site
  const groupIsSite = w.authors.length === 1 && isGroup(w.authors[0]) && sameName(w.authors[0].literal, w.site)
  const site = groupIsSite ? '' : `${w.site}, `
  const when = d ? `${MONTHS[d[1] - 1]} ${d[2]}, ${d[0]}. ` : `Accessed ${longDate(w.accessed, 'mdy')}. `
  return `${sentence(author)} ${d ? `${d[0]}.` : 'n.d.'} ${quoted(w.title, '.')} ${site}${when}${w.url}.`.replace(', Accessed', '. Accessed')
}

function harvard(w: Work) {
  const names = w.authors.map((n) => (isGroup(n) ? n.literal : `${n.family}, ${initialsOf(n.given).join('')}`.replace(/,\s*$/, '')))
  const author = names.length > 3 ? `${names[0]} et al.` : listJoin(names, 'and', false)
  const d = dateParts(w.published)
  const groupIsSite = w.authors.length === 1 && isGroup(w.authors[0]) && sameName(w.authors[0].literal, w.site)
  const day = d ? `, ${d[2]} ${MONTHS[d[1] - 1]}` : ''
  const lead = author ? `${author} (${d ? d[0] : 'no date'})` : `${w.site} (${d ? d[0] : 'no date'})`
  const site = groupIsSite || !author ? '' : `, ${w.site}`
  return `${lead} ‘${w.title.replace(/[.]$/, '')}’${site}${day}. Available at: ${w.url} (Accessed: ${longDate(w.accessed, 'dmy')}).`
}

function ieee(w: Work) {
  const names = w.authors.map((n) => (isGroup(n) ? n.literal : `${initialsOf(n.given).join(' ')} ${n.family}`.trim()))
  const author = names.length > 6 ? `${names[0]} et al.` : listJoin(names, 'and', names.length > 2)
  const date = longDate(w.published, 'ieee')
  return `[1] ${author ? `${author}, ` : ''}${quoted(w.title, ',')} ${w.site}${date ? `, ${date}` : ''}. [Online]. Available: ${w.url}. [Accessed: ${longDate(w.accessed, 'ieee')}].`
}

/** Vancouver drops accents only where the reference manager asks; we keep names as written. */
function vancouver(w: Work) {
  const names = w.authors.map((n) => (isGroup(n) ? n.literal : `${n.family} ${initialsOf(n.given).join('').replace(/[.-]/g, '')}`.trim()))
  const author = names.length > 6 ? `${names.slice(0, 6).join(', ')}, et al.` : names.join(', ')
  const date = longDate(w.published, 'van')
  const updated = w.updated && w.updated.slice(0, 10) !== (w.published ?? '').slice(0, 10) ? `updated ${longDate(w.updated, 'van')}; ` : ''
  return `${author ? sentence(author) + ' ' : ''}${w.title.replace(/[.]$/, '')} [Internet]. ${w.site}; ${date || '[date unknown]'} [${updated}cited ${longDate(w.accessed, 'van')}]. Available from: ${w.url}`
}

export function formatStyle(style: StyleId, w: Work): string {
  const out =
    style === 'apa' ? apa(w)
    : style === 'mla' ? mla(w)
    : style === 'chicago-bib' ? chicagoBib(w)
    : style === 'chicago-note' ? chicagoNote(w)
    : style === 'chicago-ad' ? chicagoAuthorDate(w)
    : style === 'harvard' ? harvard(w)
    : style === 'ieee' ? ieee(w)
    : vancouver(w)
  // A note that ends in an address gets no full stop: it would be copied as part of the link.
  const extra = [w.version && w.version > 1 ? `Version ${w.version}.` : '', w.note ? (/https?:\/\/\S+$/.test(w.note) ? w.note : sentence(w.note)) : ''].filter(Boolean).join(' ')
  return extra ? `${out} ${extra}` : out
}

/* ---------- Files ---------- */

/** Text safe inside a BibTeX field: LaTeX's special characters escaped, braces balanced. */
export function bibEscape(s: string): string {
  return s
    .replace(/\\/g, '\u0000')
    .replace(/([{}])/g, '\\$1')
    .replace(/\u0000/g, '\\textbackslash{}')
    .replace(/([&%$#_])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
}
const bibUrl = (u: string) => u.replace(/([%#{}\\])/g, '\\$1')
const asciiKey = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '').toLowerCase()

/** BibTeX/biblatex: @online with url and urldate (and year/month so plain BibTeX styles work too). */
export function bibtex(w: Work): string {
  const d = dateParts(w.published)
  const first = w.authors[0] ? familyOf(w.authors[0]) : w.site
  const titleWord = w.title.split(/\s+/).map(asciiKey).find((x) => x.length > 3) ?? 'item'
  const key = `${asciiKey(first).slice(0, 20) || 'anon'}${d ? d[0] : 'nd'}${titleWord.slice(0, 15)}`
  const author = w.authors.map((n) => (isGroup(n) ? `{${bibEscape(n.literal)}}` : `${bibEscape(n.family)}, ${bibEscape(n.given ?? '')}`.replace(/, $/, ''))).join(' and ')
  const fields: [string, string | null][] = [
    ['author', author || null],
    ['title', `{${bibEscape(w.title)}}`],
    ['organization', bibEscape(w.site)],
    ['publisher', w.publisher && !sameName(w.publisher, w.site) ? bibEscape(w.publisher) : null],
    ['date', d ? `${d[0]}-${pad(d[1])}-${pad(d[2])}` : null],
    ['year', d ? String(d[0]) : null],
    ['month', d ? SHORT[d[1] - 1].toLowerCase() : null],
    ['url', bibUrl(w.url)],
    ['urldate', w.accessed],
    ['version', w.version && w.version > 1 ? String(w.version) : null],
    ['langid', w.lang ? bibEscape(w.lang) : null],
    ['note', w.note ? bibEscape(w.note) : null],
  ]
  const body = fields.filter(([, v]) => v).map(([k, v]) => `  ${k.padEnd(12)} = ${k === 'month' ? v : `{${v}}`}`)
  return `@online{${key},\n${body.join(',\n')}\n}\n`
}

/** RIS: one "TAG  - value" per line (CRLF), ending with "ER  - ". */
export function ris(w: Work): string {
  const d = dateParts(w.published)
  const a = dateParts(w.accessed)
  const lines: [string, string][] = [['TY', 'NEWS']]
  for (const n of w.authors) lines.push(['AU', isGroup(n) ? n.literal : `${n.family}, ${n.given ?? ''}`.replace(/, $/, '')])
  lines.push(['TI', w.title], ['T2', w.site])
  if (w.publisher) lines.push(['PB', w.publisher])
  if (d) lines.push(['PY', String(d[0])], ['DA', `${d[0]}/${pad(d[1])}/${pad(d[2])}/`])
  lines.push(['UR', w.url])
  if (a) lines.push(['Y2', `${a[0]}/${pad(a[1])}/${pad(a[2])}/`])
  if (w.version && w.version > 1) lines.push(['ET', `Version ${w.version}`])
  if (w.lang) lines.push(['LA', w.lang])
  if (w.note) lines.push(['N1', w.note])
  lines.push(['ER', ''])
  // Every line is "XX  - value"; the closing "ER  - " keeps its trailing space, as the format specifies.
  return lines.map(([k, v]) => `${k}  - ${v.replace(/[\r\n]+/g, ' ').trim()}`).join('\r\n') + '\r\n'
}

/** CSL-JSON (an array with one item), as Zotero, Mendeley and pandoc read it. */
export function cslJson(w: Work): string {
  const d = dateParts(w.published)
  const a = dateParts(w.accessed)
  const item: Record<string, unknown> = {
    id: w.id,
    type: 'article-newspaper',
    title: w.title,
    author: w.authors.map((n) => (isGroup(n) ? { literal: n.literal } : { family: n.family, ...(n.given ? { given: n.given } : {}) })),
    'container-title': w.site,
    ...(w.publisher ? { publisher: w.publisher } : {}),
    ...(d ? { issued: { 'date-parts': [d] } } : {}),
    ...(a ? { accessed: { 'date-parts': [a] } } : {}),
    URL: w.url,
    ...(w.version && w.version > 1 ? { version: String(w.version) } : {}),
    ...(w.lang ? { language: w.lang } : {}),
    ...(w.note ? { note: w.note } : {}),
  }
  return JSON.stringify([item], null, 2) + '\n'
}

export function formatFile(file: FileId, w: Work): string {
  return file === 'bibtex' ? bibtex(w) : file === 'ris' ? ris(w) : cslJson(w)
}

/* ---------- In the page ---------- */

/** The title attribute of a COinS span (class "Z3988"): Zotero's connector offers to save the item. */
export function coins(w: Work): string {
  const d = dateParts(w.published)
  const p: [string, string][] = [
    ['ctx_ver', 'Z39.88-2004'],
    ['rft_val_fmt', 'info:ofi/fmt:kev:mtx:journal'],
    ['rft.genre', 'article'],
    ['rft.atitle', w.title],
    ['rft.jtitle', w.site],
    ...(d ? ([['rft.date', `${d[0]}-${pad(d[1])}-${pad(d[2])}`]] as [string, string][]) : []),
    ...w.authors.map((n): [string, string] => (isGroup(n) ? ['rft.aucorp', n.literal] : ['rft.au', `${n.given ?? ''} ${n.family}`.trim()])),
    ...(w.publisher ? ([['rft.pub', w.publisher]] as [string, string][]) : []),
    ['rft_id', w.url],
  ]
  return p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
}

/** Today as yyyy-mm-dd, in the reader's own calendar. */
export const today = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

/** Highwire Press date: yyyy/mm/dd. */
export const highwireDate = (iso: string | null | undefined) => {
  const d = dateParts(iso)
  return d ? `${d[0]}/${pad(d[1])}/${pad(d[2])}` : ''
}
