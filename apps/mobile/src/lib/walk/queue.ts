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
      const existingIndex = list.findIndex((e) => e.op.id === walk.id);
      let nextList: WalkQueueEntry[];
      let nextSeqVal = nextSeq;
      if (existingIndex >= 0) {
        const prev = list[existingIndex];
        nextList = list.map((e, i) =>
          i === existingIndex
            ? {
                ...e,
                op: { kind: 'walk.upsert', id: walk.id },
                queuedAt: Date.now(),
                syncedBefore: prev.syncedBefore || syncedBefore,
              }
            : e,
        );
      } else {
        nextList = [
          ...list,
          {
            seq: nextSeqVal++,
            op: { kind: 'walk.upsert', id: walk.id },
            queuedAt: Date.now(),
            syncedBefore,
          },
        ];
      }
      await persist(nextList, nextSeqVal);
      list = nextList;
      nextSeq = nextSeqVal;
    },

    async enqueueDelete(id: string, deletedAt: number, syncedBefore = false): Promise<void> {
      if (!scope) throw new Error('No active account scope for walk queue');
      const existingIndex = list.findIndex((e) => e.op.id === id);
      let nextList: WalkQueueEntry[];
      let nextSeqVal = nextSeq;
      if (existingIndex >= 0) {
        const prev = list[existingIndex];
        if (prev.op.kind === 'walk.upsert' && !prev.syncedBefore && !syncedBefore) {
          // Never reached the server: drop the unsent create/rename cleanly.
          nextList = list.filter((_, i) => i !== existingIndex);
        } else {
          nextList = list.map((e, i) =>
            i === existingIndex
              ? { ...e, op: { kind: 'walk.delete', id, deletedAt }, queuedAt: Date.now(), syncedBefore: true }
              : e,
          );
        }
      } else {
        nextList = [
          ...list,
          {
            seq: nextSeqVal++,
            op: { kind: 'walk.delete', id, deletedAt },
            queuedAt: Date.now(),
            syncedBefore: true,
          },
        ];
      }
      await persist(nextList, nextSeqVal);
      list = nextList;
      nextSeq = nextSeqVal;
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
              const serialized = storage.loadWalk ? await storage.loadWalk(head.op.id) : null;
              if (!serialized) {
                // Walk was removed locally before drain; drop stale upsert.
                const nextList = list.slice(1);
                await persist(nextList, nextSeq);
                list = nextList;
                continue;
              }
              await transport.upsertWalk(serialized);
            } else {
              await transport.deleteWalk(head.op.id, head.op.deletedAt);
            }
            if (scope !== activeScope) break;
            const nextList = list.slice(1);
            await persist(nextList, nextSeq);
            list = nextList;
            sent++;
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
