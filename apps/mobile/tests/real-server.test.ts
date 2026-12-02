import { describe, expect, it } from 'vitest';

import { createApi, pairDevice } from '@/core/api';
import { pendingCount } from '@/core/outbox';
import { clockIn, clockOut } from '@/core/shifts';
import { syncOnce } from '@/core/sync';

import { openTestDb, testDeps } from './helpers';

/**
 * Runs the phone's real sync code against a real running server. Skipped unless both are given:
 *   E2E_API_URL=http://localhost:8060  E2E_PAIRING_CODE=XXXX-XXXX  npx vitest run tests/real-server
 */
const url = process.env.E2E_API_URL;
const code = process.env.E2E_PAIRING_CODE;

describe.skipIf(!url || !code)('against a real server', () => {
  it('pairs, sends a shift, and a second phone receives it', async () => {
    const { device_token } = await pairDevice(url!, code!, 'Automated check phone');
    const api = createApi(url!, device_token);

    const phone = await openTestDb();
    const deps = testDeps(new Date().toISOString());
    const shift = await clockIn(phone, deps);
    deps.advance(90);
    await clockOut(phone, deps);

    const first = await syncOnce(phone, api);
    const again = await syncOnce(phone, api);

    expect(first.pushed).toBe(1);
    expect(first.rejected).toBe(0);
    expect(again.pushed).toBe(0);
    expect(await pendingCount(phone)).toBe(0);

    // A fresh database stands in for a reinstalled app: everything must come back from the server.
    const reinstalled = await openTestDb();
    await syncOnce(reinstalled, api);
    const restored = await reinstalled.first<{ clock_out_at: string; edited: number }>(
      'SELECT clock_out_at, edited FROM shifts WHERE id = ?',
      [shift.id],
    );
    expect(restored?.clock_out_at).toBe(deps.now().toISOString());
    expect(restored?.edited).toBe(0);
  });
});
