import { ApiError, type MediaApi } from './api';
import { MEDIA_KIND, UPLOAD_STATUS } from './constants';
import type { SqlDb, SqlTx } from './db';
import { insertRecord, removeRecord } from './records';

export type { MediaApi } from './api';

/** A photo (or signature) already saved as a file on the phone, described for the server. */
export type PhotoMeta = { id: string; sizeBytes: number; sha256: string; contentType: string };

/** The phone's own file storage, passed in so tests can stand in for it. */
export type MediaFiles = {
  has(id: string): Promise<boolean>;
  send(id: string, url: string, contentType: string): Promise<void>;
};

export function insertMedia(tx: SqlTx, kind: string, photo: PhotoMeta, now: Date, charterId: string | null = null): Promise<void> {
  return insertRecord(
    tx, 'media', photo.id,
    { kind, charter_id: charterId, content_type: photo.contentType, size_bytes: photo.sizeBytes, sha256: photo.sha256 },
    now,
  );
}

const NOT_UPLOADED = `deleted_at IS NULL AND (upload_status IS NULL OR upload_status = '${UPLOAD_STATUS.pending}')`;
const IS_VIDEO = "content_type LIKE 'video/%'";
const TRIP_KINDS = `kind IN ('${MEDIA_KIND.tripPhoto}', '${MEDIA_KIND.tripVideo}')`;

export const isVideo = (contentType: string) => contentType.startsWith('video/');

/** Photos and videos of the trip itself, for social media. Not receipts or meter photos. */
export function addTripMedia(db: SqlDb, charterId: string, items: PhotoMeta[], now: Date): Promise<void> {
  return db.transaction(async (tx) => {
    for (const item of items) {
      await insertMedia(tx, isVideo(item.contentType) ? MEDIA_KIND.tripVideo : MEDIA_KIND.tripPhoto, item, now, charterId);
    }
  });
}

export type TripMedia = { id: string; kind: string; content_type: string; size_bytes: number; created_at: string; upload_status: string | null };

export function tripMedia(db: SqlTx, charterId: string): Promise<TripMedia[]> {
  return db.all<TripMedia>(
    `SELECT id, kind, content_type, size_bytes, created_at, upload_status FROM media
      WHERE charter_id = ? AND deleted_at IS NULL AND ${TRIP_KINDS} ORDER BY created_at`,
    [charterId],
  );
}

export function removeTripMedia(db: SqlDb, id: string, now: Date): Promise<void> {
  return db.transaction((tx) => removeRecord(tx, 'media', id, now));
}

/** Videos still on the phone because it has not been on Wi-Fi since they were taken. */
export async function videosWaitingCount(db: SqlTx): Promise<number> {
  return (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM media WHERE ${NOT_UPLOADED} AND ${IS_VIDEO}`))?.n ?? 0;
}

/** Photos whose file has not been confirmed by the server yet. */
export async function pendingUploadCount(db: SqlTx): Promise<number> {
  return (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM media WHERE ${NOT_UPLOADED}`))?.n ?? 0;
}

const setStatus = (db: SqlTx, id: string, status: string) => db.run('UPDATE media SET upload_status = ? WHERE id = ?', [status, id]);

/**
 * Sends photo files to private storage. A photo only counts as done once the server has
 * re-read the stored file and confirmed it matches; until then it stays waiting and the
 * phone keeps its copy.
 */
export async function uploadPending(
  db: SqlDb,
  api: MediaApi,
  files: MediaFiles,
  { videos = true }: { videos?: boolean } = {},
): Promise<{ uploaded: number; failed: number }> {
  // The server must know the photo's record before it will take the file. Small photos go first,
  // so a long video never holds up a receipt.
  const waiting = await db.all<{ id: string; content_type: string }>(
    `SELECT id, content_type FROM media WHERE ${NOT_UPLOADED}
       AND NOT EXISTS (SELECT 1 FROM outbox WHERE table_name = 'media' AND record_id = media.id)
       ${videos ? '' : `AND NOT ${IS_VIDEO}`}
     ORDER BY ${IS_VIDEO}, created_at`,
  );
  let uploaded = 0;
  let failed = 0;
  for (const photo of waiting) {
    if (!(await files.has(photo.id))) {
      // Taken on another phone or before a reinstall: there is nothing here to send.
      await setStatus(db, photo.id, UPLOAD_STATUS.missing);
      continue;
    }
    try {
      const { url } = await api.uploadUrl(photo.id);
      await files.send(photo.id, url, photo.content_type);
      await api.complete(photo.id);
      await setStatus(db, photo.id, UPLOAD_STATUS.uploaded);
      uploaded++;
    } catch (error) {
      failed++;
      // No signal or locked out: the rest would fail the same way.
      if (error instanceof ApiError && (error.status === 0 || error.lockedOut)) break;
    }
  }
  return { uploaded, failed };
}
