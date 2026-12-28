/**
 * What a publisher's own page says ABOUT its article, for the headline's page (/news/<id>).
 *
 * Read once when a page is first opened, then at most daily (headline_meta). Only metadata from
 * the <head> and the JSON-LD: bylines, section, tags, site name, times, picture, the publisher's
 * own preview summary (og:description, at most 500 characters), canonical address, language and a
 * declared paywall (isAccessibleForFree). The article's words are counted for "N min read" and
 * thrown away: the article's text is never stored, returned or logged. `parseMeta` returns only
 * the fields below; check.ts proves that a page's body never comes out of it.
 *
 * Polite and safe:
 *   - http(s) on ports 80/443 only. Every address a name resolves to must be public (no private,
 *     loopback, link-local, metadata or reserved ranges), checked again on every redirect (3 at
 *     most) and at connection time, so a name cannot switch to an internal address in between.
 *   - 5 seconds, 1.5 MB at most. An honest User-Agent (NEWS_DETAILS_USER_AGENT).
 *   - robots.txt is obeyed for the article's path (kept a day per site; a site whose robots.txt
 *     cannot be read is left alone, as RFC 9309 says).
 *   - One request a second from this instance, one per site every 10 seconds, and at most
 *     NEWS_DETAILS_BUDGET a day across instances (headline_fetch_usage).
 *   - A failure leaves GNews's data as it is.
 */
import { lookup as dnsLookup } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import zlib from 'node:zlib'

import { config } from '../config'
import { one, q } from '../db'

export const MAX_BYTES = 1_500_000
export const TIMEOUT_MS = 5000
export const MAX_REDIRECTS = 3
const ROBOTS_MAX = 300_000
const HOST_GAP_MS = 10_000
const GLOBAL_GAP_MS = 1000
const DAY_S = 86400

/* ---------- Addresses ---------- */

const v4 = (ip: string) => ip.split('.').map(Number)

/** True for any address we must never connect to: private, loopback, link-local, metadata, reserved. */
export function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) {
    const [a, b, c] = v4(ip)
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    )
  }
  if (kind === 6) {
    const s = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]
    // An IPv4 address inside IPv6 (::ffff:10.0.0.1, ::10.0.0.1, 64:ff9b::10.0.0.1): judge the IPv4 part.
    const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/)
    if (tail) return isPrivateIp(tail[1])
    const full = expand6(s)
    if (!full) return true
    const w = full.map((h) => parseInt(h, 16))
    if (w.every((x) => x === 0)) return true // ::
    if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return true // ::1
    if (w.slice(0, 5).every((x) => x === 0) && (w[5] === 0xffff || w[5] === 0)) return isPrivateIp(`${w[6] >> 8}.${w[6] & 255}.${w[7] >> 8}.${w[7] & 255}`) // mapped / compatible
    if (w[0] === 0x64 && w[1] === 0xff9b) return isPrivateIp(`${w[6] >> 8}.${w[6] & 255}.${w[7] >> 8}.${w[7] & 255}`) // NAT64
    if ((w[0] & 0xfe00) === 0xfc00) return true // fc00::/7 unique local (fd00:ec2::254 included)
    if ((w[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
    if ((w[0] & 0xffc0) === 0xfec0) return true // fec0::/10 site-local (old)
    if ((w[0] & 0xff00) === 0xff00) return true // multicast
    if (w[0] === 0x2001 && w[1] === 0x0db8) return true // documentation
    if (w[0] === 0x2001 && w[1] < 0x200) return true // 2001::/23 special purpose (Teredo, benchmarking…)
    if (w[0] === 0x2002) return true // 6to4 can carry any IPv4 address
    if (w[0] === 0x0100 && w[1] === 0 && w[2] === 0 && w[3] === 0) return true // discard
    return false
  }
  return true
}

function expand6(s: string): string[] | null {
  const parts = s.split('::')
  if (parts.length > 2) return null
  const head = parts[0] ? parts[0].split(':') : []
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : []
  const fill = 8 - head.length - tail.length
  if (parts.length === 1 && head.length !== 8) return null
  if (fill < 0) return null
  const all = [...head, ...Array(parts.length === 2 ? fill : 0).fill('0'), ...tail]
  return all.length === 8 && all.every((h) => /^[0-9a-f]{1,4}$/.test(h)) ? all : null
}

/**
 * Whether we may fetch this address at all (scheme, port, name). Exported for the check. The
 * addresses the name resolves to are checked separately, at connection time.
 */
export function urlAllowed(raw: string): URL | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.username || u.password) return null
  if (u.port && !((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80'))) return null
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || /\.(localhost|local|internal|intranet|lan|home|corp)$/.test(host) || !host.includes('.') && !isIP(host)) return null
  if (isIP(host) && isPrivateIp(host)) return null
  return u
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | { address: string; family: number }[], family?: number) => void
/** A DNS lookup that refuses names resolving to any private address. Used by every connection we open. */
export function safeLookup(hostname: string, options: any, cb: LookupCb) {
  if (typeof options === 'function') {
    cb = options
    options = {}
  }
  dnsLookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
    if (err) return cb(err, [])
    const list = addresses as unknown as { address: string; family: number }[]
    if (!list.length || list.some((a) => isPrivateIp(a.address))) {
      const e: NodeJS.ErrnoException = new Error(`Refused: ${hostname} resolves to a private address`)
      e.code = 'EPRIVATE'
      return cb(e, [])
    }
    if (options?.all) return cb(null, list)
    cb(null, list[0].address, list[0].family)
  })
}

/* ---------- One request ---------- */

export type Fetched = { status: number; url: string; contentType: string; body: string; truncated: boolean }

function once(u: URL, accept: string, maxBytes: number, deadline: number): Promise<{ status: number; location: string | null; contentType: string; body: string; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http
    const left = deadline - Date.now()
    if (left <= 0) return reject(new Error('timeout'))
    const req = lib.request(
      u,
      {
        method: 'GET',
        lookup: safeLookup as any,
        headers: { 'User-Agent': config.newsDetails.userAgent, Accept: accept, 'Accept-Encoding': 'gzip, deflate, br', 'Accept-Language': 'en, fr;q=0.8, *;q=0.5' },
        timeout: left,
        agent: false,
      },
      (res) => {
        const status = res.statusCode ?? 0
        const location = res.headers.location ?? null
        const contentType = String(res.headers['content-type'] ?? '')
        if (status >= 300 && status < 400) {
          res.resume()
          return resolve({ status, location, contentType, body: '', truncated: false })
        }
        const enc = String(res.headers['content-encoding'] ?? '').toLowerCase()
        let stream: NodeJS.ReadableStream = res
        if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip())
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate())
        else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress())
        const chunks: Buffer[] = []
        let size = 0
        let done = false
        const finish = (truncated: boolean) => {
          if (done) return
          done = true
          clearTimeout(timer)
          resolve({ status, location, contentType, body: Buffer.concat(chunks).toString('utf8'), truncated })
        }
        const timer = setTimeout(() => {
          req.destroy()
          finish(true)
        }, Math.max(1, deadline - Date.now()))
        stream.on('data', (c: Buffer) => {
          if (done) return
          size += c.length
          chunks.push(c)
          if (size >= maxBytes) {
            req.destroy()
            finish(true)
          }
        })
        stream.on('end', () => finish(false))
        stream.on('error', (e) => (size > 0 ? finish(true) : (clearTimeout(timer), done || reject(e))))
      }
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    // The idle timeout above restarts with every byte: a server trickling its headers could hold
    // the request far past the deadline. This one does not move.
    const overall = setTimeout(() => req.destroy(new Error('timeout')), left)
    req.on('close', () => clearTimeout(overall))
    req.on('error', reject)
    req.end()
  })
}

/** GET with the address checks above, following at most three redirects (each checked again). */
export async function safeGet(raw: string, opts: { accept?: string; maxBytes?: number; timeoutMs?: number } = {}): Promise<Fetched> {
  const deadline = Date.now() + (opts.timeoutMs ?? TIMEOUT_MS)
  let u = urlAllowed(raw)
  if (!u) throw new Error('Address not allowed')
  for (let hop = 0; ; hop++) {
    const r = await once(u, opts.accept ?? 'text/html,application/xhtml+xml', opts.maxBytes ?? MAX_BYTES, deadline)
    if (r.status >= 300 && r.status < 400 && r.location) {
      if (hop >= MAX_REDIRECTS) throw new Error('Too many redirects')
      const next = urlAllowed(new URL(r.location, u).toString())
      if (!next) throw new Error('Redirect to an address that is not allowed')
      u = next
      continue
    }
    return { status: r.status, url: u.toString(), contentType: r.contentType, body: r.body, truncated: r.truncated }
  }
}

/* ---------- robots.txt ---------- */

export type RobotRule = { allow: boolean; path: string }

/** The rules that apply to `agent` (our product token) in a robots.txt: its own group, else "*". Exported for the check. */
export function robotsRules(txt: string, agent: string): RobotRule[] {
  const token = agent.toLowerCase()
  const groups: { agents: string[]; rules: RobotRule[] }[] = []
  let current: { agents: string[]; rules: RobotRule[] } | null = null
  let lastWasAgent = false
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/)
    if (!m) continue
    const field = m[1].toLowerCase()
    const value = m[2].trim()
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else if (field === 'allow' || field === 'disallow') {
      lastWasAgent = false
      if (!current) continue
      if (field === 'disallow' && !value) continue // "Disallow:" with nothing: everything allowed
      current.rules.push({ allow: field === 'allow', path: value })
    } else {
      lastWasAgent = false
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)))
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'))
  return chosen.flatMap((g) => g.rules)
}

/**
 * Whether a robots.txt path pattern (`*` any run of characters, a final `$` the end) matches the
 * start of `path`. No regular expression: a site's "Disallow: /*a*a*a*a*a*b" made into one
 * backtracks for minutes on a long address. Greedy wildcard matching, linear in practice.
 * Exported for the check.
 */
export function ruleMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$')
  const p = (anchored ? pattern.slice(0, -1) : pattern).replace(/\*+/g, '*')
  let pi = 0
  let si = 0
  let star = -1
  let mark = 0
  while (si < path.length) {
    if (pi < p.length && p[pi] === '*') {
      star = pi++
      mark = si
    } else if (pi < p.length && p[pi] === path[si]) {
      pi++
      si++
    } else if (pi >= p.length && !anchored) {
      return true // the pattern is a prefix of what is left
    } else if (star >= 0) {
      pi = star + 1
      si = ++mark
    } else return false
  }
  while (pi < p.length && p[pi] === '*') pi++
  return pi >= p.length
}

/** Whether a path may be fetched under these rules: the longest matching rule wins; Allow wins a tie. Exported for the check. */
export function robotsAllows(rules: RobotRule[], path: string): boolean {
  let best: RobotRule | null = null
  for (const r of rules) {
    if (!ruleMatches(r.path.slice(0, 500), path)) continue
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r
  }
  return !best || best.allow
}

const productToken = () => (config.newsDetails.userAgent.split(/[\/\s]/)[0] || 'MirrorActu').toLowerCase()

/** The site's robots.txt rules for us, kept a day. Throws 'Budget' when today's requests are used up. */
export async function robotsFor(u: URL): Promise<RobotRule[] | 'allow' | 'deny'> {
  const host = u.host.toLowerCase()
  const row = await one<{ kind: string; rules: RobotRule[] }>(`SELECT kind, rules FROM publisher_robots WHERE host = $1 AND fetched_at > now() - interval '1 day'`, [host])
  if (row) return row.kind === 'rules' ? row.rules : (row.kind as 'allow' | 'deny')
  if (!(await spend('publisher'))) throw new Error('Budget')
  let kind: 'allow' | 'deny' | 'rules' = 'deny'
  let rules: RobotRule[] = []
  try {
    const r = await safeGet(`${u.protocol}//${u.host}/robots.txt`, { accept: 'text/plain', maxBytes: ROBOTS_MAX })
    // 4xx: no rules, everything allowed. 5xx or unreachable: assume everything is refused (RFC 9309).
    if (r.status >= 400 && r.status < 500) kind = 'allow'
    else if (r.status >= 200 && r.status < 300) {
      rules = robotsRules(r.body, productToken()).slice(0, 500)
      kind = 'rules'
    }
  } catch {
    kind = 'deny'
  }
  await q(
    `INSERT INTO publisher_robots (host, kind, rules, fetched_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (host) DO UPDATE SET kind = EXCLUDED.kind, rules = EXCLUDED.rules, fetched_at = now()`,
    [host, kind, JSON.stringify(rules)]
  )
  return kind === 'rules' ? rules : kind
}

/* ---------- Budgets and pace ---------- */

/** Count one request of `kind` against today's budget. False (and nothing counted) when the budget is used up. */
export async function spend(kind: 'publisher' | 'wikipedia'): Promise<boolean> {
  const budget = kind === 'publisher' ? config.newsDetails.budget : config.newsDetails.wikiBudget
  const r = await one<{ requests: number }>(
    `INSERT INTO headline_fetch_usage (day, kind, requests) VALUES (current_date, $1, 1)
     ON CONFLICT (day, kind) DO UPDATE SET requests = headline_fetch_usage.requests + 1 WHERE headline_fetch_usage.requests < $2
     RETURNING requests`,
    [kind, budget]
  )
  return !!r && r.requests <= budget
}

let lastGlobal = 0
const lastHost = new Map<string, number>()
/** Wait for this instance's one-a-second pace. False if the site was asked within the last 10 seconds. */
export async function pace(host: string): Promise<boolean> {
  if (Date.now() - (lastHost.get(host) ?? 0) < HOST_GAP_MS) return false
  lastHost.set(host, Date.now())
  if (lastHost.size > 5000) lastHost.clear()
  const wait = lastGlobal + GLOBAL_GAP_MS - Date.now()
  lastGlobal = Math.max(Date.now(), lastGlobal + GLOBAL_GAP_MS)
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  return true
}

/* ---------- Reading the page ---------- */

export type PublisherMeta = {
  authors: string[]
  section: string | null
  keywords: string[]
  siteName: string | null
  publishedAt: string | null
  modifiedAt: string | null
  image: string | null
  description: string | null
  canonical: string | null
  lang: string | null
  /** As declared by the publisher (isAccessibleForFree). False: paywalled. Null: not declared. */
  free: boolean | null
  /** Words in the article: a count only. */
  words: number | null
}
/** Every field parseMeta may return, and nothing else. */
export const META_FIELDS = ['authors', 'section', 'keywords', 'siteName', 'publishedAt', 'modifiedAt', 'image', 'description', 'canonical', 'lang', 'free', 'words'] as const
export const LIMITS = { author: 80, authors: 4, section: 60, keyword: 40, keywords: 8, siteName: 80, description: 500, url: 1000, lang: 12 }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç' }
export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
/**
 * `s.replace(/<[^>]*>/g, ' ')` without the regular expression, which rescans to the end from every
 * "<" that has no ">" after it (quadratic on a page of "<<<<…"). Same result. Exported for the check.
 */
export function stripTags(s: string): string {
  let out = ''
  let i = 0
  for (;;) {
    const lt = s.indexOf('<', i)
    const gt = lt < 0 ? -1 : s.indexOf('>', lt + 1)
    if (gt < 0) return out + s.slice(i)
    out += s.slice(i, lt) + ' '
    i = gt + 1
  }
}
/**
 * The first `<name …>…</name>` element from `from` on: [start, its ">" , start of "</name>", end],
 * or null. By indexOf, so a page full of unclosed tags costs one pass, not one pass per tag.
 * `lower` is `html` in ASCII lower case (same length).
 */
function element(html: string, lower: string, name: string, from: number): [start: number, openEnd: number, close: number, end: number] | null {
  const open = `<${name}`
  const closeTag = `</${name}>`
  for (let i = lower.indexOf(open, from); i >= 0; i = lower.indexOf(open, i + 1)) {
    if (/[a-z0-9_]/.test(lower[i + open.length] ?? '')) continue // <scripts>, <article2>: another tag
    const openEnd = html.indexOf('>', i + open.length)
    if (openEnd < 0) return null
    const close = lower.indexOf(closeTag, openEnd + 1)
    if (close < 0) return null
    return [i, openEnd, close, close + closeTag.length]
  }
  return null
}
/** ASCII lower case, same length as the text (String#toLowerCase can change the length, so indexes would drift). */
const lowerAscii = (s: string) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase())

const clean = (s: unknown, max: number): string | null => {
  if (typeof s !== 'string') return null
  const t = decodeEntities(stripTags(s.slice(0, 20_000))).replace(/\s+/g, ' ').trim()
  if (!t) return null
  if (t.length <= max) return t
  // Cut on a word, with an ellipsis, inside the limit.
  const cut = t.slice(0, max - 1)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).trimEnd() + '…'
}
const httpUrl = (s: unknown, base: string): string | null => {
  if (typeof s !== 'string' || !s.trim()) return null
  try {
    const u = new URL(decodeEntities(s.trim()), base)
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.toString().length <= LIMITS.url ? u.toString() : null
  } catch {
    return null
  }
}
const isoTime = (s: unknown): string | null => {
  if (typeof s !== 'string') return null
  const t = Date.parse(s.trim())
  return Number.isFinite(t) && t > Date.UTC(1995, 0, 1) && t < Date.now() + 2 * DAY_S * 1000 ? new Date(t).toISOString() : null
}
/**
 * An address or a path where a name should be: a link in any form ("https://…", "//cdn…",
 * "www.example.com/staff"), a path on the outlet's site ("/author/ians/", "author/jane-doe",
 * "./team"), or a bare host name ("lokmattimes.com"). "AFP/Reuters" and "PTI / IANS" are two
 * agencies, not a path: capitals, no dot, no leading slash.
 */
const ADDRESS_NOT_NAME = /^(?:[a-z][a-z0-9+.-]*:)?\/\/|^\.{0,2}\/|^www\.|^[a-z0-9_-]+(?:\/[a-z0-9_.-]+)+\/?$|^\S+\/$|^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/\S*)?$/
/**
 * A byline, not a link or an organisation's boilerplate. Exported (as `byline`) so a stored list of
 * authors can be put through it again as it is served. "By " / "Par " / "Written by " in front go;
 * staff and agency bylines ("Agency Report", "Staff Reporter", "AFP") stay as the publisher wrote them.
 */
const personName = (s: unknown): string | null => {
  const n = clean(s, LIMITS.author)?.replace(/^(?:written\s+by|by|par)\s*:?\s+/i, '').trim()
  if (!n || /^https?:\/\//i.test(n) || /[<>{}@]/.test(n) || n.length < 2) return null
  if (ADDRESS_NOT_NAME.test(n)) return null
  // A company, not a person or an agency byline.
  if (/\b(company|limited|ltd|inc|plc|llc|gmbh|corporation|corp|holdings|group|media house|publishing|publications)\b\.?/i.test(n)) return null
  return n
}
export const byline = personName

/** The attributes of each <meta>/<link> tag in the head. */
function headTags(head: string): Record<string, string>[] {
  const out: Record<string, string>[] = []
  // Cut after the last ">": then every "<meta" has a ">" ahead of it, matches, and is consumed, so the
  // pattern never rescans the rest of the page from each of thousands of unclosed tags.
  const closed = head.slice(0, head.lastIndexOf('>') + 1)
  for (const m of closed.matchAll(/<(meta|link|html)\b([^>]*)>/gi)) {
    const attrs: Record<string, string> = { _tag: m[1].toLowerCase() }
    // A tag longer than this is not a real <meta>: skipped rather than parsed.
    if (m[2].length > 20_000) continue
    // (?<!…): a name is tried from its first letter only, not from every letter of a long run.
    for (const a of m[2].matchAll(/(?<![a-zA-Z_:-])([a-zA-Z_:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) attrs[a[1].toLowerCase()] = a[3] ?? a[4] ?? a[5] ?? ''
    out.push(attrs)
  }
  return out
}

const ARTICLE_TYPES = /^(NewsArticle|Article|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle|BackgroundNewsArticle|ReviewNewsArticle|BlogPosting|LiveBlogPosting|Report|WebPage)$/
/** Article objects in the page's JSON-LD (through @graph and arrays), articles first. */
function jsonLdArticles(html: string): any[] {
  const found: any[] = []
  const walk = (o: any, depth: number) => {
    if (!o || typeof o !== 'object' || depth > 6) return
    if (Array.isArray(o)) return o.forEach((x) => walk(x, depth + 1))
    const types = ([] as string[]).concat(o['@type'] ?? [])
    if (types.some((t) => typeof t === 'string' && ARTICLE_TYPES.test(t))) found.push(o)
    if (o['@graph']) walk(o['@graph'], depth + 1)
    if (o.mainEntity) walk(o.mainEntity, depth + 1)
  }
  const lower = lowerAscii(html)
  let blocks = 0
  for (let at = 0; blocks < 20; ) {
    const el = element(html, lower, 'script', at)
    if (!el) break
    at = el[3]
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(html.slice(el[0], el[1]).slice(0, 2000))) continue
    blocks++
    try {
      walk(JSON.parse(html.slice(el[1] + 1, el[2]).trim().replace(/^<!--|-->$/g, '')), 0)
    } catch {
      /* a broken block: skip it */
    }
  }
  // Articles before generic web pages.
  return found.sort((a, b) => Number(/WebPage/.test(String(a['@type']))) - Number(/WebPage/.test(String(b['@type']))))
}

/** Words in a piece of text or HTML. Only the number leaves this function. */
export function countWords(text: string): number {
  // Drop scripts, styles, captions and the like, then every tag: by indexOf, not by a backtracking pattern.
  let rest = text
  for (const name of ['script', 'style', 'noscript', 'figure', 'figcaption', 'aside', 'nav', 'form']) {
    const lower = lowerAscii(rest)
    let out = ''
    let at = 0
    for (let el = element(rest, lower, name, 0); el; el = element(rest, lower, name, at)) {
      out += rest.slice(at, el[0]) + ' '
      at = el[3]
    }
    rest = out + rest.slice(at)
  }
  const plain = stripTags(rest)
  return (decodeEntities(plain).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length
}

/**
 * The metadata of an article page, from its <head> and JSON-LD. Returns exactly META_FIELDS,
 * each cleaned and cut to LIMITS. The article's body is only ever counted, never returned.
 */
export function parseMeta(html: string, pageUrl: string): PublisherMeta {
  const headEnd = html.search(/<\/head\s*>/i)
  const head = headEnd > 0 ? html.slice(0, headEnd) : html.slice(0, 200_000)
  const tags = headTags(head)
  const meta = (...names: string[]) => {
    for (const n of names) {
      const t = tags.find((x) => x._tag === 'meta' && ((x.property ?? '').toLowerCase() === n || (x.name ?? '').toLowerCase() === n || (x.itemprop ?? '').toLowerCase() === n) && x.content)
      if (t) return t.content
    }
    return null
  }
  const metaAll = (...names: string[]) => tags.filter((x) => x._tag === 'meta' && names.includes((x.property ?? x.name ?? '').toLowerCase()) && x.content).map((x) => x.content)
  const ld = jsonLdArticles(html)
  const art = ld[0] ?? {}
  const pick = (k: string) => ld.map((o) => o?.[k]).find((v) => v !== undefined && v !== null && v !== '')

  // Bylines: JSON-LD author(s), else article:author / author meta (names only, not profile links).
  const ldAuthors = ([] as any[]).concat(pick('author') ?? []).map((a) => (typeof a === 'string' ? a : a?.['@type'] === 'Organization' ? null : a?.name))
  const metaAuthors = [...metaAll('article:author', 'author', 'parsely-author', 'sailthru.author', 'dc.creator')]
  const siteNameRaw = clean(meta('og:site_name', 'application-name'), LIMITS.siteName)
  const authors = [...new Set([...ldAuthors, ...metaAuthors].slice(0, 20).flatMap((a) => (typeof a === 'string' ? a.slice(0, 500).split(/\s*(?:,|\band\b|\bet\b|&)\s*/) : [])).map(personName).filter((a): a is string => !!a))]
    .filter((a) => !siteNameRaw || a.toLowerCase() !== siteNameRaw.toLowerCase())
    .slice(0, LIMITS.authors)

  const sectionRaw = pick('articleSection')
  const section = clean(Array.isArray(sectionRaw) ? sectionRaw[0] : sectionRaw, LIMITS.section) ?? clean(meta('article:section', 'parsely-section', 'section'), LIMITS.section)

  const kwRaw = pick('keywords')
  const kwList: string[] = [
    ...(Array.isArray(kwRaw) ? kwRaw : typeof kwRaw === 'string' ? kwRaw.split(',') : []),
    ...metaAll('article:tag'),
    ...(meta('news_keywords', 'keywords') ?? '').split(','),
  ]
  const keywords = [...new Map(kwList.map((k) => clean(k, LIMITS.keyword)).filter((k): k is string => !!k && k.length > 1 && !/^(news|home|article)$/i.test(k)).map((k) => [k.toLowerCase(), k])).values()].slice(0, LIMITS.keywords)

  const publisher = pick('publisher')
  const siteCandidate = [meta('og:site_name'), meta('application-name'), typeof publisher === 'object' ? publisher?.name : null].map((x) => clean(x, LIMITS.siteName)).find((x) => !!x && !/^(https?:\/\/|www\.)/i.test(x) && !/\.[a-z]{2,6}$/i.test(x))
  const siteName = siteCandidate ?? null

  const imgRaw = pick('image')
  const ldImage = Array.isArray(imgRaw) ? imgRaw[0] : imgRaw
  const image = httpUrl(meta('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image'), pageUrl) ?? httpUrl(typeof ldImage === 'string' ? ldImage : ldImage?.url, pageUrl)

  const description = clean(meta('og:description', 'twitter:description', 'description') ?? pick('description'), LIMITS.description)
  const canonicalTag = tags.find((x) => x._tag === 'link' && /(^|\s)canonical(\s|$)/i.test(x.rel ?? '') && x.href)
  const canonical = httpUrl(canonicalTag?.href ?? meta('og:url'), pageUrl)
  const htmlTag = tags.find((x) => x._tag === 'html')
  const langRaw = (htmlTag?.lang ?? pick('inLanguage') ?? meta('og:locale') ?? '') as string
  const lang = typeof langRaw === 'string' && /^[a-zA-Z]{2,3}([-_][a-zA-Z0-9]{2,8})?$/.test(langRaw.trim()) ? langRaw.trim().replace('_', '-').slice(0, LIMITS.lang) : null

  const freeRaw = pick('isAccessibleForFree')
  const free = freeRaw === undefined ? null : freeRaw === false || /^false$/i.test(String(freeRaw)) ? false : freeRaw === true || /^true$/i.test(String(freeRaw)) ? true : null

  // Words: counted from the JSON-LD body if given, else from the page's <article>. Counted, then dropped.
  let words: number | null = null
  const body = pick('articleBody')
  if (typeof body === 'string' && body.length > 200) words = countWords(body)
  else {
    const a = element(html, lowerAscii(html), 'article', 0)
    if (a) words = countWords(html.slice(a[0], a[3]))
  }
  if (words !== null && (words < 80 || words > 100000)) words = null

  return {
    authors,
    section,
    keywords,
    siteName,
    publishedAt: isoTime(pick('datePublished') ?? meta('article:published_time', 'datepublished', 'pubdate')),
    modifiedAt: isoTime(pick('dateModified') ?? meta('article:modified_time', 'og:updated_time', 'datemodified')),
    image,
    description,
    canonical,
    lang,
    free,
    words,
  }
}

/** The outlet's summary to show: the publisher's own preview text when GNews had none, or when it is clearly fuller (and not just the same text cut shorter). */
export function betterDescription(gnews: string | null, publisher: string | null): string | null {
  if (!publisher) return gnews
  if (!gnews) return publisher
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const a = norm(gnews)
  const b = norm(publisher)
  if (b.length > a.length + 40 && (b.startsWith(a.slice(0, Math.min(60, a.length))) || a.length < 80)) return publisher
  return gnews
}

/* ---------- The stored record ---------- */

export type MetaRow = {
  status: string
  authors: string[]
  section: string | null
  keywords: string[]
  site_name: string | null
  published_at: Date | null
  modified_at: Date | null
  image: string | null
  description: string | null
  canonical: string | null
  lang: string | null
  free: boolean | null
  words: number | null
  fetched_at: Date | null
}

/** The columns written for a parsed page, in order. Exported so the check can prove what is stored. */
export function metaColumns(m: PublisherMeta) {
  return {
    authors: m.authors.slice(0, LIMITS.authors).map((a) => a.slice(0, LIMITS.author)),
    section: m.section?.slice(0, LIMITS.section) ?? null,
    keywords: m.keywords.slice(0, LIMITS.keywords).map((k) => k.slice(0, LIMITS.keyword)),
    site_name: m.siteName?.slice(0, LIMITS.siteName) ?? null,
    published_at: m.publishedAt,
    modified_at: m.modifiedAt,
    image: m.image,
    description: m.description?.slice(0, LIMITS.description) ?? null,
    canonical: m.canonical,
    lang: m.lang,
    free: m.free,
    words: m.words,
  }
}

const inflight = new Map<string, Promise<void>>()

/**
 * The publisher's metadata for one headline: from the database, fetched first if it never was or
 * is more than a day old (and the budget, pace and robots.txt allow). Waits at most ~6 seconds for
 * a fetch; never throws.
 */
export async function publisherMeta(id: string, articleUrl: string): Promise<MetaRow | null> {
  const read = () => one<MetaRow>('SELECT * FROM headline_meta WHERE id = $1', [id])
  if (!config.newsDetails.on) return (await read().catch(() => null)) ?? null
  try {
    // Claim the fetch: only one instance, and only when due (new, or a day since the last one).
    const claim = await one<{ id: string }>(
      `INSERT INTO headline_meta (id, status, next_at) VALUES ($1, 'pending', now() + interval '1 day')
       ON CONFLICT (id) DO UPDATE SET next_at = now() + interval '1 day', status = CASE WHEN headline_meta.status = 'ok' THEN 'ok' ELSE 'pending' END
         WHERE headline_meta.next_at <= now()
       RETURNING id`,
      [id]
    )
    if (claim && !inflight.has(id)) {
      const job = enrich(id, articleUrl).finally(() => inflight.delete(id))
      inflight.set(id, job)
    }
    const job = inflight.get(id)
    if (job) await Promise.race([job, new Promise((r) => setTimeout(r, TIMEOUT_MS + 1500))])
    return (await read()) ?? null
  } catch {
    return (await read().catch(() => null)) ?? null
  }
}

async function finishAs(id: string, status: 'failed' | 'robots' | 'skipped', error: string, retryS = DAY_S) {
  await q(
    `UPDATE headline_meta SET status = CASE WHEN status = 'ok' THEN 'ok' ELSE $2 END, error = $3, next_at = now() + make_interval(secs => $4::int) WHERE id = $1`,
    [id, status, error.slice(0, 200), retryS]
  )
}

async function enrich(id: string, articleUrl: string) {
  const u = urlAllowed(articleUrl)
  if (!u) return finishAs(id, 'skipped', 'Address not allowed')
  if (!(await pace(u.host.toLowerCase()))) return finishAs(id, 'skipped', 'Site asked a moment ago', 120)
  let robots: Awaited<ReturnType<typeof robotsFor>>
  try {
    robots = await robotsFor(u)
  } catch (e: any) {
    return finishAs(id, 'skipped', e?.message === 'Budget' ? 'Daily budget used' : 'robots.txt unavailable', e?.message === 'Budget' ? 3600 : DAY_S)
  }
  if (robots === 'deny' || (Array.isArray(robots) && !robotsAllows(robots, u.pathname + u.search))) return finishAs(id, 'robots', 'Not allowed by robots.txt')
  if (!(await spend('publisher'))) return finishAs(id, 'skipped', 'Daily budget used', 3600)
  try {
    if (robots !== 'allow' && Array.isArray(robots)) await new Promise((r) => setTimeout(r, GLOBAL_GAP_MS))
    const r = await safeGet(u.toString())
    if (r.status < 200 || r.status >= 300) throw new Error(`Answered ${r.status}`)
    if (!/html|xml/i.test(r.contentType)) throw new Error('Not a web page')
    const c = metaColumns(parseMeta(r.body, r.url))
    await q(
      `UPDATE headline_meta SET status = 'ok', authors = $2, section = $3, keywords = $4, site_name = $5, published_at = $6, modified_at = $7,
         image = $8, description = $9, canonical = $10, lang = $11, free = $12, words = $13, error = NULL, fetched_at = now(), next_at = now() + interval '1 day'
       WHERE id = $1`,
      [id, c.authors, c.section, c.keywords, c.site_name, c.published_at, c.modified_at, c.image, c.description, c.canonical, c.lang, c.free, c.words]
    )
  } catch (e: any) {
    await q(`UPDATE headline_fetch_usage SET errors = errors + 1 WHERE day = current_date AND kind = 'publisher'`).catch(() => {})
    await finishAs(id, 'failed', String(e?.code === 'EPRIVATE' ? 'Refused: private address' : (e?.message ?? e)))
  }
}

/** For the dashboard: today's use. */
export async function detailsUsage() {
  const rows = await q<{ kind: string; requests: number; errors: number }>('SELECT kind, requests, errors FROM headline_fetch_usage WHERE day = current_date')
  const of = (k: string) => rows.find((r) => r.kind === k) ?? { requests: 0, errors: 0 }
  return { on: config.newsDetails.on, publisher: { ...of('publisher'), budget: config.newsDetails.budget }, wikipedia: { ...of('wikipedia'), budget: config.newsDetails.wikiBudget } }
}
