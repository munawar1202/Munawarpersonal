import { DEFAULT_SETTINGS, META_SETTINGS } from './constants';
import type { SqlTx } from './db';
import { getMeta } from './meta';

export type AppSettings = typeof DEFAULT_SETTINGS;

/** The lists and switches the owner controls from the back office, as last received by this phone. */
export async function getSettings(db: SqlTx): Promise<AppSettings> {
  const stored = await getMeta(db, META_SETTINGS);
  if (!stored) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(stored) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function engineNames(settings: AppSettings): ('single' | 'port' | 'starboard')[] {
  return settings.engines === 2 ? ['port', 'starboard'] : ['single'];
}
