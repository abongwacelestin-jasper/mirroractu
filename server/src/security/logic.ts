/**
 * The security monitor's rules, without a database or a server, so each can be checked on its own
 * (check.ts): what a finished request counts as, which paths are a scanner's, how events are
 * counted together, when the site is "elevated" or "under attack", and when an alert may be sent.
 */

/* ---------- Kinds ---------- */

export const KINDS = [
  'ratelimit', // a 429 the API sent: a rate limit was reached
  'blocked', // refused because an administrator blocked the network
  'probe', // a path that does not exist here and is a scanner's usual target
  'gateway.refused', // sign-in or dashboard API asked for without coming through the dashboard
  'origin.refused', // a change that did not come from our own pages
  'body.too_large', // a 413
  'staff.login.failed', // wrong email or password at staff sign-in
  'staff.login.locked', // the wrong password that paused sign-in (for one network, or for the whole account)
  'staff.login.ok', // a member of staff signed in
  'staff.login.new_device',
  'staff.login.new_country',
  'staff.code.sent', // the emailed sign-in code step, where the dashboard has one
  'staff.code.ok',
  'staff.code.failed',
  'reader.signin.request', // a reader asked for a sign-in link and code
  'reader.code.wrong',
  'reader.link.wrong',
] as const
export type Kind = (typeof KINDS)[number]

/** The kinds that are a request we turned away: what "blocked requests" means on the dashboard. */
export const REFUSED: Kind[] = ['ratelimit', 'blocked', 'probe', 'gateway.refused', 'origin.refused', 'body.too_large']

/* ---------- Scanner paths ---------- */

const PROBES: [string, RegExp][] = [
  ['Secrets and hidden files', /(^|\/)\.(env|git|svn|hg|aws|ssh|docker|npmrc|htaccess|htpasswd|ds_store|vscode|idea)\b|(^|\/)(id_rsa|credentials|secrets?)(\.|\/|$)|\/etc\/(passwd|shadow)|(^|\/)(config|settings|database|secrets?|credentials)\.(json|ya?ml|ini|php|js|bak|old|txt)$/i],
  ['WordPress', /(^|\/)(wp-admin|wp-login|wp-content|wp-includes|wp-json|wp-config|wordpress|xmlrpc\.php|wlwmanifest\.xml)/i],
  ['PHP and database tools', /\.(php\d?|phtml|asp|aspx|jsp|cgi|pl)(\/|$)|(^|\/)(phpmyadmin|pma|myadmin|adminer|phpinfo|mysql|sqladmin|dbadmin)(\/|\.|$)/i],
  ['Path tricks and shells', /\.\.(\/|\\|%2f|%5c)|%2e%2e|%00|\/(cgi-bin|shell|cmd|eval-stdin|vendor\/phpunit)\b|(^|\/)(boaform|hnap1|goform|setup\.cgi)/i],
  ['Backups and dumps', /\.(sql|sqlite|db|bak|old|orig|swp|zip|tar|gz|tgz|rar|7z|dump)$|(^|\/)(backup|backups|dump|database)(\/|\.|$)/i],
  ['Server consoles', /(^|\/)(actuator|jolokia|manager\/html|jenkins|solr|console|server-status|server-info|telescope|horizon|_profiler|debug|trace\.axd|elmah\.axd|druid|nacos|geoserver|owa|autodiscover|remote\/login)(\/|$)/i],
  ['API discovery', /(^|\/)(swagger|swagger-ui|api-docs|openapi|graphql|graphiql|v2\/_catalog|_cat|_all|\.well-known\/security\.txt\.php)(\/|\.|$)/i],
]

/** The family of scanner target a path belongs to, or null when it is an ordinary address. */
export function probeCategory(path: string): string | null {
  let p = path.split('?')[0].slice(0, 300)
  try {
    p = decodeURIComponent(p)
  } catch {
    /* keep it as sent: a broken escape is itself a sign, and %2e%2e is matched as written */
  }
  for (const [name, re] of PROBES) if (re.test(p) || re.test(path)) return name
  return null
}

/* ---------- What a finished request counts as ---------- */

export type Seen = {
  method: string
  /** The address asked for, without its query. */
  path: string
  /** The route's pattern (/api/v1/stories/:key/comments), or '' when no route matched. */
  route: string
  status: number
  /** Whether a change would have passed the "came from our own pages" check. */
  originOk: boolean
  /** Whether the request came through the dashboard's web server. */
  gatewayOk: boolean
  /** Whether the answer set the staff session cookie: somebody is now signed in. */
  sessionStarted: boolean
}

const STAFF_AREA = /^\/api\/v1\/(admin|auth)(\/|$)/
/**
 * The steps of staff sign-in (routes/admin.ts, staffCode.ts): [route, (status, session started) → kind].
 * With the emailed code on, a right password answers 200 without a session: a code went out.
 */
const STAFF_STEPS: [string, (s: number, session: boolean) => Kind | null][] = [
  ['/api/v1/auth/login', (s, session) => (s === 401 || s === 403 ? 'staff.login.failed' : s >= 200 && s < 300 && !session ? 'staff.code.sent' : null)],
  ['/api/v1/auth/login/resend', (s) => (s >= 200 && s < 300 ? 'staff.code.sent' : null)],
  // 400 is a wrong code. 410 (the step ran out, or was used up) is not counted: a stale page gives it too.
  ['/api/v1/auth/login/code', (s) => (s >= 200 && s < 300 ? 'staff.code.ok' : s === 400 ? 'staff.code.failed' : null)],
]
const READER_STEPS: [string, (s: number) => Kind | null][] = [
  ['/api/v1/account/signin', (s) => (s >= 200 && s < 300 ? 'reader.signin.request' : null)],
  ['/api/v1/account/verify-code', (s) => (s === 400 ? 'reader.code.wrong' : null)],
  ['/api/v1/account/verify', (s) => (s === 404 ? 'reader.link.wrong' : null)],
]

/**
 * What one finished request counts as, if anything: [kind, route]. The route is always one of a
 * small, fixed set (a route's pattern, a probe family, an area), never text a caller chose, so
 * the number of distinct rows stays bounded.
 */
export function classify(r: Seen): [Kind, string] | null {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(r.method)
  const area = r.path.match(STAFF_AREA)?.[1]
  const routeName = r.route || (area ? `/api/v1/${area}/…` : 'No such address')

  // Sign-in and dashboard paths asked for from outside the dashboard: answered "not found".
  if (r.status === 404 && area && !r.gatewayOk) return ['gateway.refused', `/api/v1/${area}/…`]
  if (r.status === 429) return ['ratelimit', routeName]
  if (r.status === 413) return ['body.too_large', routeName]
  if (r.method === 'POST') {
    for (const [route, kind] of STAFF_STEPS) if (r.route === route) {
      const k = kind(r.status, r.sessionStarted)
      // A refusal for coming from the wrong place is counted as that, below.
      if (k && !(r.status === 403 && !r.originOk)) return [k, r.route]
    }
    for (const [route, kind] of READER_STEPS) if (r.route === route) {
      const k = kind(r.status)
      if (k) return [k, r.route]
    }
  }
  if (r.status === 403 && write && !r.originOk) return ['origin.refused', routeName]
  if (r.status === 404 && !r.route) {
    const family = probeCategory(r.path)
    if (family) return ['probe', family]
  }
  return null
}

/* ---------- Counting ---------- */

/** The start of the UTC hour a moment falls in, as ISO text. */
export const hourOf = (at: Date | number) => new Date(Math.floor(new Date(at).getTime() / 3600000) * 3600000).toISOString()

export type Counted = { hour: string; kind: string; route: string; network: string; country: string | null; count: number; first: number; last: number }

/**
 * Events counted together until they are written: one entry per (hour, kind, route, network).
 * Once an hour holds `max` distinct entries, further networks are counted under 'other', so the
 * number of rows an hour can produce is fixed however many addresses an attack comes from.
 */
export class Tally {
  private pending = new Map<string, Counted>()
  private seen = new Set<string>()
  private seenHour = ''
  /** Events counted under 'other' because the hour was full. */
  folded = 0

  constructor(private max = 1000) {}

  add(kind: string, route: string, network: string, country: string | null, at = Date.now(), by = 1) {
    const hour = hourOf(at)
    if (hour !== this.seenHour) {
      this.seenHour = hour
      this.seen.clear()
    }
    const r = route.slice(0, 120)
    let net = network || ''
    let key = `${hour}|${kind}|${r}|${net}`
    if (!this.seen.has(key)) {
      if (this.seen.size >= this.max && net !== 'other') {
        net = 'other'
        key = `${hour}|${kind}|${r}|other`
        this.folded += by
      }
      this.seen.add(key)
    }
    const row = this.pending.get(key)
    if (row) {
      row.count += by
      row.last = at
      if (country && net !== 'other') row.country = country
    } else this.pending.set(key, { hour, kind, route: r, network: net, country: net === 'other' ? null : country, count: by, first: at, last: at })
  }

  get size() {
    return this.pending.size
  }

  /** Everything counted since the last call. */
  take(): Counted[] {
    const rows = [...this.pending.values()]
    this.pending.clear()
    return rows
  }
}

/* ---------- How things stand ---------- */

/** About the last 60 minutes, from the count of the hour in progress and the hour before it. */
export const slidingHour = (current: number, previous: number, minuteOfHour: number) => current + Math.round(previous * (1 - Math.min(59, Math.max(0, minuteOfHour)) / 60))

/** The middle value of a list of hourly counts (0 for an empty list): an ordinary hour. */
export function median(values: number[]) {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export const FLOORS = {
  /** Refused requests in an hour before it can be called a spike, however quiet the site usually is. */
  spike: 100,
  /** ... and times an ordinary hour. */
  spikeTimes: 3,
  attack: 1000,
  attackTimes: 10,
  probes: 50,
  probesTimes: 5,
  probesAttack: 500,
  /** Wrong staff passwords in an hour that are an attack on their own. */
  staffFailsAttack: 30,
  staffPausesAttack: 3,
}

/** Whether this hour's count is a spike: over the floor AND over a multiple of an ordinary hour. */
export const isSpike = (lastHour: number, ordinaryHour: number, floor = FLOORS.spike, times = FLOORS.spikeTimes) => lastHour >= Math.max(floor, Math.ceil(ordinaryHour * times))

export type Metrics = {
  /** Refused requests in about the last hour, and in an ordinary hour of the last seven days. */
  refusedLastHour: number
  refusedOrdinaryHour: number
  probesLastHour: number
  probesOrdinaryHour: number
  staffFailsLastHour: number
  staffPausesLastHour: number
  staffPauses24h: number
  newSignIns24h: number
  budgetsSpent: string[]
}
export type Level = 'quiet' | 'elevated' | 'attack'

/** One line for the top of the Security screen: the level, and in plain words why. */
export function assess(m: Metrics): { level: Level; reasons: string[] } {
  const n = (v: number) => Math.round(v).toLocaleString('en-GB')
  const usual = (v: number) => (v >= 1 ? `an ordinary hour has ${n(v)}` : 'an ordinary hour has none')
  const attack: string[] = []
  const elevated: string[] = []
  if (isSpike(m.refusedLastHour, m.refusedOrdinaryHour, FLOORS.attack, FLOORS.attackTimes)) attack.push(`${n(m.refusedLastHour)} requests refused in the last hour (${usual(m.refusedOrdinaryHour)})`)
  else if (isSpike(m.refusedLastHour, m.refusedOrdinaryHour)) elevated.push(`${n(m.refusedLastHour)} requests refused in the last hour (${usual(m.refusedOrdinaryHour)})`)
  if (m.staffPausesLastHour >= FLOORS.staffPausesAttack || m.staffFailsLastHour >= FLOORS.staffFailsAttack) attack.push(`${n(m.staffFailsLastHour)} wrong staff passwords in the last hour, sign-in paused ${n(m.staffPausesLastHour)} ${m.staffPausesLastHour === 1 ? 'time' : 'times'}`)
  else if (m.staffPauses24h > 0) elevated.push(`staff sign-in was paused ${n(m.staffPauses24h)} ${m.staffPauses24h === 1 ? 'time' : 'times'} in the last 24 hours after wrong passwords`)
  if (m.probesLastHour >= FLOORS.probesAttack) attack.push(`${n(m.probesLastHour)} scanner requests in the last hour`)
  else if (isSpike(m.probesLastHour, m.probesOrdinaryHour, FLOORS.probes, FLOORS.probesTimes)) elevated.push(`${n(m.probesLastHour)} scanner requests in the last hour (${usual(m.probesOrdinaryHour)})`)
  if (m.newSignIns24h > 0) elevated.push(`${n(m.newSignIns24h)} staff ${m.newSignIns24h === 1 ? 'sign-in' : 'sign-ins'} from a new device or country in the last 24 hours`)
  if (m.budgetsSpent.length) elevated.push(`today’s budget is used up for ${m.budgetsSpent.join(', ')}`)
  if (attack.length) return { level: 'attack', reasons: [...attack, ...elevated] }
  if (elevated.length) return { level: 'elevated', reasons: elevated }
  return { level: 'quiet', reasons: [] }
}

/* ---------- Budgets ---------- */

/** The alert steps a budget has reached: 80 and 100 (percent of the day's budget). */
export function budgetSteps(used: number, limit: number): (80 | 100)[] {
  if (!(limit > 0)) return []
  const pct = (used / limit) * 100
  return pct >= 100 ? [80, 100] : pct >= 80 ? [80] : []
}

/* ---------- Throttling alerts ---------- */

/** The throttle window a moment falls in: alerts with the same key in the same slot are one alert. */
export const slotOf = (at: number, windowMinutes: number) => Math.floor(at / (windowMinutes * 60000))

/**
 * Whether an alert may go out now: not when the same key went out less than `windowMinutes` ago,
 * and not when `dailyMax` alerts already went out in the last 24 hours (an attack that trips
 * every alarm must not empty the mail quota).
 */
export function maySend(now: number, lastSameKey: number | null, sentLast24h: number, windowMinutes = 60, dailyMax = 24): { ok: true } | { ok: false; why: 'recent' | 'daily' } {
  if (lastSameKey !== null && now - lastSameKey < windowMinutes * 60000) return { ok: false, why: 'recent' }
  if (sentLast24h >= dailyMax) return { ok: false, why: 'daily' }
  return { ok: true }
}

/* ---------- Devices ---------- */

/** A browser and its system in a few words ("Chrome on macOS"): no version, nothing that names one person. */
export function deviceLabel(userAgent: string | undefined): string {
  const ua = (userAgent ?? '').slice(0, 400)
  if (!ua.trim()) return 'Unknown device'
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser\//.test(ua) ? 'Samsung Internet' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|wget|python|node|okhttp|Go-http|java\//i.test(ua) ? 'A script' : 'Another browser'
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'another system'
  return `${browser} on ${os}`
}
