import type { SqlTx, SqlValue } from './db';
import { enqueue } from './outbox';
import { SYNCED_TABLES } from './schema';

export type Fields = Record<string, SqlValue>;

/** What every synced record carries besides its own fields. */
export type Stamped = { id: string; created_at: string; updated_at: string; deleted_at: string | null };

/**
 * Saves a new record and queues it for sync. Always call inside a transaction, so the record
 * and its place in the queue can never come apart.
 */
export async function insertRecord(tx: SqlTx, table: string, id: string, fields: Fields, now: Date): Promise<void> {
  const stamp = now.toISOString();
  const row: Fields = { ...fields, id, created_at: stamp, updated_at: stamp, deleted_at: null };
  const columns = Object.keys(SYNCED_TABLES[table].columns);
  await tx.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    columns.map((column) => row[column] ?? null),
  );
  await enqueue(tx, table, id, now);
}

/** Changes some fields of a record and queues it again. */
export async function patchRecord(tx: SqlTx, table: string, id: string, fields: Fields, now: Date): Promise<void> {
  const previous = await tx.first<{ updated_at: string }>(`SELECT updated_at FROM ${table} WHERE id = ?`, [id]);
  if (!previous) return;
  // The server keeps whichever copy has the later time, so an edit must always move it forward,
  // even if the phone's clock was set back or two edits land in the same millisecond.
  const stamp = new Date(Math.max(now.getTime(), new Date(previous.updated_at).getTime() + 1)).toISOString();
  const names = Object.keys(fields);
  await tx.run(
    `UPDATE ${table} SET ${names.map((name) => `${name} = ?`).join(', ')}${names.length ? ', ' : ''}updated_at = ? WHERE id = ?`,
    [...names.map((name) => fields[name]), stamp, id],
  );
  await enqueue(tx, table, id, now);
}

/** Records are never erased, only marked removed, so the server learns about it too. */
export function removeRecord(tx: SqlTx, table: string, id: string, now: Date): Promise<void> {
  return patchRecord(tx, table, id, { deleted_at: now.toISOString() }, now);
}
