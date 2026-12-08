/**
 * A small value kept on the device for the current account only (the offline profile counts as one). Each
 * account gets its own key, so switching accounts never shows another's value
 * and signing back in finds it again.
 */
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from './auth';
import { readJson, removeKeys, writeJson } from './storage';

/** `undefined` while loading, `null` when nothing is stored. */
export function useAccountValue<T>(
  baseKey: string,
  parse: (raw: unknown) => T | null,
): [T | null | undefined, (value: T | null) => void] {
  const { account } = useAuth();
  const key = account ? `${baseKey}:${account.id}` : null;
  const [state, setState] = useState<{ key: string | null; value: T | null | undefined }>({ key, value: undefined });

  useEffect(() => {
    if (!key) return;
    let active = true;
    readJson<unknown>(key).then((raw) => {
      if (active) setState({ key, value: parse(raw) });
    });
    return () => {
      active = false;
    };
    // `parse` is a module-level function; the key alone decides what to read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const save = useCallback(
    (value: T | null) => {
      if (!key) return;
      setState({ key, value });
      if (value === null) removeKeys(key);
      else writeJson(key, value);
    },
    [key],
  );

  return [state.key === key ? state.value : undefined, save];
}
