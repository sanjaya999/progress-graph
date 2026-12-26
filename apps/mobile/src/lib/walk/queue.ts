/**
 * Local sync queue for finished app-recorded walks (new, renamed, deleted).
 * Follows the same pattern as `src/lib/outbox.ts`, kept behind a single
 * `WalkSyncTransport` interface so the server API can be plugged in later
 * without changing any caller.
 *
 * Rules:
 * - Only finished walks with `source === 'app'` are ever queued.
 * - The queue stores walk IDs only (never full route copies) and loads the
 *   walk with its route on demand when draining.
 * - Walks being recorded, Health Connect walks, and daily steps are never queued.
 * - Renaming an unsent walk folds into its queued upsert.
 * - Deleting a walk keeps a tombstone (`walk.delete`) until the server confirms it,
 *   unless the walk was created locally and never synced yet (in which case the
 *   unsent upsert is dropped cleanly).
 */
import type { SerializedWalkV1, WalkRecord } from './types.ts';

export type WalkQueueOp =
  | { kind: 'walk.upsert'; id: string }
  | { kind: 'walk.delete'; id: string; deletedAt: number };

export interface WalkQueueEntry {
  seq: number;
  op: WalkQueueOp;
  queuedAt: number;
  /** True if the walk was already synced to the server before this op was queued. */
  syncedBefore?: boolean;
}

export interface WalkQueueStorage {
  read: () => Promise<string | null>;
  write: (value: string) => Promise<void>;
  /** Loads the full serialized walk (including route from disk) when sending an upsert. */
  loadWalk?: (id: string) => Promise<SerializedWalkV1 | null>;
  /** The server has it. `updatedAt` is the version it got, or null for a delete. */
  confirmed?: (id: string, updatedAt: number | null) => Promise<void>;
}

export interface WalkSyncTransport {
  upsertWalk(walk: SerializedWalkV1): Promise<void>;
  deleteWalk(id: string, deletedAt: number): Promise<void>;
}

/** The server got this walk and refuses it. It waits for the next sync and holds up nothing else. */
export class WalkRefused extends Error {}

interface PersistedWalkQueue {
  scope: string | null;
  nextSeq: number;
  entries: WalkQueueEntry[];
}

export interface WalkQueue {
  attach(scope: string | null): Promise<void>;
  enqueueUpsert(walk: Pick<WalkRecord, 'id' | 'source'>, syncedBefore?: boolean): Promise<void>;
  enqueueDelete(id: string, deletedAt: number, syncedBefore?: boolean): Promise<void>;
  entries(): readonly WalkQueueEntry[];
  pendingCount(): number;
  /** Drains queued ops in order through `transport`. No-op if transport is null. */
  drain(transport: WalkSyncTransport | null): Promise<{ sent: number; remaining: number }>;
}

function normalizeEntry(raw: unknown): WalkQueueEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  const op = e.op as Record<string, unknown> | undefined;
  if (!op || typeof op.id !== 'string' || !op.id) return null;
  const seq = typeof e.seq === 'number' && e.seq > 0 ? e.seq : 1;
  const queuedAt = typeof e.queuedAt === 'number' ? e.queuedAt : Date.now();
  const syncedBefore = Boolean(e.syncedBefore);
  if (op.kind === 'walk.upsert') {
    // Strip any legacy embedded `walk` payload so the queue stays ID-only.
    return { seq, op: { kind: 'walk.upsert', id: op.id }, queuedAt, syncedBefore };
  }
  if (op.kind === 'walk.delete' && typeof op.deletedAt === 'number') {
    return { seq, op: { kind: 'walk.delete', id: op.id, deletedAt: op.deletedAt }, queuedAt, syncedBefore };
  }
  return null;
}

export function createWalkQueue(storage: WalkQueueStorage): WalkQueue {
  let scope: string | null = null;
  let nextSeq = 1;
  let list: WalkQueueEntry[] = [];
  let draining: Promise<{ sent: number; remaining: number }> | null = null;
  let changes: Promise<unknown> = Promise.resolve();

  /** One change at a time, each on top of the one before, also while a walk is being sent. */
  function change(next: (current: WalkQueueEntry[]) => WalkQueueEntry[]): Promise<void> {
    const activeScope = scope;
    const run = changes.then(async () => {
      if (scope !== activeScope) return;
      const updated = next(list);
      if (updated === list) return;
      await persist(updated, nextSeq);
      if (scope === activeScope) list = updated;
    });
    changes = run.catch(() => undefined);
    return run;
  }

  async function persist(entries: WalkQueueEntry[], seq: number): Promise<void> {
    if (!scope) throw new Error('No active account scope for walk queue');
    const payload: PersistedWalkQueue = { scope, nextSeq: seq, entries };
    await storage.write(JSON.stringify(payload));
  }

  return {
    async attach(nextScope: string | null): Promise<void> {
      scope = nextScope;
      list = [];
      nextSeq = 1;
      if (!nextScope) return;
      try {
        const raw = await storage.read();
        if (!raw) return;
        const parsed = JSON.parse(raw) as PersistedWalkQueue;
        if (parsed.scope === nextScope && Array.isArray(parsed.entries)) {
          let hadLegacyPayload = false;
          const normalized: WalkQueueEntry[] = [];
          for (const item of parsed.entries) {
            if (item && typeof item === 'object' && 'op' in item && item.op && 'walk' in (item.op as object)) {
              hadLegacyPayload = true;
            }
            const norm = normalizeEntry(item);
            if (norm) normalized.push(norm);
          }
          list = normalized;
          nextSeq = typeof parsed.nextSeq === 'number' && parsed.nextSeq > 0 ? parsed.nextSeq : list.length + 1;
          if (hadLegacyPayload) {
            await persist(list, nextSeq).catch(() => {});
          }
        }
      } catch {
        // Corrupt queue storage starts fresh rather than crashing startup.
      }
    },

    async enqueueUpsert(walk: Pick<WalkRecord, 'id' | 'source'>, syncedBefore = false): Promise<void> {
      if (walk.source !== 'app') return;
      if (!scope) throw new Error('No active account scope for walk queue');
      const op: WalkQueueOp = { kind: 'walk.upsert', id: walk.id };
      await change((current) => {
        const waiting = current.find((e) => e.op.id === walk.id);
        if (!waiting) return [...current, { seq: nextSeq++, op, queuedAt: Date.now(), syncedBefore }];
        const updated = { ...waiting, op, queuedAt: Date.now(), syncedBefore: waiting.syncedBefore || syncedBefore };
        return current.map((e) => (e === waiting ? updated : e));
      });
    },

    async enqueueDelete(id: string, deletedAt: number, syncedBefore = false): Promise<void> {
      if (!scope) throw new Error('No active account scope for walk queue');
      const op: WalkQueueOp = { kind: 'walk.delete', id, deletedAt };
      await change((current) => {
        const waiting = current.find((e) => e.op.id === id);
        if (!waiting) return [...current, { seq: nextSeq++, op, queuedAt: Date.now(), syncedBefore: true }];
        // Never reached the server: drop the unsent create/rename cleanly.
        if (waiting.op.kind === 'walk.upsert' && !waiting.syncedBefore && !syncedBefore) {
          return current.filter((e) => e !== waiting);
        }
        const updated = { ...waiting, op, queuedAt: Date.now(), syncedBefore: true };
        return current.map((e) => (e === waiting ? updated : e));
      });
    },

    entries(): readonly WalkQueueEntry[] {
      return list;
    },

    pendingCount(): number {
      return list.length;
    },

    async drain(transport: WalkSyncTransport | null): Promise<{ sent: number; remaining: number }> {
      if (!transport || !scope || list.length === 0) {
        return { sent: 0, remaining: list.length };
      }
      if (draining) return draining;
      draining = (async () => {
        let sent = 0;
        const activeScope = scope;
        const tried = new Set<number>();
        while (scope === activeScope) {
          const next = list.find((e) => !tried.has(e.seq));
          if (!next) break;
          tried.add(next.seq);
          // An answer can get lost after the server saved the walk, so from here on it counts as there.
          const entry: WalkQueueEntry = next.syncedBefore ? next : { ...next, syncedBefore: true };
          try {
            if (entry !== next) await change((current) => current.map((e) => (e === next ? entry : e)));
            if (!list.includes(entry)) {
              // Changed or dropped a moment ago.
              tried.delete(next.seq);
              continue;
            }
            const { op } = entry;
            if (op.kind === 'walk.upsert') {
              // Null when the walk was removed here before it was sent.
              const walk = storage.loadWalk ? await storage.loadWalk(op.id) : null;
              if (scope !== activeScope) break;
              if (walk) {
                await transport.upsertWalk(walk);
                sent++;
                if (scope === activeScope) await storage.confirmed?.(op.id, walk.updatedAt);
              }
            } else {
              await transport.deleteWalk(op.id, op.deletedAt);
              sent++;
              if (scope === activeScope) await storage.confirmed?.(op.id, null);
            }
            if (scope !== activeScope) break;
            // A rename or delete that came in meanwhile replaced the entry and still has to go out.
            if (!list.includes(entry)) tried.delete(next.seq);
            await change((current) => (current.includes(entry) ? current.filter((e) => e !== entry) : current));
          } catch (error) {
            // Stop on network/server failure; retry on next drain.
            if (!(error instanceof WalkRefused)) break;
          }
        }
        return { sent, remaining: list.length };
      })().finally(() => {
        draining = null;
      });
      return draining;
    },
  };
}
