/** A queued workout save as the server will return it, so lists show it before it syncs. */
import { summarizeWorkoutSets } from '@progress-graph/core';

import type { ServerWorkout } from '../../lib/api';
import type { OutboxOp } from '../../lib/outbox';

export type WorkoutOp = Extract<OutboxOp, { kind: 'workout.create' | 'workout.update' }>;

export function savedWorkout({ kind, sets, ...session }: WorkoutOp, createdAt?: string): ServerWorkout {
  const saved = sets.map((set) => ({ ...set, sessionId: session.id }));
  return { variationId: null, createdAt, ...session, sets: saved, ...summarizeWorkoutSets(saved) };
}
