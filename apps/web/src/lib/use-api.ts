'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { ApiError } from './api-client';

/**
 * A tiny keyed query cache (stale-while-revalidate) with prefix invalidation,
 * so a check-in can refresh `analytics:*` and the graph moves immediately.
 */

interface Entry<T = unknown> {
  data?: T;
  error?: Error;
  loading: boolean;
}

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const fetchers = new Map<string, () => Promise<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const EMPTY: Entry = { loading: true };

function emit(key: string) {
  listeners.get(key)?.forEach((listener) => listener());
}

function setEntry(key: string, next: Entry) {
  entries.set(key, next);
  emit(key);
}

async function run(key: string) {
  const fetcher = fetchers.get(key);
  if (!fetcher) return;
  const existing = inflight.get(key);
  if (existing) return existing;

  const previous = entries.get(key);
  setEntry(key, { data: previous?.data, error: undefined, loading: true });
  const promise = fetcher().then(
    (data) => setEntry(key, { data, loading: false }),
    (error: unknown) => {
      setEntry(key, {
        data: previous?.data,
        error: error instanceof Error ? error : new Error(String(error)),
        loading: false,
      });
      if (error instanceof ApiError && error.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('pg:unauthorized'));
      }
    },
  ).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

/** Re-fetch every mounted query whose key starts with one of the prefixes. Unmounted ones are dropped. */
export function invalidate(...prefixes: string[]) {
  const tasks: Array<Promise<unknown> | undefined> = [];
  for (const key of [...new Set([...entries.keys(), ...fetchers.keys()])]) {
    if (!prefixes.some((prefix) => key.startsWith(prefix))) continue;
    if (listeners.get(key)?.size) tasks.push(run(key));
    else entries.delete(key);
  }
  return Promise.all(tasks);
}

/** Write data into the cache (optimistic update). Returns a rollback function. */
export function mutateCache<T>(key: string, updater: (current: T | undefined) => T | undefined) {
  const previous = entries.get(key) as Entry<T> | undefined;
  setEntry(key, { ...(previous ?? { loading: false }), data: updater(previous?.data) });
  return () => setEntry(key, previous ?? { loading: true });
}

export function clearCache() {
  entries.clear();
  inflight.clear();
}

export interface UseApiOptions {
  /**
   * While a new key loads, keep showing the previous key's data instead of a
   * skeleton, so switching a range or filter never collapses the layout.
   */
  keepPrevious?: boolean;
}

export function useApi<T>(key: string | null, fetcher: () => Promise<T>, { keepPrevious = false }: UseApiOptions = {}) {
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const subscribe = useCallback((listener: () => void) => {
    if (!key) return () => undefined;
    let set = listeners.get(key);
    if (!set) {
      set = new Set();
      listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }, [key]);

  const entry = useSyncExternalStore(
    subscribe,
    () => (key ? entries.get(key) ?? EMPTY : EMPTY),
    () => EMPTY,
  ) as Entry<T>;

  const previous = useRef<T | undefined>(undefined);
  if (entry.data !== undefined) previous.current = entry.data;
  const data = entry.data ?? (keepPrevious ? previous.current : undefined);

  useEffect(() => {
    if (!key) return;
    fetchers.set(key, () => fetcherRef.current());
    const current = entries.get(key);
    if (!current || current.data === undefined || current.error) void run(key);
  }, [key]);

  const reload = useCallback(() => (key ? run(key) : Promise.resolve()), [key]);
  const mutate = useCallback(
    (updater: (current: T | undefined) => T | undefined) => (key ? mutateCache<T>(key, updater) : () => undefined),
    [key],
  );

  return {
    data,
    /** `data` is the previous key's, shown while the current key loads. */
    isPlaceholder: entry.data === undefined && data !== undefined,
    error: entry.error,
    isLoading: entry.loading && data === undefined,
    isRefreshing: entry.loading && data !== undefined,
    reload,
    mutate,
  };
}
