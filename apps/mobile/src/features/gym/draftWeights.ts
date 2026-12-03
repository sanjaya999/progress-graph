/** Where typed weights meet kilograms: unit changes and the sets to save. */
import { toKg } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';

import type { OutboxWorkoutSet } from '../../lib/outbox';
import { parseDecimal } from './draft';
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
      const where = `${block.name}, set ${index + 1}`;
      const reps = parseDecimal(set.reps);
      if (reps === null || !Number.isInteger(reps) || reps < 1 || reps > 1000) {
        throw new Error(`${where}: enter whole reps from 1.`);
      }
      // Unloaded bodyweight movements may leave the weight empty.
      const typed = !set.weight.trim() && block.equipment === 'bodyweight' ? 0 : parseDecimal(set.weight);
      if (typed === null) throw new Error(`${where}: enter the weight.`);
      const weightKg = toKg(typed, draft.unit);
      if (weightKg > 2000) throw new Error(`${where}: that weight is too large.`);
      const rpe = parseDecimal(set.rpe);
      if (set.rpe.trim() && (rpe === null || rpe < 1 || rpe > 10 || !Number.isInteger(rpe * 2))) {
        throw new Error(`${where}: RPE runs from 1 to 10 in half steps.`);
      }
      return [
        {
          exerciseId: block.exerciseId,
          exerciseName: block.name,
          muscleGroup: block.muscleGroup,
          equipment: block.equipment,
          weightKg,
          reps,
          rpe,
          isWarmup: set.warmup,
        },
      ];
    }),
  );
  return rows.map((row, index) => ({ ...row, setNumber: index + 1 }));
}
