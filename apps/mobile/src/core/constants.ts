export const DATABASE_NAME = 'capt-cody.db';

export const META_SYNC_CURSOR = 'sync_cursor';
export const META_SETTINGS = 'settings';
export const META_LAST_SYNCED_AT = 'last_synced_at';
/** '1' when Cody lets trip videos upload over mobile data, not just Wi-Fi. */
export const META_VIDEOS_ON_MOBILE_DATA = 'videos_on_mobile_data';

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

/** Used until the first sync brings the real settings from the back office. Mirrors the server's defaults. */
export const DEFAULT_SETTINGS = {
  engines: 1 as 1 | 2,
  trip_types: ['inshore', 'offshore', 'sunset'],
  expense_categories: ['fuel', 'bait', 'ice', 'tackle', 'maintenance', 'dock fees', 'other'],
  payment_methods: ['cash', 'card', 'Venmo', 'Zelle', 'check', 'paid online via Wix', 'other'],
  waiver_enabled: false,
  waiver_text: '',
  waiver_version: 0,
  google_review_url: '',
  time_zone: 'America/New_York',
  // Rules for days and expenses. These defaults mean "no rule": the owner sets the real ones in the back office.
  project_sites: ['Office'],
  project_day_latest_start: '',
  project_day_min_hours: 0,
  project_days_by_charters: [] as number[],
  maintenance_days_per_month: 0,
  off_days_per_week: 0,
  shared_expense_categories: [] as string[],
  captain_expense_categories: [] as string[],
  shared_expense_approval_cents: 0,
  receipts_required: true,
  change_reasons: ['Customer asked', 'Weather', 'Boat or engine problem', 'Captain unavailable', 'No-show', 'Other'],
  // The owner's own wording for asking whether trip photos may be used. Empty = the question is not shown.
  photo_consent_text: '',
  photo_consent_version: 0,
};

export const DAY_KIND = { project: 'project', maintenance: 'maintenance', off: 'off' } as const;
export const PAID_BY = { company: 'company', shared: 'shared', captain: 'captain' } as const;
export const MS_PER_HOUR = 3_600_000;
/** A maintenance day's hours are picked in these steps, up to a full day. */
export const WORK_HOURS_STEP = 0.5;
export const MAX_WORK_HOURS = 24;
export const DAYS_PER_WEEK = 7;
/** How long clocking in or out waits for a GPS fix before going ahead without one. */
export const LOCATION_TIMEOUT_MS = 6_000;

export const CHARTER_STATUS = {
  scheduled: 'scheduled',
  inProgress: 'in_progress',
  completed: 'completed',
  cancelled: 'cancelled',
} as const;
export const CHARTER_SOURCE_MANUAL = 'manual';
/** Bookings copied in from the Wix website: changed in Wix, not on the phone. */
export const CHARTER_SOURCE_WIX = 'wix';
export const EVENT_KIND = { cancelled: 'cancelled', rescheduled: 'rescheduled', restored: 'restored' } as const;
export const CHANGED_ON_PHONE = 'phone';

export const PAYMENT_KIND = { deposit: 'deposit', balance: 'balance', tip: 'tip', refund: 'refund' } as const;
export const READING_PHASE = { start: 'start', end: 'end' } as const;
export const SIGNOFF_KIND = { waiver: 'waiver', completion: 'completion' } as const;
export const MEDIA_KIND = { enginePhoto: 'engine_photo', receipt: 'receipt', signature: 'signature', estimate: 'estimate', refundProof: 'refund_proof', tripPhoto: 'trip_photo', tripVideo: 'trip_video', taskFile: 'task_file' } as const;
export const UPLOAD_STATUS = { pending: 'pending', uploaded: 'uploaded', missing: 'missing' } as const;

/** The server refuses amounts above this (services/api/app/schemas.py). */
export const MAX_AMOUNT_CENTS = 100_000_000;
export const MAX_ENGINE_HOURS = 999_999;
export const MAX_PARTY_SIZE = 500;
export const CUSTOMER_SUGGESTIONS = 4;
export const TOP_RATING = 5;
/** How far back the phone's expense list goes. The back office has the full history. */
export const EXPENSE_LIST_DAYS = 30;

export const PHOTO_MAX_WIDTH = 1600;
export const PHOTO_JPEG_QUALITY = 0.6;
export const PHOTO_CONTENT_TYPE = 'image/jpeg';
export const SIGNATURE_CONTENT_TYPE = 'image/svg+xml';
/** Trip photos are for social media, so they keep far more detail than receipts. */
export const TRIP_PHOTO_MAX_WIDTH = 3000;
export const TRIP_PHOTO_JPEG_QUALITY = 0.85;
export const VIDEO_MAX_SECONDS = 60;
export const VIDEO_CONTENT_TYPES: Record<string, string> = { mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/mp4' };
/** The server refuses bigger files (services/api/app/storage.py). */
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
export const MEDIA_FOLDER = 'media';

export const PLATFORM = { instagram: 'instagram', facebook: 'facebook', tiktok: 'tiktok' } as const;
export type Platform = (typeof PLATFORM)[keyof typeof PLATFORM];
/** Web addresses that open each app when it is installed (the website otherwise). */
export const PLATFORM_LINKS: Record<Platform, string> = {
  instagram: 'https://www.instagram.com/',
  facebook: 'https://www.facebook.com/',
  tiktok: 'https://www.tiktok.com/',
};
/** Saved as "posted" and "cant_post" since the first tasks were only social media posts. */
export const TASK_STATUS = { waiting: 'waiting', done: 'posted', cantDo: 'cant_post' } as const;
export type TaskStatus = (typeof TASK_STATUS)[keyof typeof TASK_STATUS];
export const MADE_ON_PHONE = 'phone';
/** Task files are downloaded here to open them or save them to Photos. The iPhone clears it when space runs low. */
export const TASK_DOWNLOAD_FOLDER = 'task-files';
export const DOCUMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
/** The server refuses bigger documents (services/api/app/storage.py), and tasks with more files. */
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_TASK_FILES = 20;
export const MAX_TASK_TITLE = 200;
export const MAX_TASK_TEXT = 5000;
export const MAX_TASK_TYPE_NAME = 60;

/** Times offered when scheduling a charter: every half hour from 4 am to 9 pm. */
export const SCHEDULE_FIRST_MINUTE = 4 * 60;
export const SCHEDULE_LAST_MINUTE = 21 * 60;
export const SCHEDULE_STEP_MINUTES = 30;
export const DEFAULT_START_MINUTE = 7 * 60;
export const TIP_PRESETS_CENTS = [0, 2000, 5000, 10000];
