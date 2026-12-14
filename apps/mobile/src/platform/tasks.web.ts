// Browser preview only (`npx expo start --web`). A browser has no Photos app to save into
// and no file viewer, so both report that they only work on the iPhone. It is never part of the iPhone app.
import { PLATFORM_LINKS, type Platform } from '@/core/constants';
import { MESSAGES } from '@/core/messages';

export async function saveToPhotos(): Promise<void> {
  throw new Error(MESSAGES.onlyOnIphone);
}

export async function openFile(): Promise<void> {
  throw new Error(MESSAGES.onlyOnIphone);
}

export async function copyCaption(caption: string): Promise<boolean> {
  await navigator.clipboard.writeText(caption);
  return true;
}

export async function openApp(platform: Platform): Promise<void> {
  window.open(PLATFORM_LINKS[platform], '_blank');
}

export async function openLink(url: string): Promise<void> {
  window.open(url, '_blank');
}
