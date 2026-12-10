/**
 * Requests per provider per UTC day (table leads_usage), so a daily budget can be kept. One row
 * per caller: the leads engine counts under the provider's own name ("newsdata", "gnews"); any
 * other feature that uses the same key counts under "<provider>:<feature>", e.g.
 * "gnews:headlines". A caller then keeps to its own share (usedToday) and, together with the
 * others, to the account's quota (accountUsedToday).
 */
import { one, q } from '../db'

const today = "(now() AT TIME ZONE 'UTC')::date"

export async function countUsage(caller: string, column: 'requests' | 'errors' | 'found', by = 1) {
  await q(`INSERT INTO leads_usage (provider, ${column}) VALUES ($1, $2) ON CONFLICT (provider, day) DO UPDATE SET ${column} = leads_usage.${column} + $2`, [caller, by])
}

/** Today's row for one caller. */
export async function usageToday(caller: string) {
  const r = await one<{ requests: number; errors: number; found: number }>(`SELECT requests, errors, found FROM leads_usage WHERE provider = $1 AND day = ${today}`, [caller])
  return { requests: r?.requests ?? 0, errors: r?.errors ?? 0, found: r?.found ?? 0 }
}

/** Requests one caller made today. */
export const usedToday = async (caller: string) => (await usageToday(caller)).requests

/** Requests every caller of one provider's key made today: "gnews" and every "gnews:…". */
export async function accountUsedToday(provider: string) {
  const r = await one<{ n: number }>(`SELECT coalesce(sum(requests), 0)::int AS n FROM leads_usage WHERE (provider = $1 OR provider LIKE $1 || ':%') AND day = ${today}`, [provider])
  return r?.n ?? 0
}

/** What one caller may still ask for today: its own share, and what is left of the account's quota. */
export const budgetLeft = (share: number, usedByCaller: number, quota = Infinity, usedByAccount = usedByCaller) => Math.max(0, Math.min(share - usedByCaller, quota - usedByAccount))
