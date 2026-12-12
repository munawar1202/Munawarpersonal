import * as LocalAuthentication from 'expo-local-authentication';
import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { ApiError, createApi, normalizeServerUrl, signIn as requestSignIn } from '@/core/api';
import { META_LAST_SYNCED_AT, META_VIDEOS_ON_MOBILE_DATA, RELOCK_AFTER_MS, SYNC_INTERVAL_MS } from '@/core/constants';
import { MESSAGES } from '@/core/messages';
import { pendingUploadCount, uploadPending, videosWaitingCount } from '@/core/media';
import { getMeta, setMeta } from '@/core/meta';
import { failedCount, pendingCount } from '@/core/outbox';
import { syncOnce } from '@/core/sync';
import { getDb } from '@/platform/database';
import { mediaFiles } from '@/platform/photos';
import { isLockDisabled, loadPairing, savePairing, setLockDisabled, type Pairing } from '@/platform/secure';

export type AppStatus = {
  phase: 'loading' | 'unpaired' | 'locked' | 'ready';
  pairing: Pairing | null;
  /** The owner signed this phone out. Work continues offline; syncing needs a new sign-in. */
  lockedOut: boolean;
  lockEnabled: boolean;
  /** False when the phone has neither a passcode nor Face ID set up, so there is nothing to lock with. */
  canLock: boolean;
  sync: { pending: number; failed: number; syncing: boolean; error: string | null; lastSyncedAt: string | null; videosWaiting: number };
  /** Off by default: trip videos are big, so they wait for Wi-Fi unless Cody allows mobile data. */
  videosOnMobileData: boolean;
  /** Bumped whenever local data may have changed, so screens know to re-read it. */
  dataVersion: number;
};

let state: AppStatus = {
  phase: 'loading',
  pairing: null,
  lockedOut: false,
  lockEnabled: true,
  canLock: false,
  sync: { pending: 0, failed: 0, syncing: false, error: null, lastSyncedAt: null, videosWaiting: 0 },
  videosOnMobileData: false,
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
  const [records, photos, failed, lastSyncedAt, videosWaiting, mobileData] = await Promise.all([
    pendingCount(db),
    pendingUploadCount(db),
    failedCount(db),
    getMeta(db, META_LAST_SYNCED_AT),
    videosWaitingCount(db),
    getMeta(db, META_VIDEOS_ON_MOBILE_DATA),
  ]);
  // A photo whose file has not reached the server is "waiting to sync" just like a record.
  set({ sync: { ...state.sync, pending: records + photos, failed, lastSyncedAt, videosWaiting }, videosOnMobileData: mobileData === '1' });
}

async function videosMayUpload(): Promise<boolean> {
  if (state.videosOnMobileData) return true;
  return (await Network.getNetworkStateAsync()).type === Network.NetworkStateType.WIFI;
}

export async function setVideosOnMobileData(allowed: boolean): Promise<void> {
  await setMeta(await getDb(), META_VIDEOS_ON_MOBILE_DATA, allowed ? '1' : '0');
  set({ videosOnMobileData: allowed });
  if (allowed) void syncNow();
}

let syncInFlight: Promise<void> | null = null;
let syncAgain = false;

/**
 * Safe to call as often as you like: calls made while a sync is running share that run,
 * and one more run follows it so a change saved in the meantime is not left waiting.
 */
export function syncNow(): Promise<void> {
  if (!state.pairing || state.lockedOut) return Promise.resolve();
  if (syncInFlight) {
    syncAgain = true;
    return syncInFlight;
  }
  const { serverUrl, token } = state.pairing;
  syncInFlight = (async () => {
    set({ sync: { ...state.sync, syncing: true } });
    let error: string | null = null;
    let pulled = 0;
    try {
      const db = await getDb();
      const api = createApi(serverUrl, token);
      pulled = (await syncOnce(db, api)).pulled;
      // Records first, then the photo files they describe.
      await uploadPending(db, api, mediaFiles, { videos: await videosMayUpload() });
    } catch (failure) {
      if (failure instanceof ApiError && failure.lockedOut) set({ lockedOut: true });
      error = failure instanceof ApiError ? failure.message : MESSAGES.genericFailure;
    } finally {
      syncInFlight = null;
    }
    set({ sync: { ...state.sync, syncing: false, error }, dataVersion: state.dataVersion + (pulled > 0 ? 1 : 0) });
    await refreshCounts();
    if (syncAgain) {
      syncAgain = false;
      void syncNow();
    }
  })();
  return syncInFlight;
}

/** The server, for a screen that needs it right away (like opening a task's files). Null when signed out. */
export function currentApi() {
  return state.pairing && !state.lockedOut ? createApi(state.pairing.serverUrl, state.pairing.token) : null;
}

/** Call after every local change: updates the "waiting to sync" count and tries to send. */
export async function dataChanged() {
  set({ dataVersion: state.dataVersion + 1 });
  await refreshCounts();
  void syncNow();
}

export async function signIn(serverUrl: string, username: string, password: string, deviceName: string): Promise<void> {
  const url = normalizeServerUrl(serverUrl);
  const { device_token } = await requestSignIn(url, username, password, deviceName);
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

/**
 * Asks for Face ID or the passcode, for things only the captain may do, like leaving
 * Customer Mode. A phone with neither set up has nothing to ask with, so it lets through.
 */
export async function confirmOwner(prompt: string): Promise<boolean> {
  if (!state.canLock) return true;
  return (await LocalAuthentication.authenticateAsync({ promptMessage: prompt })).success;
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

/** Opens the sign-in screen again (after being signed out, or to move to a different server). Local data is kept. */
export function startSigningIn() {
  set({ phase: 'unpaired' });
}

export function cancelSigningIn() {
  if (state.pairing) set({ phase: 'ready' });
}
