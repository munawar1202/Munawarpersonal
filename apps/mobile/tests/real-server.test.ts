import { createHash, randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

import { createApi, signIn, type MediaApi, type SyncApi, type TaskApi } from '@/core/api';
import { dayKey } from '@/core/calendar';
import { cancelCharter, completeCharter, createCharter, getCharter, listCharterEvents, recordEndReadings, rescheduleCharter, startCharter } from '@/core/charters';
import { addExpense } from '@/core/expenses';
import { pendingUploadCount, uploadPending, type MediaFiles, type PhotoMeta } from '@/core/media';
import { failedCount, pendingCount } from '@/core/outbox';
import { addPayment, addRefund, charterMoney } from '@/core/payments';
import { listEngineReadings } from '@/core/readings';
import { patchRecord } from '@/core/records';
import { clockIn, clockOut } from '@/core/shifts';
import { getSettings } from '@/core/settings';
import { signatureSvg } from '@/core/signature';
import { syncOnce } from '@/core/sync';
import { answerTask, createTask, getTask, listTaskTypes, removeOwnTask, taskFiles } from '@/core/tasks';
import { endProjectDay, getWorkDay, listWorkDays, markDay, startProjectDay } from '@/core/workdays';

import { openTestDb, testDeps } from './helpers';

/**
 * Runs the phone's real sync code against a real running server, signed in with a phone login
 * made in the back office. Skipped unless all three are given:
 *   E2E_API_URL=http://localhost:8060 E2E_USERNAME=... E2E_PASSWORD=... npx vitest run tests/real-server
 */
const url = process.env.E2E_API_URL;
const username = process.env.E2E_USERNAME;
const password = process.env.E2E_PASSWORD;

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

describe.skipIf(!url || !username || !password)('against a real server', () => {
  let api: SyncApi & MediaApi & TaskApi;

  beforeAll(async () => {
    const { device_token } = await signIn(url!, username!, password!, 'Automated check phone');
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

  it('project, maintenance and off days, and an expense with its rules, survive the round trip', async () => {
    const phone = await openTestDb();
    const deps = testDeps(new Date().toISOString());
    const { files, keep } = memoryFiles();
    const today = dayKey(deps.now());

    const project = await startProjectDay(phone, deps, { site: 'Office', position: { lat: 27.95, lng: -82.46 } });
    deps.advance(390);
    await endProjectDay(phone, deps, { position: null, notes: 'Painted the dock' });
    const maintenance = await markDay(phone, deps, '2026-01-05', 'maintenance', { notes: 'Changed the engine oil', hours: 2.5 });
    const off = await markDay(phone, deps, '2026-01-06', 'off');
    const repair = await addExpense(phone, deps, {
      category: 'engine', amountCents: 80000, vendor: 'Shop', paymentMethod: 'card', notes: '', charterId: null, photo: null,
      paidBy: 'shared', needsApproval: true, estimate: keep(deps.newId(), randomBytes(512), 'image/jpeg'), workDayId: maintenance.id,
    });

    const sync = await syncOnce(phone, api);
    const uploads = await uploadPending(phone, api, files);

    expect(sync.rejected).toBe(0);
    expect(uploads).toEqual({ uploaded: 1, failed: 0 });

    const reinstalled = await openTestDb();
    await syncOnce(reinstalled, api);
    expect(await getWorkDay(reinstalled, today)).toMatchObject({ id: project.id, kind: 'project', site: 'Office', start_lat: 27.95, end_lat: null });
    // Only this run's records: the server may hold days from earlier runs on the same dates.
    const mine = (await listWorkDays(reinstalled, '2026-01-05', '2026-01-07')).filter((d) => d.id === maintenance.id || d.id === off.id);
    expect(mine.map((d) => d.kind)).toEqual(['maintenance', 'off']);
    expect(await reinstalled.first('SELECT paid_by, needs_approval, work_day_id FROM expenses WHERE id = ?', [repair.id])).toEqual({
      paid_by: 'shared', needs_approval: 1, work_day_id: maintenance.id,
    });
    // The owner's rules arrive with the first sync, whatever they are set to.
    expect(Array.isArray((await getSettings(reinstalled)).project_days_by_charters)).toBe(true);
  });

  // Needs an owner session too: E2E_ADMIN_TOKEN from a back office sign-in on the same server.
  it.skipIf(!process.env.E2E_ADMIN_TOKEN)('a charter the owner adds and a repair the owner approves both reach the phone', async () => {
    const owner = { Authorization: `Bearer ${process.env.E2E_ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
    const created = await (
      await fetch(`${url}/admin/charters`, {
        method: 'POST',
        headers: owner,
        body: JSON.stringify({ customer_name: 'Automated Office Booking', scheduled_start: new Date().toISOString(), trip_type: 'inshore', booking_ref: 'W-E2E' }),
      })
    ).json();
    const phone = await openTestDb();
    const deps = testDeps(new Date().toISOString());
    const repair = await addExpense(phone, deps, {
      category: 'engine', amountCents: 90000, vendor: '', paymentMethod: 'card', notes: '', charterId: null, photo: null, paidBy: 'shared', needsApproval: true,
    });
    await syncOnce(phone, api);

    await fetch(`${url}/admin/expenses/${repair.id}/approval`, { method: 'POST', headers: owner, body: JSON.stringify({ decision: 'approved' }) });
    await syncOnce(phone, api);

    expect(await getCharter(phone, created.id)).toMatchObject({ booking_ref: 'W-E2E', customer_name: 'Automated Office Booking', source: 'back_office' });
    expect(await phone.first('SELECT approval FROM expenses WHERE id = ?', [repair.id])).toEqual({ approval: 'approved' });
  });

  it('a move, a refund and a cancellation made on the phone survive the round trip', async () => {
    const phone = await openTestDb();
    const deps = testDeps(new Date().toISOString());
    const charter = await createCharter(phone, deps, {
      customerName: 'Automated Cancel Check', customerPhone: '', scheduledStart: new Date(Date.now() + 86_400_000), tripType: 'Off-Shore', partySize: 2, priceCents: 94900, notes: '',
    });
    await addPayment(phone, deps, { charterId: charter.id, kind: 'deposit', amountCents: 20000, method: 'Venmo' });
    deps.advance(1);
    await rescheduleCharter(phone, deps, charter.id, { start: new Date(Date.now() + 2 * 86_400_000), reason: 'Weather', note: '' });
    deps.advance(1);
    await cancelCharter(phone, deps, charter.id, { reason: 'Customer asked', note: 'Family emergency' });
    await addRefund(phone, deps, { charterId: charter.id, amountCents: 20000, method: 'Venmo', note: 'Full refund', photo: null });

    const sync = await syncOnce(phone, api);

    expect(sync.rejected).toBe(0);
    const reinstalled = await openTestDb();
    await syncOnce(reinstalled, api);
    expect(await getCharter(reinstalled, charter.id)).toMatchObject({ status: 'cancelled', cancel_reason: 'Customer asked', cancel_note: 'Family emergency' });
    expect((await listCharterEvents(reinstalled, charter.id)).map((e) => [e.kind, e.reason, e.by])).toEqual([
      ['rescheduled', 'Weather', 'phone'],
      ['cancelled', 'Customer asked', 'phone'],
    ]);
    expect(await charterMoney(reinstalled, charter.id)).toMatchObject({ paidCents: 0, refundedCents: 20000 });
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
    expect(await charterMoney(reinstalled, charter.id)).toEqual({ priceCents: 65000, paidCents: 65000, refundedCents: 0, tipCents: 4000, owedCents: 0 });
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

  it('sends a task Cody made with a document, and a second phone can open it', async () => {
    const phone = await openTestDb();
    const deps = testDeps(new Date().toISOString());
    await syncOnce(phone, api);
    const type = (await listTaskTypes(phone)).find((one) => !one.social)!;
    const { files, keep } = memoryFiles();
    const bytes = new TextEncoder().encode('%PDF-1.4 automated check');
    const document = { ...keep(crypto.randomUUID(), bytes, 'application/pdf'), fileName: 'Automated check.pdf' };
    const id = await createTask(phone, deps, { title: 'Automated check task', type, note: '', postBy: null, caption: '', platforms: [], files: [document] });

    expect((await syncOnce(phone, api)).rejected).toBe(0);
    expect(await uploadPending(phone, api, files)).toEqual({ uploaded: 1, failed: 0 });

    const other = await openTestDb();
    await syncOnce(other, api);
    expect(await getTask(other, id)).toMatchObject({ title: 'Automated check task', own: true, created_by: username, type_name: type.name, documents: 1 });
    const [file] = await taskFiles(other, id);
    const response = await fetch((await api.taskFileUrl(file.id)).url);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);

    await answerTask(other, id, 'posted', { note: 'Done' }, deps.newId(), deps.now());
    await syncOnce(other, api);
    await syncOnce(phone, api);
    expect((await getTask(phone, id))?.status).toBe('posted');

    deps.advance(1);
    await removeOwnTask(phone, id, deps.now());
    expect((await syncOnce(phone, api)).rejected).toBe(0);
    await syncOnce(other, api);
    expect(await getTask(other, id)).toBeNull();
  });
});
