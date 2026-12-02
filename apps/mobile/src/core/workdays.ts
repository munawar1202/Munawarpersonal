import { dayKey, monthBounds } from './calendar';
import { listCharters } from './charters';
import { CHARTER_STATUS, DAY_KIND, DAYS_PER_WEEK, MS_PER_HOUR } from './constants';
import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { insertRecord, patchRecord, removeRecord, type Stamped } from './records';
import type { AppSettings } from './settings';

export type DayKind = (typeof DAY_KIND)[keyof typeof DAY_KIND];

/** A day that is not a charter: work on the owner's projects, boat upkeep, or a day off. */
export type WorkDay = Stamped & {
  /** The calendar date as the phone saw it, "2026-07-10". */
  day: string;
  kind: DayKind;
  started_at: string | null;
  ended_at: string | null;
  site: string;
  start_lat: number | null;
  start_lng: number | null;
  end_lat: number | null;
  end_lng: number | null;
  notes: string;
};

/** Where the phone was, or null if it would not say. */
export type Position = { lat: number; lng: number } | null;

const LIVE = 'deleted_at IS NULL';

export function getWorkDay(db: SqlTx, day: string): Promise<WorkDay | null> {
  return db.first<WorkDay>(`SELECT * FROM work_days WHERE day = ? AND ${LIVE} ORDER BY created_at DESC LIMIT 1`, [day]);
}

/** Days from `from` up to, but not including, `to`, both as "2026-07-10". */
export function listWorkDays(db: SqlTx, from: string, to: string): Promise<WorkDay[]> {
  return db.all<WorkDay>(`SELECT * FROM work_days WHERE day >= ? AND day < ? AND ${LIVE} ORDER BY day`, [from, to]);
}

/** A project day he arrived for and has not left yet, whichever day it began. */
export function getOpenProjectDay(db: SqlTx): Promise<WorkDay | null> {
  return db.first<WorkDay>(
    `SELECT * FROM work_days WHERE kind = '${DAY_KIND.project}' AND started_at IS NOT NULL AND ended_at IS NULL AND ${LIVE}
     ORDER BY started_at DESC LIMIT 1`,
  );
}

async function insertDay(tx: SqlTx, deps: Deps, now: Date, fields: Partial<WorkDay> & { day: string; kind: DayKind }): Promise<WorkDay> {
  const id = deps.newId();
  await insertRecord(
    tx,
    'work_days',
    id,
    { started_at: null, ended_at: null, site: '', start_lat: null, start_lng: null, end_lat: null, end_lng: null, notes: '', ...fields },
    now,
  );
  return (await tx.first<WorkDay>('SELECT * FROM work_days WHERE id = ?', [id])) as WorkDay;
}

/**
 * Marks a day as boat maintenance or a day off. A day is one thing at a time, so this replaces
 * an earlier mark, but never a project day he clocked in for: that has to be taken off on purpose.
 */
export function markDay(db: SqlDb, deps: Deps, day: string, kind: 'maintenance' | 'off'): Promise<WorkDay> {
  return db.transaction(async (tx) => {
    const existing = await getWorkDay(tx, day);
    if (existing && (existing.kind === kind || existing.kind === DAY_KIND.project)) return existing;
    const now = deps.now();
    if (existing) await removeRecord(tx, 'work_days', existing.id, now);
    return insertDay(tx, deps, now, { day, kind });
  });
}

export function clearDay(db: SqlDb, deps: Deps, day: string): Promise<void> {
  return db.transaction(async (tx) => {
    const existing = await getWorkDay(tx, day);
    if (existing) await removeRecord(tx, 'work_days', existing.id, deps.now());
  });
}

/** Clocks in for a project day. The time is the phone's own clock at the tap; it cannot be typed. */
export function startProjectDay(db: SqlDb, deps: Deps, input: { site: string; position: Position }): Promise<WorkDay> {
  return db.transaction(async (tx) => {
    const now = deps.now();
    const day = dayKey(now);
    const existing = await getWorkDay(tx, day);
    if (existing?.kind === DAY_KIND.project) return existing;
    if (existing) await removeRecord(tx, 'work_days', existing.id, now);
    return insertDay(tx, deps, now, {
      day,
      kind: DAY_KIND.project,
      started_at: now.toISOString(),
      site: input.site,
      start_lat: input.position?.lat ?? null,
      start_lng: input.position?.lng ?? null,
    });
  });
}

export function endProjectDay(db: SqlDb, deps: Deps, input: { position: Position }): Promise<WorkDay | null> {
  return db.transaction(async (tx) => {
    const open = await getOpenProjectDay(tx);
    if (!open) return null;
    const now = deps.now();
    await patchRecord(
      tx,
      'work_days',
      open.id,
      { ended_at: now.toISOString(), end_lat: input.position?.lat ?? null, end_lng: input.position?.lng ?? null },
      now,
    );
    return tx.first<WorkDay>('SELECT * FROM work_days WHERE id = ?', [open.id]);
  });
}

export type ProjectDayResult = { state: 'running' | 'full' | 'half'; onTime: boolean; hours: number };

/** "09:30" as minutes after midnight, or null when the owner has set no deadline. */
function clockMinutes(text: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * Whether a project day counts in full: arrived by the latest time, and stayed the minimum hours.
 * Both limits come from the owner's settings; with neither set, every finished day is a full day.
 */
export function projectDayResult(day: Pick<WorkDay, 'started_at' | 'ended_at'>, settings: AppSettings, now: Date): ProjectDayResult {
  const started = new Date(day.started_at ?? now);
  const until = day.ended_at ? new Date(day.ended_at) : now;
  const hours = Math.round(((until.getTime() - started.getTime()) / MS_PER_HOUR) * 10) / 10;
  const latest = clockMinutes(settings.project_day_latest_start);
  const onTime = latest === null || started.getHours() * 60 + started.getMinutes() <= latest;
  if (!day.ended_at) return { state: 'running', onTime, hours };
  const longEnough = until.getTime() - started.getTime() >= settings.project_day_min_hours * MS_PER_HOUR;
  return { state: onTime && longEnough ? 'full' : 'half', onTime, hours };
}

/** The Monday-to-Sunday week holding `date`: its first midnight, and the next Monday's. */
export function weekBounds(date: Date): [Date, Date] {
  const sinceMonday = (date.getDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - sinceMonday);
  return [monday, new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + DAYS_PER_WEEK)];
}

export type WeekSummary = {
  chartersBooked: number;
  chartersCompleted: number;
  /** Null when the owner has set no scale. */
  projectDaysDue: number | null;
  projectFull: number;
  projectHalf: number;
  offDaysUsed: number;
  offDaysAllowed: number;
  /** Maintenance days are counted per calendar month, not per week. */
  maintenanceUsed: number;
  maintenanceAllowed: number;
};

export async function weekSummary(db: SqlTx, settings: AppSettings, now: Date): Promise<WeekSummary> {
  const [from, to] = weekBounds(now);
  const [monthStart, monthEnd] = monthBounds(now.getFullYear(), now.getMonth());
  const [charters, days, monthDays] = await Promise.all([
    listCharters(db, from, to),
    listWorkDays(db, dayKey(from), dayKey(to)),
    listWorkDays(db, dayKey(monthStart), dayKey(monthEnd)),
  ]);

  const booked = charters.filter((charter) => charter.status !== CHARTER_STATUS.cancelled).length;
  const scale = settings.project_days_by_charters;
  const results = days.filter((day) => day.kind === DAY_KIND.project && day.ended_at).map((day) => projectDayResult(day, settings, now).state);

  return {
    chartersBooked: booked,
    chartersCompleted: charters.filter((charter) => charter.status === CHARTER_STATUS.completed).length,
    projectDaysDue: scale.length === 0 ? null : scale[Math.min(booked, scale.length - 1)],
    projectFull: results.filter((state) => state === 'full').length,
    projectHalf: results.filter((state) => state === 'half').length,
    offDaysUsed: days.filter((day) => day.kind === DAY_KIND.off).length,
    offDaysAllowed: settings.off_days_per_week,
    maintenanceUsed: monthDays.filter((day) => day.kind === DAY_KIND.maintenance).length,
    maintenanceAllowed: settings.maintenance_days_per_month,
  };
}
