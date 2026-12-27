/**
 * Writes made on the device wait here until the server has them. The queue is
 * persisted before a tap counts as saved and drained strictly in order, one
 * request at a time. Every operation is safe to replay: creates carry a client
 * UUID, deletes treat "already gone" as done, workout updates replace the whole
 * workout, and the rest are upserts keyed by date or goal period.
 */
import type { EquipmentType, MealType, MuscleGroup, NoteField, RecordedCheckInStatus } from '@progress-graph/core';

import type { ApiClient, TaskInput } from './api';

export interface OutboxWorkoutSet {
  id: string;
  exerciseId: string;
  exerciseName: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  setNumber: number;
  weightKg: number;
  reps: number;
  rpe?: number | null;
  isWarmup: boolean;
}

export interface OutboxWorkout {
  id: string;
  title: string;
  dateKey: string;
  durationMin?: number | null;
  notes?: string | null;
  /** Left out by builds that predate variations, so older queued ops still replay. */
  variationId?: string | null;
  sets: OutboxWorkoutSet[];
}

/** Dates and periods are fixed when the user taps, not when the op is sent. */
export type OutboxOp =
  | { kind: 'checkin.upsert'; goalId: string; periodKey: string; status: RecordedCheckInStatus; note?: string; autoDate?: string }
  | { kind: 'checkin.delete'; goalId: string; periodKey: string }
  | { kind: 'water.add'; id: string; dateKey: string; amountMl: number }
  /** Undoes the `water.add` with the same id. */
  | { kind: 'water.remove'; id: string; dateKey: string; amountMl: number }
  | {
      kind: 'nutrition.add';
      id: string;
      dateKey: string;
      mealType: MealType;
      name: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      foodItemId?: string;
      servingLabel?: string;
    }
  /** Deletes a food log, including one whose `nutrition.add` is still queued. */
  | { kind: 'nutrition.remove'; id: string; dateKey: string; name: string }
  | { kind: 'weight.save'; dateKey: string; weightKg: number }
  /** `content` is the text; `field` says where it goes (the reflection when absent, as queued by older builds). */
  | { kind: 'note.save'; dateKey: string; content: string; field?: NoteField }
  | ({ kind: 'workout.create' } & OutboxWorkout)
  /** Replaces a saved workout whole, as when it is continued. Folds into its own unsent `workout.create`. */
  | ({ kind: 'workout.update' } & OutboxWorkout)
  /** Deletes a workout, as when every set of today's is unticked. Drops its own unsent `workout.create`. */
  | { kind: 'workout.delete'; id: string; title: string; dateKey: string }
  | ({ kind: 'task.create'; id: string } & TaskInput)
  /** Sends only what changed. `label` names the task in the sync notice. */
  | { kind: 'task.update'; id: string; label: string; changes: Partial<TaskInput> }
  /** Drops its own unsent `task.create`. */
  | { kind: 'task.delete'; id: string; label: string };

export interface OutboxEntry {
  seq: number;
  op: OutboxOp;
  queuedAt: number;
  /** Set when the server refused the op. It waits for Retry or Discard. */
  blocked: { status: number; message: string } | null;
}

/** The account and server an outbox belongs to. */
export interface OutboxOwner {
  userId: string;
  apiUrl: string;
}

interface Persisted {
  owner: OutboxOwner | null;
  nextSeq: number;
  entries: OutboxEntry[];
}

export interface OutboxStatus {
  attached: boolean;
  /** Ops still to send, excluding blocked ones. */
  pending: number;
  blocked: readonly OutboxEntry[];
  syncing: boolean;
  /** The server rejected the session. Sending resumes when the same account signs in. */
  paused: boolean;
}

export type OutboxClient = {
  checkIns: Pick<ApiClient['checkIns'], 'upsert' | 'remove'>;
  nutrition: Pick<ApiClient['nutrition'], 'log' | 'removeLog' | 'logWater' | 'removeWater'>;
  weight: Pick<ApiClient['weight'], 'save'>;
  notes: Pick<ApiClient['notes'], 'save'>;
  gym: Pick<ApiClient['gym'], 'createWorkout' | 'updateWorkout' | 'removeWorkout'>;
  tasks: Pick<ApiClient['tasks'], 'create' | 'update' | 'remove'>;
};

export function deliver(op: OutboxOp, client: OutboxClient): Promise<unknown> {
  switch (op.kind) {
    case 'checkin.upsert':
      // The endpoint clears the note when it's omitted.
      return client.checkIns.upsert({ goalId: op.goalId, periodKey: op.periodKey, status: op.status, note: op.note });
    case 'checkin.delete':
      return client.checkIns.remove(op.goalId, op.periodKey);
    case 'water.add':
      return client.nutrition.logWater({ id: op.id, dateKey: op.dateKey, amountMl: op.amountMl });
    case 'water.remove':
      // A replay after a lost response finds the log already deleted.
      return client.nutrition.removeWater(op.id).catch((error: unknown) => {
        if (statusOf(error) !== 404) throw error;
      });
    case 'nutrition.add': {
      const { kind, ...body } = op;
      return client.nutrition.log(body);
    }
    case 'nutrition.remove':
      // A replay after a lost response finds the log already deleted.
      return client.nutrition.removeLog(op.id).catch((error: unknown) => {
        if (statusOf(error) !== 404) throw error;
      });
    case 'weight.save':
      return client.weight.save(op.dateKey, op.weightKg);
    case 'note.save':
      return client.notes.save(op.dateKey, op.content, op.field);
    case 'workout.create': {
      const { kind, ...body } = op;
      return client.gym.createWorkout(body);
    }
    case 'workout.update': {
      const { kind, id, ...body } = op;
      return client.gym.updateWorkout(id, body);
    }
    case 'workout.delete':
      // A replay after a lost response finds the workout already deleted.
      return client.gym.removeWorkout(op.id).catch((error: unknown) => {
        if (statusOf(error) !== 404) throw error;
      });
    case 'task.create': {
      const { kind, ...body } = op;
      return client.tasks.create(body);
    }
    case 'task.update':
      // Deleted on another device: there is nothing left to change.
      return client.tasks.update(op.id, op.changes).catch((error: unknown) => {
        if (statusOf(error) !== 404) throw error;
      });
    case 'task.delete':
      // A replay after a lost response finds the task already deleted.
      return client.tasks.remove(op.id).catch((error: unknown) => {
        if (statusOf(error) !== 404) throw error;
      });
  }
}

/** Ops with the same key replace each other: only the latest state is sent. */
export function coalesceKey(op: OutboxOp): string | null {
  switch (op.kind) {
    case 'checkin.upsert':
    case 'checkin.delete':
      return `checkin:${op.goalId}:${op.periodKey}`;
    case 'weight.save':
      return `weight:${op.dateKey}`;
    case 'note.save':
      return `note:${op.dateKey}:${op.field ?? 'content'}`;
    case 'workout.update':
    case 'workout.delete':
      return `workout:${op.id}`;
    case 'task.update':
    case 'task.delete':
      return `task:${op.id}`;
    default:
      return null;
  }
}

/** Whether `op` undoes `queued`, so an unsent `queued` can be dropped instead of sending both. */
export function undoes(op: OutboxOp, queued: OutboxOp): boolean {
  return (
    ((op.kind === 'water.remove' && queued.kind === 'water.add') ||
      (op.kind === 'nutrition.remove' && queued.kind === 'nutrition.add') ||
      (op.kind === 'workout.delete' && queued.kind === 'workout.create') ||
      (op.kind === 'task.delete' && queued.kind === 'task.create')) &&
    queued.id === op.id
  );
}

/**
 * `op` merged into a queued op that no request has carried yet, so one request
 * sends both; null when they don't merge. A continued workout whose create is
 * still waiting is created with its latest sets instead of patched after.
 */
export function foldInto(op: OutboxOp, queued: OutboxOp): OutboxOp | null {
  if (op.kind === 'task.update' && queued.kind === 'task.create' && queued.id === op.id) return { ...queued, ...op.changes };
  if (op.kind !== 'workout.update' || queued.kind !== 'workout.create' || queued.id !== op.id) return null;
  const { kind, ...workout } = op;
  return { ...queued, ...workout };
}

/** `op` with the changes of the queued op it takes the place of, so a tick never drops an unsent rename. */
export function carryOver(op: OutboxOp, replaced: OutboxOp): OutboxOp {
  if (op.kind !== 'task.update' || replaced.kind !== 'task.update') return op;
  return { ...op, changes: { ...replaced.changes, ...op.changes } };
}

export type FailureAction = 'retry' | 'pause' | 'block';

/** `status` is the HTTP status, or 0 when the server could not be reached. */
export function classifyFailure(status: number): FailureAction {
  if (status === 401) return 'pause';
  if (status === 0 || status === 408 || status === 429 || status >= 500) return 'retry';
  return 'block';
}

export interface OutboxDeps {
  storage: { read(): Promise<string | null>; write(value: string): Promise<void> };
  send(op: OutboxOp): Promise<unknown>;
  /** Runs `task` after `delayMs`. Returns a cancel function. */
  schedule(delayMs: number, task: () => void): () => void;
  /** Called after the queue changed on the server's word: ops delivered, blocked or discarded. */
  onSettled?(ops: readonly OutboxOp[]): void;
  now?(): number;
}

const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 5 * 60_000;
/** Consecutive server errors on one op before it is blocked rather than retried. */
const SERVER_FAILURE_LIMIT = 5;

const EMPTY: Persisted = { owner: null, nextSeq: 1, entries: [] };

const sameOwner = (a: OutboxOwner | null, b: OutboxOwner) => a?.userId === b.userId && a.apiUrl === b.apiUrl;

function statusOf(error: unknown): number {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : -1;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong';
}

export function createOutbox(deps: OutboxDeps) {
  const now = deps.now ?? Date.now;
  let state: Persisted = EMPTY;
  let loaded: Promise<void> | null = null;
  let writes: Promise<unknown> = Promise.resolve();
  let owner: OutboxOwner | null = null;
  let paused = false;
  let syncing = false;
  /** The entry being sent right now. */
  let sendingSeq: number | null = null;
  /** Entries queued by this app session that no request has carried yet. */
  const unsent = new Set<number>();
  let draining: Promise<void> | null = null;
  /** Calls to `enqueue` whose op is not on disk yet. */
  let enqueuing = 0;
  let drainAgain = false;
  let retryDelay = 0;
  let cancelRetry: (() => void) | null = null;
  let serverFailures = { seq: 0, count: 0 };
  const listeners = new Set<() => void>();
  let status = computeStatus();

  function computeStatus(): OutboxStatus {
    const blocked = state.entries.filter((entry) => entry.blocked);
    return {
      attached: owner !== null,
      pending: state.entries.length - blocked.length,
      blocked,
      syncing,
      paused,
    };
  }

  function emit() {
    status = computeStatus();
    listeners.forEach((listener) => listener());
  }

  function load(): Promise<void> {
    loaded ??= deps.storage.read().then(
      (raw) => {
        if (!raw) return;
        try {
          const stored = JSON.parse(raw) as Partial<Persisted> | null;
          if (stored && Array.isArray(stored.entries) && typeof stored.nextSeq === 'number') {
            state = { owner: stored.owner ?? null, nextSeq: stored.nextSeq, entries: stored.entries };
          }
        } catch {
          // Unreadable data can't be replayed; start clean.
        }
      },
      (error) => {
        // Never overwrite a queue that couldn't be read.
        loaded = null;
        throw error;
      },
    );
    return loaded;
  }

  /** Persists a change before it takes effect; rejects if storage fails. */
  function commit(change: (current: Persisted) => Persisted): Promise<void> {
    const run = writes.then(async () => {
      await load();
      const next = change(state);
      if (next === state) return;
      await deps.storage.write(JSON.stringify(next));
      state = next;
      emit();
    });
    writes = run.catch(() => undefined);
    return run;
  }

  const remove = (seqs: ReadonlySet<number>) =>
    commit((current) =>
      current.entries.some((entry) => seqs.has(entry.seq))
        ? { ...current, entries: current.entries.filter((entry) => !seqs.has(entry.seq)) }
        : current,
    );

  const block = (seq: number, failure: { status: number; message: string }) =>
    commit((current) =>
      current.entries.some((entry) => entry.seq === seq)
        ? {
            ...current,
            entries: current.entries.map((entry) => (entry.seq === seq ? { ...entry, blocked: failure } : entry)),
          }
        : current,
    );

  function scheduleRetry() {
    retryDelay = retryDelay ? Math.min(retryDelay * 2, RETRY_MAX_MS) : RETRY_BASE_MS;
    cancelRetry?.();
    cancelRetry = deps.schedule(retryDelay, () => {
      cancelRetry = null;
      void drain();
    });
  }

  /** One pass over the queue. Resolves 'empty' when nothing is left to send now. */
  async function pass(settled: OutboxOp[]): Promise<'empty' | 'stopped'> {
    for (;;) {
      // Pick only once no commit is pending, so an undo can't drop an entry that is being sent.
      let settledWrites: Promise<unknown>;
      do {
        settledWrites = writes;
        await settledWrites;
      } while (settledWrites !== writes);
      if (!owner || paused) return 'stopped';
      const entry = state.entries.find((candidate) => !candidate.blocked);
      if (!entry) return 'empty';
      if (!syncing) {
        syncing = true;
        emit();
      }
      sendingSeq = entry.seq;
      unsent.delete(entry.seq);
      try {
        await deps.send(entry.op);
        sendingSeq = null;
      } catch (error) {
        // Settled either way: an undo from here on is sent after this op, never dropped mid-request.
        sendingSeq = null;
        const code = statusOf(error);
        const action = classifyFailure(code);
        if (action === 'pause') {
          paused = true;
          return 'stopped';
        }
        if (action === 'retry') {
          const repeated = code !== 0 && serverFailures.seq === entry.seq;
          serverFailures = { seq: entry.seq, count: code === 0 ? 0 : repeated ? serverFailures.count + 1 : 1 };
          if (serverFailures.count < SERVER_FAILURE_LIMIT) {
            scheduleRetry();
            return 'stopped';
          }
        }
        await block(entry.seq, { status: code, message: messageOf(error) });
        settled.push(entry.op);
        continue;
      }
      retryDelay = 0;
      cancelRetry?.();
      cancelRetry = null;
      await remove(new Set([entry.seq]));
      settled.push(entry.op);
    }
  }

  /** Sends queued ops in order. Concurrent calls share one run. */
  function drain(): Promise<void> {
    if (draining) {
      drainAgain = true;
      return draining;
    }
    draining = (async () => {
      const settled: OutboxOp[] = [];
      try {
        let outcome: 'empty' | 'stopped';
        do {
          drainAgain = false;
          outcome = await pass(settled);
        } while (drainAgain && outcome === 'empty');
      } catch {
        // Storage failed while recording a result; the op is replayed later.
        scheduleRetry();
      } finally {
        draining = null;
        syncing = false;
        emit();
      }
      if (settled.length) deps.onSettled?.(settled);
    })();
    return draining;
  }

  return {
    getStatus: (): OutboxStatus => status,

    /**
     * Whether a write is queued or still being stored, so the server may not have
     * it yet. Unlike `pending`, it counts an `enqueue` from the moment it is called.
     */
    hasUnsentWrites: (): boolean => enqueuing > 0 || status.pending > 0,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /**
     * Starts sending for this account. Another account's or server's queue is
     * deleted; the same account's queue resumes, including after a 401.
     */
    async attach(next: OutboxOwner): Promise<void> {
      await commit((current) =>
        sameOwner(current.owner, next) ? current : { owner: next, nextSeq: current.nextSeq, entries: [] },
      );
      owner = next;
      paused = false;
      emit();
      void drain();
    },

    /** Stops sending without touching the queue (sign-out). */
    detach(): void {
      owner = null;
      cancelRetry?.();
      cancelRetry = null;
      emit();
    },

    /**
     * Resolves once the op is on disk. Rejects if it could not be stored. An op
     * that undoes a queued one drops it: if no request has carried it yet, the
     * pair cancels out and nothing is sent.
     */
    async enqueue(op: OutboxOp): Promise<void> {
      const current = owner;
      if (!current) throw new Error('Sign in to save changes.');
      const key = coalesceKey(op);
      enqueuing++;
      try {
        await commit((stored) => {
          if (!sameOwner(stored.owner, current)) throw new Error('Sign in to save changes.');
          // Automatic writes only fill gaps. A pending manual tap or clear wins, even when blocked.
          if (op.kind === 'checkin.upsert' && op.autoDate && stored.entries.some((entry) => coalesceKey(entry.op) === key)) {
            return stored;
          }
          const folded = stored.entries.flatMap((entry) => {
            const merged = unsent.has(entry.seq) ? foldInto(op, entry.op) : null;
            return merged ? [{ ...entry, op: merged }] : [];
          })[0];
          if (folded) {
            return { ...stored, entries: stored.entries.map((entry) => (entry.seq === folded.seq ? folded : entry)) };
          }
          const undone = stored.entries.find((entry) => entry.seq !== sendingSeq && undoes(op, entry.op));
          const replaces = (entry: OutboxEntry) => Boolean(key) && coalesceKey(entry.op) === key;
          const kept = stored.entries.filter((entry) => entry !== undone && !replaces(entry));
          const latest = stored.entries.filter(replaces).reduceRight((next, entry) => carryOver(next, entry.op), op);
          if (undone && unsent.has(undone.seq)) return { ...stored, entries: kept };
          // Marked before the entry is visible to `pass`. A failed write leaves the seq to be reused.
          unsent.add(stored.nextSeq);
          const entry: OutboxEntry = { seq: stored.nextSeq, op: latest, queuedAt: now(), blocked: null };
          return { ...stored, nextSeq: stored.nextSeq + 1, entries: [...kept, entry] };
        });
      } finally {
        enqueuing--;
      }
      void drain();
    },

    drain,

    /** Sends blocked ops again and retries now rather than on backoff. */
    async retry(): Promise<void> {
      await commit((current) =>
        current.entries.some((entry) => entry.blocked)
          ? { ...current, entries: current.entries.map((entry) => ({ ...entry, blocked: null })) }
          : current,
      );
      retryDelay = 0;
      serverFailures = { seq: 0, count: 0 };
      await drain();
    },

    /** Drops every blocked op. */
    async discardBlocked(): Promise<void> {
      const dropped = state.entries.filter((entry) => entry.blocked);
      if (!dropped.length) return;
      await remove(new Set(dropped.map((entry) => entry.seq)));
      deps.onSettled?.(dropped.map((entry) => entry.op));
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
