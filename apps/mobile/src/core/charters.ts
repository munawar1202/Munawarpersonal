import {
  CHANGED_ON_PHONE,
  CHARTER_SOURCE_MANUAL,
  CHARTER_SOURCE_WIX,
  CHARTER_STATUS,
  EVENT_KIND,
  MEDIA_KIND,
  PAYMENT_KIND,
  READING_PHASE,
  SIGNOFF_KIND,
} from './constants';
import { findOrCreateCustomer, tidyName, type Customer } from './customers';
import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { insertMedia, type PhotoMeta } from './media';
import { MESSAGES } from './messages';
import { saveReading, type ReadingInput } from './readings';
import { insertRecord, patchRecord, type Fields, type Stamped } from './records';

export type Charter = Stamped & {
  customer_id: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  trip_type: string;
  party_size: number | null;
  price_cents: number | null;
  status: string;
  source: string;
  notes: string;
  locked_at: string | null;
  /** The booking system's number for the trip, such as the Wix booking number. */
  booking_ref: string;
  cancel_reason: string;
  cancel_note: string;
  cancelled_at: string | null;
  /** 1 = the customer said yes to the photo question, 0 = no, null = not asked. */
  photo_consent: number | null;
};

/** Who cancelled, moved or un-cancelled a charter, when and why. */
export type CharterEvent = {
  id: string;
  charter_id: string;
  kind: 'cancelled' | 'rescheduled' | 'restored';
  reason: string;
  note: string;
  from_start: string | null;
  to_start: string | null;
  at: string;
  by: 'phone' | 'back_office' | 'wix';
};

export type ChangeInput = { reason: string; note: string };

export type CharterView = Charter & { customer_name: string | null; customer_phone: string | null };

export type CharterInput = {
  customerName: string;
  customerPhone: string;
  scheduledStart: Date;
  tripType: string;
  partySize: number | null;
  priceCents: number | null;
  notes: string;
  bookingRef?: string;
};

export type Signoff = Stamped & {
  charter_id: string;
  kind: string;
  signer_name: string;
  signature_photo_id: string | null;
  rating: number | null;
  comment: string;
  signed_at: string;
};

export type WaiverInput = { signerName: string; version: number; signature: PhotoMeta | null };
export type SignoffInput = { signerName: string; rating: number; comment: string; tipCents: number; tipMethod: string; signature: PhotoMeta | null };

const WITH_CUSTOMER = `SELECT charters.*, customers.name AS customer_name, customers.phone AS customer_phone
  FROM charters LEFT JOIN customers ON customers.id = charters.customer_id AND customers.deleted_at IS NULL`;
/** When a charter "is" on the calendar: its planned time, or when it actually began for a walk-up. */
const WHEN = 'COALESCE(charters.scheduled_start, charters.actual_start, charters.created_at)';

export function getCharter(db: SqlTx, id: string): Promise<CharterView | null> {
  return db.first<CharterView>(`${WITH_CUSTOMER} WHERE charters.id = ? AND charters.deleted_at IS NULL`, [id]);
}

/** Charters from `from` up to, but not including, `to`, earliest first. */
export function listCharters(db: SqlTx, from: Date, to: Date): Promise<CharterView[]> {
  return db.all<CharterView>(
    `${WITH_CUSTOMER} WHERE charters.deleted_at IS NULL AND ${WHEN} >= ? AND ${WHEN} < ? ORDER BY ${WHEN}`,
    [from.toISOString(), to.toISOString()],
  );
}

function details(input: CharterInput) {
  return {
    scheduled_start: input.scheduledStart.toISOString(),
    trip_type: input.tripType,
    party_size: input.partySize,
    price_cents: input.priceCents,
    notes: input.notes.trim(),
    booking_ref: (input.bookingRef ?? '').trim(),
  };
}

export function createCharter(db: SqlDb, deps: Deps, input: CharterInput): Promise<Charter> {
  return db.transaction(async (tx) => {
    const now = deps.now();
    const id = deps.newId();
    const customerId = await findOrCreateCustomer(tx, deps, now, input.customerName, input.customerPhone);
    await insertRecord(
      tx,
      'charters',
      id,
      { ...details(input), customer_id: customerId, status: CHARTER_STATUS.scheduled, source: CHARTER_SOURCE_MANUAL, cancel_reason: '', cancel_note: '' },
      now,
    );
    return (await getCharter(tx, id)) as Charter;
  });
}

/** Whose record to point the charter at after its customer fields were edited. */
async function customerAfterEdit(tx: SqlTx, deps: Deps, now: Date, charter: Charter, input: CharterInput): Promise<string | null> {
  const name = tidyName(input.customerName);
  const phone = input.customerPhone.trim();
  const current = charter.customer_id ? await tx.first<Customer>('SELECT * FROM customers WHERE id = ?', [charter.customer_id]) : null;
  if (!name || !current) return findOrCreateCustomer(tx, deps, now, name, phone);
  if (current.name === name && current.phone === phone) return current.id;

  const others = await tx.first<{ n: number }>(
    'SELECT COUNT(*) AS n FROM charters WHERE customer_id = ? AND id != ? AND deleted_at IS NULL',
    [current.id, charter.id],
  );
  // Only this charter uses the record: it is a correction, so fix the record itself.
  if ((others?.n ?? 0) === 0) {
    await patchRecord(tx, 'customers', current.id, { name, phone }, now);
    return current.id;
  }
  return findOrCreateCustomer(tx, deps, now, name, phone);
}

/**
 * Changes a charter's details. The date stays: moving a charter goes through rescheduleCharter, which
 * asks why. Does nothing once the customer has signed off.
 */
export function updateCharter(db: SqlDb, deps: Deps, id: string, input: CharterInput): Promise<void> {
  return db.transaction(async (tx) => {
    const charter = await getCharter(tx, id);
    if (!charter || charter.locked_at) return;
    const now = deps.now();
    const customerId = await customerAfterEdit(tx, deps, now, charter, input);
    const { scheduled_start: _keep, ...rest } = details(input);
    await patchRecord(tx, 'charters', id, { ...rest, customer_id: customerId }, now);
  });
}

export function listCharterEvents(db: SqlTx, charterId: string): Promise<CharterEvent[]> {
  return db.all<CharterEvent>('SELECT * FROM charter_events WHERE charter_id = ? AND deleted_at IS NULL ORDER BY at, created_at', [charterId]);
}

async function logChange(tx: SqlTx, deps: Deps, now: Date, charterId: string, kind: CharterEvent['kind'], change: ChangeInput, move?: { from: string | null; to: string }) {
  await insertRecord(
    tx,
    'charter_events',
    deps.newId(),
    {
      charter_id: charterId, kind, reason: change.reason.trim(), note: change.note.trim(),
      from_start: move?.from ?? null, to_start: move?.to ?? null, at: now.toISOString(), by: CHANGED_ON_PHONE,
    },
    now,
  );
}

/** The checks every cancel and move shares. Throws a message for the screen to show. */
function checkChange(charter: Charter | null, change: ChangeInput): charter is Charter {
  if (!charter || charter.locked_at) return false;
  if (charter.source === CHARTER_SOURCE_WIX) throw new Error(MESSAGES.changeInWix);
  if (!change.reason.trim()) throw new Error(MESSAGES.reasonRequired);
  return true;
}

/** Cancels a charter that has not started, with a reason. It stays on the calendar, marked cancelled. */
export function cancelCharter(db: SqlDb, deps: Deps, id: string, change: ChangeInput): Promise<void> {
  return db.transaction(async (tx) => {
    const charter = await getCharter(tx, id);
    if (!checkChange(charter, change) || charter.status !== CHARTER_STATUS.scheduled) return;
    const now = deps.now();
    await patchRecord(
      tx,
      'charters',
      id,
      { status: CHARTER_STATUS.cancelled, cancel_reason: change.reason.trim(), cancel_note: change.note.trim(), cancelled_at: now.toISOString() },
      now,
    );
    await logChange(tx, deps, now, id, EVENT_KIND.cancelled, change);
  });
}

/** Moves a charter that has not started to another date or time, with a reason. */
export function rescheduleCharter(db: SqlDb, deps: Deps, id: string, input: ChangeInput & { start: Date }): Promise<void> {
  return db.transaction(async (tx) => {
    const charter = await getCharter(tx, id);
    if (!checkChange(charter, input) || charter.status !== CHARTER_STATUS.scheduled) return;
    const now = deps.now();
    const to = input.start.toISOString();
    if (to === charter.scheduled_start) return;
    await patchRecord(tx, 'charters', id, { scheduled_start: to }, now);
    await logChange(tx, deps, now, id, EVENT_KIND.rescheduled, input, { from: charter.scheduled_start, to });
  });
}

/** Puts a cancelled charter back on the calendar. */
export function restoreCharter(db: SqlDb, deps: Deps, id: string): Promise<void> {
  return db.transaction(async (tx) => {
    const charter = await getCharter(tx, id);
    if (charter?.status !== CHARTER_STATUS.cancelled) return;
    if (charter.source === CHARTER_SOURCE_WIX) throw new Error(MESSAGES.changeInWix);
    const now = deps.now();
    await patchRecord(tx, 'charters', id, { status: CHARTER_STATUS.scheduled, cancel_reason: '', cancel_note: '', cancelled_at: null }, now);
    await logChange(tx, deps, now, id, EVENT_KIND.restored, { reason: '', note: '' });
  });
}

async function saveSignoff(
  tx: SqlTx,
  deps: Deps,
  now: Date,
  charterId: string,
  kind: string,
  signerName: string,
  signature: PhotoMeta | null,
  extra: { rating?: number; comment?: string; waiver_accepted?: number; waiver_version?: number },
): Promise<void> {
  if (signature) await insertMedia(tx, MEDIA_KIND.signature, signature, now);
  await insertRecord(
    tx,
    'signoffs',
    deps.newId(),
    {
      charter_id: charterId,
      kind,
      // The server requires a name; a customer who skips it is still a customer.
      signer_name: tidyName(signerName) || MESSAGES.unnamedSigner,
      signature_photo_id: signature?.id ?? null,
      rating: extra.rating ?? null,
      comment: extra.comment?.trim() ?? '',
      waiver_accepted: extra.waiver_accepted ?? null,
      waiver_version: extra.waiver_version ?? null,
      signed_at: now.toISOString(),
    },
    now,
  );
}

/** Starts the trip. A second tap changes nothing. */
/** The customer's answer to the owner's photo question, and which wording they were shown. */
export type PhotoConsentInput = { answer: boolean; version: number };

export function startCharter(
  db: SqlDb,
  deps: Deps,
  id: string,
  input: { readings: ReadingInput[]; waiver?: WaiverInput; photoConsent?: PhotoConsentInput },
): Promise<void> {
  return db.transaction(async (tx) => {
    const charter = await getCharter(tx, id);
    if (charter?.status !== CHARTER_STATUS.scheduled) return;
    const now = deps.now();
    for (const reading of input.readings) await saveReading(tx, deps, now, id, READING_PHASE.start, reading);
    if (input.waiver) {
      const { signerName, signature, version } = input.waiver;
      await saveSignoff(tx, deps, now, id, SIGNOFF_KIND.waiver, signerName, signature, { waiver_accepted: 1, waiver_version: version });
    }
    const fields: Fields = { status: CHARTER_STATUS.inProgress, actual_start: now.toISOString() };
    if (input.photoConsent) {
      fields.photo_consent = input.photoConsent.answer ? 1 : 0;
      fields.photo_consent_version = input.photoConsent.version;
    }
    await patchRecord(tx, 'charters', id, fields, now);
  });
}

/** The hour-meter reading back at the dock. Can be redone until the customer signs off. */
export function recordEndReadings(db: SqlDb, deps: Deps, id: string, readings: ReadingInput[]): Promise<void> {
  return db.transaction(async (tx) => {
    const charter = await getCharter(tx, id);
    if (!charter || charter.locked_at) return;
    const now = deps.now();
    for (const reading of readings) await saveReading(tx, deps, now, id, READING_PHASE.end, reading);
    if (!charter.actual_end) await patchRecord(tx, 'charters', id, { actual_end: now.toISOString() }, now);
  });
}

/**
 * Finishes the trip. With a customer sign-off it also locks it: the sign-off, the tip and the
 * lock are stamped with one shared time, which is how the server tells them apart from a later
 * attempt to change them (see services/api/app/sync.py). Without one it stays unlocked so the
 * sign-off can still be collected.
 */
export function completeCharter(db: SqlDb, deps: Deps, id: string, signoff: SignoffInput | null): Promise<void> {
  return db.transaction(async (tx) => {
    const charter = await getCharter(tx, id);
    if (!charter || charter.locked_at) return;
    const now = deps.now();
    const stamp = now.toISOString();
    const finished = { status: CHARTER_STATUS.completed, actual_end: charter.actual_end ?? stamp };

    if (!signoff) {
      if (charter.status !== CHARTER_STATUS.completed) await patchRecord(tx, 'charters', id, finished, now);
      return;
    }
    await saveSignoff(tx, deps, now, id, SIGNOFF_KIND.completion, signoff.signerName, signoff.signature, {
      rating: signoff.rating,
      comment: signoff.comment,
    });
    if (signoff.tipCents > 0) {
      await insertRecord(
        tx,
        'payments',
        deps.newId(),
        { charter_id: id, kind: PAYMENT_KIND.tip, amount_cents: signoff.tipCents, method: signoff.tipMethod, received_at: stamp, note: '', photo_id: null },
        now,
      );
    }
    await patchRecord(tx, 'charters', id, { ...finished, locked_at: stamp }, now);
  });
}

export function getCompletionSignoff(db: SqlTx, charterId: string): Promise<Signoff | null> {
  return db.first<Signoff>(
    `SELECT * FROM signoffs WHERE charter_id = ? AND kind = '${SIGNOFF_KIND.completion}' AND deleted_at IS NULL ORDER BY signed_at LIMIT 1`,
    [charterId],
  );
}
