import { describe, expect, it } from 'vitest';

import type { PullResponse, SyncApi } from '@/core/api';
import {
  cancelCharter,
  completeCharter,
  createCharter,
  getCharter,
  listCharters,
  recordEndReadings,
  startCharter,
  updateCharter,
  type CharterInput,
} from '@/core/charters';
import { createSqlDb } from '@/core/db';
import { pendingCount } from '@/core/outbox';
import { addPayment, charterMoney, listPayments, removePayment } from '@/core/payments';
import { listEngineReadings } from '@/core/readings';
import { migrate } from '@/core/schema';
import { clockIn } from '@/core/shifts';
import { syncOnce } from '@/core/sync';

import { nodeDriver, openTestDb, testDeps } from './helpers';

// 9:00 am Eastern on Friday July 10, 2026.
const NINE_AM = '2026-07-10T13:00:00.000Z';
const SHA = 'a'.repeat(64);

const trip = (overrides: Partial<CharterInput> = {}): CharterInput => ({
  customerName: 'Pat Example',
  customerPhone: '555-0100',
  scheduledStart: new Date('2026-07-11T11:00:00.000Z'),
  tripType: 'inshore',
  partySize: 4,
  priceCents: 65000,
  notes: '',
  ...overrides,
});

const photo = (id: string) => ({ id, sizeBytes: 1234, sha256: SHA, contentType: 'image/jpeg' });

describe('adding a charter', () => {
  it('saves the customer and the charter, and queues both for sync', async () => {
    const db = await openTestDb();

    const charter = await createCharter(db, testDeps(NINE_AM), trip());
    const saved = await getCharter(db, charter.id);

    expect(saved).toMatchObject({
      status: 'scheduled', source: 'manual', trip_type: 'inshore', party_size: 4, price_cents: 65000,
      scheduled_start: '2026-07-11T11:00:00.000Z', customer_name: 'Pat Example', customer_phone: '555-0100',
    });
    expect(await pendingCount(db)).toBe(2);
  });

  it('a walk-up with no name has no customer record', async () => {
    const db = await openTestDb();

    const charter = await createCharter(db, testDeps(NINE_AM), trip({ customerName: '  ', customerPhone: '' }));

    expect((await getCharter(db, charter.id))?.customer_id).toBeNull();
    expect(await db.all('SELECT id FROM customers')).toHaveLength(0);
  });

  it('a returning customer is reused, however the name and phone were typed', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    const first = await createCharter(db, deps, trip());
    const second = await createCharter(db, deps, trip({ customerName: ' pat  example ', customerPhone: '(555) 0100' }));
    const other = await createCharter(db, deps, trip({ customerPhone: '555-9999' }));

    expect(second.customer_id).toBe(first.customer_id);
    expect(other.customer_id).not.toBe(first.customer_id);
  });

  it('lists the charters of a day in time order, without deleted ones', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const afternoon = await createCharter(db, deps, trip({ scheduledStart: new Date('2026-07-11T18:00:00.000Z') }));
    const morning = await createCharter(db, deps, trip({ scheduledStart: new Date('2026-07-11T11:00:00.000Z') }));
    await createCharter(db, deps, trip({ scheduledStart: new Date('2026-07-12T11:00:00.000Z') }));

    // Midnight to midnight Eastern on July 11.
    const day = await listCharters(db, new Date('2026-07-11T04:00:00.000Z'), new Date('2026-07-12T04:00:00.000Z'));

    expect(day.map((c) => c.id)).toEqual([morning.id, afternoon.id]);
  });
});

describe('changing a charter', () => {
  it('saves the new details and queues the charter again', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());
    await db.run('DELETE FROM outbox');
    deps.advance(5);

    await updateCharter(db, deps, charter.id, trip({ partySize: 6, tripType: 'offshore', priceCents: 90000, notes: 'Bring ice' }));

    expect(await getCharter(db, charter.id)).toMatchObject({
      party_size: 6, trip_type: 'offshore', price_cents: 90000, notes: 'Bring ice', updated_at: '2026-07-10T13:05:00.000Z',
    });
    expect(await pendingCount(db)).toBe(1);
  });

  it('every edit moves the "last changed" time forward, even two in the same instant', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());

    // The clock does not move between these: the server would otherwise see them as one and drop the later one.
    await updateCharter(db, deps, charter.id, trip({ partySize: 5 }));
    const afterFirst = (await getCharter(db, charter.id))!.updated_at;
    await updateCharter(db, deps, charter.id, trip({ partySize: 6 }));
    const afterSecond = (await getCharter(db, charter.id))!.updated_at;

    expect(afterFirst > charter.updated_at).toBe(true);
    expect(afterSecond > afterFirst).toBe(true);
  });

  it('fixing a typo in the name corrects the same customer instead of adding another', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip({ customerName: 'Pat Exampel' }));
    deps.advance(1);

    await updateCharter(db, deps, charter.id, trip({ customerName: 'Pat Example' }));

    const customers = await db.all<{ id: string; name: string }>('SELECT id, name FROM customers');
    expect(customers).toEqual([{ id: charter.customer_id, name: 'Pat Example' }]);
  });

  it('renaming does not rename a customer who has other charters', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const first = await createCharter(db, deps, trip());
    const second = await createCharter(db, deps, trip());
    deps.advance(1);

    await updateCharter(db, deps, second.id, trip({ customerName: 'Sam Other', customerPhone: '555-0222' }));

    expect((await getCharter(db, first.id))?.customer_name).toBe('Pat Example');
    expect((await getCharter(db, second.id))?.customer_name).toBe('Sam Other');
  });

  it('cancelling keeps the charter but marks it cancelled', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());

    await cancelCharter(db, deps, charter.id, { reason: 'Customer asked', note: '' });

    expect((await getCharter(db, charter.id))?.status).toBe('cancelled');
  });
});

describe('starting a charter', () => {
  it('records the engine reading and its photo, and marks the trip under way', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());
    await db.run('DELETE FROM outbox');
    deps.advance(30);

    await startCharter(db, deps, charter.id, { readings: [{ engine: 'single', hours: 1500.26, photo: photo('p1') }] });

    expect(await getCharter(db, charter.id)).toMatchObject({ status: 'in_progress', actual_start: '2026-07-10T13:30:00.000Z' });
    expect(await listEngineReadings(db, charter.id)).toMatchObject([{ engine: 'single', phase: 'start', hours: 1500.3, photo_id: 'p1' }]);
    expect(await db.all('SELECT id, kind, size_bytes, sha256 FROM media')).toEqual([
      { id: 'p1', kind: 'engine_photo', size_bytes: 1234, sha256: SHA },
    ]);
    // The charter, the reading and the photo record.
    expect(await pendingCount(db)).toBe(3);
  });

  it('a double tap does not start it twice', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());

    await startCharter(db, deps, charter.id, { readings: [{ engine: 'single', hours: 1500, photo: null }] });
    deps.advance(1);
    await startCharter(db, deps, charter.id, { readings: [{ engine: 'single', hours: 1500, photo: null }] });

    expect(await listEngineReadings(db, charter.id)).toHaveLength(1);
    expect((await getCharter(db, charter.id))?.actual_start).toBe(NINE_AM);
  });

  it('two engines get a reading each', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());

    await startCharter(db, deps, charter.id, {
      readings: [{ engine: 'port', hours: 210.5, photo: null }, { engine: 'starboard', hours: 208, photo: null }],
    });

    expect((await listEngineReadings(db, charter.id)).map((r) => [r.engine, r.hours])).toEqual([['port', 210.5], ['starboard', 208]]);
  });

  it('a signed waiver is stored with the version the customer saw', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());

    await startCharter(db, deps, charter.id, {
      readings: [{ engine: 'single', hours: 1500, photo: null }],
      waiver: { signerName: 'Pat Example', version: 3, signature: photo('sig') },
    });

    expect(await db.first('SELECT kind, signer_name, waiver_accepted, waiver_version, signature_photo_id FROM signoffs')).toEqual({
      kind: 'waiver', signer_name: 'Pat Example', waiver_accepted: 1, waiver_version: 3, signature_photo_id: 'sig',
    });
  });
});

describe('payments', () => {
  it('deposit and balance count toward what is still owed', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip({ priceCents: 65000 }));

    await addPayment(db, deps, { charterId: charter.id, kind: 'deposit', amountCents: 15000, method: 'Venmo' });
    deps.advance(1);
    await addPayment(db, deps, { charterId: charter.id, kind: 'balance', amountCents: 30000, method: 'cash' });

    expect(await charterMoney(db, charter.id)).toEqual({ priceCents: 65000, paidCents: 45000, refundedCents: 0, tipCents: 0, owedCents: 20000 });
    expect((await listPayments(db, charter.id)).map((p) => p.kind)).toEqual(['deposit', 'balance']);
  });

  it('a payment entered by mistake can be removed', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip({ priceCents: 65000 }));
    const payment = await addPayment(db, deps, { charterId: charter.id, kind: 'deposit', amountCents: 15000, method: 'cash' });
    deps.advance(1);

    await removePayment(db, deps, payment.id);

    expect(await listPayments(db, charter.id)).toEqual([]);
    expect((await charterMoney(db, charter.id)).owedCents).toBe(65000);
    // Still queued: the server has to learn it was removed.
    expect(await db.first('SELECT deleted_at FROM payments')).toEqual({ deleted_at: '2026-07-10T13:01:00.000Z' });
  });

  it('with no agreed price nothing is "owed", and overpaying never shows a negative', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const unpriced = await createCharter(db, deps, trip({ priceCents: null }));
    const overpaid = await createCharter(db, deps, trip({ priceCents: 10000 }));
    await addPayment(db, deps, { charterId: overpaid.id, kind: 'balance', amountCents: 12000, method: 'cash' });

    expect((await charterMoney(db, unpriced.id)).owedCents).toBeNull();
    expect((await charterMoney(db, overpaid.id)).owedCents).toBe(0);
  });
});

describe('ending a charter', () => {
  async function underWay() {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const charter = await createCharter(db, deps, trip());
    await startCharter(db, deps, charter.id, { readings: [{ engine: 'single', hours: 1500, photo: null }] });
    deps.advance(240);
    return { db, deps, charter };
  }

  it('records the engine reading after the trip; redoing it corrects rather than duplicates', async () => {
    const { db, deps, charter } = await underWay();

    await recordEndReadings(db, deps, charter.id, [{ engine: 'single', hours: 1504.2, photo: photo('p2') }]);
    deps.advance(1);
    await recordEndReadings(db, deps, charter.id, [{ engine: 'single', hours: 1504.6, photo: null }]);

    const readings = await listEngineReadings(db, charter.id);
    expect(readings.map((r) => [r.phase, r.hours, r.photo_id])).toEqual([['start', 1500, null], ['end', 1504.6, 'p2']]);
    expect((await getCharter(db, charter.id))?.actual_end).toBe('2026-07-10T17:00:00.000Z');
  });

  it('the customer sign-off, the tip and the lock all carry one shared time', async () => {
    const { db, deps, charter } = await underWay();

    await completeCharter(db, deps, charter.id, {
      signerName: 'Pat Example', rating: 5, comment: 'Great day', tipCents: 4000, tipMethod: 'cash', signature: photo('sig'),
    });

    const stamp = '2026-07-10T17:00:00.000Z';
    expect(await getCharter(db, charter.id)).toMatchObject({ status: 'completed', locked_at: stamp, actual_end: stamp });
    expect(await db.first('SELECT kind, rating, comment, signer_name, signature_photo_id, signed_at, created_at FROM signoffs')).toEqual({
      kind: 'completion', rating: 5, comment: 'Great day', signer_name: 'Pat Example', signature_photo_id: 'sig', signed_at: stamp, created_at: stamp,
    });
    expect(await db.first("SELECT amount_cents, method, created_at FROM payments WHERE kind = 'tip'")).toEqual({
      amount_cents: 4000, method: 'cash', created_at: stamp,
    });
    // A tip is on top of the trip price: it never reduces what is still owed.
    expect(await charterMoney(db, charter.id)).toEqual({ priceCents: 65000, paidCents: 0, refundedCents: 0, tipCents: 4000, owedCents: 65000 });
  });

  it('no tip means no tip record', async () => {
    const { db, deps, charter } = await underWay();

    await completeCharter(db, deps, charter.id, { signerName: 'Pat', rating: 4, comment: '', tipCents: 0, tipMethod: '', signature: null });

    expect(await db.all("SELECT id FROM payments WHERE kind = 'tip'")).toEqual([]);
  });

  it('a locked charter cannot be signed off a second time or edited', async () => {
    const { db, deps, charter } = await underWay();
    const signoff = { signerName: 'Pat', rating: 5, comment: '', tipCents: 2000, tipMethod: 'cash', signature: null };
    await completeCharter(db, deps, charter.id, signoff);
    deps.advance(5);

    await completeCharter(db, deps, charter.id, { ...signoff, rating: 1 });
    await updateCharter(db, deps, charter.id, trip({ partySize: 9 }));

    expect(await db.all('SELECT rating FROM signoffs')).toEqual([{ rating: 5 }]);
    expect(await db.all("SELECT id FROM payments WHERE kind = 'tip'")).toHaveLength(1);
    expect((await getCharter(db, charter.id))?.party_size).toBe(4);
  });

  it('finishing without the customer leaves it unlocked so the sign-off can still be collected', async () => {
    const { db, deps, charter } = await underWay();

    await completeCharter(db, deps, charter.id, null);

    expect(await getCharter(db, charter.id)).toMatchObject({ status: 'completed', locked_at: null, actual_end: '2026-07-10T17:00:00.000Z' });
    deps.advance(10);
    await completeCharter(db, deps, charter.id, { signerName: 'Pat', rating: 5, comment: '', tipCents: 0, tipMethod: '', signature: null });
    expect((await getCharter(db, charter.id))?.locked_at).toBe('2026-07-10T17:10:00.000Z');
  });
});

describe('upgrading from the first TestFlight build', () => {
  it('keeps what was on the phone and gains the new charter fields', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 1);
    const deps = testDeps(NINE_AM);
    const shift = await clockIn(db, deps);

    await migrate(db);
    const charter = await createCharter(db, deps, trip());

    expect(await db.first('SELECT id FROM shifts')).toEqual({ id: shift.id });
    expect((await getCharter(db, charter.id))?.price_cents).toBe(65000);
  });
});

describe('booking numbers and the owner\'s decisions', () => {
  it('a charter keeps its booking number, tidied', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    const charter = await createCharter(db, deps, trip({ bookingRef: '  W-1001 ' }));
    deps.advance(1);
    await updateCharter(db, deps, charter.id, trip({ bookingRef: 'W-1002' }));

    expect((await getCharter(db, charter.id))?.booking_ref).toBe('W-1002');
  });

  it('a charter added in the back office arrives on the phone with its booking number and customer', async () => {
    const db = await openTestDb();
    const stamp = '2026-07-09T12:00:00+00:00';
    const api: SyncApi = {
      push: async () => ({ applied: {}, unchanged: {}, rejected: [] }),
      pull: async (cursor): Promise<PullResponse> =>
        cursor > 0
          ? { changes: {}, cursor, has_more: false }
          : {
              changes: {
                customers: [{ id: 'cust', created_at: stamp, updated_at: stamp, deleted_at: null, name: 'Sam Booker', phone: '555-0177', email: '' }],
                charters: [{
                  id: 'office', created_at: stamp, updated_at: stamp, deleted_at: null, customer_id: 'cust', scheduled_start: '2026-07-14T11:00:00+00:00',
                  scheduled_end: null, actual_start: null, actual_end: null, trip_type: 'offshore', party_size: 3, price_cents: 65000,
                  status: 'scheduled', source: 'back_office', external_id: null, external_payload: null, notes: '', locked_at: null, booking_ref: 'W-3003',
                }],
              },
              cursor: 5,
              has_more: false,
            },
    };

    await syncOnce(db, api);

    expect(await getCharter(db, 'office')).toMatchObject({ booking_ref: 'W-3003', customer_name: 'Sam Booker', source: 'back_office', status: 'scheduled' });
  });
});

describe('upgrading from TestFlight build 7 or 8', () => {
  it('keeps charters and expenses and gains booking numbers and approvals', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 3);
    const deps = testDeps(NINE_AM);
    await db.run(
      "INSERT INTO charters (id, created_at, updated_at, status, source, trip_type, notes) VALUES ('old', ?, ?, 'scheduled', 'manual', 'inshore', '')",
      [NINE_AM, NINE_AM],
    );

    await migrate(db);

    expect((await getCharter(db, 'old'))?.booking_ref).toBe('');
    expect(await db.first('SELECT approval FROM expenses LIMIT 1')).toBeNull();
    expect((await createCharter(db, deps, trip({ bookingRef: 'W-9' }))).booking_ref).toBe('W-9');
  });
});
