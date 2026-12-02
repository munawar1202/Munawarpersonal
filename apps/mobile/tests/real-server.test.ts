import { createHash, randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

import { createApi, pairDevice, type MediaApi, type SyncApi } from '@/core/api';
import { completeCharter, createCharter, getCharter, recordEndReadings, startCharter } from '@/core/charters';
import { addExpense } from '@/core/expenses';
import { pendingUploadCount, uploadPending, type MediaFiles, type PhotoMeta } from '@/core/media';
import { failedCount, pendingCount } from '@/core/outbox';
import { addPayment, charterMoney } from '@/core/payments';
import { listEngineReadings } from '@/core/readings';
import { patchRecord } from '@/core/records';
import { clockIn, clockOut } from '@/core/shifts';
import { signatureSvg } from '@/core/signature';
import { syncOnce } from '@/core/sync';

import { openTestDb, testDeps } from './helpers';

/**
 * Runs the phone's real sync code against a real running server. Skipped unless both are given:
 *   E2E_API_URL=http://localhost:8060  E2E_PAIRING_CODE=XXXX-XXXX  npx vitest run tests/real-server
 */
const url = process.env.E2E_API_URL;
const code = process.env.E2E_PAIRING_CODE;

/** Stands in for the phone's photo folder. */
function memoryFiles() {
  const stored = new Map<string, Uint8Array>();
  const files: MediaFiles = {
    has: async (id) => stored.has(id),
    send: async (id, link, contentType) => {
      const response = await fetch(link, { method: 'PUT', headers: { 'Content-Type': contentType }, body: stored.get(id) as unknown as BodyInit });
      if (!response.ok) throw new Error(`upload failed with ${response.status}`);
    },
  };
  const keep = (id: string, bytes: Uint8Array, contentType: string): PhotoMeta => {
    stored.set(id, bytes);
    return { id, contentType, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  };
  return { files, keep };
}

describe.skipIf(!url || !code)('against a real server', () => {
  let api: SyncApi & MediaApi;

  beforeAll(async () => {
    const { device_token } = await pairDevice(url!, code!, 'Automated check phone');
    api = createApi(url!, device_token);
  });

  it('sends a shift, and a second phone receives it', async () => {
    const phone = await openTestDb();
    const deps = testDeps(new Date().toISOString());
    const shift = await clockIn(phone, deps);
    deps.advance(90);
    await clockOut(phone, deps);

    const first = await syncOnce(phone, api);
    const again = await syncOnce(phone, api);

    expect(first.pushed).toBe(1);
    expect(first.rejected).toBe(0);
    expect(again.pushed).toBe(0);
    expect(await pendingCount(phone)).toBe(0);

    // A fresh database stands in for a reinstalled app: everything must come back from the server.
    const reinstalled = await openTestDb();
    await syncOnce(reinstalled, api);
    const restored = await reinstalled.first<{ clock_out_at: string; edited: number }>(
      'SELECT clock_out_at, edited FROM shifts WHERE id = ?',
      [shift.id],
    );
    expect(restored?.clock_out_at).toBe(deps.now().toISOString());
    expect(restored?.edited).toBe(0);
  });

  it('a whole charter, from booking to locked sign-off, reaches the server with its photos', async () => {
    const phone = await openTestDb();
    const deps = testDeps(new Date().toISOString());
    const { files, keep } = memoryFiles();
    const newId = deps.newId;

    const charter = await createCharter(phone, deps, {
      customerName: 'Automated Check', customerPhone: '555-0199', scheduledStart: deps.now(), tripType: 'inshore', partySize: 3, priceCents: 65000, notes: '',
    });
    await addPayment(phone, deps, { charterId: charter.id, kind: 'deposit', amountCents: 15000, method: 'Venmo' });
    await startCharter(phone, deps, charter.id, {
      readings: [{ engine: 'single', hours: 1500.5, photo: keep(newId(), randomBytes(2048), 'image/jpeg') }],
    });
    deps.advance(120);
    await addExpense(phone, deps, {
      category: 'fuel', amountCents: 9000, vendor: 'Dock', paymentMethod: 'card', notes: '', charterId: charter.id,
      photo: keep(newId(), randomBytes(1024), 'image/jpeg'),
    });
    deps.advance(120);
    await recordEndReadings(phone, deps, charter.id, [{ engine: 'single', hours: 1504.5, photo: null }]);
    await addPayment(phone, deps, { charterId: charter.id, kind: 'balance', amountCents: 50000, method: 'cash' });
    const svg = new TextEncoder().encode(signatureSvg([[{ x: 5, y: 5 }, { x: 80, y: 40 }]], 300, 200));
    await completeCharter(phone, deps, charter.id, {
      signerName: 'Automated Check', rating: 5, comment: 'Great day', tipCents: 4000, tipMethod: 'cash', signature: keep(newId(), svg, 'image/svg+xml'),
    });

    const sync = await syncOnce(phone, api);
    const uploads = await uploadPending(phone, api, files);

    expect(sync.rejected).toBe(0);
    expect(uploads).toEqual({ uploaded: 3, failed: 0 });
    expect(await pendingCount(phone)).toBe(0);
    expect(await pendingUploadCount(phone)).toBe(0);

    const reinstalled = await openTestDb();
    await syncOnce(reinstalled, api);
    expect(await getCharter(reinstalled, charter.id)).toMatchObject({
      status: 'completed', price_cents: 65000, customer_name: 'Automated Check', locked_at: deps.now().toISOString(),
    });
    expect(await charterMoney(reinstalled, charter.id)).toEqual({ priceCents: 65000, paidCents: 65000, tipCents: 4000, owedCents: 0 });
    expect((await listEngineReadings(reinstalled, charter.id)).map((r) => [r.phase, r.hours])).toEqual([['start', 1500.5], ['end', 1504.5]]);
    expect(await reinstalled.all("SELECT DISTINCT upload_status FROM media WHERE id IN (SELECT photo_id FROM engine_readings WHERE charter_id = ?)", [charter.id])).toEqual([
      { upload_status: 'uploaded' },
    ]);

    // The server, not the phone, has the last word on the lock: a changed rating is refused.
    deps.advance(5);
    await phone.transaction(async (tx) => {
      const signoff = await tx.first<{ id: string }>('SELECT id FROM signoffs WHERE charter_id = ?', [charter.id]);
      await patchRecord(tx, 'signoffs', signoff!.id, { rating: 1 }, deps.now());
    });
    const tampered = await syncOnce(phone, api);
    expect(tampered.rejected).toBe(1);
    expect(await failedCount(phone)).toBe(1);
  });
});
