/**
 * Today's training, built from what is saved rather than an in-memory draft:
 * the day's machines are the variation's plan plus anything already trained,
 * each row is ticked when today's workout holds that set, and every tick or
 * untick yields the whole new set list to save. Only typing not yet ticked and
 * the rest clock live on the device. Type-only imports keep this module
 * loadable by the node test runner.
 */
import type { PreviousExerciseSets, VariationExercise, WeightUnit } from '@progress-graph/core';

import type { ServerWorkout } from '../../lib/api';
import type { OutboxWorkoutSet } from '../../lib/outbox';
import type { DraftBlock, DraftSet, SetValues } from './draft';
// The extension lets the node test runner load it.
import { exercisesFromSets } from './variations.ts';
import type { WorkoutClock } from './workoutClock';

/** A set of today's workout. Ids and set numbers are assigned on each save. */
export type TodaySet = Omit<OutboxWorkoutSet, 'id' | 'setNumber'>;

/** Typed into a row and not saved yet. */
export type RowEdit = Partial<Pick<DraftSet, 'weight' | 'reps' | 'rpe'>>;

/** What the device keeps for today beyond the saved workout. */
export interface TodayLocal {
  userId: string;
  dateKey: string;
  /** The unit `edits` were typed in. */
  unit: WeightUnit;
  /** The split picked on a rest day; null follows the schedule. */
  split: string | null;
  /** The variation chip picked; null follows today's workout, else the split's default. */
  variationId: string | null;
  /** By row key. */
  edits: Record<string, RowEdit>;
  /** Rows added with "Add set", by machine. */
  extra: Record<string, number>;
  clock: WorkoutClock;
  /** Epoch ms when the user explicitly ended today's workout; cleared if another set is ticked. */
  endedAt?: number | null;
}

export function freshLocal(userId: string, dateKey: string, unit: WeightUnit): TodayLocal {
  return {
    userId,
    dateKey,
    unit,
    split: null,
    variationId: null,
    edits: {},
    extra: {},
    clock: { startedAt: null, rest: null },
    endedAt: null,
  };
}

/** Whether today's live notification should stay up: at least one set done, sets left, not ended, and active recently. */
export function isTodayLiveActive(
  done: number,
  hasNext: boolean,
  lastActive: number | null,
  endedAt: number | null | undefined,
  now: number,
  idleMs: number,
): boolean {
  if (endedAt != null) return false;
  return done > 0 && hasNext && lastActive !== null && now - lastActive < idleMs;
}

/** What storage held, when it is this account's today; typing in another unit is dropped. */
export function restoreLocal(stored: TodayLocal | null, userId: string, dateKey: string, unit: WeightUnit): TodayLocal {
  if (!stored || stored.userId !== userId || stored.dateKey !== dateKey || !stored.clock) return freshLocal(userId, dateKey, unit);
  return stored.unit === unit ? stored : { ...stored, unit, edits: {} };
}

/** Where a row sits: the `index`th warm-up or working set of a machine. */
export interface RowRef {
  exerciseId: string;
  warmup: boolean;
  index: number;
}

export function rowKey({ exerciseId, warmup, index }: RowRef): string {
  return `${warmup ? 'w' : 's'}${index}:${exerciseId}`;
}

export function rowRef(key: string): RowRef | null {
  const match = /^([ws])(\d+):(.+)$/.exec(key);
  return match ? { warmup: match[1] === 'w', index: Number(match[2]), exerciseId: match[3] } : null;
}

/** Today's workout's sets in the order they were saved. */
export function setsOf(workout: ServerWorkout | null): TodaySet[] {
  if (!workout) return [];
  return [...workout.sets]
    .sort((a, b) => a.setNumber - b.setNumber)
    .map(({ exerciseId, exerciseName, muscleGroup, equipment, weightKg, reps, rpe, isWarmup }) => ({
      exerciseId,
      exerciseName,
      muscleGroup,
      equipment,
      weightKg,
      reps,
      rpe: rpe ?? null,
      isWarmup,
    }));
}

/** The plan's machines in order, then any trained today that the plan doesn't list. */
export function todayMachines(plan: readonly VariationExercise[], sets: readonly TodaySet[]): VariationExercise[] {
  const planned = new Set(plan.map((machine) => machine.exerciseId));
  return [...plan, ...exercisesFromSets(sets).filter((machine) => !planned.has(machine.exerciseId))];
}

const ofKind = (sets: readonly TodaySet[], exerciseId: string, warmup: boolean) =>
  sets.filter((set) => set.exerciseId === exerciseId && set.isWarmup === warmup);

/**
 * One block per machine: its warm-ups, then its working sets. A machine shows
 * as many rows as it plans or was trained, whichever is more, plus any added.
 * The first rows of each kind are the saved sets, ticked.
 */
export function todayBlocks(
  machines: readonly VariationExercise[],
  sets: readonly TodaySet[],
  local: Pick<TodayLocal, 'edits' | 'extra'>,
  weightText: (kg: number) => string,
): DraftBlock[] {
  return machines.map((machine) => {
    const rows = (warmup: boolean, planned: number): DraftSet[] => {
      const saved = ofKind(sets, machine.exerciseId, warmup);
      return Array.from({ length: Math.max(planned, saved.length) }, (_, index) => {
        const key = rowKey({ exerciseId: machine.exerciseId, warmup, index });
        const set = saved[index];
        const typed = local.edits[key] ?? {};
        return {
          key,
          warmup,
          done: Boolean(set),
          weight: typed.weight ?? (set ? weightText(set.weightKg) : ''),
          reps: typed.reps ?? (set ? String(set.reps) : ''),
          rpe: typed.rpe ?? (set?.rpe == null ? '' : String(set.rpe)),
        };
      });
    };
    return {
      key: machine.exerciseId,
      exerciseId: machine.exerciseId,
      name: machine.exerciseName,
      muscleGroup: machine.muscleGroup,
      equipment: machine.equipment,
      sets: [...rows(true, machine.warmupSets), ...rows(false, machine.sets + (local.extra[machine.exerciseId] ?? 0))],
    };
  });
}

/** The machine's set at `ref`, if saved. */
function savedIndex(sets: readonly TodaySet[], ref: RowRef): number {
  let seen = -1;
  return sets.findIndex(
    (set) => set.exerciseId === ref.exerciseId && set.isWarmup === ref.warmup && ++seen === ref.index,
  );
}

/** Ticking saves the set after the machine's others of its kind, so rows stay filled from the top. */
export function tickSet(
  sets: readonly TodaySet[],
  machine: VariationExercise,
  warmup: boolean,
  values: SetValues,
): TodaySet[] {
  const { exerciseId, exerciseName, muscleGroup, equipment } = machine;
  return [...sets, { exerciseId, exerciseName, muscleGroup, equipment, ...values, isWarmup: warmup }];
}

/**
 * Re-indexes pending typed edits when ticking `ref` lands at `landingIndex`
 * (the first unticked slot of that machine and kind). Any unticked edits at
 * `landingIndex..ref.index - 1` shift down one row so they stay preserved and
 * never mask or overwrite the newly saved set.
 */
export function shiftEditsOnTick(
  edits: Record<string, RowEdit>,
  ref: RowRef,
  landingIndex: number,
): Record<string, RowEdit> {
  const next: Record<string, RowEdit> = {};
  for (const [key, value] of Object.entries(edits)) {
    const other = rowRef(key);
    if (!other || other.exerciseId !== ref.exerciseId || other.warmup !== ref.warmup) {
      next[key] = value;
      continue;
    }
    if (other.index === ref.index) continue;
    if (other.index >= landingIndex && other.index < ref.index) {
      next[rowKey({ ...other, index: other.index + 1 })] = value;
      continue;
    }
    next[key] = value;
  }
  return next;
}

/** Unticking deletes the set; the machine's later sets move up a row. */
export function untickSet(sets: readonly TodaySet[], ref: RowRef): TodaySet[] {
  const index = savedIndex(sets, ref);
  return index < 0 ? [...sets] : sets.filter((_, i) => i !== index);
}

export function editSet(sets: readonly TodaySet[], ref: RowRef, values: SetValues): TodaySet[] {
  const index = savedIndex(sets, ref);
  return sets.map((set, i) => (i === index ? { ...set, ...values } : set));
}

/** What a save sends: machine by machine in today's order, warm-ups first, numbered through the session. */
export function numberedSets(
  machines: readonly VariationExercise[],
  sets: readonly TodaySet[],
): Array<Omit<OutboxWorkoutSet, 'id'>> {
  const order = new Map(machines.map((machine, index) => [machine.exerciseId, index]));
  const rank = (set: TodaySet) => (order.get(set.exerciseId) ?? order.size) * 2 + (set.isWarmup ? 0 : 1);
  return sets
    .map((set, index) => ({ set, index }))
    .sort((a, b) => rank(a.set) - rank(b.set) || a.index - b.index)
    .map(({ set }, index) => ({ ...set, setNumber: index + 1 }));
}

/** Minutes from the first tick to now; null under a minute, or once it runs past a day and is clearly stale. */
export function tickDuration(startedAt: number | null, now: number): number | null {
  if (startedAt === null) return null;
  const minutes = Math.round((now - startedAt) / 60_000);
  return minutes >= 1 && minutes <= 1440 ? minutes : null;
}

/**
 * Last session's sets for each machine before today. Prefers this variation's
 * own history, falls back to any workout before today (so exiting and returning
 * mid-workout never drops placeholders when the server's `previousByExercise`
 * reflects today's saved sets), and keeps older server history for exercises
 * outside the recent workout window.
 */
export function previousForToday(
  workouts: readonly ServerWorkout[] | undefined,
  previousByExercise: Record<string, PreviousExerciseSets>,
  today: string,
  variationId: string | null,
  lastByExercise: (pool: readonly ServerWorkout[]) => Record<string, PreviousExerciseSets>,
): Record<string, PreviousExerciseSets> {
  const before = (workouts ?? []).filter((workout) => workout.dateKey < today);
  const server = Object.fromEntries(Object.entries(previousByExercise).filter(([, last]) => last.dateKey < today));
  const anyBefore = lastByExercise(before);
  const variationBefore = variationId
    ? lastByExercise(before.filter((workout) => workout.variationId === variationId))
    : {};
  return { ...server, ...anyBefore, ...variationBefore };
}

/** Last session's heaviest working set, the more reps breaking a tie. */
export function bestSet(previous: PreviousExerciseSets | undefined): { weightKg: number; reps: number } | null {
  let best: { weightKg: number; reps: number } | null = null;
  for (const set of previous?.sets ?? []) {
    if (!best || set.weightKg > best.weightKg || (set.weightKg === best.weightKg && set.reps > best.reps)) best = set;
  }
  return best;
}

export function move<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}
