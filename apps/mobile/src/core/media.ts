import { ApiError, type MediaApi } from './api';
import { UPLOAD_STATUS } from './constants';
import type { SqlDb, SqlTx } from './db';
import { insertRecord } from './records';

export type { MediaApi } from './api';

/** A photo (or signature) already saved as a file on the phone, described for the server. */
export type PhotoMeta = { id: string; sizeBytes: number; sha256: string; contentType: string };

/** The phone's own file storage, passed in so tests can stand in for it. */
export type MediaFiles = {
  has(id: string): Promise<boolean>;
  send(id: string, url: string, contentType: string): Promise<void>;
};

export function insertMedia(tx: SqlTx, kind: string, photo: PhotoMeta, now: Date): Promise<void> {
  return insertRecord(tx, 'media', photo.id, { kind, content_type: photo.contentType, size_bytes: photo.sizeBytes, sha256: photo.sha256 }, now);
}

const NOT_UPLOADED = `deleted_at IS NULL AND (upload_status IS NULL OR upload_status = '${UPLOAD_STATUS.pending}')`;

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
export async function uploadPending(db: SqlDb, api: MediaApi, files: MediaFiles): Promise<{ uploaded: number; failed: number }> {
  // The server must know the photo's record before it will take the file.
  const waiting = await db.all<{ id: string; content_type: string }>(
    `SELECT id, content_type FROM media WHERE ${NOT_UPLOADED}
       AND NOT EXISTS (SELECT 1 FROM outbox WHERE table_name = 'media' AND record_id = media.id)
     ORDER BY created_at`,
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
