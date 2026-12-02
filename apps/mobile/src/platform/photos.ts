import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { MEDIA_FOLDER, PHOTO_CONTENT_TYPE, PHOTO_JPEG_QUALITY, PHOTO_MAX_WIDTH, SIGNATURE_CONTENT_TYPE } from '@/core/constants';
import type { MediaFiles, PhotoMeta } from '@/core/media';
import { MESSAGES } from '@/core/messages';

const EXTENSION: Record<string, string> = { [PHOTO_CONTENT_TYPE]: 'jpg', [SIGNATURE_CONTENT_TYPE]: 'svg' };

/** A photo saved on this phone: what the server needs to know, plus where the file is. */
export type SavedPhoto = PhotoMeta & { uri: string };

function folder(): Directory {
  const directory = new Directory(Paths.document, MEDIA_FOLDER);
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

const fileFor = (id: string, contentType: string) => new File(folder(), `${id}.${EXTENSION[contentType] ?? 'bin'}`);

function existing(id: string): File | null {
  return Object.keys(EXTENSION).map((type) => fileFor(id, type)).find((file) => file.exists) ?? null;
}

/** Where a saved photo lives, for showing it on screen. Null if it was taken on another phone. */
export function photoUri(id: string | null): string | null {
  return id ? (existing(id)?.uri ?? null) : null;
}

async function describe(file: File, id: string, contentType: string): Promise<SavedPhoto> {
  return { id, uri: file.uri, contentType, sizeBytes: file.size, sha256: await file.digest('SHA-256') };
}

/**
 * Opens the camera, shrinks the picture and keeps it on the phone. Returns null if the
 * camera was closed without taking one.
 */
export async function takePhoto(): Promise<SavedPhoto | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error(MESSAGES.cameraDenied);

  const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false });
  if (shot.canceled || !shot.assets[0]) return null;
  const original = shot.assets[0];

  const context = ImageManipulator.manipulate(original.uri);
  if (original.width > PHOTO_MAX_WIDTH) context.resize({ width: PHOTO_MAX_WIDTH });
  const rendered = await context.renderAsync();
  const small = await rendered.saveAsync({ compress: PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG });

  const id = Crypto.randomUUID();
  const destination = fileFor(id, PHOTO_CONTENT_TYPE);
  await new File(small.uri).move(destination);
  return describe(destination, id, PHOTO_CONTENT_TYPE);
}

export async function saveSignature(svg: string): Promise<SavedPhoto> {
  const id = Crypto.randomUUID();
  const file = fileFor(id, SIGNATURE_CONTENT_TYPE);
  file.create({ overwrite: true });
  await file.write(svg);
  return describe(file, id, SIGNATURE_CONTENT_TYPE);
}

/** For a photo that was taken and then retaken or abandoned before anything was saved. */
export function discardPhoto(photo: SavedPhoto | null): void {
  try {
    if (photo) existing(photo.id)?.delete();
  } catch {
    // Leaving a stray file behind is harmless; failing the screen over it is not.
  }
}

export const mediaFiles: MediaFiles = {
  has: async (id) => existing(id) !== null,
  send: async (id, url, contentType) => {
    const file = existing(id);
    if (!file) throw new Error(MESSAGES.photoMissing);
    const result = await file.upload(url, { httpMethod: 'PUT', headers: { 'Content-Type': contentType }, mimeType: contentType });
    if (result.status < 200 || result.status >= 300) throw new Error(MESSAGES.photoUploadFailed);
  },
};
