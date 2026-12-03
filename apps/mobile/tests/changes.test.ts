import { describe, expect, it } from 'vitest';

import {
  cancelCharter,
  createCharter,
  getCharter,
  listCharterEvents,
  rescheduleCharter,
  restoreCharter,
  startCharter,
  updateCharter,
  type CharterInput,
} from '@/core/charters';
import { createSqlDb } from '@/core/db';
import { MESSAGES } from '@/core/messages';
import { pendingCount } from '@/core/outbox';
import { addPayment, addRefund, charterMoney, listPayments, removePayment } from '@/core/payments';
import { migrate } from '@/core/schema';

import { nodeDriver, openTestDb, testDeps } from './helpers';

const NINE_AM = '2026-07-10T13:00:00.000Z';
const trip = (overrides: Partial<CharterInput> = {}): CharterInput => ({
  customerName: 'Pat Example',
  customerPhone: '',
  scheduledStart: new Date('2026-07-11T11:00:00.000Z'),
  tripType: 'In-Shore Near-Shore',
  partySize: 4,
  priceCents: 60000,
  notes: '',
  ...overrides,
});

async function setUp() {
  const db = await openTestDb();
  const deps = testDeps(NINE_AM);
  const charter = await createCharter(db, deps, trip());
  await db.run('DELETE FROM outbox');
  deps.advance(5);
  return { db, deps, charter };
}

describe('cancelling', () => {
  it('needs a reason, keeps it with the charter and logs who and when', async () => {
    const { db, deps, charter } = await setUp();

    await cancelCharter(db, deps, charter.id, { reason: 'Weather', note: 'Small craft advisory' });

    expect(await getCharter(db, charter.id)).toMatchObject({
      status: 'cancelled', cancel_reason: 'Weather', cancel_note: 'Small craft advisory', cancelled_at: '2026-07-10T13:05:00.000Z',
    });
    expect(await listCharterEvents(db, charter.id)).toMatchObject([{ kind: 'cancelled', reason: 'Weather', by: 'phone', at: '2026-07-10T13:05:00.000Z' }]);
    // The charter and its change record.
    expect(await pendingCount(db)).toBe(2);
  });

  it('refuses without a reason', async () => {
    const { db, deps, charter } = await setUp();

    await expect(cancelCharter(db, deps, charter.id, { reason: '  ', note: '' })).rejects.toThrow(MESSAGES.reasonRequired);
    expect((await getCharter(db, charter.id))?.status).toBe('scheduled');
  });

  it('a Wix booking is cancelled in Wix, not on the phone', async () => {
    const { db, deps, charter } = await setUp();
    await db.run("UPDATE charters SET source = 'wix' WHERE id = ?", [charter.id]);

    await expect(cancelCharter(db, deps, charter.id, { reason: 'Weather', note: '' })).rejects.toThrow(MESSAGES.changeInWix);
    await expect(rescheduleCharter(db, deps, charter.id, { start: new Date('2026-07-12T11:00:00.000Z'), reason: 'Weather', note: '' })).rejects.toThrow(
      MESSAGES.changeInWix,
    );
  });

  it('putting it back clears the reason and is logged too', async () => {
    const { db, deps, charter } = await setUp();
    await cancelCharter(db, deps, charter.id, { reason: 'Weather', note: '' });
    deps.advance(1);

    await restoreCharter(db, deps, charter.id);

    expect(await getCharter(db, charter.id)).toMatchObject({ status: 'scheduled', cancel_reason: '', cancelled_at: null });
    expect((await listCharterEvents(db, charter.id)).map((e) => e.kind)).toEqual(['cancelled', 'restored']);
  });

  it('a trip already under way cannot be cancelled', async () => {
    const { db, deps, charter } = await setUp();
    await startCharter(db, deps, charter.id, { readings: [] });

    await cancelCharter(db, deps, charter.id, { reason: 'Weather', note: '' });

    expect((await getCharter(db, charter.id))?.status).toBe('in_progress');
  });
});

describe('rescheduling', () => {
  it('moves the charter, needs a reason, and records where it moved from', async () => {
    const { db, deps, charter } = await setUp();

    await rescheduleCharter(db, deps, charter.id, { start: new Date('2026-07-14T12:30:00.000Z'), reason: 'Customer asked', note: 'Flight changed' });

    expect((await getCharter(db, charter.id))?.scheduled_start).toBe('2026-07-14T12:30:00.000Z');
    expect(await listCharterEvents(db, charter.id)).toMatchObject([
      { kind: 'rescheduled', reason: 'Customer asked', note: 'Flight changed', from_start: '2026-07-11T11:00:00.000Z', to_start: '2026-07-14T12:30:00.000Z', by: 'phone' },
    ]);
    await expect(rescheduleCharter(db, deps, charter.id, { start: new Date('2026-07-15T12:30:00.000Z'), reason: '', note: '' })).rejects.toThrow(
      MESSAGES.reasonRequired,
    );
  });

  it('editing the details never moves the date: that is what Reschedule is for', async () => {
    const { db, deps, charter } = await setUp();

    await updateCharter(db, deps, charter.id, trip({ scheduledStart: new Date('2026-08-01T11:00:00.000Z'), partySize: 5 }));

    expect(await getCharter(db, charter.id)).toMatchObject({ scheduled_start: '2026-07-11T11:00:00.000Z', party_size: 5 });
  });
});

describe('refunds', () => {
  it('a refund is recorded with its reason and proof, and lowers what was paid', async () => {
    const { db, deps, charter } = await setUp();
    await addPayment(db, deps, { charterId: charter.id, kind: 'deposit', amountCents: 20000, method: 'Venmo' });
    deps.advance(1);

    await addRefund(db, deps, {
      charterId: charter.id, amountCents: 15000, method: 'Venmo', note: 'Weather cancellation',
      photo: { id: 'proof', sizeBytes: 10, sha256: 'd'.repeat(64), contentType: 'image/jpeg' },
    });

    expect(await charterMoney(db, charter.id)).toEqual({ priceCents: 60000, paidCents: 5000, refundedCents: 15000, tipCents: 0, owedCents: 55000 });
    const refund = (await listPayments(db, charter.id)).find((p) => p.kind === 'refund');
    expect(refund).toMatchObject({ amount_cents: 15000, method: 'Venmo', note: 'Weather cancellation', photo_id: 'proof' });
    expect(await db.first("SELECT kind FROM media WHERE id = 'proof'")).toEqual({ kind: 'refund_proof' });
  });

  it('a refund needs an amount', async () => {
    const { db, deps, charter } = await setUp();

    await expect(addRefund(db, deps, { charterId: charter.id, amountCents: 0, method: 'cash', note: '', photo: null })).rejects.toThrow(MESSAGES.amountRequired);
  });

  it('a refund recorded by mistake can be removed', async () => {
    const { db, deps, charter } = await setUp();
    const refund = await addRefund(db, deps, { charterId: charter.id, amountCents: 5000, method: 'cash', note: '', photo: null });

    await removePayment(db, deps, refund.id);

    expect((await charterMoney(db, charter.id)).refundedCents).toBe(0);
  });
});

describe('upgrading from TestFlight build 9', () => {
  it('keeps charters and payments and gains cancellations, refunds and the change log', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 4);
    await db.run(
      "INSERT INTO charters (id, created_at, updated_at, status, source, trip_type, notes, booking_ref) VALUES ('old', ?, ?, 'scheduled', 'manual', 'Off-Shore', '', '')",
      [NINE_AM, NINE_AM],
    );

    await migrate(db);
    const deps = testDeps(NINE_AM);
    await cancelCharter(db, deps, 'old', { reason: 'Weather', note: '' });

    expect(await getCharter(db, 'old')).toMatchObject({ status: 'cancelled', cancel_reason: 'Weather' });
    expect(await listCharterEvents(db, 'old')).toHaveLength(1);
  });
});

describe('what goes to the server', () => {
  it('new charters and tips start with blank text fields, not empty ones', async () => {
    const { db, deps, charter } = await setUp();

    expect(await db.first('SELECT cancel_reason, cancel_note FROM charters WHERE id = ?', [charter.id])).toEqual({ cancel_reason: '', cancel_note: '' });
    const deposit = await addPayment(db, deps, { charterId: charter.id, kind: 'deposit', amountCents: 100, method: 'cash' });
    expect(deposit.note).toBe('');
  });
});
