import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { createSqlDb, type SqlDb, type SqlDriver } from '@/core/db';
import { migrate } from '@/core/schema';
import type { Deps } from '@/core/deps';

/** The phone uses expo-sqlite; tests run the very same SQL on Node's built-in SQLite. */
export function nodeDriver(path: string): SqlDriver & { close(): void } {
  const database = new DatabaseSync(path);
  return {
    exec: async (sql) => database.exec(sql),
    run: async (sql, params = []) => void database.prepare(sql).run(...params),
    all: async <T>(sql: string, params: (string | number | null)[] = []) => database.prepare(sql).all(...params) as T[],
    close: () => database.close(),
  };
}

export async function openTestDb(path = ':memory:'): Promise<SqlDb & { close(): void }> {
  const driver = nodeDriver(path);
  const db = createSqlDb(driver);
  await migrate(db);
  return Object.assign(db, { close: () => driver.close() });
}

/** A clock the test controls. */
export function testDeps(start: string): Deps & { advance(minutes: number): void; set(iso: string): void } {
  let now = new Date(start);
  return {
    now: () => new Date(now),
    newId: () => randomUUID(),
    advance: (minutes) => {
      now = new Date(now.getTime() + minutes * 60_000);
    },
    set: (iso) => {
      now = new Date(iso);
    },
  };
}
