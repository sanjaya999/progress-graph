/**
 * The workout clock: elapsed time from the first ticked set, and the rest
 * countdown each tick starts. Pure, so the logger, the live notification and
 * the tests share one set of rules. Type-only imports keep it loadable by the
 * node test runner.
 */
import type { PreviousExerciseSets, WeightUnit } from '@progress-graph/core';

import type { LiveWorkoutState } from '../../../modules/workout-live';
import type { DraftBlock, DraftSet, WorkoutDraft } from './draft';
import type { PreviousSet } from './SetRow';

export const REST_PRESETS = [60, 90, 120, 180] as const;
export const DEFAULT_REST_SECONDS = 90;
/** What −15 s and +15 s move the countdown by. */
export const REST_STEP_MS = 15_000;

/** A stored or typed rest length; anything else falls back to the default. */
export function parseRestSeconds(raw: unknown): number {
  return REST_PRESETS.find((seconds) => seconds === raw) ?? DEFAULT_REST_SECONDS;
}

export interface RestPeriod {
  /** The set whose tick started it; un-ticking that set cancels it. */
  setKey: string;
  /** Epoch ms when the countdown reaches zero. Skipping moves it to now. */
  endsAt: number;
  /** The full length including adjustments, for the progress bar. */
  totalMs: number;
}

export interface WorkoutClock {
  /** Epoch ms of the first set ticked done; null until then. */
  startedAt: number | null;
  /** The latest rest. It stays after running out; `restLeft` says whether it is running. */
  rest: RestPeriod | null;
}

export const IDLE_CLOCK: WorkoutClock = { startedAt: null, rest: null };

export type ClockEvent =
  | { type: 'setDone'; setKey: string; at: number; restMs: number }
  | { type: 'setUndone'; setKey: string }
  | { type: 'adjust'; byMs: number; at: number }
  | { type: 'skip'; at: number }
  /** The notification's buttons changed this rest while the app wasn't looking. */
  | { type: 'synced'; rest: { setKey: string; endsAt: number } | null };

export function restLeft(clock: WorkoutClock, now: number): number {
  return clock.rest ? Math.max(0, clock.rest.endsAt - now) : 0;
}

function moveEnd(rest: RestPeriod, endsAt: number): RestPeriod {
  return { ...rest, endsAt, totalMs: Math.max(0, rest.totalMs + endsAt - rest.endsAt) };
}

export function stepClock(clock: WorkoutClock, event: ClockEvent): WorkoutClock {
  const { rest } = clock;
  switch (event.type) {
    case 'setDone':
      return {
        startedAt: clock.startedAt ?? event.at,
        rest: { setKey: event.setKey, endsAt: event.at + event.restMs, totalMs: event.restMs },
      };
    case 'setUndone':
      return rest?.setKey === event.setKey ? { ...clock, rest: null } : clock;
    case 'adjust':
      if (!rest || restLeft(clock, event.at) === 0) return clock;
      return { ...clock, rest: moveEnd(rest, Math.max(event.at, rest.endsAt + event.byMs)) };
    case 'skip':
      if (!rest || restLeft(clock, event.at) === 0) return clock;
      return { ...clock, rest: moveEnd(rest, event.at) };
    case 'synced':
      // A rest the native side never saw is newer than its copy, so it stands.
      if (!rest || event.rest?.setKey !== rest.setKey || event.rest.endsAt === rest.endsAt) return clock;
      return { ...clock, rest: moveEnd(rest, event.rest.endsAt) };
  }
}

/** `m:ss`, or `h:mm:ss` from an hour. Rounds up, so a countdown shows 0:00 only at the end. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/**
 * The duration to save, in minutes as typed. A typed value always wins. An
 * empty field takes the elapsed time, at least one minute, unless the clock
 * ran past a day and is clearly stale.
 */
export function savedDuration(typed: string, clock: WorkoutClock, now: number): string {
  if (typed.trim() || clock.startedAt === null) return typed;
  const minutes = Math.max(1, Math.round((now - clock.startedAt) / 60_000));
  return minutes > 1440 ? typed : String(minutes);
}

export interface SetRowModel {
  set: DraftSet;
  /** Working-set number, or "W". */
  label: string;
  /** The matching set from the last session. */
  previous: PreviousSet | undefined;
}

/**
 * Pairs each row with last session's set: working sets match by position, and
 * warm-ups have none because history only keeps working sets.
 */
export function matchPrevious(block: DraftBlock, previous: Record<string, PreviousExerciseSets>): SetRowModel[] {
  let working = 0;
  return block.sets.map((set) => {
    if (set.warmup) return { set, label: 'W', previous: undefined };
    const match = previous[block.exerciseId]?.sets[working];
    working++;
    return { set, label: String(working), previous: match };
  });
}

/**
 * What a row holds once ticked: what was typed, else last session's set, else
 * the nearest done set above it of the same kind.
 */
export function prefill(
  rows: SetRowModel[],
  index: number,
  weightOf: (kg: number) => string,
): { weight: string; reps: string } {
  const row = rows[index];
  if (!row) return { weight: '', reps: '' };
  const above = rows
    .slice(0, index)
    .reverse()
    .find((r) => r.set.warmup === row.set.warmup && r.set.done)?.set;
  return {
    weight: row.set.weight || (row.previous ? weightOf(row.previous.weightKg) : (above?.weight ?? '')),
    reps: row.set.reps || (row.previous ? String(row.previous.reps) : (above?.reps ?? '')),
  };
}

export interface NextSet {
  exercise: string;
  /** "set 3", or "warm-up". */
  label: string;
  weight: string;
  reps: string;
}

/**
 * The first open set after `afterSetKey` in the order the logger lists them,
 * wrapping to the top for sets skipped earlier. Null once every set is done.
 */
export function nextSet(
  draft: WorkoutDraft,
  afterSetKey: string,
  previous: Record<string, PreviousExerciseSets>,
  weightOf: (kg: number) => string,
): NextSet | null {
  const order = draft.blocks.flatMap((block) => {
    const rows = matchPrevious(block, previous);
    return rows.map((row, index) => ({ block, rows, row, index }));
  });
  const from = order.findIndex((entry) => entry.row.set.key === afterSetKey) + 1;
  const open = [...order.slice(from), ...order.slice(0, from)].find((entry) => !entry.row.set.done);
  if (!open) return null;
  const { weight, reps } = prefill(open.rows, open.index, weightOf);
  return {
    exercise: open.block.name,
    label: open.row.set.warmup ? 'warm-up' : `set ${open.row.label}`,
    weight,
    reps,
  };
}

/** "80 kg × 8", "8 reps" for an unloaded set, or "" when nothing is known yet. */
export function loadText(next: NextSet, unit: WeightUnit): string {
  if (next.weight && next.reps) return `${next.weight} ${unit} × ${next.reps}`;
  if (next.reps) return `${next.reps} ${next.reps === '1' ? 'rep' : 'reps'}`;
  return next.weight ? `${next.weight} ${unit}` : '';
}

/** "Next: Bench press · set 3 · 80 kg × 8", or "All sets done". */
export function nextText(next: NextSet | null, unit: WeightUnit): string {
  if (!next) return 'All sets done';
  return ['Next: ' + next.exercise, next.label, loadText(next, unit)].filter(Boolean).join(' · ');
}

export function doneCount(draft: WorkoutDraft): number {
  return draft.blocks.reduce((sum, block) => sum + block.sets.filter((set) => set.done).length, 0);
}

/** What the live notification shows; null until the first set is ticked. */
export function liveState(
  draft: WorkoutDraft,
  clock: WorkoutClock,
  next: NextSet | null,
  url: string,
): LiveWorkoutState | null {
  if (clock.startedAt === null) return null;
  const done = doneCount(draft);
  const { rest } = clock;
  return {
    title: draft.title.trim() || 'Workout',
    startedAt: clock.startedAt,
    summary: `${done} ${done === 1 ? 'set' : 'sets'} done`,
    url,
    rest: rest && {
      setKey: rest.setKey,
      endsAt: rest.endsAt,
      text: nextText(next, draft.unit),
      alertTitle: next ? `Rest over: ${next.exercise} ${next.label}` : 'Rest over',
      alertText: next ? loadText(next, draft.unit) : 'All sets done',
    },
  };
}
