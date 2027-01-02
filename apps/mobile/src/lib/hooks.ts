import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';

import { ApiError, errorMessage } from './api';
import { todayKey } from './format';
import { invalidates } from './invalidation';
import { getSyncStatus, outbox, readCache, subscribeInvalidation, subscribeReloadAll } from './sync';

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

/** Whether the keyboard is on screen. */
export function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setUp(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setUp(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return up;
}

export interface ResourceOptions {
  /**
   * While a new key loads, keep showing the previous key's data rather than
   * nothing, so the screen keeps its layout. For read-only views: `mutate` is
   * ignored until the new key's data arrives.
   */
  keepPrevious?: boolean;
}

export interface Resource<T> {
  /** Data for the current key; undefined while a new key loads, unless `keepPrevious`. */
  data: T | undefined;
  /** `data` is the previous key's, shown while the current key loads. */
  placeholder: boolean;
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

/** What this session already holds for `key`, available in the same frame. */
function initialState<T>(key: string): ResourceState<T> {
  const cached = readCache.peek<T>(key);
  return cached ? { ...emptyState<T>(key), data: cached.data, syncedAt: cached.syncedAt } : emptyState<T>(key);
}

/**
 * Shows the cached copy at once, then loads from the server when the screen
 * gains focus, `key` changes, or synced changes touch this key. A screen out of
 * focus skips those reloads and catches up when it regains focus. Responses for
 * a superseded request are dropped, so a slow reply can't overwrite a newer one.
 */
export function useResource<T>(
  key: string,
  load: () => Promise<T>,
  { keepPrevious = false }: ResourceOptions = {},
): Resource<T> {
  const [state, setState] = useState<ResourceState<T>>(() => initialState(key));
  // Adjusting state while rendering: a key this session has seen renders in the same frame.
  if (state.key !== key && readCache.peek(key)) setState(initialState(key));
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const keyRef = useRef(key);
  keyRef.current = key;
  const stateRef = useRef(state);
  stateRef.current = state;
  const sequence = useRef(0);
  const focused = useRef(false);

  const reload = useCallback(async () => {
    const requestKey = keyRef.current;
    // Server data would hide changes still waiting to sync, including one still
    // being stored. Delivering them invalidates the resources they touch.
    const waitForOutbox = () =>
      outbox.hasUnsentWrites() && stateRef.current.key === requestKey && stateRef.current.data !== undefined;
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

  useEffect(
    () =>
      subscribeInvalidation((ops) => {
        // A hidden screen reloads when it regains focus instead.
        if (focused.current && invalidates(ops, keyRef.current)) void reload();
      }),
    [reload],
  );

  useEffect(
    () =>
      subscribeReloadAll(() => {
        // Nothing shown is current any more; a hidden screen reloads on focus.
        sequence.current++;
        setState(emptyState<T>(keyRef.current));
        if (focused.current) void reload();
      }),
    [reload],
  );

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      // Another tab may have changed the same data. While that waits to sync, `reload` leaves it out.
      const cached = outbox.hasUnsentWrites() ? readCache.peek<T>(key) : null;
      if (cached) {
        setState((previous) =>
          previous.key !== key || previous.data === undefined || previous.data === cached.data
            ? previous
            : { ...previous, data: cached.data, syncedAt: cached.syncedAt, persist: false },
        );
      }
      reload();
      return () => {
        focused.current = false;
      };
      // A new `key` loads again; `reload` reads the latest loader through a ref.
    }, [key, reload]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    if (getSyncStatus().pending > 0) await outbox.drain();
    await reload();
    setRefreshing(false);
  }, [reload]);

  const mutate = useCallback((update: (current: T) => T) => {
    const target = keyRef.current;
    // Placeholder data belongs to another key; its load must still land.
    if (stateRef.current.key !== target || stateRef.current.data === undefined) return;
    // Discard any in-flight response that predates this edit.
    sequence.current++;
    setState((previous) =>
      previous.key !== target || previous.data === undefined
        ? previous
        : { ...previous, data: update(previous.data), persist: true },
    );
  }, []);

  const matches = state.key === key;
  const data = matches || keepPrevious ? state.data : undefined;
  const isOffline = matches && state.offline && state.data !== undefined;
  return {
    data,
    placeholder: !matches && data !== undefined,
    error: matches && !isOffline ? state.error : null,
    refreshing,
    isOffline,
    lastSyncedAt: matches ? state.syncedAt : null,
    reload,
    refresh,
    mutate,
  };
}

/** Loaded only while `key` is not null. */
export function useWhen<T>(key: string | null, ask: () => Promise<T>): Resource<T | null> {
  return useResource<T | null>(key ?? 'nothing', () => (key ? ask() : Promise.resolve(null)));
}
