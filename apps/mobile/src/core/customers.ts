import { CUSTOMER_SUGGESTIONS } from './constants';
import type { SqlTx } from './db';
import type { Deps } from './deps';
import { insertRecord, patchRecord, type Stamped } from './records';

export type Customer = Stamped & { name: string; phone: string; email: string };

export const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ');
const digits = (phone: string) => phone.replace(/\D/g, '');

/** Same person if the name matches and the phone numbers do not disagree. */
async function findCustomer(tx: SqlTx, name: string, phone: string): Promise<Customer | null> {
  const sameName = await tx.all<Customer>(
    'SELECT * FROM customers WHERE deleted_at IS NULL AND lower(name) = lower(?) ORDER BY created_at',
    [name],
  );
  return sameName.find((c) => !digits(c.phone) || !digits(phone) || digits(c.phone) === digits(phone)) ?? null;
}

/** Returns the id of the customer to attach to a charter, or null for a walk-up with no name. */
export async function findOrCreateCustomer(tx: SqlTx, deps: Deps, now: Date, rawName: string, rawPhone: string): Promise<string | null> {
  const name = tidyName(rawName);
  const phone = rawPhone.trim();
  if (!name) return null;

  const existing = await findCustomer(tx, name, phone);
  if (existing) {
    if (phone && !existing.phone) await patchRecord(tx, 'customers', existing.id, { phone }, now);
    return existing.id;
  }
  const id = deps.newId();
  await insertRecord(tx, 'customers', id, { name, phone, email: '' }, now);
  return id;
}

export function searchCustomers(db: SqlTx, text: string, limit = CUSTOMER_SUGGESTIONS): Promise<Customer[]> {
  const wanted = tidyName(text);
  if (!wanted) return Promise.resolve([]);
  return db.all<Customer>(
    "SELECT * FROM customers WHERE deleted_at IS NULL AND name LIKE ? ESCAPE '\\' ORDER BY name LIMIT ?",
    [`%${wanted.replace(/[\\%_]/g, '\\$&')}%`, limit],
  );
}
