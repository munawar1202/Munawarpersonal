import { describe, expect, it } from 'vitest';

import { completeCharter, createCharter, cancelCharter, startCharter } from '@/core/charters';
import { DEFAULT_SETTINGS } from '@/core/constants';
import { createSqlDb } from '@/core/db';
import { addExpense, attachReceipt, expenseChecks, expenseGroups, listExpenses } from '@/core/expenses';
import { MESSAGES } from '@/core/messages';
import { pendingCount } from '@/core/outbox';
import { migrate } from '@/core/schema';
import type { AppSettings } from '@/core/settings';
import {
  clearDay,
  dayHours,
  endProjectDay,
  getOpenProjectDay,
  getWorkDay,
  listWorkDays,
  markDay,
  missingNotes,
  projectDayResult,
  startProjectDay,
  updateDayDetails,
  weekBounds,
  weekSummary,
} from '@/core/workdays';

import { nodeDriver, openTestDb, testDeps } from './helpers';

// Made-up rules for the tests; the real ones are set by the owner in the back office.
const RULES: AppSettings = {
  ...DEFAULT_SETTINGS,
  project_day_latest_start: '09:30',
  project_day_min_hours: 5,
  project_days_by_charters: [3, 2, 1],
  maintenance_days_per_month: 1,
  off_days_per_week: 2,
  expense_categories: ['fuel', 'bait'],
  shared_expense_categories: ['engine'],
  captain_expense_categories: ['cleaning'],
  shared_expense_approval_cents: 25000,
  receipts_required: true,
};

// Friday July 10, 2026. Eastern time is four hours behind UTC in July.
const NINE_AM = '2026-07-10T13:00:00.000Z';
const HERE = { lat: 27.95, lng: -82.46 };
const FIXED_ENGINE = { notes: 'Changed the engine oil', hours: 2.5 };
const photo = (id: string) => ({ id, sizeBytes: 10, sha256: 'c'.repeat(64), contentType: 'image/jpeg' });

describe('a project day', () => {
  it('starts when the captain arrives, with the place and where the phone was', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    const day = await startProjectDay(db, deps, { site: 'Yard', position: HERE });

    expect(day).toMatchObject({ day: '2026-07-10', kind: 'project', started_at: NINE_AM, ended_at: null, site: 'Yard', start_lat: 27.95, start_lng: -82.46 });
    expect((await getOpenProjectDay(db))?.id).toBe(day.id);
    expect(await pendingCount(db)).toBe(1);
  });

  it('a double tap does not start a second one, and keeps the first arrival time', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const first = await startProjectDay(db, deps, { site: 'Yard', position: null });
    deps.advance(20);

    const second = await startProjectDay(db, deps, { site: 'Yard', position: null });

    expect(second).toMatchObject({ id: first.id, started_at: NINE_AM });
    expect(await listWorkDays(db, '2026-07-01', '2026-08-01')).toHaveLength(1);
  });

  it('ends when he leaves, even if he only remembers the next morning', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const day = await startProjectDay(db, deps, { site: '', position: null });
    deps.set('2026-07-11T12:00:00.000Z');

    const ended = await endProjectDay(db, deps, { position: HERE, notes: 'Painted the dock' });

    expect(ended).toMatchObject({ id: day.id, day: '2026-07-10', ended_at: '2026-07-11T12:00:00.000Z', end_lat: 27.95, notes: 'Painted the dock' });
    expect(await getOpenProjectDay(db)).toBeNull();
  });

  it('cannot end without saying what he did, and stays open until he does', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await startProjectDay(db, deps, { site: '', position: null });

    await expect(endProjectDay(db, deps, { position: null, notes: '   ' })).rejects.toThrow(MESSAGES.workNotesRequired);

    expect((await getOpenProjectDay(db))?.ended_at).toBeNull();
  });

  it('works with no location at all: a phone that will not say where it is must not stop him clocking in', async () => {
    const db = await openTestDb();

    const day = await startProjectDay(db, testDeps(NINE_AM), { site: '', position: null });

    expect(day.start_lat).toBeNull();
  });
});

describe('full day or half day', () => {
  const day = (started: string, ended: string | null) => ({ started_at: started, ended_at: ended });

  it('on time and long enough is a full day', () => {
    // 9:00 am to 2:30 pm Eastern.
    expect(projectDayResult(day(NINE_AM, '2026-07-10T18:30:00.000Z'), RULES, new Date())).toEqual({ state: 'full', onTime: true, hours: 5.5 });
  });

  it('arriving after the latest time makes it a half day, however long he stays', () => {
    // 9:31 am to 6 pm Eastern.
    expect(projectDayResult(day('2026-07-10T13:31:00.000Z', '2026-07-10T22:00:00.000Z'), RULES, new Date())).toMatchObject({ state: 'half', onTime: false });
  });

  it('arriving exactly at the latest time is on time', () => {
    expect(projectDayResult(day('2026-07-10T13:30:00.000Z', '2026-07-10T19:00:00.000Z'), RULES, new Date()).state).toBe('full');
  });

  it('leaving before the minimum hours makes it a half day', () => {
    expect(projectDayResult(day(NINE_AM, '2026-07-10T17:59:00.000Z'), RULES, new Date())).toMatchObject({ state: 'half', onTime: true });
  });

  it('while he is still there it shows the hours so far', () => {
    expect(projectDayResult(day(NINE_AM, null), RULES, new Date('2026-07-10T15:00:00.000Z'))).toEqual({ state: 'running', onTime: true, hours: 2 });
  });

  it('with no rules set by the owner, every finished project day is a full day', () => {
    expect(projectDayResult(day('2026-07-10T20:00:00.000Z', '2026-07-10T20:05:00.000Z'), DEFAULT_SETTINGS, new Date()).state).toBe('full');
  });
});

describe('maintenance days and days off', () => {
  it('marks a day, today or any other, and queues it', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    await markDay(db, deps, '2026-07-08', 'maintenance', FIXED_ENGINE);

    expect(await getWorkDay(db, '2026-07-08')).toMatchObject({ kind: 'maintenance', started_at: null });
    expect(await pendingCount(db)).toBe(1);
  });

  it('a day is one thing at a time: marking it again replaces what it was', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await markDay(db, deps, '2026-07-10', 'maintenance', FIXED_ENGINE);
    deps.advance(1);

    await markDay(db, deps, '2026-07-10', 'off');
    await markDay(db, deps, '2026-07-10', 'off');

    expect((await listWorkDays(db, '2026-07-10', '2026-07-11')).map((d) => d.kind)).toEqual(['off']);
  });

  it('cannot quietly replace a project day that was clocked', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await startProjectDay(db, deps, { site: '', position: null });

    await markDay(db, deps, '2026-07-10', 'off');

    expect((await getWorkDay(db, '2026-07-10'))?.kind).toBe('project');
  });

  it('a maintenance day keeps what he did and how long it took', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    await markDay(db, deps, '2026-07-08', 'maintenance', { notes: '  Changed the engine oil  ', hours: 2.5 });

    expect(await getWorkDay(db, '2026-07-08')).toMatchObject({ kind: 'maintenance', notes: 'Changed the engine oil', hours: 2.5 });
  });

  it('a maintenance day cannot be saved without what he did and the hours', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    await expect(markDay(db, deps, '2026-07-08', 'maintenance')).rejects.toThrow(MESSAGES.workNotesRequired);
    await expect(markDay(db, deps, '2026-07-08', 'maintenance', { notes: ' ', hours: 2 })).rejects.toThrow(MESSAGES.workNotesRequired);
    for (const hours of [0, -1, 24.5, Number.NaN]) {
      await expect(markDay(db, deps, '2026-07-08', 'maintenance', { notes: 'Oil', hours })).rejects.toThrow(MESSAGES.workHoursRequired);
    }
    expect(await getWorkDay(db, '2026-07-08')).toBeNull();
    expect(await pendingCount(db)).toBe(0);
  });

  it('a day off needs no notes', async () => {
    const db = await openTestDb();

    await markDay(db, testDeps(NINE_AM), '2026-07-08', 'off');

    expect(await getWorkDay(db, '2026-07-08')).toMatchObject({ kind: 'off', notes: '', hours: null });
  });

  it('a mark made by mistake can be taken off', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await markDay(db, deps, '2026-07-10', 'off');
    deps.advance(1);

    await clearDay(db, deps, '2026-07-10');

    expect(await getWorkDay(db, '2026-07-10')).toBeNull();
  });
});

describe('fixing what was written', () => {
  it('a finished project day can have its notes changed, but its hours stay those of the clock', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await startProjectDay(db, deps, { site: '', position: null });
    deps.advance(6 * 60);
    const day = (await endProjectDay(db, deps, { position: null, notes: 'Painted' }))!;
    await db.run('DELETE FROM outbox');
    deps.advance(5);

    await updateDayDetails(db, deps, day.id, { notes: 'Painted the dock and fixed the gate', hours: 9 });

    expect(await getWorkDay(db, '2026-07-10')).toMatchObject({ notes: 'Painted the dock and fixed the gate', hours: null, ended_at: '2026-07-10T19:00:00.000Z' });
    expect(await pendingCount(db)).toBe(1);
  });

  it('a maintenance day can have its notes and hours changed, by the same rules', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const day = await markDay(db, deps, '2026-07-10', 'maintenance', FIXED_ENGINE);

    await updateDayDetails(db, deps, day.id, { notes: 'Oil and filters', hours: 3 });
    await expect(updateDayDetails(db, deps, day.id, { notes: 'Oil', hours: 0 })).rejects.toThrow(MESSAGES.workHoursRequired);
    await expect(updateDayDetails(db, deps, day.id, { notes: '', hours: 3 })).rejects.toThrow(MESSAGES.workNotesRequired);

    expect(await getWorkDay(db, '2026-07-10')).toMatchObject({ id: day.id, notes: 'Oil and filters', hours: 3 });
  });

  it('shows the hours each kind of day counts, and flags days logged before notes were required', () => {
    const base = { started_at: null, ended_at: null, hours: null, notes: '' };
    expect(dayHours({ ...base, kind: 'project', started_at: NINE_AM, ended_at: '2026-07-10T19:30:00.000Z' })).toBe(6.5);
    expect(dayHours({ ...base, kind: 'project', started_at: NINE_AM })).toBeNull();
    expect(dayHours({ ...base, kind: 'maintenance', hours: 2.5 })).toBe(2.5);
    expect(dayHours({ ...base, kind: 'off' })).toBeNull();

    expect(missingNotes({ ...base, kind: 'maintenance' })).toBe(true);
    expect(missingNotes({ ...base, kind: 'project', ended_at: NINE_AM })).toBe(true);
    // Still running: he writes the notes when he ends the day.
    expect(missingNotes({ ...base, kind: 'project' })).toBe(false);
    expect(missingNotes({ ...base, kind: 'off' })).toBe(false);
    expect(missingNotes({ ...base, kind: 'maintenance', notes: 'Oil' })).toBe(false);
  });

  it('marking an existing maintenance day again updates it rather than adding a second', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const day = await markDay(db, deps, '2026-07-10', 'maintenance', FIXED_ENGINE);

    await markDay(db, deps, '2026-07-10', 'maintenance', { notes: 'Oil and filters', hours: 4 });

    expect(await listWorkDays(db, '2026-07-10', '2026-07-11')).toMatchObject([{ id: day.id, notes: 'Oil and filters', hours: 4 }]);
  });
});

describe('the week at a glance', () => {
  const trip = (iso: string) => ({ customerName: 'Pat', customerPhone: '', scheduledStart: new Date(iso), tripType: 'inshore', partySize: 2, priceCents: null, notes: '' });

  it('runs Monday to Sunday', () => {
    const [from, to] = weekBounds(new Date(NINE_AM));

    // Monday July 6 to Monday July 13, midnight Eastern.
    expect([from.toISOString(), to.toISOString()]).toEqual(['2026-07-06T04:00:00.000Z', '2026-07-13T04:00:00.000Z']);
    expect(weekBounds(new Date('2026-07-12T20:00:00.000Z'))[0].toISOString()).toBe('2026-07-06T04:00:00.000Z');
  });

  it('counts charters, works out the project days due, and what has been done', async () => {
    const db = await openTestDb();
    const deps = testDeps('2026-07-06T13:00:00.000Z');
    // Two charters this week (one done), one cancelled, one next week.
    const done = await createCharter(db, deps, trip('2026-07-07T11:00:00.000Z'));
    await startCharter(db, deps, done.id, { readings: [] });
    await completeCharter(db, deps, done.id, null);
    await createCharter(db, deps, trip('2026-07-09T11:00:00.000Z'));
    await cancelCharter(db, deps, (await createCharter(db, deps, trip('2026-07-11T11:00:00.000Z'))).id, { reason: 'Weather', note: '' });
    await createCharter(db, deps, trip('2026-07-14T11:00:00.000Z'));
    // One full project day on Monday, a late one on Wednesday, a day off, and two maintenance days this month.
    await startProjectDay(db, deps, { site: '', position: null });
    deps.advance(6 * 60);
    await endProjectDay(db, deps, { position: null, notes: 'Painted the dock' });
    deps.set('2026-07-08T15:00:00.000Z');
    await startProjectDay(db, deps, { site: '', position: null });
    deps.advance(6 * 60);
    await endProjectDay(db, deps, { position: null, notes: 'Painted the dock' });
    await markDay(db, deps, '2026-07-12', 'off');
    await markDay(db, deps, '2026-07-02', 'maintenance', FIXED_ENGINE);
    await markDay(db, deps, '2026-07-10', 'maintenance', FIXED_ENGINE);

    expect(await weekSummary(db, RULES, new Date(NINE_AM))).toEqual({
      chartersBooked: 2,
      chartersCompleted: 1,
      projectDaysDue: 1,
      projectFull: 1,
      projectHalf: 1,
      offDaysUsed: 1,
      offDaysAllowed: 2,
      maintenanceUsed: 2,
      maintenanceAllowed: 1,
    });
  });

  it('a week busier than the scale goes uses its last entry, and no scale means nothing is due', async () => {
    const db = await openTestDb();
    const deps = testDeps('2026-07-06T13:00:00.000Z');
    for (const day of ['06', '07', '08', '09', '10']) await createCharter(db, deps, trip(`2026-07-${day}T11:00:00.000Z`));

    expect((await weekSummary(db, RULES, new Date(NINE_AM))).projectDaysDue).toBe(1);
    expect((await weekSummary(db, DEFAULT_SETTINGS, new Date(NINE_AM))).projectDaysDue).toBeNull();
  });
});

describe('who pays for an expense', () => {
  it('sorts the categories into the three kinds, leaving out empty ones', () => {
    expect(expenseGroups(RULES)).toEqual([
      { paidBy: 'company', categories: ['fuel', 'bait'] },
      { paidBy: 'shared', categories: ['engine'] },
      { paidBy: 'captain', categories: ['cleaning'] },
    ]);
    expect(expenseGroups(DEFAULT_SETTINGS).map((g) => g.paidBy)).toEqual(['company']);
  });

  it('a business-paid expense needs a receipt; a shared repair over the limit needs approval', () => {
    expect(expenseChecks(RULES, 'fuel', 9000)).toEqual({ paidBy: 'company', receiptRequired: true, needsApproval: false });
    expect(expenseChecks(RULES, 'engine', 25000)).toEqual({ paidBy: 'shared', receiptRequired: false, needsApproval: false });
    expect(expenseChecks(RULES, 'engine', 25001)).toEqual({ paidBy: 'shared', receiptRequired: false, needsApproval: true });
    expect(expenseChecks(RULES, 'cleaning', 99999)).toEqual({ paidBy: 'captain', receiptRequired: false, needsApproval: false });
    expect(expenseChecks({ ...RULES, receipts_required: false }, 'fuel', 9000).receiptRequired).toBe(false);
  });

  it('saves who pays, the approval flag, the estimate photo and the day it belongs to', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const day = await markDay(db, deps, '2026-07-10', 'maintenance', FIXED_ENGINE);

    const expense = await addExpense(db, deps, {
      category: 'engine', amountCents: 80000, vendor: 'Marine shop', paymentMethod: 'card', notes: '', charterId: null, photo: null,
      paidBy: 'shared', needsApproval: true, estimate: photo('est'), workDayId: day.id,
    });

    expect(expense).toMatchObject({ paid_by: 'shared', needs_approval: 1, estimate_photo_id: 'est', work_day_id: day.id });
    expect(await db.first("SELECT kind FROM media WHERE id = 'est'")).toEqual({ kind: 'estimate' });
  });

  it('a receipt can be added later, and until then the expense shows as missing one', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    const expense = await addExpense(db, deps, { category: 'fuel', amountCents: 9000, vendor: '', paymentMethod: 'card', notes: '', charterId: null, photo: null });
    expect(expense).toMatchObject({ photo_id: null, paid_by: 'company', needs_approval: 0 });
    deps.advance(30);

    await attachReceipt(db, deps, expense.id, photo('late'));

    const [saved] = await listExpenses(db, { from: new Date('2026-07-10T04:00:00.000Z'), to: new Date('2026-07-11T04:00:00.000Z') });
    expect(saved).toMatchObject({ photo_id: 'late', updated_at: '2026-07-10T13:30:00.000Z' });
    expect(await db.first("SELECT kind FROM media WHERE id = 'late'")).toEqual({ kind: 'receipt' });
  });
});

describe('upgrading from the second TestFlight build', () => {
  it('keeps the expenses already on the phone and gains work days', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 2);
    await db.run(
      "INSERT INTO expenses (id, created_at, updated_at, category, amount_cents, vendor, payment_method, spent_at, notes) VALUES ('old', ?, ?, 'fuel', 100, '', '', ?, '')",
      [NINE_AM, NINE_AM, NINE_AM],
    );

    await migrate(db);
    const deps = testDeps(NINE_AM);
    await markDay(db, deps, '2026-07-10', 'off');

    expect(await db.first("SELECT paid_by, needs_approval FROM expenses WHERE id = 'old'")).toEqual({ paid_by: 'company', needs_approval: 0 });
    expect((await getWorkDay(db, '2026-07-10'))?.kind).toBe('off');
  });
});

describe('upgrading from TestFlight build 10', () => {
  it('keeps the days already logged and gains hours', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 5);
    await db.run(
      "INSERT INTO work_days (id, created_at, updated_at, day, kind, site, notes) VALUES ('old', ?, ?, '2026-07-09', 'maintenance', '', '')",
      [NINE_AM, NINE_AM],
    );

    await migrate(db);
    await updateDayDetails(db, testDeps(NINE_AM), 'old', { notes: 'Cleaned the hull', hours: 1.5 });

    expect(await getWorkDay(db, '2026-07-09')).toMatchObject({ kind: 'maintenance', notes: 'Cleaned the hull', hours: 1.5 });
  });
});
