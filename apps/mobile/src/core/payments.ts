import { MEDIA_KIND, PAYMENT_KIND } from './constants';
import { insertMedia, type PhotoMeta } from './media';
import { MESSAGES } from './messages';
import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { insertRecord, removeRecord, type Stamped } from './records';

export type Payment = Stamped & {
  charter_id: string;
  kind: string;
  amount_cents: number;
  method: string;
  received_at: string;
  note: string;
  photo_id: string | null;
};
export type RefundInput = { charterId: string; amountCents: number; method: string; note: string; photo: PhotoMeta | null };
export type PaymentInput = { charterId: string; kind: 'deposit' | 'balance'; amountCents: number; method: string };

export function listPayments(db: SqlTx, charterId: string): Promise<Payment[]> {
  return db.all<Payment>('SELECT * FROM payments WHERE charter_id = ? AND deleted_at IS NULL ORDER BY received_at, created_at', [charterId]);
}

/** Record-only: the app notes that money changed hands, it never charges anyone. */
export function addPayment(db: SqlDb, deps: Deps, input: PaymentInput): Promise<Payment> {
  return db.transaction(async (tx) => {
    const now = deps.now();
    const id = deps.newId();
    await insertRecord(
      tx,
      'payments',
      id,
      { charter_id: input.charterId, kind: input.kind, amount_cents: input.amountCents, method: input.method, received_at: now.toISOString(), note: '', photo_id: null },
      now,
    );
    return (await tx.first<Payment>('SELECT * FROM payments WHERE id = ?', [id])) as Payment;
  });
}

/**
 * Records money paid back to a customer. Record-only: the money itself goes back however it was paid.
 * Allowed after the customer signed off too (for example the No Fish, No Fee guarantee).
 */
export function addRefund(db: SqlDb, deps: Deps, input: RefundInput): Promise<Payment> {
  if (input.amountCents <= 0) return Promise.reject(new Error(MESSAGES.amountRequired));
  return db.transaction(async (tx) => {
    const now = deps.now();
    const id = deps.newId();
    if (input.photo) await insertMedia(tx, MEDIA_KIND.refundProof, input.photo, now);
    await insertRecord(
      tx,
      'payments',
      id,
      {
        charter_id: input.charterId, kind: PAYMENT_KIND.refund, amount_cents: input.amountCents, method: input.method,
        received_at: now.toISOString(), note: input.note.trim(), photo_id: input.photo?.id ?? null,
      },
      now,
    );
    return (await tx.first<Payment>('SELECT * FROM payments WHERE id = ?', [id])) as Payment;
  });
}

/** For a payment entered by mistake. A tip belongs to the customer's sign-off and cannot be removed. */
export function removePayment(db: SqlDb, deps: Deps, id: string): Promise<void> {
  return db.transaction(async (tx) => {
    const payment = await tx.first<Payment>('SELECT * FROM payments WHERE id = ?', [id]);
    if (!payment || payment.kind === PAYMENT_KIND.tip) return;
    await removeRecord(tx, 'payments', id, deps.now());
  });
}

/** `paidCents` is what was kept: deposits and balances, minus refunds. */
export type CharterMoney = { priceCents: number | null; paidCents: number; refundedCents: number; tipCents: number; owedCents: number | null };

export async function charterMoney(db: SqlTx, charterId: string): Promise<CharterMoney> {
  const charter = await db.first<{ price_cents: number | null }>('SELECT price_cents FROM charters WHERE id = ?', [charterId]);
  const payments = await listPayments(db, charterId);
  const sum = (wanted: (p: Payment) => boolean) => payments.filter(wanted).reduce((total, p) => total + p.amount_cents, 0);
  const priceCents = charter?.price_cents ?? null;
  const refundedCents = sum((p) => p.kind === PAYMENT_KIND.refund);
  const paidCents = sum((p) => p.kind === PAYMENT_KIND.deposit || p.kind === PAYMENT_KIND.balance) - refundedCents;
  return {
    priceCents,
    paidCents,
    refundedCents,
    tipCents: sum((p) => p.kind === PAYMENT_KIND.tip),
    owedCents: priceCents === null ? null : Math.max(0, priceCents - paidCents),
  };
}
