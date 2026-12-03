export type SqlValue = string | number | null;

/** The three things a SQLite library must offer. expo-sqlite on the phone, node:sqlite in tests. */
export type SqlDriver = {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
};

export type SqlTx = SqlDriver & {
  first<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
};

export type SqlDb = SqlTx & {
  /** Runs `task` as one all-or-nothing unit. Use the `tx` it is given, not the outer db. */
  transaction<T>(task: (tx: SqlTx) => Promise<T>): Promise<T>;
};

/**
 * Wraps a driver so that only one piece of work touches the database at a time.
 * Without this, a sync running in the background could slip a statement into the middle
 * of a transaction started by a button press.
 */
export function createSqlDb(driver: SqlDriver): SqlDb {
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work, work);
    queue = result.catch(() => undefined);
    return result;
  };

  const direct: SqlTx = {
    exec: (sql) => driver.exec(sql),
    run: (sql, params) => driver.run(sql, params),
    all: (sql, params) => driver.all(sql, params),
    first: async <T>(sql: string, params?: SqlValue[]) => (await driver.all<T>(sql, params))[0] ?? null,
  };

  return {
    exec: (sql) => inTurn(() => direct.exec(sql)),
    run: (sql, params) => inTurn(() => direct.run(sql, params)),
    all: (sql, params) => inTurn(() => direct.all(sql, params)),
    first: (sql, params) => inTurn(() => direct.first(sql, params)),
    transaction: (task) =>
      inTurn(async () => {
        await direct.exec('BEGIN IMMEDIATE');
        try {
          const result = await task(direct);
          await direct.exec('COMMIT');
          return result;
        } catch (error) {
          await direct.exec('ROLLBACK');
          throw error;
        }
      }),
  };
}
