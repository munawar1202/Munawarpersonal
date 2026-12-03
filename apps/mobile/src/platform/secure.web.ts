// Browser preview only (`npx expo start --web`), for looking at screens on a laptop.
// A browser has no Keychain, so this stands in for secure.ts and pretends the phone is paired.
// It is never part of the iPhone app.
import { SECURE_KEY_LOCK_DISABLED } from '@/core/constants';

import type { Pairing } from './secure';

export type { Pairing } from './secure';

const PREVIEW_PAIRING: Pairing = { token: 'browser-preview', serverUrl: 'http://localhost:8060', deviceName: 'Browser preview' };

export async function loadPairing(): Promise<Pairing | null> {
  return PREVIEW_PAIRING;
}

export async function savePairing(): Promise<void> {}

export async function isLockDisabled(): Promise<boolean> {
  return localStorage.getItem(SECURE_KEY_LOCK_DISABLED) === '1';
}

export async function setLockDisabled(disabled: boolean): Promise<void> {
  if (disabled) localStorage.setItem(SECURE_KEY_LOCK_DISABLED, '1');
  else localStorage.removeItem(SECURE_KEY_LOCK_DISABLED);
}
