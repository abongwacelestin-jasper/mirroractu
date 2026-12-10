/**
 * "5 min ago", "3 h ago", "2 d ago", then the date. Its own module so pages that only show a
 * comment's age (the front page's discussions) do not download the whole comments section.
 */
export const timeAgo = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  if (m < 7 * 1440) return `${Math.round(m / 1440)} d ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
