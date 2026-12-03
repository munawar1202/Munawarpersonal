import type { SqlTx } from './db';

/** Call inside the same transaction as the change itself, so the two can never come apart. */
export async function enqueue(tx: SqlTx, table: string, recordId: string, queuedAt: Date): Promise<void> {
  await tx.run('INSERT INTO outbox (table_name, record_id, queued_at) VALUES (?, ?, ?)', [table, recordId, queuedAt.toISOString()]);
}

/** Records with changes still waiting to be sent. */
export async function pendingCount(db: SqlTx): Promise<number> {
  const row = await db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM (SELECT DISTINCT table_name, record_id FROM outbox WHERE error IS NULL)`,
  );
  return row?.n ?? 0;
}

/** Records the server refused and that have not been edited since. */
export async function failedCount(db: SqlTx): Promise<number> {
  const row = await db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM (
       SELECT DISTINCT table_name, record_id FROM outbox AS failed
       WHERE error IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM outbox AS newer
         WHERE newer.table_name = failed.table_name AND newer.record_id = failed.record_id AND newer.error IS NULL
       )
     )`,
  );
  return row?.n ?? 0;
}
