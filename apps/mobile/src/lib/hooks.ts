import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ApiError, errorMessage } from './api';
import { todayKey } from './format';
import { getSyncStatus, outbox, readCache, subscribeInvalidation } from './sync';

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
  /** Null while cached data is shown offline; the sync strip says so instead. */
  error: string | null;
  refreshing: boolean;
  /** The server can't be reached and `data` is what this device last saw. */
  isOffline: boolean;
  /** When the server last confirmed `data`; null if it never has. */
  lastSyncedAt: number | null;
  reload: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Optimistic local edit of the current data. */
  mutate: (update: (current: T) => T) => void;
}

interface ResourceState<T> {
  key: string;
  data?: T;
  error: string | null;
  offline: boolean;
  syncedAt: number | null;
  /** Whether `data` is new to the device cache. */
  persist: boolean;
}

const emptyState = <T,>(key: string): ResourceState<T> => ({
  key,
  error: null,
  offline: false,
  syncedAt: null,
  persist: false,
});

/**
 * Shows the cached copy at once, then loads from the server when the screen
 * gains focus, `key` changes, or synced changes may have altered the data.
 * Responses for a superseded request are dropped, so a slow reply can't
 * overwrite a newer one.
 */
export function useResource<T>(key: string, load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<ResourceState<T>>(() => emptyState(key));
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const keyRef = useRef(key);
  keyRef.current = key;
  const stateRef = useRef(state);
  stateRef.current = state;
  const sequence = useRef(0);

  const reload = useCallback(async () => {
    const requestKey = keyRef.current;
    // Server data would hide changes still waiting to sync. Delivering them
    // invalidates every resource, which reloads this one.
    const waitForOutbox = () =>
      getSyncStatus().pending > 0 && stateRef.current.key === requestKey && stateRef.current.data !== undefined;
    if (waitForOutbox()) return;
    const current = ++sequence.current;
    try {
      const data = await loadRef.current();
      if (current !== sequence.current || waitForOutbox()) return;
      setState({ key: requestKey, data, error: null, offline: false, syncedAt: Date.now(), persist: true });
    } catch (error) {
      if (current !== sequence.current) return;
      setState((previous) => {
        const same = previous.key === requestKey;
        return {
          key: requestKey,
          data: same ? previous.data : undefined,
          syncedAt: same ? previous.syncedAt : null,
          error: errorMessage(error),
          offline: error instanceof ApiError && error.status === 0,
          persist: false,
        };
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    readCache.get<T>(key).then((cached) => {
      if (!active || !cached) return;
      // Whatever arrived from the server first wins.
      setState((previous) =>
        previous.key === key && previous.data !== undefined
          ? previous
          : {
              ...(previous.key === key ? previous : emptyState<T>(key)),
              data: cached.data,
              syncedAt: cached.syncedAt,
              persist: false,
            },
      );
    });
    return () => {
      active = false;
    };
  }, [key]);

  useEffect(() => {
    if (state.persist && state.data !== undefined) {
      readCache.set(state.key, { data: state.data, syncedAt: state.syncedAt });
    }
  }, [state]);

  useEffect(() => subscribeInvalidation(() => void reload()), [reload]);

  useFocusEffect(
    useCallback(() => {
      reload();
      // `key` is the reload trigger; `reload` reads the latest loader through a ref.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, reload]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    if (getSyncStatus().pending > 0) await outbox.drain();
    await reload();
    setRefreshing(false);
  }, [reload]);

  const mutate = useCallback((update: (current: T) => T) => {
    // Discard any in-flight response that predates this edit.
    sequence.current++;
    setState((previous) =>
      previous.data === undefined ? previous : { ...previous, data: update(previous.data), persist: true },
    );
  }, []);

  const matches = state.key === key;
  const isOffline = matches && state.offline && state.data !== undefined;
  return {
    data: matches ? state.data : undefined,
    error: matches && !isOffline ? state.error : null,
    refreshing,
    isOffline,
    lastSyncedAt: matches ? state.syncedAt : null,
    reload,
    refresh,
    mutate,
  };
}
