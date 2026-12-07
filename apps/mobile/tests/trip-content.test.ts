import { describe, expect, it } from 'vitest';

import type { SyncApi } from '@/core/api';
import { createCharter, getCharter, startCharter } from '@/core/charters';
import { createSqlDb } from '@/core/db';
import { addTripMedia, removeTripMedia, tripMedia, uploadPending, videosWaitingCount, type MediaApi, type MediaFiles } from '@/core/media';
import { pendingCount } from '@/core/outbox';
import { migrate } from '@/core/schema';
import { syncOnce } from '@/core/sync';

import { nodeDriver, openTestDb, testDeps } from './helpers';

const NINE_AM = '2026-07-10T13:00:00.000Z';
const file = (id: string, contentType = 'image/jpeg') => ({ id, sizeBytes: 1234, sha256: 'c'.repeat(64), contentType });

const sentToServer: Record<string, Record<string, unknown>[]> = {};
const acceptEverything: SyncApi = {
  push: async (changes) => {
    for (const [table, rows] of Object.entries(changes)) (sentToServer[table] ??= []).push(...rows);
    return {
      applied: Object.fromEntries(Object.entries(changes).map(([table, rows]) => [table, rows.map((r) => String(r.id))])),
      unchanged: {},
      rejected: [],
    };
  },
  pull: async (cursor) => ({ changes: {}, cursor, has_more: false }),
};

function fakes() {
  const sent: string[] = [];
  const api: MediaApi = { uploadUrl: async (id) => ({ url: `https://storage.test/${id}` }), complete: async () => {} };
  const files: MediaFiles = { has: async () => true, send: async (id) => void sent.push(id) };
  return { api, files, sent };
}

async function aTrip() {
  const db = await openTestDb();
  const deps = testDeps(NINE_AM);
  const charter = await createCharter(db, deps, {
    customerName: 'Pat', customerPhone: '', scheduledStart: new Date(NINE_AM), tripType: 'inshore', partySize: 2, priceCents: null, notes: '',
  });
  return { db, deps, charter };
}

describe('trip photos and videos', () => {
  it('are kept with the trip and sent to the server with it', async () => {
    const { db, deps, charter } = await aTrip();

    await addTripMedia(db, charter.id, [file('p1'), file('v1', 'video/quicktime')], deps.now());

    expect(await tripMedia(db, charter.id)).toMatchObject([
      { id: 'p1', kind: 'trip_photo', content_type: 'image/jpeg' },
      { id: 'v1', kind: 'trip_video', content_type: 'video/quicktime' },
    ]);
    await syncOnce(db, acceptEverything);
    expect(sentToServer.media.filter((row) => row.charter_id === charter.id).map((row) => row.id)).toEqual(['p1', 'v1']);
  });

  it('can be removed, and a removed one is never uploaded', async () => {
    const { db, deps, charter } = await aTrip();
    await addTripMedia(db, charter.id, [file('p1')], deps.now());
    await syncOnce(db, acceptEverything);

    deps.advance(1);
    await removeTripMedia(db, 'p1', deps.now());
    await syncOnce(db, acceptEverything);
    const { api, files, sent } = fakes();

    expect(await tripMedia(db, charter.id)).toEqual([]);
    expect(await uploadPending(db, api, files)).toEqual({ uploaded: 0, failed: 0 });
    expect(sent).toEqual([]);
  });

  it('videos wait for Wi-Fi while photos go straight away', async () => {
    const { db, deps, charter } = await aTrip();
    await addTripMedia(db, charter.id, [file('v1', 'video/mp4'), file('p1')], deps.now());
    await syncOnce(db, acceptEverything);
    const { api, files, sent } = fakes();

    expect(await uploadPending(db, api, files, { videos: false })).toEqual({ uploaded: 1, failed: 0 });
    expect(sent).toEqual(['p1']);
    expect(await videosWaitingCount(db)).toBe(1);

    expect(await uploadPending(db, api, files, { videos: true })).toEqual({ uploaded: 1, failed: 0 });
    expect(sent).toEqual(['p1', 'v1']);
    expect(await videosWaitingCount(db)).toBe(0);
  });

  it('photos are sent before videos, so a long video never holds up a receipt', async () => {
    const { db, deps, charter } = await aTrip();
    await addTripMedia(db, charter.id, [file('v1', 'video/mp4')], deps.now());
    deps.advance(5);
    await addTripMedia(db, charter.id, [file('p1')], deps.now());
    await syncOnce(db, acceptEverything);
    const { api, files, sent } = fakes();

    await uploadPending(db, api, files);

    expect(sent).toEqual(['p1', 'v1']);
  });
});

describe("the customer's answer to the photo question", () => {
  it('is saved on the trip when it starts, with the wording version they saw', async () => {
    const { db, deps, charter } = await aTrip();

    await startCharter(db, deps, charter.id, { readings: [], photoConsent: { answer: false, version: 3 } });

    expect(await db.first('SELECT photo_consent, photo_consent_version FROM charters WHERE id = ?', [charter.id])).toEqual({
      photo_consent: 0,
      photo_consent_version: 3,
    });
    expect((await getCharter(db, charter.id))?.photo_consent).toBe(0);
  });

  it('stays empty when the owner has not set a question', async () => {
    const { db, deps, charter } = await aTrip();

    await startCharter(db, deps, charter.id, { readings: [] });

    expect((await getCharter(db, charter.id))?.photo_consent).toBeNull();
    expect(await pendingCount(db)).toBeGreaterThan(0);
  });
});

describe('upgrading from TestFlight build 11', () => {
  it('keeps existing photos and charters and gains trip content', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 6);
    await db.run(
      "INSERT INTO media (id, created_at, updated_at, kind, content_type, size_bytes, sha256) VALUES ('old', ?, ?, 'receipt', 'image/jpeg', 10, ?)",
      [NINE_AM, NINE_AM, 'd'.repeat(64)],
    );

    await migrate(db);

    expect(await db.first("SELECT kind, charter_id FROM media WHERE id = 'old'")).toEqual({ kind: 'receipt', charter_id: null });
    await addTripMedia(db, 'trip', [file('new')], new Date(NINE_AM));
    expect(await tripMedia(db, 'trip')).toHaveLength(1);
  });
});
