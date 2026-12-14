import * as Clipboard from 'expo-clipboard';
import { Directory, File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import { Linking } from 'react-native';

import type { TaskApi } from '@/core/api';
import { PLATFORM_LINKS, TASK_DOWNLOAD_FOLDER, type Platform } from '@/core/constants';
import { MESSAGES } from '@/core/messages';
import type { TaskFile } from '@/core/tasks';

import { photoUri } from './photos';

/**
 * The file on this phone under its own name, downloading it only if it is not here yet. Each file
 * has its own folder, so two files with the same name never mix.
 */
async function fetchFile(api: TaskApi | null, file: TaskFile): Promise<File> {
  const folder = new Directory(Paths.cache, TASK_DOWNLOAD_FOLDER, file.id);
  folder.create({ intermediates: true, idempotent: true });
  const target = new File(folder, file.file_name.replace(/[/\\:%#?]/g, '-'));
  if (target.exists && target.size === file.size_bytes) return target;
  if (target.exists) target.delete();
  const saved = photoUri(file.media_id);
  if (saved) {
    await new File(saved).copy(target);
    return target;
  }
  if (!api) throw new Error(MESSAGES.lockedOut);
  return File.downloadFileAsync((await api.taskFileUrl(file.id)).url, target);
}

/**
 * Saves photos and videos to Cody's Photos, in the task's order, so the newest ones in any app's
 * picker are this task's. Only "add to Photos" access is asked for.
 */
export async function saveToPhotos(api: TaskApi | null, files: TaskFile[], onProgress: (done: number) => void): Promise<void> {
  if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw new Error(MESSAGES.savePhotosDenied);
  for (const [index, file] of files.entries()) {
    const copy = await fetchFile(api, file);
    await MediaLibrary.saveToLibraryAsync(copy.uri);
    copy.delete();
    onProgress(index + 1);
  }
}

/** Shows a file full screen. The iPhone's own Share button there saves it to Files, prints it or opens it in another app. */
export async function openFile(api: TaskApi | null, file: TaskFile): Promise<void> {
  const copy = await fetchFile(api, file);
  if (!(await copy.canPreview())) throw new Error(MESSAGES.cannotOpenFile);
  await copy.preview({ title: file.file_name });
}

export function copyCaption(caption: string): Promise<boolean> {
  return Clipboard.setStringAsync(caption);
}

/** Opens the Instagram, Facebook or TikTok app (its website if the app is not installed). */
export function openApp(platform: Platform): Promise<void> {
  return Linking.openURL(PLATFORM_LINKS[platform]);
}

export function openLink(url: string): Promise<void> {
  return Linking.openURL(url);
}
