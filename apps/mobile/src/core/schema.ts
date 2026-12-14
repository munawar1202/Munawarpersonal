import { META_SYNC_CURSOR } from './constants';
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
      actual_end: 'time', trip_type: 'text', party_size: 'int', price_cents: 'int', status: 'text', source: 'text',
      external_id: 'text', external_payload: 'json', notes: 'text', locked_at: 'time', booking_ref: 'text',
      cancel_reason: 'text', cancel_note: 'text', cancelled_at: 'time', photo_consent: 'bool', photo_consent_version: 'int',
    },
  },
  payments: {
    columns: { ...BASE, charter_id: 'text', kind: 'text', amount_cents: 'int', method: 'text', received_at: 'time', note: 'text', photo_id: 'text' },
  },
  engine_readings: { columns: { ...BASE, charter_id: 'text', engine: 'text', phase: 'text', hours: 'real', photo_id: 'text' } },
  expenses: {
    columns: {
      ...BASE, charter_id: 'text', category: 'text', amount_cents: 'int', vendor: 'text',
      payment_method: 'text', spent_at: 'time', notes: 'text', photo_id: 'text',
      paid_by: 'text', needs_approval: 'bool', estimate_photo_id: 'text', work_day_id: 'text',
    },
    // The owner's decision on a repair, made in the back office. The phone shows it but never sends it.
    serverOnly: { approval: 'text', approval_at: 'time' },
  },
  signoffs: {
    columns: {
      ...BASE, charter_id: 'text', kind: 'text', signer_name: 'text', signature_photo_id: 'text', rating: 'int',
      comment: 'text', waiver_accepted: 'bool', waiver_version: 'int', signed_at: 'time',
    },
  },
  media: {
    columns: { ...BASE, kind: 'text', charter_id: 'text', content_type: 'text', size_bytes: 'int', sha256: 'text' },
    // The server decides these; the phone stores them but never sends them.
    serverOnly: { upload_status: 'text', uploaded_at: 'time' },
  },
  charter_events: {
    columns: {
      ...BASE, charter_id: 'text', kind: 'text', reason: 'text', note: 'text', from_start: 'time', to_start: 'time', at: 'time', by: 'text',
    },
  },
  // The phone may add a type; only the owner renames or hides one.
  task_types: { columns: { ...BASE, name: 'text' }, serverOnly: { social: 'bool', hidden: 'bool' } },
  // Tasks and their files. The phone only sends the ones Cody made himself (origin 'phone').
  posts: {
    columns: {
      ...BASE, origin: 'text', title: 'text', type_id: 'text', caption: 'text', platforms: 'json', post_by: 'text', note: 'text', sent_at: 'time',
    },
    serverOnly: { created_by: 'text' },
  },
  post_files: {
    columns: { ...BASE, post_id: 'text', position: 'int', media_id: 'text', file_name: 'text', content_type: 'text', size_bytes: 'int' },
    serverOnly: { upload_status: 'text' },
  },
  // Cody's answers on a task: done, can't do it, or back on his list.
  post_updates: { columns: { ...BASE, post_id: 'text', status: 'text', link: 'text', note: 'text', at: 'time' } },
  work_days: {
    columns: {
      ...BASE, day: 'text', kind: 'text', started_at: 'time', ended_at: 'time', site: 'text',
      start_lat: 'real', start_lng: 'real', end_lat: 'real', end_lng: 'real', notes: 'text', hours: 'real',
    },
  },
};

const SQL_TYPE: Record<ColumnType, string> = { text: 'TEXT', time: 'TEXT', json: 'TEXT', int: 'INTEGER', bool: 'INTEGER', real: 'REAL' };

/** Columns added after the first build shipped. The first migration must not create them; a later one adds them. */
const ADDED_LATER: Record<string, string[]> = {
  charters: ['price_cents', 'booking_ref', 'cancel_reason', 'cancel_note', 'cancelled_at', 'photo_consent', 'photo_consent_version'],
  media: ['charter_id'],
  payments: ['note', 'photo_id'],
  expenses: ['paid_by', 'needs_approval', 'estimate_photo_id', 'work_day_id', 'approval', 'approval_at'],
  work_days: ['hours'],
  posts: ['origin', 'title', 'type_id'],
};
/** Whole tables added after the first build shipped. */
const TABLES_ADDED_LATER = ['work_days', 'charter_events', 'posts', 'post_files', 'post_updates', 'task_types'];

function createTable(name: string): string {
  const { columns, serverOnly = {} } = SYNCED_TABLES[name];
  const original = Object.entries({ ...columns, ...serverOnly }).filter(([column]) => !ADDED_LATER[name]?.includes(column));
  const definitions = original.map(
    ([column, type]) => `${column} ${SQL_TYPE[type]}${column === 'id' ? ' PRIMARY KEY NOT NULL' : ''}`,
  );
  return `CREATE TABLE ${name} (${definitions.join(', ')});`;
}

/** Each entry upgrades the phone's database by one version. Only ever add to the end. */
const MIGRATIONS: string[] = [
  [
    ...Object.keys(SYNCED_TABLES).filter((table) => !TABLES_ADDED_LATER.includes(table)).map(createTable),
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
  [
    'ALTER TABLE charters ADD COLUMN price_cents INTEGER;',
    'CREATE INDEX charters_scheduled_start ON charters (scheduled_start);',
    'CREATE INDEX payments_charter ON payments (charter_id);',
    'CREATE INDEX engine_readings_charter ON engine_readings (charter_id);',
    'CREATE INDEX expenses_spent_at ON expenses (spent_at);',
    'CREATE INDEX signoffs_charter ON signoffs (charter_id);',
  ].join('\n'),
  [
    createTable('work_days'),
    'CREATE INDEX work_days_day ON work_days (day);',
    "ALTER TABLE expenses ADD COLUMN paid_by TEXT DEFAULT 'company';",
    'ALTER TABLE expenses ADD COLUMN needs_approval INTEGER DEFAULT 0;',
    'ALTER TABLE expenses ADD COLUMN estimate_photo_id TEXT;',
    'ALTER TABLE expenses ADD COLUMN work_day_id TEXT;',
  ].join('\n'),
  [
    "ALTER TABLE charters ADD COLUMN booking_ref TEXT DEFAULT '';",
    'ALTER TABLE expenses ADD COLUMN approval TEXT;',
    'ALTER TABLE expenses ADD COLUMN approval_at TEXT;',
  ].join('\n'),
  [
    createTable('charter_events'),
    'CREATE INDEX charter_events_charter ON charter_events (charter_id);',
    "ALTER TABLE charters ADD COLUMN cancel_reason TEXT DEFAULT '';",
    "ALTER TABLE charters ADD COLUMN cancel_note TEXT DEFAULT '';",
    'ALTER TABLE charters ADD COLUMN cancelled_at TEXT;',
    "ALTER TABLE payments ADD COLUMN note TEXT DEFAULT '';",
    'ALTER TABLE payments ADD COLUMN photo_id TEXT;',
  ].join('\n'),
  'ALTER TABLE work_days ADD COLUMN hours REAL;',
  [
    'ALTER TABLE media ADD COLUMN charter_id TEXT;',
    'CREATE INDEX media_charter ON media (charter_id);',
    'ALTER TABLE charters ADD COLUMN photo_consent INTEGER;',
    'ALTER TABLE charters ADD COLUMN photo_consent_version INTEGER;',
  ].join('\n'),
  [
    createTable('posts'),
    createTable('post_files'),
    createTable('post_updates'),
    'CREATE INDEX post_files_post ON post_files (post_id);',
    'CREATE INDEX post_updates_post ON post_updates (post_id);',
  ].join('\n'),
  [
    createTable('task_types'),
    'ALTER TABLE posts ADD COLUMN origin TEXT;',
    'ALTER TABLE posts ADD COLUMN title TEXT;',
    'ALTER TABLE posts ADD COLUMN type_id TEXT;',
    // An older app skipped the parts of a sync it did not know, so ask the server for everything once more.
    `DELETE FROM meta WHERE key = '${META_SYNC_CURSOR}';`,
  ].join('\n'),
];

/** `upTo` exists so a test can build the database of an older app version and then upgrade it. */
export async function migrate(db: SqlDb, upTo = MIGRATIONS.length): Promise<void> {
  const current = (await db.first<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  for (let version = current; version < upTo; version++) {
    await db.transaction(async (tx) => {
      await tx.exec(MIGRATIONS[version]);
      await tx.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}
