/**
 * Paid and metered outside services: what each has used today against its daily budget.
 *
 * A small registry, so that a new metered source adds itself in one call from its own module and
 * appears on the Security screen and in the 80% / 100% alerts without anything here changing:
 *
 *   registerBudget({ id: 'liteapi', label: 'LiteAPI (hotels)', unit: 'requests',
 *                    on: () => !!config.hotels.apiKey, limit: () => config.hotels.budget,
 *                    used: () => usedToday('liteapi') })
 *
 * `used` is read when the screen is opened and every few minutes by the alerts; it should be one
 * cheap query. A source that is not set up (`on` false) is not shown and never alerts.
 */
import { config } from '../config'
import { one } from '../db'
import { accountUsedToday, usedToday } from '../leads/usage'

export type Budget = {
  id: string
  label: string
  /** What is counted: "requests", "credits". */
  unit: string
  /** One line saying what the service is for and when the count starts again. */
  note?: string
  /** Whether the service is set up at all. */
  on: () => boolean
  /** Today's budget. */
  limit: () => number
  /** Used so far today. */
  used: () => Promise<number>
}
export type BudgetNow = { id: string; label: string; unit: string; note: string; used: number; limit: number; percent: number }

const registry = new Map<string, Budget>()

/** Add (or replace) a metered source. */
export function registerBudget(b: Budget) {
  registry.set(b.id, b)
}
export const registeredBudgets = () => [...registry.values()]

/** Every source that is set up, with today's use. A source whose count cannot be read is left out, not guessed. */
export async function budgetsNow(): Promise<BudgetNow[]> {
  const out: BudgetNow[] = []
  for (const b of registry.values()) {
    try {
      if (!b.on()) continue
      const limit = b.limit()
      const used = await b.used()
      if (!(limit > 0) || !Number.isFinite(used)) continue
      out.push({ id: b.id, label: b.label, unit: b.unit, note: b.note ?? '', used, limit, percent: Math.round((used / limit) * 1000) / 10 })
    } catch {
      /* left out */
    }
  }
  return out
}

/* ---------- The sources present today ---------- */

const sportUsed = async (provider: string) => Number((await one<{ requests: number }>("SELECT requests FROM sport_usage WHERE provider = $1 AND day = (now() AT TIME ZONE 'UTC')::date", [provider]))?.requests ?? 0)

registerBudget({
  id: 'gnews',
  label: 'GNews',
  unit: 'requests',
  note: 'The whole account: news leads, headlines and reader searches together. Starts again at 00:00 UTC.',
  on: () => !!config.leads.gnews.apiKey,
  limit: () => config.leads.gnews.quota,
  used: () => accountUsedToday('gnews'),
})
registerBudget({
  id: 'newsdata',
  label: 'NewsData.io',
  unit: 'credits',
  note: 'News leads for editors. Starts again at 00:00 UTC.',
  on: () => !!config.leads.apiKey,
  limit: () => config.leads.budget,
  used: () => usedToday('newsdata'),
})
for (const [id, label] of [['apisports-football', 'API-Football'], ['apisports-basketball', 'API-Basketball']] as const)
  registerBudget({
    id,
    label,
    unit: 'requests',
    note: 'Live sport. Starts again at 00:00 UTC.',
    on: () => config.sport.on && !!config.sport.apisportsKey && (id === 'apisports-football' ? config.sport.footballProvider === 'apisports' : config.sport.basketballLeagues.length > 0),
    limit: () => config.sport.budget[id],
    used: () => sportUsed(id),
  })
