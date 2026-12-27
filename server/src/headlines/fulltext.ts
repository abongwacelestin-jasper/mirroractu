/**
 * Which domains may be listed in HEADLINES_FULL_TEXT_SOURCES (outlets whose articles may be shown
 * in full). No imports, so config.ts can use it as the server starts.
 *
 * An entry stands for one outlet that gave its permission, and covers its subdomains. So an entry
 * must never be an address that many unrelated publishers share: a public suffix ("co.uk", "com.ng")
 * or a hosting platform ("substack.com", "blogspot.com") would republish everyone under it.
 * One publisher's own address on such a platform ("someone.substack.com") is fine.
 */

/** Second-level labels that, before a two-letter country code, make a public suffix: co.uk, com.ng, org.za, ac.ke… */
const SUFFIX_LABELS = new Set('co com org net gov ac edu or ne go mil info nom sch gob gouv press biz ltd plc me web mobi'.split(' '))

/** Platforms where each subdomain (or path) is a different publisher, and aggregators that carry everyone's articles. */
export const SHARED_HOSTS = new Set(
  `substack.com blogspot.com wordpress.com medium.com tumblr.com ghost.io wixsite.com weebly.com squarespace.com webflow.io
   github.io gitlab.io pages.dev netlify.app vercel.app herokuapp.com web.app firebaseapp.com appspot.com azurewebsites.net
   cloudfront.net amazonaws.com workers.dev onrender.com fly.dev railway.app glitch.me neocities.org
   blogger.com typepad.com livejournal.com over-blog.com hatenablog.com jimdofree.com site123.me strikingly.com
   notion.site beehiiv.com buttondown.email mailchi.mp linktr.ee carrd.co bearblog.dev write.as telegra.ph hashnode.dev dev.to
   msn.com yahoo.com news.yahoo.com news.google.com google.com flipboard.com smartnews.com newsbreak.com apple.news
   linkedin.com facebook.com x.com twitter.com reddit.com youtube.com instagram.com tiktok.com threads.net quora.com
   allafrica.com pressreader.com prnewswire.com globenewswire.com businesswire.com einpresswire.com apo-opa.com africa-newsroom.com`
    .split(/\s+/)
    .filter(Boolean)
)

/** A listed domain as it is compared: lower case, no scheme, no www, no path. */
export const normaliseDomain = (entry: string) => entry.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#:].*$/, '').replace(/\.$/, '')

/** Why an entry cannot be listed, or null when it can. */
export function fullTextDomainProblem(entry: string): string | null {
  const d = normaliseDomain(entry)
  if (!d) return 'empty'
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return 'not a domain name (write it like "example.com")'
  if (/^\d+(\.\d+){3}$/.test(d)) return 'an IP address, not an outlet’s domain'
  const labels = d.split('.')
  if (labels.length === 2 && labels[1].length === 2 && SUFFIX_LABELS.has(labels[0])) return 'a public suffix shared by every site under it, not one outlet'
  if (SHARED_HOSTS.has(d)) return 'a platform or aggregator that carries many publishers, not one outlet (list the outlet’s own address, such as "name.substack.com")'
  return null
}

/** The entries of HEADLINES_FULL_TEXT_SOURCES, sorted into the ones that stand and the ones refused (with why). */
export function fullTextDomains(value: string | undefined): { allowed: string[]; refused: { entry: string; why: string }[] } {
  const allowed: string[] = []
  const refused: { entry: string; why: string }[] = []
  for (const raw of (value ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const why = fullTextDomainProblem(raw)
    if (why) refused.push({ entry: raw.slice(0, 80), why })
    else if (!allowed.includes(normaliseDomain(raw))) allowed.push(normaliseDomain(raw))
  }
  return { allowed: allowed.slice(0, 200), refused }
}
