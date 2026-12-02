export const DATABASE_NAME = 'capt-cody.db';

export const META_SYNC_CURSOR = 'sync_cursor';
export const META_SETTINGS = 'settings';
export const META_LAST_SYNCED_AT = 'last_synced_at';

export const PUSH_BATCH_SIZE = 200;
export const PULL_PAGE_SIZE = 500;
export const REQUEST_TIMEOUT_MS = 20_000;

/** How often to try syncing while the app is open, on top of syncing after every change. */
export const SYNC_INTERVAL_MS = 60_000;
/** Re-lock after the app has been in the background this long. */
export const RELOCK_AFTER_MS = 60_000;

export const SECURE_KEY_DEVICE_TOKEN = 'capt-cody.device-token';
export const SECURE_KEY_SERVER_URL = 'capt-cody.server-url';
export const SECURE_KEY_DEVICE_NAME = 'capt-cody.device-name';
export const SECURE_KEY_LOCK_DISABLED = 'capt-cody.lock-disabled';

export const DEFAULT_DEVICE_NAME = "Cody's iPhone";
export const HTTP_UNAUTHORIZED = 401;
