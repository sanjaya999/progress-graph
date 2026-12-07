/** Where typed weights meet kilograms: unit changes and the sets to save. */
import { toKg } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';

import type { OutboxWorkoutSet } from '../../lib/outbox';
import { parseDecimal, parseRow } from './draft';
import type { WorkoutDraft } from './draft';
import { weightNumber } from './shared';

/** Rewrites typed weights after the unit changed between sessions. */
export function convertDraft(draft: WorkoutDraft, unit: WeightUnit): WorkoutDraft {
  if (draft.unit === unit) return draft;
  const convert = (weight: string) => {
    const value = parseDecimal(weight);
    return value === null ? weight : weightNumber(toKg(value, draft.unit), unit);
  };
  return {
    ...draft,
    unit,
    blocks: draft.blocks.map((block) => ({
      ...block,
      sets: block.sets.map((set) => ({ ...set, weight: convert(set.weight) })),
    })),
  };
}

/**
 * The sets to save: every ticked or typed row, numbered through the session as
 * the server would. Untouched rows are skipped. Throws a message for the user
 * when a row is incomplete or out of range.
 */
export function draftSets(draft: WorkoutDraft): Array<Omit<OutboxWorkoutSet, 'id'>> {
  const rows = draft.blocks.flatMap((block) =>
    block.sets.flatMap((set, index) => {
      if (!set.done && !set.weight.trim() && !set.reps.trim() && !set.rpe.trim()) return [];
      const parsed = parseRow(set, block.equipment === 'bodyweight', (typed) => toKg(typed, draft.unit));
      if ('error' in parsed) throw new Error(`${block.name}, set ${index + 1}: ${parsed.error}.`);
      return [
        {
          exerciseId: block.exerciseId,
          exerciseName: block.name,
          muscleGroup: block.muscleGroup,
          equipment: block.equipment,
          ...parsed,
          isWarmup: set.warmup,
        },
      ];
    }),
  );
  return rows.map((row, index) => ({ ...row, setNumber: index + 1 }));
}
