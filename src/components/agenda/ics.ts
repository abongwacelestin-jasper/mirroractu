/**
 * "Add to calendar": one entry as an iCalendar file (.ics, RFC 5545), built in the browser and
 * handed over as a download. Nothing is sent anywhere. Timed entries are written in UTC, so the
 * reader's calendar shows them in its own time zone; all-day entries carry the date alone.
 */
import type { Entry } from './model'

const pad = (n: number) => String(n).padStart(2, '0')
const utc = (ms: number) => {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}
const dateOnly = (key: string, addDays = 0) => {
  const [y, m, d] = key.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + addDays))
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`
}
const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
/** Lines are at most 75 octets; longer ones continue on the next line after a space. */
function fold(line: string) {
  const enc = new TextEncoder()
  const out: string[] = []
  let cur = ''
  let size = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ''
      size = 0
    }
    cur += ch
    size += n
  }
  out.push(cur)
  return out.join('\r\n ')
}

export function icsFor(e: Entry, origin: string): string | null {
  if (!e.ics) return null
  const url = e.to ? `${origin}${e.to}` : e.href
  const description = [e.ics.description, `Source: ${e.source.name}.`, url].filter(Boolean).join('\n')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MirrorActu//Coming up//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.id.replace(/[^\w.:-]/g, '-')}@mirroractu`,
    `DTSTAMP:${utc(Date.now())}`,
    ...(e.allDay ? [`DTSTART;VALUE=DATE:${dateOnly(e.day)}`, `DTEND;VALUE=DATE:${dateOnly(e.day, 1)}`] : [`DTSTART:${utc(e.at)}`, ...(e.ics.minutes ? [`DTEND:${utc(e.at + e.ics.minutes * 60_000)}`] : [])]),
    `SUMMARY:${text(e.kind === 'sport' ? `${e.title} (${e.group?.name ?? e.label})` : e.title)}`,
    `DESCRIPTION:${text(description)}`,
    ...(url ? [`URL:${url}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function downloadIcs(e: Entry) {
  const body = icsFor(e, window.location.origin)
  if (!body) return false
  const blob = new Blob([body], { type: 'text/calendar;charset=utf-8' })
  const href = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = href
  a.download = `${e.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'mirroractu'}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  return true
}
