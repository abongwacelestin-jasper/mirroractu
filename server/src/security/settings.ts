/**
 * The security monitor's settings, from the environment (server/.env.example explains each).
 *
 *   SECURITY_ALERTS        on | off. Email alerts to administrators.   (on when email is connected)
 *   SECURITY_ALERT_TO      who gets them, comma separated.             (every administrator)
 *   SECURITY_DIGEST        on | off. A summary of the last 24 hours, once a day.            (off)
 *   SECURITY_DIGEST_HOUR   the UTC hour the summary is sent at, 0 to 23.                      (6)
 */
import { config } from '../config'

const env = process.env
const on = (v: string | undefined) => /^(1|true|yes|on)$/i.test((v ?? '').trim())
const off = (v: string | undefined) => /^(0|false|no|off)$/i.test((v ?? '').trim())

export const securitySettings = {
  /** Whether alert emails go out: never without email; otherwise unless switched off. */
  alerts: () => !!config.resendApiKey && !off(env.SECURITY_ALERTS),
  /** Switched off on purpose, as opposed to email not being connected. */
  alertsSwitchedOff: () => off(env.SECURITY_ALERTS),
  alertTo: () => (env.SECURITY_ALERT_TO ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(s)).slice(0, 10),
  digest: () => on(env.SECURITY_DIGEST),
  digestHour: () => {
    const n = Number(env.SECURITY_DIGEST_HOUR)
    return Number.isInteger(n) && n >= 0 && n <= 23 ? n : 6
  },
}
