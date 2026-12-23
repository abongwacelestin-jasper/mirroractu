/**
 * A signed-in reader's habits, kept with the account (the reader_state table): saved stories and
 * headlines, followed desks, what For you has learned, the streak. One JSON document per kind.
 *
 * A browser never overwrites what is stored. It sends its copy, and that copy is joined with the
 * stored one by the rules the website also uses (src/lib/readerState.ts), under a row lock, so
 * two devices writing at the same moment both keep what they did.
 */
import { type Docs, type Kind, KINDS, cleanDoc, emptyDoc, isKind, mergeDoc } from '../../../src/lib/readerState'
import { pool, q } from '../db'

/** Every kind this reader has stored. */
export async function readState(readerId: number, now = Date.now()): Promise<Partial<Docs>> {
  const rows = await q<{ kind: string; data: unknown }>('SELECT kind, data FROM reader_state WHERE reader_id = $1', [readerId])
  const out: Record<string, unknown> = {}
  for (const r of rows) {
    if (!isKind(r.kind)) continue
    const doc = cleanDoc(r.kind, r.data, now)
    if (doc) out[r.kind] = doc
  }
  return out as Partial<Docs>
}

/** Join a browser's copy of one kind with the stored one, store the result and return it. */
export async function joinState<K extends Kind>(readerId: number, kind: K, incoming: Docs[K], now = Date.now()): Promise<Docs[K]> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // The row must exist to be locked: the first write for this kind makes it, empty.
    await client.query('INSERT INTO reader_state (reader_id, kind, data) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [readerId, kind, JSON.stringify(emptyDoc(kind))])
    const row = (await client.query<{ data: unknown }>('SELECT data FROM reader_state WHERE reader_id = $1 AND kind = $2 FOR UPDATE', [readerId, kind])).rows[0]
    const stored = cleanDoc(kind, row?.data, now) ?? emptyDoc(kind)
    const joined = mergeDoc(kind, stored, incoming, now)
    await client.query('UPDATE reader_state SET data = $3, updated_at = now() WHERE reader_id = $1 AND kind = $2', [readerId, kind, JSON.stringify(joined)])
    await client.query('COMMIT')
    return joined
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

export { KINDS }
