/**
 * The last server response for each screen resource, so screens render at once
 * and offline. Entries belong to one account on one server, and the cache is
 * bounded by entry count and size, evicting the least recently used.
 *
 * Entries read or written this session are also kept in memory, so a screen
 * that remounts or switches back to a key renders it in the same frame.
 *
 * Every failure is swallowed: a cache is a convenience and must never break a
 * screen. Each entry also records its scope, so one account can never read
 * another's data even if clearing storage failed.
 */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  multiRemove(keys: readonly string[]): Promise<void>;
}

export interface CachedValue<T> {
  data: T;
  /** When the server last sent this data; null if it was never confirmed. */
  syncedAt: number | null;
}

export interface ReadCacheLimits {
  maxEntries: number;
  /** Total serialized size. Android caps AsyncStorage at about 6 MB. */
  maxBytes: number;
}

interface StoredEntry<T> extends CachedValue<T> {
  scope: string;
}

interface IndexRecord {
  key: string;
  bytes: number;
}

interface Index {
  scope: string | null;
  /** Least recently used first. */
  records: IndexRecord[];
}

const INDEX_KEY = 'pg.readCache.index';
const ENTRY_PREFIX = 'pg.readCache:';
const DEFAULT_LIMITS: ReadCacheLimits = { maxEntries: 40, maxBytes: 2_000_000 };

export function cacheScope(userId: string, apiUrl: string): string {
  return `${userId}\n${apiUrl}`;
}

export function createReadCache(store: KeyValueStore, limits: ReadCacheLimits = DEFAULT_LIMITS) {
  let loaded: Promise<void> | null = null;
  let index: Index = { scope: null, records: [] };
  /** Values of the current scope seen this session. */
  const memory = new Map<string, CachedValue<unknown>>();
  // Index changes are serialized so concurrent writers can't drop each other's records.
  let chain: Promise<unknown> = Promise.resolve();

  const load = () =>
    (loaded ??= store
      .getItem(INDEX_KEY)
      .then((raw) => {
        if (raw) index = JSON.parse(raw) as Index;
      })
      .catch(() => undefined));

  function serialize<R>(task: () => Promise<R>): Promise<R | undefined> {
    const run = chain.then(load).then(task);
    chain = run.catch(() => undefined);
    return run.catch(() => undefined);
  }

  const entryKey = (key: string) => ENTRY_PREFIX + key;

  async function persist(removed: readonly string[]) {
    if (removed.length) await store.multiRemove(removed.map(entryKey)).catch(() => {});
    await store.setItem(INDEX_KEY, JSON.stringify(index));
  }

  async function put<T>(key: string, value: CachedValue<T>): Promise<void> {
    const scope = index.scope;
    if (scope === null) return;
    const raw = JSON.stringify({ ...value, scope } satisfies StoredEntry<T>);
    const records = index.records.filter((record) => record.key !== key);
    const removed: string[] = [];
    if (raw.length <= limits.maxBytes) {
      await store.setItem(entryKey(key), raw);
      records.push({ key, bytes: raw.length });
      memory.set(key, value);
    } else {
      removed.push(key);
    }
    let total = records.reduce((sum, record) => sum + record.bytes, 0);
    while (records.length > limits.maxEntries || total > limits.maxBytes) {
      const evicted = records.shift()!;
      total -= evicted.bytes;
      removed.push(evicted.key);
    }
    index = { scope, records };
    removed.forEach((gone) => memory.delete(gone));
    await persist(removed);
  }

  return {
    /** Switches account or server. Data of any other scope is deleted. */
    setScope(scope: string | null): Promise<void> {
      return serialize(async () => {
        if (index.scope === scope) return;
        const removed = index.records.map((record) => record.key);
        index = { scope, records: [] };
        memory.clear();
        await persist(removed);
      }).then(() => undefined);
    },

    async get<T>(key: string): Promise<CachedValue<T> | null> {
      await load();
      const scope = index.scope;
      if (scope === null || !index.records.some((record) => record.key === key)) return null;
      try {
        const raw = await store.getItem(entryKey(key));
        const entry = raw ? (JSON.parse(raw) as StoredEntry<T>) : null;
        if (!entry || entry.scope !== scope || index.scope !== scope) return null;
        // Recency is persisted with the next write.
        const at = index.records.findIndex((record) => record.key === key);
        if (at >= 0) index.records.push(...index.records.splice(at, 1));
        const value = { data: entry.data, syncedAt: entry.syncedAt };
        memory.set(key, value);
        return value;
      } catch {
        return null;
      }
    },

    /** The value for `key` if this session has already read or written it. */
    peek<T>(key: string): CachedValue<T> | null {
      return index.scope === null ? null : ((memory.get(key) as CachedValue<T> | undefined) ?? null);
    },

    set<T>(key: string, value: CachedValue<T>): Promise<void> {
      return serialize(() => put(key, value)).then(() => undefined);
    },

    /** Changes what `key` holds, after every change before it. Nothing when this session has not seen it. */
    update<T>(key: string, change: (data: T) => T): Promise<void> {
      return serialize(async () => {
        const held = index.scope === null ? undefined : (memory.get(key) as CachedValue<T> | undefined);
        if (held) await put(key, { ...held, data: change(held.data) });
      }).then(() => undefined);
    },
  };
}

export type ReadCache = ReturnType<typeof createReadCache>;
