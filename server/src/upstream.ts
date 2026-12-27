/**
 * Asking another service for JSON, safely. Used by the providers that carry a key or spend a
 * metered allowance (hotel rates, timetables, open tracking data):
 *   - a redirect is an error, never followed: a key in a header must not travel to another host;
 *   - the answer is read up to a size limit and no further;
 *   - the request gives up after its time limit.
 * And a persisted daily allowance (table leads_usage, as the news providers use: leads/usage.ts),
 * so a restart or a new deploy does not start the day's count again.
 */
import { countUsage, usedToday } from './leads/usage'

export class UpstreamError extends Error {
  constructor(message: string, public status: number, public retryAfterS: number | null = null) {
    super(message)
  }
}

const MB = 1024 * 1024

/** GET or POST and read JSON. 204: null. Any other status but 2xx: UpstreamError with the status. */
export async function fetchJson(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}, opts: { timeoutMs?: number; maxBytes?: number; name?: string } = {}): Promise<{ status: number; headers: Headers; body: unknown }> {
  const name = opts.name ?? new URL(url).hostname
  const max = opts.maxBytes ?? 4 * MB
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(opts.timeoutMs ?? 15000) })
  if (res.status === 204) return { status: 204, headers: res.headers, body: null }
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {})
    throw new UpstreamError(`${name} sent more than ${Math.round(max / MB)} MB`, res.status)
  }
  // Read no more than the limit, whatever the service says its length is.
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = res.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      throw new UpstreamError(`${name} sent more than ${Math.round(max / MB)} MB`, res.status)
    }
    chunks.push(value)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (!res.ok) {
    const after = Number(res.headers.get('retry-after') ?? res.headers.get('x-rate-limit-retry-after-seconds'))
    throw new UpstreamError(`${name} answered ${res.status}: ${text.slice(0, 160)}`, res.status, Number.isFinite(after) && after > 0 ? after : null)
  }
  try {
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null }
  } catch {
    throw new UpstreamError(`${name} did not answer in JSON`, res.status)
  }
}

/** What a caller has spent today (UTC), kept in the database. Zero when the database cannot be read: the caller's own pause rules still apply. */
export const spentToday = (caller: string) => usedToday(caller).catch(() => 0)

/**
 * Spend `units` of a caller's daily allowance, if that keeps it within `cap`. False: not spent, do
 * not ask. Two requests at the same instant can both pass; the overshoot is one request.
 */
export async function spend(caller: string, cap: number, units = 1): Promise<boolean> {
  if ((await spentToday(caller)) + units > cap) return false
  await countUsage(caller, 'requests', units).catch(() => {})
  return true
}
