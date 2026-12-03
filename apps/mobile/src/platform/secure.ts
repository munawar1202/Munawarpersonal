import * as SecureStore from 'expo-secure-store';

import {
  SECURE_KEY_DEVICE_NAME,
  SECURE_KEY_DEVICE_TOKEN,
  SECURE_KEY_LOCK_DISABLED,
  SECURE_KEY_SERVER_URL,
} from '@/core/constants';

// Kept in the iOS Keychain, readable only on this phone and never included in a backup to another device.
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export type Pairing = { token: string; serverUrl: string; deviceName: string };

export async function loadPairing(): Promise<Pairing | null> {
  const [token, serverUrl, deviceName] = await Promise.all([
    SecureStore.getItemAsync(SECURE_KEY_DEVICE_TOKEN, OPTIONS),
    SecureStore.getItemAsync(SECURE_KEY_SERVER_URL, OPTIONS),
    SecureStore.getItemAsync(SECURE_KEY_DEVICE_NAME, OPTIONS),
  ]);
  return token && serverUrl ? { token, serverUrl, deviceName: deviceName ?? '' } : null;
}

export async function savePairing(pairing: Pairing): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(SECURE_KEY_DEVICE_TOKEN, pairing.token, OPTIONS),
    SecureStore.setItemAsync(SECURE_KEY_SERVER_URL, pairing.serverUrl, OPTIONS),
    SecureStore.setItemAsync(SECURE_KEY_DEVICE_NAME, pairing.deviceName, OPTIONS),
  ]);
}

export async function isLockDisabled(): Promise<boolean> {
  return (await SecureStore.getItemAsync(SECURE_KEY_LOCK_DISABLED, OPTIONS)) === '1';
}

export async function setLockDisabled(disabled: boolean): Promise<void> {
  if (disabled) await SecureStore.setItemAsync(SECURE_KEY_LOCK_DISABLED, '1', OPTIONS);
  else await SecureStore.deleteItemAsync(SECURE_KEY_LOCK_DISABLED, OPTIONS);
}
