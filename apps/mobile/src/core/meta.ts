import type { SqlTx } from './db';

export async function getMeta(db: SqlTx, key: string): Promise<string | null> {
  return (await db.first<{ value: string | null }>('SELECT value FROM meta WHERE key = ?', [key]))?.value ?? null;
}

export async function setMeta(db: SqlTx, key: string, value: string): Promise<void> {
  await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
}
