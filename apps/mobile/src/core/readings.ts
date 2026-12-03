import { MEDIA_KIND, READING_PHASE } from './constants';
import type { SqlTx } from './db';
import type { Deps } from './deps';
import { insertMedia, type PhotoMeta } from './media';
import { insertRecord, patchRecord, type Stamped } from './records';

export type Engine = 'single' | 'port' | 'starboard';
export type Phase = (typeof READING_PHASE)[keyof typeof READING_PHASE];

export type EngineReading = Stamped & { charter_id: string; engine: Engine; phase: Phase; hours: number; photo_id: string | null };
export type ReadingInput = { engine: Engine; hours: number; photo: PhotoMeta | null };

const oneDecimal = (hours: number) => Math.round(hours * 10) / 10;

/** Start readings first, then end; port before starboard. */
export function listEngineReadings(db: SqlTx, charterId: string): Promise<EngineReading[]> {
  return db.all<EngineReading>(
    `SELECT * FROM engine_readings WHERE charter_id = ? AND deleted_at IS NULL
     ORDER BY CASE phase WHEN '${READING_PHASE.start}' THEN 0 ELSE 1 END, engine`,
    [charterId],
  );
}

/** Saves a reading. Taking the same reading again corrects it instead of adding a second one. */
export async function saveReading(tx: SqlTx, deps: Deps, now: Date, charterId: string, phase: Phase, input: ReadingInput): Promise<void> {
  if (input.photo) await insertMedia(tx, MEDIA_KIND.enginePhoto, input.photo, now);
  const existing = await tx.first<EngineReading>(
    'SELECT * FROM engine_readings WHERE charter_id = ? AND engine = ? AND phase = ? AND deleted_at IS NULL',
    [charterId, input.engine, phase],
  );
  if (existing) {
    await patchRecord(tx, 'engine_readings', existing.id, { hours: oneDecimal(input.hours), photo_id: input.photo?.id ?? existing.photo_id }, now);
    return;
  }
  await insertRecord(
    tx,
    'engine_readings',
    deps.newId(),
    { charter_id: charterId, engine: input.engine, phase, hours: oneDecimal(input.hours), photo_id: input.photo?.id ?? null },
    now,
  );
}

/** Hours run per engine, once both readings exist. */
export function hoursUsed(readings: EngineReading[]): { engine: Engine; start: number | null; end: number | null; used: number | null }[] {
  const engines = [...new Set(readings.map((r) => r.engine))];
  return engines.map((engine) => {
    const start = readings.find((r) => r.engine === engine && r.phase === READING_PHASE.start)?.hours ?? null;
    const end = readings.find((r) => r.engine === engine && r.phase === READING_PHASE.end)?.hours ?? null;
    return { engine, start, end, used: start !== null && end !== null ? oneDecimal(end - start) : null };
  });
}
