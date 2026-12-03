import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';

import { DATABASE_NAME } from '@/core/constants';
import { createSqlDb, type SqlDb } from '@/core/db';
import type { Deps } from '@/core/deps';
import { migrate } from '@/core/schema';

let opening: Promise<SqlDb> | null = null;

/** The phone's local database. Opened once; every caller shares it. */
export function getDb(): Promise<SqlDb> {
  opening ??= (async () => {
    const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
    // Write-ahead logging: a write survives the app being killed the instant after it returns.
    await database.execAsync('PRAGMA journal_mode = WAL;');
    const db = createSqlDb({
      exec: (sql) => database.execAsync(sql),
      run: async (sql, params = []) => {
        await database.runAsync(sql, params);
      },
      all: (sql, params = []) => database.getAllAsync(sql, params),
    });
    await migrate(db);
    return db;
  })();
  return opening;
}

export const deps: Deps = {
  now: () => new Date(),
  newId: () => Crypto.randomUUID(),
};
