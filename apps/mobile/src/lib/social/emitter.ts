/** Listeners by topic. The hooks subscribe here and read snapshots from the engine. */
export function createEmitter() {
  const topics = new Map<string, Set<() => void>>();
  return {
    on(topic: string, listener: () => void): () => void {
      const listeners = topics.get(topic) ?? new Set<() => void>();
      topics.set(topic, listeners);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) topics.delete(topic);
      };
    },
    emit(topic: string) {
      topics.get(topic)?.forEach((listener) => listener());
    },
  };
}

/** The most recently used entries of a map. */
export function createLru<V>(limit: number) {
  const entries = new Map<string, V>();
  return {
    get(key: string): V | undefined {
      const value = entries.get(key);
      if (value !== undefined) {
        entries.delete(key);
        entries.set(key, value);
      }
      return value;
    },
    set(key: string, value: V) {
      entries.delete(key);
      entries.set(key, value);
      if (entries.size > limit) entries.delete(entries.keys().next().value!);
    },
    clear: () => entries.clear(),
  };
}
