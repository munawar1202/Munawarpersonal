import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { pendingCount } from '@/core/outbox';
import { clockIn, clockOut, getOpenShift, workedMsToday } from '@/core/shifts';

import { openTestDb, testDeps } from './helpers';

const HOUR = 3_600_000;
// 9:00 am Eastern on Friday July 10, 2026.
const NINE_AM = '2026-07-10T13:00:00.000Z';

describe('clocking in and out', () => {
  it('clocking in starts a shift and queues it for sync', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    const shift = await clockIn(db, deps);

    expect(shift.clock_in_at).toBe(NINE_AM);
    expect(shift.clock_out_at).toBeNull();
    expect((await getOpenShift(db))?.id).toBe(shift.id);
    expect(await pendingCount(db)).toBe(1);
  });

  it('a double tap on Clock In does not start a second shift', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);

    const first = await clockIn(db, deps);
    const second = await clockIn(db, deps);

    expect(second.id).toBe(first.id);
    expect(await db.all('SELECT id FROM shifts')).toHaveLength(1);
  });

  it('clocking out closes the open shift and marks it changed', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await clockIn(db, deps);
    deps.advance(240);

    const shift = await clockOut(db, deps);

    expect(shift?.clock_out_at).toBe('2026-07-10T17:00:00.000Z');
    expect(shift?.updated_at).toBe('2026-07-10T17:00:00.000Z');
    expect(await getOpenShift(db)).toBeNull();
    expect(await pendingCount(db)).toBe(1);
  });

  it('clocking out with no open shift does nothing', async () => {
    const db = await openTestDb();

    expect(await clockOut(db, testDeps(NINE_AM))).toBeNull();
    expect(await pendingCount(db)).toBe(0);
  });

  it('survives the app being killed: an open shift and its pending sync are still there on reopen', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'capt-cody-')), 'app.db');
    const before = await openTestDb(path);
    const shift = await clockIn(before, testDeps(NINE_AM));
    before.close();

    const after = await openTestDb(path);

    expect((await getOpenShift(after))?.id).toBe(shift.id);
    expect(await pendingCount(after)).toBe(1);
    after.close();
  });
});

describe("today's hours", () => {
  it('adds up finished shifts and the one still running', async () => {
    const db = await openTestDb();
    const deps = testDeps(NINE_AM);
    await clockIn(db, deps);
    deps.advance(120);
    await clockOut(db, deps); // 2 h
    deps.advance(60);
    await clockIn(db, deps); // running
    deps.advance(90); // 1.5 h so far

    expect(await workedMsToday(db, deps.now())).toBe(3.5 * HOUR);
  });

  it("does not count yesterday's shift", async () => {
    const db = await openTestDb();
    const deps = testDeps('2026-07-09T13:00:00.000Z');
    await clockIn(db, deps);
    deps.advance(180);
    await clockOut(db, deps);
    deps.set(NINE_AM);

    expect(await workedMsToday(db, deps.now())).toBe(0);
  });

  it("counts only today's part of a shift that started before midnight", async () => {
    const db = await openTestDb();
    // 10 pm Eastern on July 9 until 1 am Eastern on July 10.
    const deps = testDeps('2026-07-10T02:00:00.000Z');
    await clockIn(db, deps);
    deps.advance(180);
    await clockOut(db, deps);

    expect(await workedMsToday(db, deps.now())).toBe(1 * HOUR);
  });

  it('is zero before any shift', async () => {
    expect(await workedMsToday(await openTestDb(), new Date(NINE_AM))).toBe(0);
  });
});
