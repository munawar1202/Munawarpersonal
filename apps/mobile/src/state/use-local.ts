import { useEffect, useState } from 'react';

import type { SqlDb } from '@/core/db';
import { getDb } from '@/platform/database';
import { useAppState } from '@/state/app-store';

/**
 * Reads from the phone's database, and reads again whenever local data changes (a save on
 * this phone or a sync from the server). `undefined` until the first read finishes.
 */
export function useLocal<T>(read: (db: SqlDb) => Promise<T>, inputs: readonly unknown[]): T | undefined {
  const { dataVersion } = useAppState();
  const [value, setValue] = useState<T>();

  useEffect(() => {
    let live = true;
    void getDb()
      .then(read)
      .then((result) => {
        if (live) setValue(result);
      });
    return () => {
      live = false;
    };
    // `read` is a new function on every render; `inputs` says when its answer can change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion, ...inputs]);

  return value;
}
