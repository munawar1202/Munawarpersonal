import { describe, expect, it } from 'vitest';

import { ApiError, type PullResponse, type PushResponse, type SyncApi } from '@/core/api';
import { getMeta } from '@/core/meta';
import { failedCount, pendingCount } from '@/core/outbox';
import { clockIn, clockOut } from '@/core/shifts';
import { pullChanges, syncOnce } from '@/core/sync';

import { openTestDb, testDeps } from './helpers';

const NINE_AM = '2026-07-10T13:00:00.000Z';
const EMPTY_PULL: PullResponse = { changes: {}, cursor: 0, has_more: false };

type Record = { [field: string]: unknown };

/** A stand-in server: accepts everything unless told otherwise, and remembers what it was sent. */
function fakeApi(overrides: Partial<SyncApi> = {}) {
  const pushed: { [table: string]: Record[] }[] = [];
  const pulledFrom: number[] = [];
  const api: SyncApi = {
    push: async (changes) => {
      pushed.push(changes);
      const applied: PushResponse['applied'] = {};
      for (const [table, rows] of Object.entries(changes)) applied[table] = rows.map((r) => String(r.id));
      return { applied, unchanged: {}, rejected: [] };
    },
    pull: async (cursor) => {
      pulledFrom.push(cursor);
      return { ...EMPTY_PULL, cursor };
    },
    ...overrides,
  };
  return { api, pushed, pulledFrom };
}

function serverShift(fields: Record = {}): Record {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    created_at: '2026-07-01T12:00:00+00:00',
    updated_at: '2026-07-01T12:00:00+00:00',
    deleted_at: null,
    device_id: '22222222-2222-4222-8222-222222222222',
    server_seq: 7,
    clock_in_at: '2026-07-01T12:00:00+00:00',
    clock_out_at: '2026-07-01T16:00:00+00:00',
    notes: 'from another phone',
    edited: true,
    ...fields,
  };
}

const pullOnce = (rows: { [table: string]: Record[] }, cursor = 7): SyncApi['pull'] => {
  let served = false;
  return async (from) => {
    if (served) return { ...EMPTY_PULL, cursor: from };
    served = true;
    return { changes: rows, cursor, has_more: false };
  };
};

describe('sending changes to the server', () => {
  it('sends pending records in the shape the server expects, then clears the queue', async () => {
    const db = await openTestDb();
    const shift = await clockIn(db, testDeps(NINE_AM));
    const { api, pushed } = fakeApi();

    const result = await syncOnce(db, api);

    expect(pushed[0].shifts).toEqual([
      {
        id: shift.id, created_at: NINE_AM, updated_at: NINE_AM, deleted_at: null,
        clock_in_at: NINE_AM, clock_out_at: null, notes: '', edited: false,
      },
    ]);
    expect(result.pushed).toBe(1);
    expect(await pendingCount(db)).toBe(0);
  });

  it('a record the server already has also leaves the queue', async () => {
    const db = await openTestDb();
    const shift = await clockIn(db, testDeps(NINE_AM));
    const { api } = fakeApi({ push: async () => ({ applied: {}, unchanged: { shifts: [shift.id] }, rejected: [] }) });

    await syncOnce(db, api);

    expect(await pendingCount(db)).toBe(0);
  });

  it('keeps everything queued when there is no signal', async () => {
    const db = await openTestDb();
    await clockIn(db, testDeps(NINE_AM));
    const { api } = fakeApi({
      push: async () => {
        throw new TypeError('Network request failed');
      },
    });

    await expect(syncOnce(db, api)).rejects.toThrow('Network request failed');

    expect(await pendingCount(db)).toBe(1);
  });

  it('sends a record once even after several edits', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await clockIn(db, deps);
    deps.advance(60);
    await clockOut(db, deps);
    const { api, pushed } = fakeApi();

    await syncOnce(db, api);

    expect(pushed).toHaveLength(1);
    expect(pushed[0].shifts).toHaveLength(1);
    expect(pushed[0].shifts[0].clock_out_at).toBe('2026-07-10T14:00:00.000Z');
  });

  it('an edit made while a send is in flight is not lost: it goes out in a follow-up send', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const shift = await clockIn(db, deps);
    const { api, pushed } = fakeApi();
    const acceptAll = api.push;
    api.push = async (changes) => {
      if (pushed.length === 0) {
        deps.advance(30);
        await clockOut(db, deps); // Cody taps Clock Out while the first send is still on its way
      }
      return acceptAll(changes);
    };

    await syncOnce(db, api);

    expect(pushed).toHaveLength(2);
    expect(pushed[0].shifts[0]).toMatchObject({ id: shift.id, clock_out_at: null });
    expect(pushed[1].shifts[0]).toMatchObject({ id: shift.id, clock_out_at: '2026-07-10T13:30:00.000Z' });
    expect(await pendingCount(db)).toBe(0);
  });

  it('a record the server refuses is set aside with the reason, not resent forever', async () => {
    const db = await openTestDb();
    const shift = await clockIn(db, testDeps(NINE_AM));
    const refuse: SyncApi['push'] = async () => ({
      applied: {}, unchanged: {}, rejected: [{ table: 'shifts', id: shift.id, reason: 'clock_in_at: bad value' }],
    });
    const { api, pushed } = fakeApi({ push: refuse });

    await syncOnce(db, api);
    api.push = async (changes) => {
      pushed.push(changes);
      return { applied: {}, unchanged: {}, rejected: [] };
    };
    await syncOnce(db, api);

    expect(await pendingCount(db)).toBe(0);
    expect(await failedCount(db)).toBe(1);
    expect(pushed).toHaveLength(0);
  });

  it('a refused record is tried again once it has been edited', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const shift = await clockIn(db, deps);
    const { api } = fakeApi({
      push: async () => ({ applied: {}, unchanged: {}, rejected: [{ table: 'shifts', id: shift.id, reason: 'no' }] }),
    });
    await syncOnce(db, api);

    deps.advance(10);
    await clockOut(db, deps);
    const fresh = fakeApi();
    await syncOnce(db, fresh.api);

    expect(fresh.pushed[0].shifts).toHaveLength(1);
    expect(await failedCount(db)).toBe(0);
  });
});

describe('receiving changes from the server', () => {
  it('stores what the server sends and remembers where it left off', async () => {
    const db = await openTestDb();
    const { api, pulledFrom } = fakeApi({ pull: pullOnce({ shifts: [serverShift()] }) });

    const result = await syncOnce(db, api);
    await syncOnce(db, { ...api, pull: async (cursor) => (pulledFrom.push(cursor), { ...EMPTY_PULL, cursor }) });

    const stored = await db.first<Record>('SELECT * FROM shifts');
    expect(stored).toMatchObject({
      id: '11111111-1111-4111-8111-111111111111',
      clock_in_at: '2026-07-01T12:00:00.000Z',
      clock_out_at: '2026-07-01T16:00:00.000Z',
      notes: 'from another phone',
      edited: 1,
    });
    expect(result.pulled).toBe(1);
    expect(await getMeta(db, 'sync_cursor')).toBe('7');
    expect(pulledFrom).toEqual([7]);
    expect(await pendingCount(db)).toBe(0);
  });

  it('keeps asking until the server has nothing more', async () => {
    const db = await openTestDb();
    const pages: PullResponse[] = [
      { changes: { shifts: [serverShift()] }, cursor: 7, has_more: true },
      { changes: { shifts: [serverShift({ id: '33333333-3333-4333-8333-333333333333', server_seq: 9 })] }, cursor: 9, has_more: false },
    ];
    const { api } = fakeApi({ pull: async () => pages.shift() ?? EMPTY_PULL });

    await syncOnce(db, api);

    expect(await db.all('SELECT id FROM shifts')).toHaveLength(2);
    expect(await getMeta(db, 'sync_cursor')).toBe('9');
  });

  it('does not overwrite a record that has unsent changes on this phone', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const shift = await clockIn(db, deps);
    const incoming = serverShift({ id: shift.id, notes: 'server copy', updated_at: '2030-01-01T00:00:00+00:00' });

    // Receiving on its own, while the local change is still waiting to be sent.
    await pullChanges(db, fakeApi({ pull: pullOnce({ shifts: [incoming] }) }).api);

    expect((await db.first<Record>('SELECT notes FROM shifts'))?.notes).toBe('');
    expect(await pendingCount(db)).toBe(1);
  });

  it('does not replace a newer local record with an older server copy', async () => {
    const db = await openTestDb();
    await syncOnce(db, fakeApi({ pull: pullOnce({ shifts: [serverShift({ updated_at: '2026-07-05T00:00:00+00:00', notes: 'newer' })] }) }).api);

    await syncOnce(db, fakeApi({ pull: pullOnce({ shifts: [serverShift({ notes: 'older' })] }, 8) }).api);

    expect((await db.first<Record>('SELECT notes FROM shifts'))?.notes).toBe('newer');
  });

  it('keeps a deletion from the server as a marker', async () => {
    const db = await openTestDb();
    const { api } = fakeApi({ pull: pullOnce({ shifts: [serverShift({ deleted_at: '2026-07-02T00:00:00+00:00', updated_at: '2026-07-02T00:00:00+00:00' })] }) });

    await syncOnce(db, api);

    expect((await db.first<Record>('SELECT deleted_at FROM shifts'))?.deleted_at).toBe('2026-07-02T00:00:00.000Z');
  });

  it('stores every kind of record the server knows, and the settings', async () => {
    const db = await openTestDb();
    const base = { created_at: NINE_AM, updated_at: NINE_AM, deleted_at: null };
    const charterId = '44444444-4444-4444-8444-444444444444';
    const changes = {
      customers: [{ ...base, id: '55555555-5555-4555-8555-555555555555', name: 'Pat Example', phone: '555-0100', email: '' }],
      charters: [{ ...base, id: charterId, customer_id: null, status: 'scheduled', trip_type: 'inshore', party_size: 4, source: 'manual', external_payload: { ref: 'abc' }, notes: '', locked_at: null }],
      payments: [{ ...base, id: '66666666-6666-4666-8666-666666666666', charter_id: charterId, kind: 'deposit', amount_cents: 15000, method: 'cash', received_at: NINE_AM }],
      engine_readings: [{ ...base, id: '77777777-7777-4777-8777-777777777777', charter_id: charterId, engine: 'single', phase: 'start', hours: 1234.5, photo_id: null }],
      expenses: [{ ...base, id: '88888888-8888-4888-8888-888888888888', charter_id: null, category: 'fuel', amount_cents: 8250, vendor: 'Marina', payment_method: 'card', spent_at: NINE_AM, notes: '', photo_id: null }],
      signoffs: [{ ...base, id: '99999999-9999-4999-8999-999999999999', charter_id: charterId, kind: 'waiver', signer_name: 'Pat Example', signature_photo_id: null, rating: null, comment: '', waiver_accepted: true, waiver_version: 1, signed_at: NINE_AM }],
      media: [{ ...base, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', kind: 'receipt', content_type: 'image/jpeg', size_bytes: 1234, sha256: 'a'.repeat(64), upload_status: 'uploaded', uploaded_at: NINE_AM }],
      settings: [{ id: 1, data: { engines: 2, trip_types: ['inshore'] }, server_seq: 3 }],
    };

    await syncOnce(db, fakeApi({ pull: pullOnce(changes) }).api);

    for (const table of ['customers', 'charters', 'payments', 'engine_readings', 'expenses', 'signoffs', 'media']) {
      expect(await db.all(`SELECT id FROM ${table}`), table).toHaveLength(1);
    }
    expect((await db.first<Record>('SELECT external_payload, party_size FROM charters'))).toEqual({ external_payload: '{"ref":"abc"}', party_size: 4 });
    expect((await db.first<Record>('SELECT hours FROM engine_readings'))?.hours).toBe(1234.5);
    expect((await db.first<Record>('SELECT waiver_accepted FROM signoffs'))?.waiver_accepted).toBe(1);
    expect(JSON.parse((await getMeta(db, 'settings')) ?? '{}')).toEqual({ engines: 2, trip_types: ['inshore'] });
  });

  it('ignores kinds of records this version of the app does not know yet', async () => {
    const db = await openTestDb();

    const result = await syncOnce(db, fakeApi({ pull: pullOnce({ future_things: [{ id: 'x' }] }) }).api);

    expect(result.pulled).toBe(0);
    expect(await getMeta(db, 'sync_cursor')).toBe('7');
  });
});

describe('being locked out', () => {
  it('reports that the phone is no longer paired and keeps the unsent data', async () => {
    const db = await openTestDb();
    await clockIn(db, testDeps(NINE_AM));
    const { api } = fakeApi({
      push: async () => {
        throw new ApiError(401, 'Not authorized');
      },
    });

    await expect(syncOnce(db, api)).rejects.toMatchObject({ status: 401 });

    expect(await pendingCount(db)).toBe(1);
  });
});
