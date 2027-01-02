/**
 * What a page last loaded, for a tile on All: from the phone at once, and from the server only when it
 * is not there, when something changed it since, or when it is from before the app was opened or half an hour old. It asks the page's own
 * question and keeps the answer under the page's own key, so the page opens with it too.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { invalidates } from '../../lib/invalidation';
import { outbox, readCache, subscribeInvalidation, subscribeReloadAll } from '../../lib/sync';

const KEEP_MS = 30 * 60_000;
/** An answer from before the app was opened is shown, and asked for anew once: another phone may have changed it since. */
const OPENED = Date.now();

/** When something last changed what the server would answer, by key. Kept while All is not on screen. */
const changedAt = new Map<string, number>();
/** What this session has seen is there at once; anything older is read from the phone. */
const kept = async <T>(key: string) => readCache.peek<T>(key) ?? (await readCache.get<T>(key));
const asked = new Map<string, Promise<unknown>>();
const reloads = new Set<() => Promise<void>>();

/** Asks the server again for every tile, as when the page is pulled down. */
export const reloadKept = () => Promise.all([...reloads].map((reload) => reload()));

/** Undefined until something is known, and null when it could not be loaded. Without a key it asks nothing. */
export function useKept<T>(key: string | null, load: () => Promise<T>): T | null | undefined {
  const [held, setHeld] = useState<{ key: string | null; data: T | null | undefined }>(() => ({ key, data: key ? readCache.peek<T>(key)?.data : undefined }));
  const latest = useRef({ key, load });
  latest.current = { key, load };

  const show = useCallback((of: string, data: T | null) => {
    if (latest.current.key !== of) return;
    // The same answer draws nothing again, and a failure never takes an answer away.
    setHeld((now) => (now.key === of && (now.data === data || (data === null && now.data !== undefined)) ? now : { key: of, data }));
  }, []);

  const ask = useCallback(async () => {
    const { key: of, load: question } = latest.current;
    if (!of) return;
    let answer = asked.get(of) as Promise<T> | undefined;
    if (!answer) {
      answer = question();
      asked.set(of, answer);
    }
    try {
      const data = await answer;
      changedAt.delete(of);
      void readCache.set(of, { data, syncedAt: Date.now() });
      show(of, data);
    } catch {
      show(of, null);
    } finally {
      asked.delete(of);
    }
  }, [show]);

  useEffect(() => {
    const forget = subscribeInvalidation((ops) => {
      const { key: of } = latest.current;
      if (of && invalidates(ops, of)) changedAt.set(of, Date.now());
    });
    const reset = subscribeReloadAll(() => setHeld({ key: latest.current.key, data: undefined }));
    reloads.add(ask);
    return () => {
      forget();
      reset();
      reloads.delete(ask);
    };
  }, [ask]);

  // Read as the app opens, so that the first look at All is already filled.
  useEffect(() => {
    if (key) void kept<T>(key).then((copy) => copy && show(key, copy.data));
  }, [key, show]);

  useFocusEffect(
    useCallback(() => {
      if (!key) return;
      let active = true;
      void kept<T>(key).then((copy) => {
        if (!active) return;
        if (copy) show(key, copy.data);
        const old = (copy?.syncedAt ?? 0) < Math.max(changedAt.get(key) ?? 0, OPENED, Date.now() - KEEP_MS);
        // The server does not know yet what waits to be sent, so its answer would hide it.
        if (!copy || (old && !outbox.hasUnsentWrites())) void ask();
      });
      return () => {
        active = false;
      };
    }, [key, ask, show]),
  );

  return held.key === key ? held.data : undefined;
}
