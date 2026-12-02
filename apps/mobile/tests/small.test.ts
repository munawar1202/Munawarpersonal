import { describe, expect, it } from 'vitest';

import { atTime, dayBounds, dayKey, monthBounds, monthGrid } from '@/core/calendar';
import { META_SETTINGS } from '@/core/constants';
import { searchCustomers } from '@/core/customers';
import { createCharter } from '@/core/charters';
import { setMeta } from '@/core/meta';
import { formatCents, parseDollars, parseHours } from '@/core/money';
import { getSettings } from '@/core/settings';
import { signatureSvg } from '@/core/signature';

import { openTestDb, testDeps } from './helpers';

describe('money typed on the phone', () => {
  it('reads dollars however they are typed', () => {
    expect(parseDollars('650')).toBe(65000);
    expect(parseDollars('$1,250.50')).toBe(125050);
    expect(parseDollars(' 19.99 ')).toBe(1999);
    expect(parseDollars('.5')).toBe(50);
    expect(parseDollars('0')).toBe(0);
  });

  it('refuses what is not an amount', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '12.3.4', '999999999']) expect(parseDollars(bad)).toBeNull();
  });

  it('shows cents only when there are some', () => {
    expect(formatCents(65000)).toBe('$650');
    expect(formatCents(125050)).toBe('$1,250.50');
    expect(formatCents(5)).toBe('$0.05');
  });

  it('engine hours keep one decimal', () => {
    expect(parseHours('1500')).toBe(1500);
    expect(parseHours('1,500.26')).toBe(1500.3);
    expect(parseHours('')).toBeNull();
    expect(parseHours('-1')).toBeNull();
    expect(parseHours('12a')).toBeNull();
  });
});

describe('calendar', () => {
  it('lays a month out in weeks starting on Sunday', () => {
    const july = monthGrid(2026, 6);

    // July 1, 2026 is a Wednesday.
    expect(july[0].map((d) => d?.getDate() ?? null)).toEqual([null, null, null, 1, 2, 3, 4]);
    expect(july.at(-1)!.map((d) => d?.getDate() ?? null)).toEqual([26, 27, 28, 29, 30, 31, null]);
    expect(july.flat().filter(Boolean)).toHaveLength(31);
  });

  it('names a day by the local date, not the UTC one', () => {
    // 9 pm Eastern on July 10 is already July 11 in UTC.
    expect(dayKey(new Date('2026-07-11T01:00:00.000Z'))).toBe('2026-07-10');
  });

  it('gives the start and end of a day and of a month in local time', () => {
    const [from, to] = dayBounds(new Date('2026-07-10T13:00:00.000Z'));
    expect([from.toISOString(), to.toISOString()]).toEqual(['2026-07-10T04:00:00.000Z', '2026-07-11T04:00:00.000Z']);

    const [first, next] = monthBounds(2026, 6);
    expect([first.toISOString(), next.toISOString()]).toEqual(['2026-07-01T04:00:00.000Z', '2026-08-01T04:00:00.000Z']);
  });

  it('puts a time of day on a date', () => {
    expect(atTime(new Date('2026-07-10T13:00:00.000Z'), 7 * 60 + 30).toISOString()).toBe('2026-07-10T11:30:00.000Z');
  });
});

describe('settings from the back office', () => {
  it('has sensible lists before the first sync', async () => {
    const settings = await getSettings(await openTestDb());

    expect(settings.trip_types).toContain('inshore');
    expect(settings.payment_methods).toContain('cash');
    expect(settings.engines).toBe(1);
    expect(settings.waiver_enabled).toBe(false);
  });

  it('uses what the server sent, and survives a newer server adding fields', async () => {
    const db = await openTestDb();
    await setMeta(db, META_SETTINGS, JSON.stringify({ engines: 2, trip_types: ['reef'], something_new: true }));

    const settings = await getSettings(db);

    expect(settings.engines).toBe(2);
    expect(settings.trip_types).toEqual(['reef']);
    expect(settings.expense_categories).toContain('fuel');
  });
});

describe('finding a returning customer', () => {
  it('suggests customers whose name contains what was typed', async () => {
    const db = await openTestDb();
    const deps = testDeps('2026-07-10T13:00:00.000Z');
    const base = { scheduledStart: new Date(), tripType: 'inshore', partySize: 2, priceCents: null, notes: '' };
    await createCharter(db, deps, { ...base, customerName: 'Pat Example', customerPhone: '555-0100' });
    await createCharter(db, deps, { ...base, customerName: 'Sam Other', customerPhone: '555-0222' });

    expect((await searchCustomers(db, 'exa')).map((c) => c.name)).toEqual(['Pat Example']);
    expect(await searchCustomers(db, ' ')).toEqual([]);
  });
});

describe('a finger signature', () => {
  it('becomes a small picture made only of the strokes drawn', () => {
    const svg = signatureSvg([[{ x: 10.123, y: 20 }, { x: 30, y: 40.5 }], [{ x: 5, y: 5 }]], 300, 150);

    expect(svg).toContain('viewBox="0 0 300 150"');
    expect(svg).toContain('M10.1 20L30 40.5');
    // A single tap is drawn as a dot.
    expect(svg).toContain('M5 5L5 5');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
  });
});
