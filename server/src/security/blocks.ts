/**
 * Networks an administrator has blocked (table security_blocks).
 *
 * The check runs on every request, so it never touches the database: the live blocks are held in
 * a Map in memory, looked up by the request's address and by its network (two lookups, whatever
 * the number of blocks). The Map is loaded again every 30 seconds and at once when any API
 * instance says the list changed (bus.ts), so a block or an unblock takes effect everywhere
 * within moments. A block's end time is checked at lookup, so it stops by itself on time even if
 * the list has not been loaded again yet.
 *
 * What a block does (decide):
 *   scope 'writes'   anything that changes something (not GET/HEAD/OPTIONS) is refused with 403.
 *                    Reading still works, up to READS_PER_MINUTE a minute for the whole network;
 *                    past that reading is refused too. A /24 can hold innocent readers, and
 *                    reading the news harms nobody; hammering it does.
 *   scope 'all'      every request is refused.
 * Never refused: the health checks, and a signed-in dashboard's own /admin/ requests (so an
 * administrator who blocks their own network by mistake can still undo it; sign-in itself is not
 * exempt, so a blocked network cannot keep guessing passwords).
 */
import { onBus, publish } from '../bus'
import { q } from '../db'
import { log } from '../log'
import { blockKeys } from './net'

export type Block = { id: number; network: string; scope: 'writes' | 'all'; expires: number | null }
export const READS_PER_MINUTE = 30
const REFRESH_MS = 30_000

let live = new Map<string, Block>()
/** Reads by a blocked network in the minute in progress: at most one entry per block. */
const reads = new Map<string, { minute: number; n: number }>()

/** The live block covering an address, if any. Two Map lookups. */
export function blockFor(ip: string, now = Date.now(), blocks: Map<string, Block> = live): Block | null {
  if (!blocks.size) return null
  const keys = blockKeys(ip)
  if (!keys) return null
  for (const key of keys) {
    const b = blocks.get(key)
    if (b && (b.expires === null || b.expires > now)) return b
  }
  return null
}

/** Whether a request from a blocked network is refused. `readsThisMinute` counts this request. */
export function decide(block: Block, method: string, readsThisMinute: number): boolean {
  if (block.scope === 'all') return true
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) return true
  return readsThisMinute > READS_PER_MINUTE
}

/** For the request hook: the block that refuses this request, or null. */
export function refusedBy(ip: string, method: string): Block | null {
  const block = blockFor(ip)
  if (!block) return null
  let count = 0
  if (block.scope === 'writes' && ['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const minute = Math.floor(Date.now() / 60000)
    const r = reads.get(block.network)
    if (r && r.minute === minute) count = ++r.n
    else {
      reads.set(block.network, { minute, n: 1 })
      count = 1
    }
  }
  return decide(block, method, count) ? block : null
}

export async function loadBlocks() {
  const rows = await q<{ id: string; network: string; scope: 'writes' | 'all'; expires_at: Date | null }>('SELECT id, network, scope, expires_at FROM security_blocks WHERE removed_at IS NULL AND (expires_at IS NULL OR expires_at > now())')
  const next = new Map<string, Block>()
  for (const r of rows) next.set(r.network, { id: Number(r.id), network: r.network, scope: r.scope, expires: r.expires_at ? new Date(r.expires_at).getTime() : null })
  live = next
  for (const key of reads.keys()) if (!next.has(key)) reads.delete(key)
}

/** Tell every API instance the list changed. */
export const blocksChanged = () => publish('security.blocks')

let started = false
export function startBlocks() {
  if (started) return
  started = true
  const load = () => void loadBlocks().catch((e) => log.warn(`Security: could not load the blocked networks: ${e?.message ?? e}`))
  load()
  setInterval(load, REFRESH_MS).unref()
  onBus((m) => m.t === 'security.blocks' && load())
}
