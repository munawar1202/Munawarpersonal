import { dayKey, monthBounds } from './calendar';
import { listCharters } from './charters';
import { CHARTER_STATUS, DAY_KIND, DAYS_PER_WEEK, MAX_WORK_HOURS, MS_PER_HOUR } from './constants';
import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { MESSAGES } from './messages';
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
  /** What he did. Required on a maintenance day and to end a project day. */
  notes: string;
  /** Typed on a maintenance day. A project day's hours come from its start and end instead. */
  hours: number | null;
};

export type DayDetails = { notes: string; hours: number };

function cleanNotes(notes: string): string {
  const trimmed = notes.trim();
  if (!trimmed) throw new Error(MESSAGES.workNotesRequired);
  return trimmed;
}

function cleanHours(hours: number): number {
  if (!Number.isFinite(hours) || hours <= 0 || hours > MAX_WORK_HOURS) throw new Error(MESSAGES.workHoursRequired);
  return hours;
}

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
    { started_at: null, ended_at: null, site: '', start_lat: null, start_lng: null, end_lat: null, end_lng: null, notes: '', hours: null, ...fields },
    now,
  );
  return (await tx.first<WorkDay>('SELECT * FROM work_days WHERE id = ?', [id])) as WorkDay;
}

/**
 * Marks a day as boat maintenance or a day off. A maintenance day needs what he did and the hours.
 * A day is one thing at a time, so this replaces an earlier mark (or updates the same maintenance
 * day), but never a project day he clocked in for: that has to be taken off on purpose.
 */
export async function markDay(db: SqlDb, deps: Deps, day: string, kind: 'maintenance' | 'off', details?: DayDetails): Promise<WorkDay> {
  const extra =
    kind === DAY_KIND.maintenance
      ? { notes: cleanNotes(details?.notes ?? ''), hours: cleanHours(details?.hours ?? Number.NaN) }
      : { notes: '', hours: null };
  return db.transaction(async (tx) => {
    const existing = await getWorkDay(tx, day);
    if (existing?.kind === DAY_KIND.project || (existing?.kind === DAY_KIND.off && kind === DAY_KIND.off)) return existing;
    const now = deps.now();
    if (existing?.kind === DAY_KIND.maintenance && kind === DAY_KIND.maintenance) {
      await patchRecord(tx, 'work_days', existing.id, extra, now);
      return (await tx.first<WorkDay>('SELECT * FROM work_days WHERE id = ?', [existing.id])) as WorkDay;
    }
    if (existing) await removeRecord(tx, 'work_days', existing.id, now);
    return insertDay(tx, deps, now, { day, kind, ...extra });
  });
}

/** The hours a day shows: a finished project day's from its clock, a maintenance day's as typed, else none. */
export function dayHours(day: Pick<WorkDay, 'kind' | 'started_at' | 'ended_at' | 'hours'>): number | null {
  if (day.kind === DAY_KIND.maintenance) return day.hours;
  if (day.kind !== DAY_KIND.project || !day.started_at || !day.ended_at) return null;
  return Math.round(((new Date(day.ended_at).getTime() - new Date(day.started_at).getTime()) / MS_PER_HOUR) * 10) / 10;
}

/** A maintenance or finished project day with nothing written, from before notes were required. */
export function missingNotes(day: Pick<WorkDay, 'kind' | 'ended_at' | 'notes'>): boolean {
  if (day.notes.trim()) return false;
  return day.kind === DAY_KIND.maintenance || (day.kind === DAY_KIND.project && Boolean(day.ended_at));
}

/** Fixes what was written for a day. A project day's hours stay those of its clock; only its notes change. */
export async function updateDayDetails(db: SqlDb, deps: Deps, id: string, details: DayDetails): Promise<void> {
  return db.transaction(async (tx) => {
    const day = await tx.first<WorkDay>(`SELECT * FROM work_days WHERE id = ? AND ${LIVE}`, [id]);
    if (!day || day.kind === DAY_KIND.off) return;
    const notes = cleanNotes(details.notes);
    const hours = day.kind === DAY_KIND.maintenance ? cleanHours(details.hours) : null;
    await patchRecord(tx, 'work_days', id, { notes, hours }, deps.now());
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

/** Clocks out. He has to say what he did; the hours come from the clock. */
export async function endProjectDay(db: SqlDb, deps: Deps, input: { position: Position; notes: string }): Promise<WorkDay | null> {
  const notes = cleanNotes(input.notes);
  return db.transaction(async (tx) => {
    const open = await getOpenProjectDay(tx);
    if (!open) return null;
    const now = deps.now();
    await patchRecord(
      tx,
      'work_days',
      open.id,
      { ended_at: now.toISOString(), end_lat: input.position?.lat ?? null, end_lng: input.position?.lng ?? null, notes },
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
