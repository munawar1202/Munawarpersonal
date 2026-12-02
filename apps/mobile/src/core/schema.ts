import type { SqlDb } from './db';

export type ColumnType = 'text' | 'int' | 'real' | 'bool' | 'json' | 'time';

const BASE: Record<string, ColumnType> = {
  id: 'text',
  created_at: 'time',
  updated_at: 'time',
  deleted_at: 'time',
};

/**
 * Every table that syncs with the server, and what the phone sends for each.
 * Mirrors the server's schemas (services/api/app/schemas.py); keep the two in step.
 */
export const SYNCED_TABLES: Record<string, { columns: Record<string, ColumnType>; serverOnly?: Record<string, ColumnType> }> = {
  shifts: { columns: { ...BASE, clock_in_at: 'time', clock_out_at: 'time', notes: 'text', edited: 'bool' } },
  customers: { columns: { ...BASE, name: 'text', phone: 'text', email: 'text' } },
  charters: {
    columns: {
      ...BASE, customer_id: 'text', scheduled_start: 'time', scheduled_end: 'time', actual_start: 'time',
      actual_end: 'time', trip_type: 'text', party_size: 'int', status: 'text', source: 'text',
      external_id: 'text', external_payload: 'json', notes: 'text', locked_at: 'time',
    },
  },
  payments: { columns: { ...BASE, charter_id: 'text', kind: 'text', amount_cents: 'int', method: 'text', received_at: 'time' } },
  engine_readings: { columns: { ...BASE, charter_id: 'text', engine: 'text', phase: 'text', hours: 'real', photo_id: 'text' } },
  expenses: {
    columns: {
      ...BASE, charter_id: 'text', category: 'text', amount_cents: 'int', vendor: 'text',
      payment_method: 'text', spent_at: 'time', notes: 'text', photo_id: 'text',
    },
  },
  signoffs: {
    columns: {
      ...BASE, charter_id: 'text', kind: 'text', signer_name: 'text', signature_photo_id: 'text', rating: 'int',
      comment: 'text', waiver_accepted: 'bool', waiver_version: 'int', signed_at: 'time',
    },
  },
  media: {
    columns: { ...BASE, kind: 'text', content_type: 'text', size_bytes: 'int', sha256: 'text' },
    // The server decides these; the phone stores them but never sends them.
    serverOnly: { upload_status: 'text', uploaded_at: 'time' },
  },
};

const SQL_TYPE: Record<ColumnType, string> = { text: 'TEXT', time: 'TEXT', json: 'TEXT', int: 'INTEGER', bool: 'INTEGER', real: 'REAL' };

function createTable(name: string): string {
  const { columns, serverOnly = {} } = SYNCED_TABLES[name];
  const definitions = Object.entries({ ...columns, ...serverOnly }).map(
    ([column, type]) => `${column} ${SQL_TYPE[type]}${column === 'id' ? ' PRIMARY KEY NOT NULL' : ''}`,
  );
  return `CREATE TABLE ${name} (${definitions.join(', ')});`;
}

/** Each entry upgrades the phone's database by one version. Only ever add to the end. */
const MIGRATIONS: string[] = [
  [
    ...Object.keys(SYNCED_TABLES).map(createTable),
    // One row per local change that the server has not confirmed yet.
    `CREATE TABLE outbox (
       seq INTEGER PRIMARY KEY AUTOINCREMENT,
       table_name TEXT NOT NULL,
       record_id TEXT NOT NULL,
       queued_at TEXT NOT NULL,
       error TEXT
     );`,
    'CREATE INDEX outbox_record ON outbox (table_name, record_id);',
    'CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT);',
    'CREATE INDEX shifts_clock_in ON shifts (clock_in_at);',
  ].join('\n'),
];

export async function migrate(db: SqlDb): Promise<void> {
  const current = (await db.first<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  for (let version = current; version < MIGRATIONS.length; version++) {
    await db.transaction(async (tx) => {
      await tx.exec(MIGRATIONS[version]);
      await tx.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}
