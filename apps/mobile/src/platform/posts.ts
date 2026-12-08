import * as Clipboard from 'expo-clipboard';
import { Directory, File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import { Linking } from 'react-native';

import type { PostApi } from '@/core/api';
import { PLATFORM_LINKS, POST_DOWNLOAD_FOLDER, POST_FILE_EXTENSIONS, type Platform } from '@/core/constants';
import { MESSAGES } from '@/core/messages';
import type { PostFile } from '@/core/posts';

function folder(): Directory {
  const directory = new Directory(Paths.cache, POST_DOWNLOAD_FOLDER);
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

/**
 * Downloads each file of a post and saves it to Cody's Photos, in the agency's order, so the
 * newest photos in any app's picker are this post's. Only "add to Photos" access is asked for.
 */
export async function saveToPhotos(api: PostApi, files: PostFile[], onProgress: (done: number) => void): Promise<void> {
  if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw new Error(MESSAGES.savePhotosDenied);
  for (const [index, file] of files.entries()) {
    const { url } = await api.postFileUrl(file.id);
    const target = new File(folder(), `${file.id}.${POST_FILE_EXTENSIONS[file.content_type] ?? 'jpg'}`);
    if (target.exists) target.delete();
    const downloaded = await File.downloadFileAsync(url, target);
    try {
      await MediaLibrary.saveToLibraryAsync(downloaded.uri);
    } finally {
      downloaded.delete();
    }
    onProgress(index + 1);
  }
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
