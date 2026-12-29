/**
 * Which screen resources an outbox op can change, by `useResource` key prefix.
 * A delivered op reloads only the resources it touches, so a check-in never
 * refetches food, weight, reflections or workouts.
 */
import type { OutboxOp } from './outbox';

const CHECK_IN = ['goals:', 'plans', 'collections:', 'collection:', 'chart:', 'analytics:', 'streak:', 'profile:'];
// Analytics and the widget summary (`streak:`, `profile:`) also report food, water and weight.
const NUTRITION = ['nutrition:', 'overview-nutrition:', 'analytics:', 'streak:', 'profile:'];
// A nutrition day carries that day's weigh-in.
const WEIGHT = ['weight:', 'overview-weight:', ...NUTRITION];

const GYM = ['gym:', 'gym-workouts', 'gym-progress:', 'gym-compare:'];

// Queued by an older app: a one-day goal with its check-in and its reminder.
const TASK = [...CHECK_IN, 'reminders'];

export const AFFECTED_KEYS: Record<OutboxOp['kind'], readonly string[]> = {
  'checkin.upsert': CHECK_IN,
  'checkin.delete': CHECK_IN,
  'water.add': NUTRITION,
  'water.remove': NUTRITION,
  'nutrition.add': NUTRITION,
  'nutrition.remove': NUTRITION,
  'weight.save': WEIGHT,
  'note.save': ['note:'],
  'workout.create': GYM,
  'workout.update': GYM,
  'workout.delete': GYM,
  'task.create': TASK,
  'task.update': TASK,
  'task.delete': TASK,
};

export function invalidates(ops: readonly OutboxOp[], key: string): boolean {
  return ops.some((op) => AFFECTED_KEYS[op.kind].some((prefix) => key.startsWith(prefix)));
}
