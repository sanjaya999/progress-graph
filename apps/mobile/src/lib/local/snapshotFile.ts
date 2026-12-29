/**
 * Reading an offline backup: strict validation of untrusted JSON, with a
 * message a person can act on, then the table records an import writes.
 */
import { z } from 'zod';
import type {
  Cadence,
  EquipmentType,
  MealType,
  MuscleGroup,
  RecordedCheckInStatus,
  ReminderChannel,
  WeightUnit,
} from '@progress-graph/core';

import { OFFLINE_SNAPSHOT_FORMAT, OFFLINE_SNAPSHOT_VERSION } from './snapshot.ts';
import type { OfflineProfile } from './snapshot.ts';
import type {
  CalorieLogRecord,
  CheckInRecord,
  CollectionRecord,
  ExerciseRecord,
  FoodRecord,
  GoalRecord,
  MealRecord,
  NoteRecord,
  PreferencesRecord,
  ReminderRecord,
  SessionRecord,
  SetRecord,
  TargetRecord,
  VariationRecord,
  WaterLogRecord,
  WeightLogRecord,
} from './tables.ts';

/**
 * Returns `list` unchanged, but only compiles when it names every member of `T`.
 * Tests load this file without the core package, so its enums are literal lists.
 */
function every<T extends string>() {
  return <const L extends readonly T[]>(list: L & ([T] extends [L[number]] ? unknown : never)): L => list;
}

const CADENCES = every<Cadence>()(['daily', 'weekly', 'monthly']);
const STATUSES = every<RecordedCheckInStatus>()(['done', 'semi_done', 'not_done']);
const MEAL_TYPES = every<MealType>()(['breakfast', 'lunch', 'dinner', 'snack']);
const CHANNELS = every<ReminderChannel>()(['goal', 'checkin', 'nutrition', 'water', 'weight']);
const WEIGHT_UNITS = every<WeightUnit>()(['kg', 'lb']);
const MUSCLE_GROUPS = every<MuscleGroup>()(['chest', 'back', 'shoulders', 'legs', 'arms', 'core']);
const EQUIPMENT_TYPES = every<EquipmentType>()([
  'machine_press', 'machine_pull', 'machine_leg', 'cable', 'barbell', 'dumbbell', 'smith', 'kettlebell', 'bodyweight',
]);

const id = z.string().min(1).max(128);
const text = z.string();
const dateKey = z.iso.date();
const at = z.iso.datetime();
const amount = z.number().nonnegative();
const count = z.int().nonnegative();
const muscleGroup = z.enum(MUSCLE_GROUPS);
const equipment = z.enum(EQUIPMENT_TYPES);
const nutrients = { calories: amount, protein: amount, carbs: amount, fat: amount };

const profileSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120),
  createdAt: at,
  timeZone: z.string().min(1),
});

const goalSchema = z.object({
  id,
  collectionId: id.nullable(),
  title: text,
  category: text,
  description: text.nullable(),
  cadence: z.enum(CADENCES),
  weight: z.int().min(1).max(10),
  sortOrder: z.int(),
  createdAt: at,
  archivedAt: at.nullable(),
  // Missing from files made before one-day goals.
  onDate: dateKey.nullable().default(null),
});

const checkInSchema = z.object({
  id,
  goalId: id,
  periodKey: z.string().regex(/^\d{4}-(\d{2}-\d{2}|W\d{2}|\d{2})$/, 'Expected a day, ISO week or month key'),
  status: z.enum(STATUSES),
  note: text.nullable(),
  createdAt: at,
  updatedAt: at,
});

const noteSchema = z.object({ id, dateKey, content: text, gratitude: text.nullable(), updatedAt: at });

const collectionSchema = z.object({
  id,
  name: text,
  description: text.nullable(),
  color: text,
  startDate: dateKey.nullable(),
  targetDate: dateKey.nullable(),
  createdAt: at,
  archivedAt: at.nullable(),
});

const exerciseSchema = z.object({
  id,
  name: text,
  muscleGroup,
  equipment,
  notes: text.nullable(),
  isCustom: z.boolean().default(true),
  createdAt: at,
});

const setSchema = z.object({
  id,
  sessionId: id,
  exerciseId: id,
  exerciseName: text,
  muscleGroup,
  equipment,
  setNumber: z.int().min(1),
  weightKg: amount,
  reps: z.int().min(1),
  rpe: z.number().min(1).max(10).nullable(),
  isWarmup: z.boolean(),
  createdAt: at,
});

const workoutSchema = z.object({
  id,
  title: text,
  dateKey,
  durationMin: count.nullable(),
  notes: text.nullable(),
  variationId: id.nullable(),
  createdAt: at,
  sets: z.array(setSchema),
  totalVolumeKg: amount,
  workingSetsCount: count,
});

const variationSchema = z.object({
  id,
  split: text,
  name: text,
  exercises: z.array(z.object({
    exerciseId: id,
    exerciseName: text,
    muscleGroup,
    equipment,
    sets: z.int().min(1),
    warmupSets: count,
  })),
  isDefault: z.boolean(),
  position: z.int(),
  createdAt: at,
  updatedAt: at,
});

const calorieLogSchema = z.object({
  id,
  dateKey,
  mealType: z.enum(MEAL_TYPES),
  name: text,
  foodItemId: id.optional(),
  servingLabel: text.optional(),
  ...nutrients,
  createdAt: at,
});

const foodSchema = z.object({
  id,
  name: text,
  servingLabel: text,
  category: text,
  ...nutrients,
  isCustom: z.boolean().default(true),
  isFavorite: z.boolean(),
  createdAt: at,
});

const mealSchema = z.object({
  id,
  name: text,
  items: z.array(z.object({
    foodItemId: id.optional(),
    name: text,
    servingLabel: text.optional(),
    quantity: z.number().positive(),
    ...nutrients,
  })).min(1),
  createdAt: at,
});

const waterLogSchema = z.object({ id, dateKey, amountMl: z.int().positive(), createdAt: at });

const weightLogSchema = z.object({ id, dateKey, weightKg: z.number().positive(), createdAt: at });

const reminderSchema = z.object({
  id,
  goalId: id.nullable(),
  title: text,
  message: text.nullable(),
  channel: z.enum(CHANNELS),
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM (24h)'),
  daysOfWeek: z.array(z.int().min(0).max(6)).max(7),
  enabled: z.boolean(),
  lastDismissedDate: dateKey.nullable(),
  email: z.boolean(),
  dateKey: dateKey.nullable(),
  lastEmailedAt: at.nullable(),
  createdAt: at,
});

/** A one-day goal in files from before they were goals. */
const taskSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120),
  dateKey,
  doneAt: at.nullable(),
  createdAt: at,
  updatedAt: at,
});

const targetSchema = z.object({ ...nutrients, waterMl: z.int().positive(), updatedAt: at.nullable() });

const preferencesSchema = z.object({
  gymEnabled: z.boolean(),
  nutritionEnabled: z.boolean(),
  weightUnit: z.enum(WEIGHT_UNITS),
  workoutSchedule: z.array(z.object({ label: text, isRest: z.boolean().optional() })).length(7).nullable(),
  timeZone: text.nullable(),
  documentsEnabled: z.boolean(),
});

const snapshotSchema = z.object({
  format: z.literal(OFFLINE_SNAPSHOT_FORMAT),
  version: z.literal(OFFLINE_SNAPSHOT_VERSION),
  exportedAt: at,
  profile: profileSchema,
  data: z.object({
    goals: z.array(goalSchema),
    checkIns: z.array(checkInSchema),
    notes: z.array(noteSchema),
    collections: z.array(collectionSchema),
    exercises: z.array(exerciseSchema),
    workouts: z.array(workoutSchema),
    variations: z.array(variationSchema),
    calorieLogs: z.array(calorieLogSchema),
    foods: z.array(foodSchema),
    meals: z.array(mealSchema),
    waterLogs: z.array(waterLogSchema),
    weightLogs: z.array(weightLogSchema),
    reminders: z.array(reminderSchema),
    tasks: z.array(taskSchema).default([]),
    nutritionTarget: targetSchema.nullable(),
    preferences: preferencesSchema.nullable(),
  }).transform(({ tasks, ...data }) => ({
    ...data,
    goals: [...data.goals, ...tasks.map((task) => ({
      id: task.id, collectionId: null, title: task.title, category: 'General', description: null, cadence: 'daily' as const,
      weight: 5, sortOrder: 0, onDate: task.dateKey,
      createdAt: `${task.dateKey}T12:00:00.000Z`, archivedAt: `${task.dateKey}T12:00:00.000Z`,
    }))],
    checkIns: [...data.checkIns, ...tasks.flatMap(({ id: goalId, dateKey: periodKey, doneAt }) => (doneAt
      ? [{ id: goalId, goalId, periodKey, status: 'done' as const, note: null, createdAt: doneAt, updatedAt: doneAt }]
      : []))],
  })),
});

export type ParsedSnapshot = z.output<typeof snapshotSchema>;
type SnapshotData = ParsedSnapshot['data'];

/** `data.goals[3].title` */
function pathText(path: ReadonlyArray<PropertyKey>): string {
  return path.reduce<string>((text, key) => (
    typeof key === 'number' ? `${text}[${key}]` : text ? `${text}.${String(key)}` : String(key)
  ), '');
}

function damaged(problem: string): Error {
  return new Error(`This backup file is damaged or incomplete (${problem}).`);
}

/** The first broken link or duplicate between records, which the server's keys would refuse on upload. */
function referenceProblem(data: SnapshotData): string | null {
  const duplicate = <T>(list: readonly T[], key: (item: T) => string, path: string, label: string) => {
    const seen = new Set<string>();
    for (const [index, item] of list.entries()) {
      if (seen.has(key(item))) return `data.${path}[${index}]: another record has the same ${label}`;
      seen.add(key(item));
    }
    return null;
  };
  const missing = <T>(list: readonly T[], ref: (item: T) => string | null, ids: Set<string>, path: string, field: string) => {
    const index = list.findIndex((item) => {
      const target = ref(item);
      return target !== null && !ids.has(target);
    });
    return index < 0 ? null : `data.${path}[${index}].${field}: points to a record that is not in the backup`;
  };
  const ids = <T extends { id: string }>(list: readonly T[]) => new Set(list.map((item) => item.id));
  const sets = data.workouts.flatMap((workout) => workout.sets);
  const strayWorkout = data.workouts.findIndex((workout) => workout.sets.some((set) => set.sessionId !== workout.id));

  return duplicate(data.goals, (goal) => goal.id, 'goals', 'id')
    ?? duplicate(data.checkIns, (checkIn) => checkIn.id, 'checkIns', 'id')
    ?? duplicate(data.checkIns, (checkIn) => `${checkIn.goalId} ${checkIn.periodKey}`, 'checkIns', 'goal and period')
    ?? duplicate(data.notes, (note) => note.id, 'notes', 'id')
    ?? duplicate(data.notes, (note) => note.dateKey, 'notes', 'date')
    ?? duplicate(data.collections, (collection) => collection.id, 'collections', 'id')
    ?? duplicate(data.exercises, (exercise) => exercise.id, 'exercises', 'id')
    ?? duplicate(data.workouts, (workout) => workout.id, 'workouts', 'id')
    ?? (new Set(sets.map((set) => set.id)).size === sets.length ? null : 'data.workouts: two sets have the same id')
    ?? duplicate(data.variations, (variation) => variation.id, 'variations', 'id')
    ?? duplicate(data.calorieLogs, (log) => log.id, 'calorieLogs', 'id')
    ?? duplicate(data.foods, (food) => food.id, 'foods', 'id')
    ?? duplicate(data.meals, (meal) => meal.id, 'meals', 'id')
    ?? duplicate(data.waterLogs, (log) => log.id, 'waterLogs', 'id')
    ?? duplicate(data.weightLogs, (log) => log.id, 'weightLogs', 'id')
    ?? duplicate(data.weightLogs, (log) => log.dateKey, 'weightLogs', 'date')
    ?? duplicate(data.reminders, (reminder) => reminder.id, 'reminders', 'id')
    ?? missing(data.goals, (goal) => goal.collectionId, ids(data.collections), 'goals', 'collectionId')
    ?? missing(data.checkIns, (checkIn) => checkIn.goalId, ids(data.goals), 'checkIns', 'goalId')
    ?? missing(data.workouts, (workout) => workout.variationId, ids(data.variations), 'workouts', 'variationId')
    ?? (strayWorkout < 0 ? null : `data.workouts[${strayWorkout}].sets: a set names another workout`);
}

/** Validates unknown JSON, such as a picked file, or throws an Error whose message explains what is wrong. */
export function parseSnapshot(input: unknown): ParsedSnapshot {
  const header = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  if (header.format !== OFFLINE_SNAPSHOT_FORMAT) {
    throw new Error('This file is not a Progress Graph offline backup.');
  }
  if (typeof header.version === 'number' && Number.isInteger(header.version) && header.version > OFFLINE_SNAPSHOT_VERSION) {
    throw new Error('This backup comes from a newer version of Progress Graph. Update the app, then import it again.');
  }
  const result = snapshotSchema.safeParse(input);
  if (!result.success) {
    const [issue] = result.error.issues;
    throw damaged(`${pathText(issue.path)}: ${issue.message}`);
  }
  const problem = referenceProblem(result.data.data);
  if (problem) throw damaged(problem);
  return result.data;
}

/** The stored profile, or null when it is missing or unreadable. */
export function parseProfile(input: unknown): OfflineProfile | null {
  const result = profileSchema.safeParse(input);
  return result.success ? result.data : null;
}

/** Every table's rows, as an import writes them. */
export interface LocalRecords {
  goals: GoalRecord[];
  checkIns: CheckInRecord[];
  notes: NoteRecord[];
  collections: CollectionRecord[];
  exercises: ExerciseRecord[];
  sessions: SessionRecord[];
  sets: SetRecord[];
  variations: VariationRecord[];
  calorieLogs: CalorieLogRecord[];
  foods: FoodRecord[];
  meals: MealRecord[];
  waterLogs: WaterLogRecord[];
  weightLogs: WeightLogRecord[];
  reminders: ReminderRecord[];
  target: TargetRecord | null;
  preferences: PreferencesRecord | null;
}

/** Table rows for a parsed snapshot: the same records, without the totals and flags the API adds. */
export function toRecords({ data }: ParsedSnapshot): LocalRecords {
  const { exercises, foods, workouts, nutritionTarget, preferences, ...rest } = data;
  return {
    ...rest,
    exercises: exercises.map(({ isCustom, ...exercise }) => exercise),
    foods: foods.map(({ isCustom, ...food }) => food),
    sessions: workouts.map(({ sets, totalVolumeKg, workingSetsCount, ...session }) => session),
    sets: workouts.flatMap((workout) => workout.sets),
    target: nutritionTarget,
    preferences,
  };
}
