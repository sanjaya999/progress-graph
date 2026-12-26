/**
 * Messages waiting for the server. Each chat sends in order, one at a time, and chats do not wait
 * for each other. An item keeps its id for life, so a retry after a lost reply never duplicates.
 * A refused item steps aside until it is retried or discarded.
 */
import { classifyFailure } from '../outbox';

export interface OutgoingItem<T> {
  id: string;
  conversationId: string;
  /** Order within the chat. */
  position: number;
  createdAt: string;
  state: 'waiting' | 'failed';
  error: string | null;
  body: T;
}

export interface MessageOutboxDeps<T> {
  save(item: OutgoingItem<T>): Promise<void>;
  remove(item: OutgoingItem<T>): Promise<void>;
  /** Resolves once the server has it. `update` stores progress, such as a finished upload. */
  send(item: OutgoingItem<T>, update: (body: T) => Promise<void>): Promise<void>;
  /** Runs `task` after `delayMs`. Returns a cancel function. */
  schedule(delayMs: number, task: () => void): () => void;
  onChange(conversationId: string): void;
  random(): number;
}

const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 5 * 60_000;
/** Consecutive server errors on one message before it is shown as failed. No connection never counts. */
const SERVER_FAILURE_LIMIT = 6;

/** Doubles from two seconds to five minutes, spread by up to a quarter so phones do not retry together. */
export function retryDelay(attempt: number, random: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1), RETRY_MAX_MS) * (0.75 + random * 0.25);
}

function statusOf(error: unknown): number {
  const status = (error as { status?: unknown } | null)?.status;
  // Anything without a status went wrong on this phone, so sending again would not help.
  return typeof status === 'number' ? status : -1;
}

export function createMessageOutbox<T>(deps: MessageOutboxDeps<T>) {
  const items = new Map<string, OutgoingItem<T>>();
  const running = new Map<string, Promise<void>>();
  /** Chats asked to run while already running: the pass may have looked before the new item was there. */
  const again = new Set<string>();
  const attempts = new Map<string, number>();
  const serverErrors = new Map<string, number>();
  const timers = new Map<string, () => void>();
  let sendingAllowed = false;

  const inChat = (conversationId: string) =>
    [...items.values()]
      .filter((item) => item.conversationId === conversationId)
      .sort((a, b) => a.position - b.position);

  function clearTimer(conversationId: string) {
    timers.get(conversationId)?.();
    timers.delete(conversationId);
  }

  async function replace(item: OutgoingItem<T>, change: Partial<OutgoingItem<T>>) {
    const current = items.get(item.id);
    if (!current) return;
    const next = { ...current, ...change };
    items.set(item.id, next);
    deps.onChange(item.conversationId);
    await deps.save(next);
  }

  async function pass(conversationId: string): Promise<void> {
    while (sendingAllowed) {
      const item = inChat(conversationId).find((candidate) => candidate.state === 'waiting');
      if (!item) return;
      try {
        await deps.send(item, (body) => replace(item, { body }));
      } catch (error) {
        const status = statusOf(error);
        const action = classifyFailure(status);
        // The session ended; sending resumes when the account signs in again.
        if (action === 'pause') return;
        if (action === 'retry') {
          const failures = status === 0 ? 0 : (serverErrors.get(item.id) ?? 0) + 1;
          serverErrors.set(item.id, failures);
          if (failures < SERVER_FAILURE_LIMIT) {
            const attempt = (attempts.get(conversationId) ?? 0) + 1;
            attempts.set(conversationId, attempt);
            clearTimer(conversationId);
            timers.set(
              conversationId,
              deps.schedule(retryDelay(attempt, deps.random()), () => {
                timers.delete(conversationId);
                void run(conversationId);
              }),
            );
            return;
          }
        }
        serverErrors.delete(item.id);
        await replace(item, { state: 'failed', error: error instanceof Error ? error.message : 'Could not send' });
        continue;
      }
      attempts.delete(conversationId);
      serverErrors.delete(item.id);
      const sent = items.get(item.id) ?? item;
      items.delete(item.id);
      deps.onChange(conversationId);
      await deps.remove(sent);
    }
  }

  function run(conversationId: string): Promise<void> {
    const current = running.get(conversationId);
    if (current) {
      again.add(conversationId);
      return current;
    }
    clearTimer(conversationId);
    const started = pass(conversationId)
      // Storage failed while recording a result; the item is sent again under the same id.
      .catch(() => {})
      .finally(() => {
        running.delete(conversationId);
        if (again.delete(conversationId) && !timers.has(conversationId)) return run(conversationId);
      });
    running.set(conversationId, started);
    return started;
  }

  return {
    /** Items left from an earlier run of the app. */
    restore(stored: ReadonlyArray<OutgoingItem<T>>) {
      stored.forEach((item) => items.set(item.id, item));
    },

    list: inChat,

    get: (id: string) => items.get(id),
    ids: () => [...items.keys()],

    /** Stores progress made outside `send`, such as a file that was sealed. */
    async update(id: string, body: T): Promise<void> {
      const item = items.get(id);
      if (item) await replace(item, { body });
    },

    /** Shows the item at once. Rejects, and takes it back, when it could not be stored. */
    async add(input: Pick<OutgoingItem<T>, 'id' | 'conversationId' | 'createdAt' | 'body'>): Promise<void> {
      if (items.has(input.id)) return;
      const last = Math.max(0, ...inChat(input.conversationId).map((item) => item.position));
      const item: OutgoingItem<T> = { ...input, position: last + 1, state: 'waiting', error: null };
      items.set(item.id, item);
      deps.onChange(item.conversationId);
      try {
        await deps.save(item);
      } catch (error) {
        items.delete(item.id);
        deps.onChange(item.conversationId);
        throw error;
      }
      void this.kick(item.conversationId);
    },

    /** Sends what waits now instead of on backoff: the connection or the app came back. */
    async kick(conversationId?: string): Promise<void> {
      if (!sendingAllowed) return;
      const chats = conversationId ? [conversationId] : [...new Set([...items.values()].map((item) => item.conversationId))];
      await Promise.all(chats.map((chat) => run(chat)));
    },

    async retry(id: string): Promise<void> {
      const item = items.get(id);
      if (!item || item.state !== 'failed') return;
      attempts.delete(item.conversationId);
      await replace(item, { state: 'waiting', error: null });
      await run(item.conversationId);
    },

    async discard(id: string): Promise<void> {
      const item = items.get(id);
      if (!item) return;
      items.delete(id);
      deps.onChange(item.conversationId);
      await deps.remove(item);
    },

    async discardChat(conversationId: string): Promise<void> {
      clearTimer(conversationId);
      for (const item of inChat(conversationId)) await this.discard(item.id);
    },

    start() {
      sendingAllowed = true;
      void this.kick();
    },

    /** Stops after the item being sent. */
    stop() {
      sendingAllowed = false;
      [...timers.keys()].forEach(clearTimer);
    },
  };
}

export type MessageOutbox<T> = ReturnType<typeof createMessageOutbox<T>>;
