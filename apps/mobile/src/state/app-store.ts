import * as LocalAuthentication from 'expo-local-authentication';
import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { ApiError, createApi, normalizeServerUrl, pairDevice } from '@/core/api';
import { META_LAST_SYNCED_AT, RELOCK_AFTER_MS, SYNC_INTERVAL_MS } from '@/core/constants';
import { MESSAGES } from '@/core/messages';
import { getMeta } from '@/core/meta';
import { failedCount, pendingCount } from '@/core/outbox';
import { syncOnce } from '@/core/sync';
import { getDb } from '@/platform/database';
import { isLockDisabled, loadPairing, savePairing, setLockDisabled, type Pairing } from '@/platform/secure';

export type AppStatus = {
  phase: 'loading' | 'unpaired' | 'locked' | 'ready';
  pairing: Pairing | null;
  /** The owner revoked this phone. Work continues offline; syncing needs a new pairing code. */
  lockedOut: boolean;
  lockEnabled: boolean;
  /** False when the phone has neither a passcode nor Face ID set up, so there is nothing to lock with. */
  canLock: boolean;
  sync: { pending: number; failed: number; syncing: boolean; error: string | null; lastSyncedAt: string | null };
  /** Bumped whenever local data may have changed, so screens know to re-read it. */
  dataVersion: number;
};

let state: AppStatus = {
  phase: 'loading',
  pairing: null,
  lockedOut: false,
  lockEnabled: true,
  canLock: false,
  sync: { pending: 0, failed: 0, syncing: false, error: null, lastSyncedAt: null },
  dataVersion: 0,
};

const listeners = new Set<() => void>();

function set(patch: Partial<AppStatus>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export function useAppState(): AppStatus {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

async function refreshCounts() {
  const db = await getDb();
  const [pending, failed, lastSyncedAt] = await Promise.all([pendingCount(db), failedCount(db), getMeta(db, META_LAST_SYNCED_AT)]);
  set({ sync: { ...state.sync, pending, failed, lastSyncedAt } });
}

let syncInFlight: Promise<void> | null = null;

/** Safe to call as often as you like: calls made while a sync is running share that run. */
export function syncNow(): Promise<void> {
  if (!state.pairing || state.lockedOut) return Promise.resolve();
  const { serverUrl, token } = state.pairing;
  syncInFlight ??= (async () => {
    set({ sync: { ...state.sync, syncing: true } });
    let error: string | null = null;
    let pulled = 0;
    try {
      pulled = (await syncOnce(await getDb(), createApi(serverUrl, token))).pulled;
    } catch (failure) {
      if (failure instanceof ApiError && failure.lockedOut) set({ lockedOut: true });
      error = failure instanceof ApiError ? failure.message : MESSAGES.genericFailure;
    } finally {
      syncInFlight = null;
    }
    set({ sync: { ...state.sync, syncing: false, error }, dataVersion: state.dataVersion + (pulled > 0 ? 1 : 0) });
    await refreshCounts();
  })();
  return syncInFlight;
}

/** Call after every local change: updates the "waiting to sync" count and tries to send. */
export async function dataChanged() {
  set({ dataVersion: state.dataVersion + 1 });
  await refreshCounts();
  void syncNow();
}

export async function pair(serverUrl: string, code: string, deviceName: string): Promise<void> {
  const url = normalizeServerUrl(serverUrl);
  const { device_token } = await pairDevice(url, code, deviceName);
  const pairing = { token: device_token, serverUrl: url, deviceName: deviceName.trim() };
  await savePairing(pairing);
  set({ pairing, lockedOut: false, phase: 'ready' });
  void syncNow();
}

export async function unlock(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: MESSAGES.unlockPrompt });
  if (result.success) {
    set({ phase: 'ready' });
    void syncNow();
  }
  return result.success;
}

/** Turning the lock off needs proof it is really the phone's owner asking. */
export async function setLockEnabled(enabled: boolean): Promise<void> {
  if (!enabled) {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: MESSAGES.unlockPrompt });
    if (!result.success) return;
  }
  await setLockDisabled(!enabled);
  set({ lockEnabled: enabled });
}

let started = false;

export async function start(): Promise<void> {
  if (started) return;
  started = true;

  const [pairing, lockDisabled, level] = await Promise.all([
    loadPairing(),
    isLockDisabled(),
    LocalAuthentication.getEnrolledLevelAsync(),
    getDb(),
  ]);
  const canLock = level !== LocalAuthentication.SecurityLevel.NONE;
  const lockEnabled = !lockDisabled;
  set({
    pairing,
    canLock,
    lockEnabled,
    phase: !pairing ? 'unpaired' : lockEnabled && canLock ? 'locked' : 'ready',
  });
  await refreshCounts();
  if (state.phase === 'ready') void syncNow();

  let leftAt: number | null = null;
  AppState.addEventListener('change', (status) => {
    if (status === 'background') {
      leftAt = Date.now();
    } else if (status === 'active') {
      const away = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      if (state.phase === 'ready' && state.lockEnabled && state.canLock && away > RELOCK_AFTER_MS) set({ phase: 'locked' });
      else void syncNow();
    }
  });
  Network.addNetworkStateListener((network) => {
    if (network.isConnected) void syncNow();
  });
  setInterval(() => {
    if (AppState.currentState === 'active' && state.phase === 'ready') void syncNow();
  }, SYNC_INTERVAL_MS);
}

/** Opens the pairing screen again (after a lock-out, or to move to a different server). Local data is kept. */
export function startRepairing() {
  set({ phase: 'unpaired' });
}

export function cancelRepairing() {
  if (state.pairing) set({ phase: 'ready' });
}
