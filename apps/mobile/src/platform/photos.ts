import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import {
  DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  MAX_VIDEO_BYTES,
  MEDIA_FOLDER,
  PHOTO_CONTENT_TYPE,
  PHOTO_JPEG_QUALITY,
  PHOTO_MAX_WIDTH,
  SIGNATURE_CONTENT_TYPE,
  TRIP_PHOTO_JPEG_QUALITY,
  TRIP_PHOTO_MAX_WIDTH,
  VIDEO_CONTENT_TYPES,
  VIDEO_MAX_SECONDS,
} from '@/core/constants';
import type { MediaFiles, PhotoMeta } from '@/core/media';
import { MESSAGES } from '@/core/messages';
import type { Attachment } from '@/core/tasks';

const EXTENSION: Record<string, string> = {
  [PHOTO_CONTENT_TYPE]: 'jpg',
  [SIGNATURE_CONTENT_TYPE]: 'svg',
  'video/quicktime': 'mov',
  'video/mp4': 'mp4',
  ...Object.fromEntries(Object.entries(DOCUMENT_TYPES).map(([extension, type]) => [type, extension])),
};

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
async function keepPicture(original: ImagePicker.ImagePickerAsset, maxWidth: number, quality: number): Promise<SavedPhoto> {
  const context = ImageManipulator.manipulate(original.uri);
  if (original.width > maxWidth) context.resize({ width: maxWidth });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ compress: quality, format: SaveFormat.JPEG });

  const id = Crypto.randomUUID();
  const destination = fileFor(id, PHOTO_CONTENT_TYPE);
  await new File(saved.uri).move(destination);
  return describe(destination, id, PHOTO_CONTENT_TYPE);
}

function videoType(asset: ImagePicker.ImagePickerAsset): string {
  if (asset.mimeType?.startsWith('video/')) return asset.mimeType;
  const extension = asset.uri.split('.').pop()?.toLowerCase() ?? '';
  return VIDEO_CONTENT_TYPES[extension] ?? 'video/quicktime';
}

/** Null when the video is too big for the server; the picked copy is then thrown away. */
async function keepVideo(asset: ImagePicker.ImagePickerAsset): Promise<SavedPhoto | null> {
  const picked = new File(asset.uri);
  if (picked.size > MAX_VIDEO_BYTES) {
    picked.delete();
    return null;
  }
  const contentType = videoType(asset);
  const id = Crypto.randomUUID();
  const destination = fileFor(id, contentType);
  await picked.move(destination);
  return describe(destination, id, contentType);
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
  return keepPicture(shot.assets[0], PHOTO_MAX_WIDTH, PHOTO_JPEG_QUALITY);
}

/**
 * Trip photos and videos, from the camera or from what Cody already shot with the Camera app.
 * Photos keep enough detail for social media; videos are kept as they are, up to the server's limit.
 */
export async function addTripFiles(source: 'camera' | 'library'): Promise<{ saved: SavedPhoto[]; tooBig: number }> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images', 'videos'],
    quality: 1,
    exif: false,
    videoMaxDuration: VIDEO_MAX_SECONDS,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.High,
  };
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error(MESSAGES.cameraDenied);
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    // Reading an original video file needs photo access; plain pictures do not.
    if (!(await ImagePicker.requestMediaLibraryPermissionsAsync()).granted) throw new Error(MESSAGES.photosDenied);
    result = await ImagePicker.launchImageLibraryAsync({
      ...options,
      allowsMultipleSelection: true,
      orderedSelection: true,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
  }
  if (result.canceled) return { saved: [], tooBig: 0 };

  const saved: SavedPhoto[] = [];
  let tooBig = 0;
  for (const asset of result.assets) {
    const kept = asset.type === 'video' ? await keepVideo(asset) : await keepPicture(asset, TRIP_PHOTO_MAX_WIDTH, TRIP_PHOTO_JPEG_QUALITY);
    if (kept) saved.push(kept);
    else tooBig++;
  }
  return { saved, tooBig };
}

/** PDF, Word and Excel files from the Files app. `refused` counts the ones the server would not take. */
export async function pickDocuments(): Promise<{ saved: Attachment[]; refused: number }> {
  const { canceled, result } = await File.pickFileAsync({ multipleFiles: true, mimeTypes: Object.values(DOCUMENT_TYPES) });
  if (canceled) return { saved: [], refused: 0 };
  const saved: Attachment[] = [];
  for (const picked of result) {
    const fileName = picked.name;
    const contentType = DOCUMENT_TYPES[fileName.split('.').pop()?.toLowerCase() ?? ''];
    if (!contentType || picked.size === 0 || picked.size > MAX_DOCUMENT_BYTES) continue;
    const id = Crypto.randomUUID();
    const destination = fileFor(id, contentType);
    await picked.copy(destination);
    saved.push({ ...(await describe(destination, id, contentType)), fileName });
  }
  return { saved, refused: result.length - saved.length };
}

/** Frees the phone's space once a file is removed. */
export function discardFile(id: string): void {
  try {
    existing(id)?.delete();
  } catch {
    // A stray file is harmless.
  }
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
