import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { enqueue } from './outbox';

export type Shift = {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  clock_in_at: string;
  clock_out_at: string | null;
  notes: string;
  edited: number;
};

const OPEN_SHIFT = 'SELECT * FROM shifts WHERE clock_out_at IS NULL AND deleted_at IS NULL ORDER BY clock_in_at DESC LIMIT 1';

export function getOpenShift(db: SqlTx): Promise<Shift | null> {
  return db.first<Shift>(OPEN_SHIFT);
}

/** Starts a shift. If one is already running (a double tap), returns that one instead. */
export function clockIn(db: SqlDb, deps: Deps): Promise<Shift> {
  return db.transaction(async (tx) => {
    const running = await getOpenShift(tx);
    if (running) return running;

    const now = deps.now();
    const stamp = now.toISOString();
    const shift: Shift = {
      id: deps.newId(), created_at: stamp, updated_at: stamp, deleted_at: null,
      clock_in_at: stamp, clock_out_at: null, notes: '', edited: 0,
    };
    await tx.run(
      'INSERT INTO shifts (id, created_at, updated_at, deleted_at, clock_in_at, clock_out_at, notes, edited) VALUES (?, ?, ?, NULL, ?, NULL, ?, 0)',
      [shift.id, stamp, stamp, stamp, ''],
    );
    await enqueue(tx, 'shifts', shift.id, now);
    return shift;
  });
}

/** Ends the running shift, or returns null if there is none. */
export function clockOut(db: SqlDb, deps: Deps): Promise<Shift | null> {
  return db.transaction(async (tx) => {
    const running = await getOpenShift(tx);
    if (!running) return null;

    const now = deps.now();
    const stamp = now.toISOString();
    await tx.run('UPDATE shifts SET clock_out_at = ?, updated_at = ? WHERE id = ?', [stamp, stamp, running.id]);
    await enqueue(tx, 'shifts', running.id, now);
    return { ...running, clock_out_at: stamp, updated_at: stamp };
  });
}

/**
 * Time worked during today's calendar day on this phone, including a shift still running.
 * A shift that crosses midnight only counts for the part that falls today.
 */
export async function workedMsToday(db: SqlTx, now: Date): Promise<number> {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const shifts = await db.all<Pick<Shift, 'clock_in_at' | 'clock_out_at'>>(
    'SELECT clock_in_at, clock_out_at FROM shifts WHERE deleted_at IS NULL AND (clock_out_at IS NULL OR clock_out_at >= ?)',
    [new Date(dayStart).toISOString()],
  );
  let total = 0;
  for (const shift of shifts) {
    const from = Math.max(new Date(shift.clock_in_at).getTime(), dayStart);
    const to = shift.clock_out_at ? new Date(shift.clock_out_at).getTime() : now.getTime();
    total += Math.max(0, Math.min(to, now.getTime()) - from);
  }
  return total;
}
