/** Who is typing. Outgoing notices are throttled; both directions end by themselves. */

type Schedule = (delayMs: number, task: () => void) => () => void;

/** A notice at most this often while someone keeps typing. */
const REPEAT_MS = 3_000;
/** No key press for this long means they stopped. */
const IDLE_MS = 5_000;
/** Longer than REPEAT_MS, so a steady typist never flickers. */
const EXPIRE_MS = 7_000;

export function createTypingSender(deps: {
  send(conversationId: string, on: boolean): void;
  now(): number;
  schedule: Schedule;
}) {
  const active = new Map<string, { sentAt: number; cancel: () => void }>();

  function stop(conversationId: string) {
    const entry = active.get(conversationId);
    if (!entry) return;
    entry.cancel();
    active.delete(conversationId);
    deps.send(conversationId, false);
  }

  return {
    set(conversationId: string, on: boolean) {
      if (!on) return stop(conversationId);
      const entry = active.get(conversationId);
      entry?.cancel();
      const due = !entry || deps.now() - entry.sentAt >= REPEAT_MS;
      if (due) deps.send(conversationId, true);
      active.set(conversationId, {
        sentAt: due ? deps.now() : entry.sentAt,
        cancel: deps.schedule(IDLE_MS, () => stop(conversationId)),
      });
    },
  };
}

export function createTypingList(deps: { schedule: Schedule; onChange(conversationId: string): void }) {
  const active = new Map<string, () => void>();
  const key = (conversationId: string, userId: string) => `${conversationId}\n${userId}`;

  function clear(conversationId: string, userId: string) {
    const cancel = active.get(key(conversationId, userId));
    if (!cancel) return;
    cancel();
    active.delete(key(conversationId, userId));
    deps.onChange(conversationId);
  }

  return {
    has: (conversationId: string, userId: string) => active.has(key(conversationId, userId)),
    set(conversationId: string, userId: string, on: boolean) {
      if (!on) return clear(conversationId, userId);
      const known = active.get(key(conversationId, userId));
      known?.();
      active.set(key(conversationId, userId), deps.schedule(EXPIRE_MS, () => clear(conversationId, userId)));
      if (!known) deps.onChange(conversationId);
    },
    reset() {
      active.forEach((cancel) => cancel());
      active.clear();
    },
  };
}
