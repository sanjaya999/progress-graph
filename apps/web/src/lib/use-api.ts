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
let cacheGeneration = 0;

function emit(key: string) {
  listeners.get(key)?.forEach((listener) => listener());
}

function setEntry(key: string, next: Entry) {
  entries.set(key, next);
  emit(key);
}

function run(key: string, fetcher = fetchers.get(key)) {
  if (!fetcher) return Promise.resolve();
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = Promise.resolve().then(fetcher).then(
    (data) => {
      if (inflight.get(key) === promise) setEntry(key, { data, loading: false });
    },
    (error: unknown) => {
      if (inflight.get(key) !== promise) return;
      setEntry(key, {
        data: entries.get(key)?.data,
        error: error instanceof Error ? error : new Error(String(error)),
        loading: false,
      });
      if (error instanceof ApiError && error.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('pg:unauthorized'));
      }
    },
  ).finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  inflight.set(key, promise);
  setEntry(key, { data: entries.get(key)?.data, loading: true });
  return promise;
}

/** Warm a query with the same key and fetcher used by its consumers. */
export function prefetchApi<T>(key: string, fetcher: () => Promise<T>) {
  const current = entries.get(key);
  if (current?.data !== undefined && !current.error) return Promise.resolve();
  return run(key, fetcher);
}

/** Re-fetch every mounted query whose key starts with one of the prefixes. Unmounted ones are dropped. */
export function invalidate(...prefixes: string[]) {
  const tasks: Array<Promise<unknown>> = [];
  for (const key of [...new Set([...entries.keys(), ...fetchers.keys()])]) {
    if (!prefixes.some((prefix) => key.startsWith(prefix))) continue;
    inflight.delete(key);
    if (listeners.get(key)?.size) tasks.push(run(key));
    else {
      entries.delete(key);
      fetchers.delete(key);
    }
  }
  return Promise.all(tasks);
}

/** Write data into the cache (optimistic update). Returns a rollback function. */
export function mutateCache<T>(key: string, updater: (current: T | undefined) => T | undefined) {
  const previous = entries.get(key) as Entry<T> | undefined;
  const generation = cacheGeneration;
  setEntry(key, { ...(previous ?? { loading: false }), data: updater(previous?.data) });
  return () => {
    if (generation === cacheGeneration) setEntry(key, previous ?? EMPTY);
  };
}

export function clearCache() {
  cacheGeneration++;
  entries.clear();
  inflight.clear();
  fetchers.clear();
  listeners.forEach((_, key) => emit(key));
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
      if (!set.size) {
        listeners.delete(key);
        fetchers.delete(key);
      }
    };
  }, [key]);

  const entry = useSyncExternalStore(
    subscribe,
    () => (key ? entries.get(key) ?? EMPTY : EMPTY),
    () => EMPTY,
  ) as Entry<T>;

  const generation = cacheGeneration;
  const lastData = useRef<{ generation: number; data: T } | null>(null);
  useEffect(() => {
    if (key && entry.data !== undefined) lastData.current = { generation, data: entry.data };
    else if (!key) lastData.current = null;
  }, [key, entry.data, generation]);

  const previousData = key && keepPrevious && lastData.current?.generation === generation
    ? lastData.current.data
    : undefined;
  const data = entry.data === undefined ? previousData : entry.data;

  useEffect(() => {
    if (!key) return;
    const fetch = fetcherRef.current;
    fetchers.set(key, fetch);
    void prefetchApi(key, fetch);
  }, [key, generation]);

  const reload = useCallback(
    () => (key && generation === cacheGeneration ? run(key) : Promise.resolve()),
    [key, generation],
  );
  const mutate = useCallback(
    (updater: (current: T | undefined) => T | undefined) => (
      key && generation === cacheGeneration ? mutateCache<T>(key, updater) : () => undefined
    ),
    [key, generation],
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
