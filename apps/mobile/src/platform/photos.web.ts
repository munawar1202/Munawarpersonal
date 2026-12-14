// Browser preview only (`npx expo start --web`). A browser has no camera roll folder for the app,
// so signatures are kept in memory just long enough to click through the screens, and the camera
// reports that it is unavailable. It is never part of the iPhone app.
import { SIGNATURE_CONTENT_TYPE } from '@/core/constants';
import type { MediaFiles } from '@/core/media';
import { MESSAGES } from '@/core/messages';
import type { Attachment } from '@/core/tasks';

import type { SavedPhoto } from './photos';

export type { SavedPhoto } from './photos';

const kept = new Map<string, Blob>();

export function photoUri(): string | null {
  return null;
}

export async function takePhoto(): Promise<SavedPhoto | null> {
  throw new Error(MESSAGES.cameraFailed);
}

export async function addTripFiles(): Promise<{ saved: SavedPhoto[]; tooBig: number }> {
  throw new Error(MESSAGES.cameraFailed);
}

export async function pickDocuments(): Promise<{ saved: Attachment[]; refused: number }> {
  throw new Error(MESSAGES.onlyOnIphone);
}

export function discardFile(id: string): void {
  kept.delete(id);
}

export async function saveSignature(svg: string): Promise<SavedPhoto> {
  const bytes = new TextEncoder().encode(svg);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const id = crypto.randomUUID();
  kept.set(id, new Blob([bytes], { type: SIGNATURE_CONTENT_TYPE }));
  return {
    id,
    uri: '',
    contentType: SIGNATURE_CONTENT_TYPE,
    sizeBytes: bytes.length,
    sha256: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
  };
}

export function discardPhoto(photo: SavedPhoto | null): void {
  if (photo) kept.delete(photo.id);
}

export const mediaFiles: MediaFiles = {
  has: async (id) => kept.has(id),
  send: async (id, url, contentType) => {
    const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': contentType }, body: kept.get(id) });
    if (!response.ok) throw new Error(MESSAGES.photoUploadFailed);
  },
};
