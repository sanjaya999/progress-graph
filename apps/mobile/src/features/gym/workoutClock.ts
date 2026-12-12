/**
 * The workout clock: elapsed time from the first ticked set, and the rest
 * countdown each tick starts. Pure, so the logger, the live notification and
 * the tests share one set of rules. Type-only imports keep it loadable by the
 * node test runner.
 */
import type { PreviousExerciseSets, WeightUnit } from '@progress-graph/core';

import type { LiveRest, LiveWorkoutState } from '../../../modules/workout-live';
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
  /** The set whose tick started it; un-ticking that set cancels it. The notification's Rest button uses "notification". */
  setKey: string;
  /** Epoch ms when the countdown reaches zero. Skipping moves it to now. */
  endsAt: number;
  /** The full length including adjustments, for the progress bar. */
  totalMs: number;
}

/** When the rest began. Adjusting and skipping move the end and the length together, so this never changes. */
export function restStart(rest: RestPeriod): number {
  return rest.endsAt - rest.totalMs;
}

export interface WorkoutClock {
  /** Epoch ms of the first set ticked done, or of the first rest the notification started; null until then. */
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
  /** The notification's buttons started or changed a rest while the app wasn't looking. */
  | { type: 'synced'; rest: LiveRest | null };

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
    case 'synced': {
      const native = event.rest;
      if (!native) return clock;
      // The same rest: take its +15 s or Stop.
      if (rest && native.setKey === rest.setKey && native.startedAt === restStart(rest)) {
        return native.endsAt === rest.endsAt ? clock : { ...clock, rest: moveEnd(rest, native.endsAt) };
      }
      // An older rest is a copy the app already replaced, so the app's stands.
      if (rest && native.startedAt <= restStart(rest)) return clock;
      // Rest or Reset in the notification began a newer one.
      return {
        startedAt: clock.startedAt ?? native.startedAt,
        rest: { setKey: native.setKey, endsAt: native.endsAt, totalMs: Math.max(0, native.endsAt - native.startedAt) },
      };
    }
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
 * Pairs each row with last session's set: working sets and warm-ups each match
 * by their own position.
 */
export function matchPrevious(block: DraftBlock, previous: Record<string, PreviousExerciseSets>): SetRowModel[] {
  let working = 0;
  let warmup = 0;
  return block.sets.map((set) => {
    if (set.warmup) {
      const match = previous[block.exerciseId]?.warmups?.[warmup];
      warmup++;
      return { set, label: 'W', previous: match };
    }
    const match = previous[block.exerciseId]?.sets[working];
    working++;
    return { set, label: String(working), previous: match };
  });
}

/**
 * The values a row's inputs show as placeholders, matching what ticking an
 * empty row will save: last session's set, else the nearest done set above it
 * of the same kind.
 */
export function rowPlaceholder(
  rows: SetRowModel[],
  index: number,
  weightOf: (kg: number) => string,
): { weight?: string; reps?: string } {
  const row = rows[index];
  if (!row) return {};
  if (row.previous) {
    return { weight: weightOf(row.previous.weightKg), reps: String(row.previous.reps) };
  }
  const above = rows
    .slice(0, index)
    .reverse()
    .find((r) => r.set.warmup === row.set.warmup && r.set.done)?.set;
  if (!above) return {};
  return {
    ...(above.weight ? { weight: above.weight } : {}),
    ...(above.reps ? { reps: above.reps } : {}),
  };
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
  /** The logger block the set is in. */
  blockKey: string;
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
    blockKey: open.block.key,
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

/** The most exercises the expanded notification lists before folding the rest into "+N more". */
export const LIVE_MAX_LINES = 8;

/**
 * One line per exercise in logger order, e.g. "✓ Lat pulldown 4/4",
 * "▶ Seated cable row 1/3" for the one `currentBlockKey` names, and
 * "   Face pull 0/3". A long list keeps a window around the current exercise.
 */
export function liveLines(draft: WorkoutDraft, currentBlockKey: string | null): string[] {
  const lines = draft.blocks.map((block) => {
    const done = block.sets.filter((set) => set.done).length;
    const mark = block.key === currentBlockKey ? '▶' : done === block.sets.length && done > 0 ? '✓' : '\u2003';
    return `${mark} ${block.name} ${done}/${block.sets.length}`;
  });
  if (lines.length <= LIVE_MAX_LINES) return lines;
  const shown = LIVE_MAX_LINES - 1;
  const current = draft.blocks.findIndex((block) => block.key === currentBlockKey);
  const from = Math.max(0, Math.min(current - 1, lines.length - shown));
  return [...lines.slice(from, from + shown), `+${lines.length - shown} more`];
}

/** What the live notification shows; null until the logger has an exercise. */
export function liveState(
  draft: WorkoutDraft,
  clock: WorkoutClock,
  next: NextSet | null,
  url: string,
  restMs: number,
  restSound: boolean,
): LiveWorkoutState | null {
  if (draft.blocks.length === 0) return null;
  const done = doneCount(draft);
  const { rest } = clock;
  return {
    title: draft.title.trim() || 'Workout',
    startedAt: clock.startedAt,
    summary: `${done} ${done === 1 ? 'set' : 'sets'} done`,
    lines: liveLines(draft, next?.blockKey ?? null),
    url,
    restMs,
    restSound,
    next: {
      text: nextText(next, draft.unit),
      alertTitle: next ? `Rest over: ${next.exercise} ${next.label}` : 'Rest over',
      alertText: next ? loadText(next, draft.unit) : 'All sets done',
    },
    rest: rest && { setKey: rest.setKey, startedAt: restStart(rest), endsAt: rest.endsAt },
  };
}
