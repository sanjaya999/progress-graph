import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { errorMessage } from './api';
import { todayKey } from './format';

/** Today's date key, updated when the app returns to the foreground or midnight passes. */
export function useToday(): string {
  const [today, setToday] = useState(todayKey);
  useEffect(() => {
    const check = () => setToday(todayKey());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    const timer = setInterval(check, 60_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, []);
  return today;
}

export interface Resource<T> {
  /** Data for the current key only; undefined while a new key is loading. */
  data: T | undefined;
  error: string | null;
  refreshing: boolean;
  reload: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Optimistic local edit of the current data. */
  mutate: (update: (current: T) => T) => void;
}

/**
 * Loads data when the screen gains focus or `key` changes. Responses for a
 * superseded request are dropped, so a slow reply can't overwrite a newer one.
 */
export function useResource<T>(key: string, load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ key: string; data?: T; error: string | null }>({
    key,
    error: null,
  });
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const keyRef = useRef(key);
  keyRef.current = key;
  const sequence = useRef(0);

  const reload = useCallback(async () => {
    const requestKey = keyRef.current;
    const current = ++sequence.current;
    try {
      const data = await loadRef.current();
      if (current === sequence.current) setState({ key: requestKey, data, error: null });
    } catch (error) {
      if (current !== sequence.current) return;
      setState((previous) => ({
        key: requestKey,
        data: previous.key === requestKey ? previous.data : undefined,
        error: errorMessage(error),
      }));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
      // `key` is the reload trigger; `reload` reads the latest loader through a ref.
    }, [key, reload]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  const mutate = useCallback((update: (current: T) => T) => {
    // Discard any in-flight response that predates this edit.
    sequence.current++;
    setState((previous) =>
      previous.data === undefined ? previous : { ...previous, data: update(previous.data) },
    );
  }, []);

  const matches = state.key === key;
  return {
    data: matches ? state.data : undefined,
    error: matches ? state.error : null,
    refreshing,
    reload,
    refresh,
    mutate,
  };
}
