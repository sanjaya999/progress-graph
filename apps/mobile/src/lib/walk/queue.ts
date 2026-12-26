/**
 * Local sync queue for finished app-recorded walks (new, renamed, deleted).
 * Follows the same pattern as `src/lib/outbox.ts`, kept behind a single
 * `WalkSyncTransport` interface so the server API can be plugged in later
 * without changing any caller.
 *
 * Rules:
 * - Only finished walks with `source === 'app'` are ever queued.
 * - Walks being recorded, Health Connect walks, and daily steps are never queued.
 * - Renaming an unsent walk folds into its queued upsert with the latest `updatedAt`.
 * - Deleting a walk keeps a tombstone (`walk.delete`) until the server confirms it,
 *   unless the walk was created locally and never synced yet (in which case the
 *   unsent upsert is dropped cleanly).
 */
import { serializeWalk } from './codec.ts';
import type { SerializedWalkV1, WalkRecord } from './types.ts';

export type WalkQueueOp =
  | { kind: 'walk.upsert'; id: string; walk: SerializedWalkV1 }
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
}

/** Network adapter to be implemented once the server API lands. */
export interface WalkSyncTransport {
  upsertWalk(walk: SerializedWalkV1): Promise<void>;
  deleteWalk(id: string, deletedAt: number): Promise<void>;
}

interface PersistedWalkQueue {
  scope: string | null;
  nextSeq: number;
  entries: WalkQueueEntry[];
}

export interface WalkQueue {
  attach(scope: string | null): Promise<void>;
  enqueueUpsert(walk: WalkRecord, syncedBefore?: boolean): Promise<void>;
  enqueueDelete(id: string, deletedAt: number, syncedBefore?: boolean): Promise<void>;
  entries(): readonly WalkQueueEntry[];
  pendingCount(): number;
  /** Drains queued ops in order through `transport`. No-op if transport is null. */
  drain(transport: WalkSyncTransport | null): Promise<{ sent: number; remaining: number }>;
}

export function createWalkQueue(storage: WalkQueueStorage): WalkQueue {
  let scope: string | null = null;
  let nextSeq = 1;
  let list: WalkQueueEntry[] = [];
  let draining: Promise<{ sent: number; remaining: number }> | null = null;

  async function persist(): Promise<void> {
    if (!scope) return;
    const payload: PersistedWalkQueue = { scope, nextSeq, entries: list };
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
          list = parsed.entries;
          nextSeq = typeof parsed.nextSeq === 'number' && parsed.nextSeq > 0 ? parsed.nextSeq : list.length + 1;
        }
      } catch {
        // Corrupt queue storage starts fresh rather than crashing startup.
      }
    },

    async enqueueUpsert(walk: WalkRecord, syncedBefore = false): Promise<void> {
      if (walk.source !== 'app') return;
      if (!scope) return;
      const serialized = serializeWalk(walk);
      const existingIndex = list.findIndex((e) => e.op.id === walk.id);
      if (existingIndex >= 0) {
        const prev = list[existingIndex];
        list = list.map((e, i) =>
          i === existingIndex
            ? {
                ...e,
                op: { kind: 'walk.upsert', id: walk.id, walk: serialized },
                queuedAt: Date.now(),
                syncedBefore: prev.syncedBefore || syncedBefore,
              }
            : e,
        );
      } else {
        list = [
          ...list,
          {
            seq: nextSeq++,
            op: { kind: 'walk.upsert', id: walk.id, walk: serialized },
            queuedAt: Date.now(),
            syncedBefore,
          },
        ];
      }
      await persist();
    },

    async enqueueDelete(id: string, deletedAt: number, syncedBefore = false): Promise<void> {
      if (!scope) return;
      const existingIndex = list.findIndex((e) => e.op.id === id);
      if (existingIndex >= 0) {
        const prev = list[existingIndex];
        if (prev.op.kind === 'walk.upsert' && !prev.syncedBefore && !syncedBefore) {
          // Never reached the server: drop the unsent create/rename cleanly.
          list = list.filter((_, i) => i !== existingIndex);
          await persist();
          return;
        }
        list = list.map((e, i) =>
          i === existingIndex
            ? { ...e, op: { kind: 'walk.delete', id, deletedAt }, queuedAt: Date.now(), syncedBefore: true }
            : e,
        );
      } else {
        list = [
          ...list,
          {
            seq: nextSeq++,
            op: { kind: 'walk.delete', id, deletedAt },
            queuedAt: Date.now(),
            syncedBefore: true,
          },
        ];
      }
      await persist();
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
        while (list.length > 0 && scope === activeScope) {
          const head = list[0];
          try {
            if (head.op.kind === 'walk.upsert') {
              await transport.upsertWalk(head.op.walk);
            } else {
              await transport.deleteWalk(head.op.id, head.op.deletedAt);
            }
            if (scope !== activeScope) break;
            list = list.slice(1);
            sent++;
            await persist();
          } catch {
            // Stop on network/server failure; retry on next drain.
            break;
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
