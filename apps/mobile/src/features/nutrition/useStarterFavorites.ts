/**
 * The server stores favourites for custom foods only (starter foods have no row
 * to update), so starter favourites are kept on this device.
 */
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '../../lib/auth';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';

export function useStarterFavorites() {
  const { account } = useAuth();
  const key = `${STORAGE_KEYS.starterFavorites}.${account?.id ?? 'unknown'}`;
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let active = true;
    readJson<string[]>(key).then((ids) => {
      if (active) setFavorites(new Set(ids ?? []));
    });
    return () => {
      active = false;
    };
  }, [key]);

  const toggle = useCallback(
    (foodId: string) => {
      setFavorites((current) => {
        const next = new Set(current);
        if (!next.delete(foodId)) next.add(foodId);
        writeJson(key, [...next]);
        return next;
      });
    },
    [key],
  );

  return { favorites, toggle };
}
