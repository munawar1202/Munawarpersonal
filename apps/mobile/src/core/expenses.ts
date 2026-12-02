import { MEDIA_KIND } from './constants';
import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { insertMedia, type PhotoMeta } from './media';
import { insertRecord, removeRecord, type Stamped } from './records';

export type Expense = Stamped & {
  charter_id: string | null;
  category: string;
  amount_cents: number;
  vendor: string;
  payment_method: string;
  spent_at: string;
  notes: string;
  photo_id: string | null;
};

export type ExpenseInput = {
  category: string;
  amountCents: number;
  vendor: string;
  paymentMethod: string;
  notes: string;
  charterId: string | null;
  photo: PhotoMeta | null;
};

export function addExpense(db: SqlDb, deps: Deps, input: ExpenseInput): Promise<Expense> {
  return db.transaction(async (tx) => {
    const now = deps.now();
    const id = deps.newId();
    if (input.photo) await insertMedia(tx, MEDIA_KIND.receipt, input.photo, now);
    await insertRecord(
      tx,
      'expenses',
      id,
      {
        charter_id: input.charterId,
        category: input.category,
        amount_cents: input.amountCents,
        vendor: input.vendor.trim(),
        payment_method: input.paymentMethod,
        spent_at: now.toISOString(),
        notes: input.notes.trim(),
        photo_id: input.photo?.id ?? null,
      },
      now,
    );
    return (await tx.first<Expense>('SELECT * FROM expenses WHERE id = ?', [id])) as Expense;
  });
}

export function removeExpense(db: SqlDb, deps: Deps, id: string): Promise<void> {
  return db.transaction((tx) => removeRecord(tx, 'expenses', id, deps.now()));
}

/** Newest first, either for a stretch of time or for one charter. */
export function listExpenses(db: SqlTx, filter: { from: Date; to: Date } | { charterId: string }): Promise<Expense[]> {
  if ('charterId' in filter) {
    return db.all<Expense>('SELECT * FROM expenses WHERE charter_id = ? AND deleted_at IS NULL ORDER BY spent_at DESC', [filter.charterId]);
  }
  return db.all<Expense>(
    'SELECT * FROM expenses WHERE deleted_at IS NULL AND spent_at >= ? AND spent_at < ? ORDER BY spent_at DESC',
    [filter.from.toISOString(), filter.to.toISOString()],
  );
}
