/**
 * The phone's half of sync. The server's half and the rules both sides follow are in
 * services/api/app/sync.py.
 *
 * Sending: every local change adds a row to `outbox` in the same transaction as the change.
 * A send takes the current state of each queued record, and removes only the queue rows it
 * actually covered, so a change made while the send is in flight goes out next time.
 *
 * Receiving: the phone asks for everything after the last change number it stored, and never
 * lets an incoming copy overwrite a record that still has unsent local changes.
 */

import type { Changes, ServerRecord, SyncApi } from './api';
import { META_LAST_SYNCED_AT, META_SETTINGS, META_SYNC_CURSOR, PULL_PAGE_SIZE, PUSH_BATCH_SIZE } from './constants';
import type { SqlDb, SqlTx, SqlValue } from './db';
import { getMeta, setMeta } from './meta';
import { SYNCED_TABLES, type ColumnType } from './schema';

type Queued = { table_name: string; record_id: string; max_seq: number };
type LocalRow = { [column: string]: SqlValue };

export type SyncResult = { pushed: number; rejected: number; pulled: number };

function toServer(type: ColumnType, value: SqlValue): unknown {
  if (value === null) return null;
  if (type === 'bool') return value !== 0;
  if (type === 'json') return JSON.parse(String(value));
  return value;
}

function toLocal(type: ColumnType, value: unknown): SqlValue {
  if (value === null || value === undefined) return null;
  if (type === 'bool') return value ? 1 : 0;
  if (type === 'json') return JSON.stringify(value);
  // The server writes times as "+00:00" with microseconds; store one format so they compare as text.
  if (type === 'time') return new Date(String(value)).toISOString();
  return value as SqlValue;
}

const placeholders = (count: number) => Array(count).fill('?').join(', ');

export async function pushChanges(db: SqlDb, api: SyncApi): Promise<{ pushed: number; rejected: number }> {
  let pushed = 0;
  let rejected = 0;

  for (;;) {
    const queued = await db.all<Queued>(
      `SELECT table_name, record_id, MAX(seq) AS max_seq FROM outbox
       WHERE error IS NULL GROUP BY table_name, record_id ORDER BY MIN(seq) LIMIT ?`,
      [PUSH_BATCH_SIZE],
    );
    if (queued.length === 0) break;

    const changes: Changes = {};
    for (const table of new Set(queued.map((q) => q.table_name))) {
      const ids = queued.filter((q) => q.table_name === table).map((q) => q.record_id);
      const columns = SYNCED_TABLES[table].columns;
      const rows = await db.all<LocalRow>(`SELECT * FROM ${table} WHERE id IN (${placeholders(ids.length)})`, ids);
      changes[table] = rows.map((row) => {
        const record: ServerRecord = {};
        for (const [column, type] of Object.entries(columns)) record[column] = toServer(type, row[column]);
        return record;
      });
    }

    const response = await api.push(changes);

    const seqOf = new Map(queued.map((q) => [`${q.table_name}/${q.record_id}`, q.max_seq]));
    let settled = 0;
    await db.transaction(async (tx) => {
      for (const outcome of [response.applied, response.unchanged]) {
        for (const [table, ids] of Object.entries(outcome)) {
          for (const id of ids) {
            const seq = seqOf.get(`${table}/${id}`);
            if (seq === undefined) continue;
            // Up to the row this send covered: anything queued later stays for the next send.
            await tx.run('DELETE FROM outbox WHERE table_name = ? AND record_id = ? AND seq <= ?', [table, id, seq]);
            pushed++;
            settled++;
          }
        }
      }
      for (const refusal of response.rejected) {
        const seq = refusal.id === null ? undefined : seqOf.get(`${refusal.table}/${refusal.id}`);
        if (seq === undefined) continue;
        await tx.run('DELETE FROM outbox WHERE table_name = ? AND record_id = ? AND seq < ?', [refusal.table, refusal.id, seq]);
        await tx.run('UPDATE outbox SET error = ? WHERE seq = ?', [refusal.reason, seq]);
        rejected++;
        settled++;
      }
    });
    // A server that answers without mentioning our records would otherwise loop forever.
    if (settled === 0) break;
  }
  return { pushed, rejected };
}

async function storeRow(tx: SqlTx, table: string, incoming: ServerRecord): Promise<boolean> {
  const { columns, serverOnly = {} } = SYNCED_TABLES[table];
  const id = String(incoming.id);
  const unsent = await tx.first('SELECT 1 FROM outbox WHERE table_name = ? AND record_id = ? LIMIT 1', [table, id]);
  if (unsent) return false;

  const updatedAt = toLocal('time', incoming.updated_at);
  const local = await tx.first<{ updated_at: string }>(`SELECT updated_at FROM ${table} WHERE id = ?`, [id]);
  if (local && updatedAt !== null && local.updated_at > updatedAt) return false;

  const all = Object.entries({ ...columns, ...serverOnly });
  await tx.run(
    `INSERT OR REPLACE INTO ${table} (${all.map(([column]) => column).join(', ')}) VALUES (${placeholders(all.length)})`,
    all.map(([column, type]) => toLocal(type, incoming[column])),
  );
  return true;
}

export async function pullChanges(db: SqlDb, api: SyncApi): Promise<number> {
  let pulled = 0;
  for (;;) {
    const cursor = Number((await getMeta(db, META_SYNC_CURSOR)) ?? 0);
    const page = await api.pull(cursor, PULL_PAGE_SIZE);

    pulled += await db.transaction(async (tx) => {
      let stored = 0;
      for (const [table, rows] of Object.entries(page.changes)) {
        if (table === 'settings') {
          const data = rows[0]?.data;
          if (data) await setMeta(tx, META_SETTINGS, JSON.stringify(data));
        } else if (table in SYNCED_TABLES) {
          for (const row of rows) if (await storeRow(tx, table, row)) stored++;
        }
        // Anything else is from a newer server than this app version knows: skip it.
      }
      // Saved with the rows, so a crash can never leave them out of step.
      await setMeta(tx, META_SYNC_CURSOR, String(page.cursor));
      return stored;
    });

    if (!page.has_more || page.cursor <= cursor) break;
  }
  return pulled;
}

export async function syncOnce(db: SqlDb, api: SyncApi, now: () => Date = () => new Date()): Promise<SyncResult> {
  const sent = await pushChanges(db, api);
  const pulled = await pullChanges(db, api);
  await setMeta(db, META_LAST_SYNCED_AT, now().toISOString());
  return { ...sent, pulled };
}
