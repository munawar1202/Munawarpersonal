import { describe, expect, it } from 'vitest';

import { ApiError, type SyncApi } from '@/core/api';
import { createCharter, startCharter } from '@/core/charters';
import { addExpense, listExpenses, removeExpense } from '@/core/expenses';
import { pendingUploadCount, uploadPending, type MediaApi, type MediaFiles } from '@/core/media';
import { pendingCount } from '@/core/outbox';
import { syncOnce } from '@/core/sync';

import { openTestDb, testDeps } from './helpers';

const NINE_AM = '2026-07-10T13:00:00.000Z';
const photo = (id: string) => ({ id, sizeBytes: 1234, sha256: 'b'.repeat(64), contentType: 'image/jpeg' });

const acceptEverything: SyncApi = {
  push: async (changes) => ({
    applied: Object.fromEntries(Object.entries(changes).map(([table, rows]) => [table, rows.map((r) => String(r.id))])),
    unchanged: {},
    rejected: [],
  }),
  pull: async (cursor) => ({ changes: {}, cursor, has_more: false }),
};

describe('expenses', () => {
  it('saves an expense with its receipt photo and queues both', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    const expense = await addExpense(db, deps, {
      category: 'fuel', amountCents: 9000, vendor: 'Marina Fuel Dock', paymentMethod: 'card', notes: '30 gal', charterId: null, photo: photo('r1'),
    });

    expect(expense).toMatchObject({ category: 'fuel', amount_cents: 9000, spent_at: NINE_AM, photo_id: 'r1', charter_id: null });
    expect(await db.first("SELECT kind FROM media WHERE id = 'r1'")).toEqual({ kind: 'receipt' });
    expect(await pendingCount(db)).toBe(2);
  });

  it('lists newest first, for a date range or for one charter, and leaves out removed ones', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const base = { vendor: '', paymentMethod: 'cash', notes: '', photo: null };
    const charter = await createCharter(db, deps, {
      customerName: 'Pat', customerPhone: '', scheduledStart: new Date(NINE_AM), tripType: 'inshore', partySize: 2, priceCents: null, notes: '',
    });
    const bait = await addExpense(db, deps, { ...base, category: 'bait', amountCents: 2500, charterId: charter.id });
    deps.advance(60);
    const ice = await addExpense(db, deps, { ...base, category: 'ice', amountCents: 800, charterId: null });
    deps.advance(60);
    const mistake = await addExpense(db, deps, { ...base, category: 'other', amountCents: 1, charterId: null });
    await removeExpense(db, deps, mistake.id);

    const all = await listExpenses(db, { from: new Date('2026-07-10T04:00:00.000Z'), to: new Date('2026-07-11T04:00:00.000Z') });

    expect(all.map((e) => e.id)).toEqual([ice.id, bait.id]);
    expect((await listExpenses(db, { charterId: charter.id })).map((e) => e.id)).toEqual([bait.id]);
  });
});

describe('sending photos', () => {
  function fakes(options: { missing?: string[]; failComplete?: boolean } = {}) {
    const sent: string[] = [];
    const completed: string[] = [];
    const api: MediaApi = {
      uploadUrl: async (id) => ({ url: `https://storage.test/${id}` }),
      complete: async (id) => {
        if (options.failComplete) throw new ApiError(409, 'The uploaded file does not match the photo on the phone. Upload it again.');
        completed.push(id);
      },
    };
    const files: MediaFiles = {
      has: async (id) => !options.missing?.includes(id),
      send: async (id, url, contentType) => {
        sent.push(`${id} -> ${url} (${contentType})`);
      },
    };
    return { api, files, sent, completed };
  }

  async function phoneWithPhoto() {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await addExpense(db, deps, {
      category: 'fuel', amountCents: 9000, vendor: '', paymentMethod: 'card', notes: '', charterId: null, photo: photo('r1'),
    });
    return { db, deps };
  }

  it('waits until the photo record itself has reached the server', async () => {
    const { db } = await phoneWithPhoto();
    const { api, files, sent } = fakes();

    expect(await uploadPending(db, api, files)).toEqual({ uploaded: 0, failed: 0 });
    expect(sent).toEqual([]);
    expect(await pendingUploadCount(db)).toBe(1);
  });

  it('uploads, has the server confirm it, and only then counts it as done', async () => {
    const { db } = await phoneWithPhoto();
    await syncOnce(db, acceptEverything);
    const { api, files, sent, completed } = fakes();

    expect(await uploadPending(db, api, files)).toEqual({ uploaded: 1, failed: 0 });

    expect(sent).toEqual(['r1 -> https://storage.test/r1 (image/jpeg)']);
    expect(completed).toEqual(['r1']);
    expect(await pendingUploadCount(db)).toBe(0);
    // Nothing left to do on the next run.
    expect(await uploadPending(db, api, files)).toEqual({ uploaded: 0, failed: 0 });
  });

  it('a photo the server could not confirm stays waiting and is tried again', async () => {
    const { db } = await phoneWithPhoto();
    await syncOnce(db, acceptEverything);

    const failing = fakes({ failComplete: true });

    expect(await uploadPending(db, failing.api, failing.files)).toEqual({ uploaded: 0, failed: 1 });
    expect(await pendingUploadCount(db)).toBe(1);

    const retry = fakes();
    expect(await uploadPending(db, retry.api, retry.files)).toEqual({ uploaded: 1, failed: 0 });
  });

  it('one failing photo does not hold up the others', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, {
      customerName: 'Pat', customerPhone: '', scheduledStart: new Date(NINE_AM), tripType: 'inshore', partySize: 2, priceCents: null, notes: '',
    });
    await startCharter(db, deps, charter.id, { readings: [{ engine: 'port', hours: 1, photo: photo('a') }, { engine: 'starboard', hours: 1, photo: photo('b') }] });
    await syncOnce(db, acceptEverything);
    const { api, files, completed } = fakes();
    const flaky: MediaFiles = { ...files, send: async (id) => { if (id === 'a') throw new Error('network dropped'); } };

    expect(await uploadPending(db, api, flaky)).toEqual({ uploaded: 1, failed: 1 });
    expect(completed).toEqual(['b']);
  });

  it('ignores photo records whose file is not on this phone', async () => {
    const { db } = await phoneWithPhoto();
    await syncOnce(db, acceptEverything);
    const { api, files, sent } = fakes({ missing: ['r1'] });

    expect(await uploadPending(db, api, files)).toEqual({ uploaded: 0, failed: 0 });
    expect(sent).toEqual([]);
    // And stops counting it as waiting: there is nothing this phone can send.
    expect(await pendingUploadCount(db)).toBe(0);
  });
});
