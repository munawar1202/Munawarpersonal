import { MEDIA_KIND, PAID_BY } from './constants';
import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { insertMedia, type PhotoMeta } from './media';
import { insertRecord, patchRecord, removeRecord, type Stamped } from './records';
import type { AppSettings } from './settings';

/** Who bears the cost: the business in full, both sides of a shared repair, or the captain himself. */
export type PaidBy = (typeof PAID_BY)[keyof typeof PAID_BY];

export type Expense = Stamped & {
  charter_id: string | null;
  work_day_id: string | null;
  category: string;
  amount_cents: number;
  vendor: string;
  payment_method: string;
  spent_at: string;
  notes: string;
  photo_id: string | null;
  paid_by: PaidBy;
  needs_approval: number;
  estimate_photo_id: string | null;
  /** Set by the owner in the back office. */
  approval: 'approved' | 'declined' | null;
};

export type ExpenseInput = {
  category: string;
  amountCents: number;
  vendor: string;
  paymentMethod: string;
  notes: string;
  charterId: string | null;
  /** The receipt. */
  photo: PhotoMeta | null;
  paidBy?: PaidBy;
  needsApproval?: boolean;
  /** The shop's estimate, for a repair that needs the owner's approval first. */
  estimate?: PhotoMeta | null;
  workDayId?: string | null;
};

/** The owner's category lists, grouped by who pays. Groups with nothing in them are left out. */
export function expenseGroups(settings: AppSettings): { paidBy: PaidBy; categories: string[] }[] {
  return [
    { paidBy: PAID_BY.company, categories: settings.expense_categories },
    { paidBy: PAID_BY.shared, categories: settings.shared_expense_categories },
    { paidBy: PAID_BY.captain, categories: settings.captain_expense_categories },
  ].filter((group) => group.categories.length > 0);
}

/** What the owner's rules ask of an expense in this category for this amount. */
export function expenseChecks(settings: AppSettings, category: string, amountCents: number): { paidBy: PaidBy; receiptRequired: boolean; needsApproval: boolean } {
  const paidBy = expenseGroups(settings).find((group) => group.categories.includes(category))?.paidBy ?? PAID_BY.company;
  const limit = settings.shared_expense_approval_cents;
  return {
    paidBy,
    receiptRequired: settings.receipts_required && paidBy === PAID_BY.company,
    needsApproval: paidBy === PAID_BY.shared && limit > 0 && amountCents > limit,
  };
}

export function addExpense(db: SqlDb, deps: Deps, input: ExpenseInput): Promise<Expense> {
  return db.transaction(async (tx) => {
    const now = deps.now();
    const id = deps.newId();
    if (input.photo) await insertMedia(tx, MEDIA_KIND.receipt, input.photo, now);
    if (input.estimate) await insertMedia(tx, MEDIA_KIND.estimate, input.estimate, now);
    await insertRecord(
      tx,
      'expenses',
      id,
      {
        charter_id: input.charterId,
        work_day_id: input.workDayId ?? null,
        category: input.category,
        amount_cents: input.amountCents,
        vendor: input.vendor.trim(),
        payment_method: input.paymentMethod,
        spent_at: now.toISOString(),
        notes: input.notes.trim(),
        photo_id: input.photo?.id ?? null,
        paid_by: input.paidBy ?? PAID_BY.company,
        needs_approval: input.needsApproval ? 1 : 0,
        estimate_photo_id: input.estimate?.id ?? null,
      },
      now,
    );
    return (await tx.first<Expense>('SELECT * FROM expenses WHERE id = ?', [id])) as Expense;
  });
}

/** Adds the receipt to an expense that was saved without one. */
export function attachReceipt(db: SqlDb, deps: Deps, id: string, photo: PhotoMeta): Promise<void> {
  return db.transaction(async (tx) => {
    const now = deps.now();
    await insertMedia(tx, MEDIA_KIND.receipt, photo, now);
    await patchRecord(tx, 'expenses', id, { photo_id: photo.id }, now);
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
