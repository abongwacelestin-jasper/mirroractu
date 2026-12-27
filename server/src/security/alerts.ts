/**
 * Email alerts to administrators, and the optional daily summary.
 *
 * What raises one:
 *   at once      staff sign-in paused after wrong passwords; a staff sign-in from a device or a
 *                country that member of staff has not used before (staff.ts)
 *   every few    a spike of refused requests (over FLOORS.spike in an hour AND three times an
 *   minutes      ordinary hour of the last week); a burst of scanner requests; a paid service
 *                passing 80% and 100% of its day's budget (budgets.ts)
 *
 * Throttled hard, so an attack cannot flood inboxes or use up the mail quota:
 *   - one alert per key per hour (budget steps: once a day). The key is the kind of alert; for
 *     new sign-ins it is the kind and the member of staff. Two API instances cannot both send:
 *     the alert's row is unique per (key, window) and whoever inserts it sends.
 *   - at most DAILY_MAX alert emails in any 24 hours, whatever happens;
 *   - at most ten recipients.
 * An alert that is throttled is not stored; the Security screen shows what happened either way.
 *
 * Alerts hold no secret and no full address: networks are cut to their range (net.ts), staff are
 * named, addresses typed into the sign-in form are not included.
 */
import { publish } from '../bus'
import { config } from '../config'
import { one, q } from '../db'
import { LOCKS, tryLead } from '../leader'
import { log } from '../log'
import { deskUrl, sendMail, siteUrl } from '../mail/send'
import * as T from '../mail/templates'
import { FLOORS, REFUSED, budgetSteps, isSpike, maySend, slotOf } from './logic'
import { metricsNow } from './queries'
import { securitySettings } from './settings'

export const DAILY_MAX = 24
const EVALUATE_MS = 3 * 60_000

export type Alert = {
  kind: string
  /** What it is throttled by. Defaults to the kind. */
  key?: string
  title: string
  summary: string
  facts: [string, string][]
  advice: string[]
  /** The throttle window. An hour unless said otherwise. */
  windowMinutes?: number
  kicker?: string
}

export async function alertRecipients(): Promise<string[]> {
  const set = securitySettings.alertTo()
  if (set.length) return set
  return (await q<{ email: string }>("SELECT email FROM users WHERE role = 'admin' AND NOT disabled ORDER BY id LIMIT 10")).map((r) => r.email)
}

/**
 * Raise an alert: store it, and email it if alerts are on and the throttle allows. Resolves to
 * whether it was stored (false: the same alert went out too recently). Never throws.
 */
export async function raiseAlert(a: Alert): Promise<boolean> {
  try {
    const key = (a.key ?? a.kind).slice(0, 120)
    const window = a.windowMinutes ?? 60
    const now = Date.now()
    const last = await one<{ at: Date }>('SELECT at FROM security_alerts WHERE key = $1 ORDER BY at DESC LIMIT 1', [key])
    if (!maySend(now, last ? new Date(last.at).getTime() : null, 0, window, DAILY_MAX).ok) return false
    const row = await one<{ id: string }>(
      'INSERT INTO security_alerts (kind, key, slot, title, detail) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (key, slot) DO NOTHING RETURNING id',
      [a.kind, key, slotOf(now, window), a.title.slice(0, 200), JSON.stringify({ summary: a.summary, facts: a.facts })]
    )
    if (!row) return false
    publish('security')
    if (!securitySettings.alerts()) return true
    const sent = await one<{ n: number }>("SELECT count(*)::int AS n FROM security_alerts WHERE mailed AND at > now() - interval '24 hours'")
    if (!maySend(now, null, sent?.n ?? 0, window, DAILY_MAX).ok) {
      log.warn(`Security: alert "${a.title}" stored but not emailed: ${DAILY_MAX} alert emails already went out in the last 24 hours.`)
      return true
    }
    const to = await alertRecipients()
    const mail = T.securityAlert({ site: siteUrl() }, deskUrl(), { kicker: a.kicker ?? 'Security alert', title: a.title, summary: a.summary, facts: a.facts, advice: a.advice, at: new Date(now) })
    let ok = 0
    for (const address of to) if (await sendMail({ to: address, kind: `security.${a.kind}`, mail })) ok++
    await q('UPDATE security_alerts SET mailed = $2, recipients = $3 WHERE id = $1', [row.id, ok > 0, ok])
    return true
  } catch (e) {
    log.warn(`Security: could not raise an alert: ${(e as Error)?.message ?? e}`)
    return false
  }
}

const n = (v: number) => Math.round(v).toLocaleString('en-GB')
const usual = (v: number) => (v >= 1 ? `${n(v)} in an ordinary hour` : 'none in an ordinary hour')
const HOW_TO_BLOCK = 'On the Security page, find the network under "Where it comes from" and block it for an hour, a day or a week.'

/** The checks that run every few minutes, on one API instance. */
export async function evaluateAlerts() {
  const { metrics: m, budgets, rows } = await metricsNow()

  if (isSpike(m.refusedLastHour, m.refusedOrdinaryHour)) {
    const top = await q<{ route: string; count: number }>(
      `SELECT route, sum(count)::int AS count FROM security_events WHERE hour >= date_trunc('hour', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '1 hour' AND kind = ANY($1) GROUP BY route ORDER BY count DESC LIMIT 3`,
      [REFUSED]
    )
    const nets = await q<{ network: string; country: string | null; count: number }>(
      `SELECT network, max(country) AS country, sum(count)::int AS count FROM security_events WHERE hour >= date_trunc('hour', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '1 hour' AND kind = ANY($1) AND network NOT IN ('', 'other') GROUP BY network ORDER BY count DESC LIMIT 3`,
      [REFUSED]
    )
    await raiseAlert({
      kind: 'spike',
      title: `${n(m.refusedLastHour)} requests refused in the last hour`,
      summary: `The API turned away ${n(m.refusedLastHour)} requests in the last hour (${usual(m.refusedOrdinaryHour)}). The site is still protected by its limits; this tells you someone is pushing against them.`,
      facts: [
        ['Refused in the last hour', n(m.refusedLastHour)],
        ['An ordinary hour', n(m.refusedOrdinaryHour)],
        ...(top.length ? [['Mostly at', top.map((t) => `${t.route} (${n(t.count)})`).join(', ')] as [string, string]] : []),
        ...(nets.length ? [['Mostly from', nets.map((t) => `${t.network}${t.country ? ` ${t.country}` : ''} (${n(t.count)})`).join(', ')] as [string, string]] : []),
      ],
      advice: [HOW_TO_BLOCK, 'If it comes from many networks at once, turn on "Under Attack Mode" or a rate-limit rule in Cloudflare: that stops it before it reaches the site.'],
    })
  }

  if (isSpike(m.probesLastHour, m.probesOrdinaryHour, FLOORS.probes, FLOORS.probesTimes))
    await raiseAlert({
      kind: 'probes',
      title: `${n(m.probesLastHour)} scanner requests in the last hour`,
      summary: `Something is looking for software this site does not run (WordPress, PHP, secret files): ${n(m.probesLastHour)} such requests reached the API in the last hour (${usual(m.probesOrdinaryHour)}). They all got "not found".`,
      facts: [['Scanner requests, last hour', n(m.probesLastHour)], ['An ordinary hour', n(m.probesOrdinaryHour)]],
      advice: ['Nothing was exposed: none of these addresses exist here.', HOW_TO_BLOCK],
    })

  const day = new Date().toISOString().slice(0, 10)
  for (const b of budgets)
    for (const step of budgetSteps(b.used, b.limit))
      await raiseAlert({
        kind: `budget.${step}`,
        key: `budget:${b.id}:${step}:${day}`,
        windowMinutes: 24 * 60,
        kicker: 'Budget notice',
        title: step === 100 ? `${b.label}: today’s budget is used up` : `${b.label}: 80% of today’s budget used`,
        summary: step === 100 ? `${b.label} has used all of today’s budget (${n(b.used)} of ${n(b.limit)} ${b.unit}). Fetching from it stops until the count starts again.` : `${b.label} has used ${n(b.used)} of today’s ${n(b.limit)} ${b.unit}.`,
        facts: [['Service', b.label], ['Used today', `${n(b.used)} of ${n(b.limit)} ${b.unit} (${Math.round(b.percent)}%)`], ...(b.note ? [['About', b.note] as [string, string]] : [])],
        advice: [step === 100 ? 'If this happens often, raise the plan with the provider and then the budget in the API settings, or lower how often it is fetched.' : 'Nothing to do yet. If it reaches 100% most days, the budget or the plan is too small for what the site asks of it.'],
      })

  await digest(rows, budgets)
}

/** The daily summary, when SECURITY_DIGEST=on: once a day at SECURITY_DIGEST_HOUR (UTC). */
async function digest(rows: Awaited<ReturnType<typeof metricsNow>>['rows'], budgets: Awaited<ReturnType<typeof metricsNow>>['budgets']) {
  if (!securitySettings.digest() || new Date().getUTCHours() !== securitySettings.digestHour()) return
  const day = new Date().toISOString().slice(0, 10)
  // The 24 full hours before this one.
  const last = rows.slice(-25, -1)
  const sum = (f: (r: (typeof rows)[number]) => number) => last.reduce((t, r) => t + f(r), 0)
  const kinds = await q<{ kind: string; count: number }>(`SELECT kind, sum(count)::int AS count FROM security_events WHERE hour >= now() - interval '25 hours' GROUP BY kind`)
  const of = (kind: string) => kinds.find((k) => k.kind === kind)?.count ?? 0
  const blocks = await one<{ n: number }>('SELECT count(*)::int AS n FROM security_blocks WHERE removed_at IS NULL AND (expires_at IS NULL OR expires_at > now())')
  const refused = sum((r) => r.refused)
  const quiet = refused === 0 && sum((r) => r.fails) === 0 && sum((r) => r.fresh) === 0
  await raiseAlert({
    kind: 'digest',
    key: `digest:${day}`,
    windowMinutes: 24 * 60,
    kicker: 'Daily security summary',
    title: quiet ? 'A quiet 24 hours' : `${n(refused)} requests refused in 24 hours`,
    summary: quiet ? 'Nothing was refused and nobody failed to sign in to the dashboard in the last 24 hours.' : 'What the API turned away, and who signed in, over the last 24 hours.',
    facts: [
      ['Requests refused', `${n(refused)} (rate limits ${n(of('ratelimit'))}, blocked networks ${n(of('blocked'))}, scanners ${n(of('probe') + of('gateway.refused'))})`],
      ['Staff sign-in', `${n(of('staff.login.ok'))} signed in, ${n(sum((r) => r.fails))} wrong passwords, paused ${n(sum((r) => r.pauses))} times, ${n(sum((r) => r.fresh))} from a new device or country`],
      ['Reader sign-in', `${n(of('reader.signin.request'))} links asked for, ${n(of('reader.code.wrong'))} wrong codes`],
      ['Networks blocked now', n(blocks?.n ?? 0)],
      ...(budgets.length ? [['Paid services today', budgets.map((b) => `${b.label} ${Math.round(b.percent)}%`).join(', ')] as [string, string]] : []),
    ],
    advice: [],
  })
}

let started = false
export function startAlerts() {
  if (started) return
  started = true
  const run = async () => {
    try {
      if (await tryLead(LOCKS.security, 'Security alerts')) await evaluateAlerts()
    } catch (e) {
      log.warn(`Security: the alert checks failed: ${(e as Error)?.message ?? e}`)
    }
  }
  setTimeout(run, 90_000).unref()
  setInterval(run, EVALUATE_MS).unref()
  log.info(`Security: monitoring started (alert emails ${securitySettings.alerts() ? 'on' : securitySettings.alertsSwitchedOff() ? 'off: SECURITY_ALERTS' : `off: ${config.resendApiKey ? '' : 'email is not connected'}`}${securitySettings.digest() ? `, daily summary at ${securitySettings.digestHour()}:00 UTC` : ''})`)
}
