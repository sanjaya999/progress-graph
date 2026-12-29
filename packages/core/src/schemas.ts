import { z } from 'zod';
import { getIsoWeekKey } from './periods';
import { isTimeZone } from './reminders';
import {
  EQUIPMENT_TYPES, MAX_VARIATION_EXERCISES, MAX_VARIATION_NAME, MAX_WORKOUT_SPLIT_LABEL, MUSCLE_GROUPS,
} from './types';
import type { WorkoutScheduleDay } from './types';

const dateKeySchema = z.iso.date();
const cadenceSchema = z.enum(['daily', 'weekly', 'monthly']);
const mealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
const idSchema = z.string().trim().min(1).max(128);
const categorySchema = z.string().trim().min(1).max(80);
const nameSchema = z.string().trim().min(1).max(120);
const servingLabelSchema = z.string().trim().min(1).max(120);
const noteSchema = z.string().trim().max(2_000);
const weekKeyPattern = /^\d{4}-W(0[1-9]|[1-5]\d)$/;
const includeArchivedSchema = z.enum(['true', 'false']).default('false').transform((value) => value === 'true');

export const goalListQuerySchema = z.strictObject({
  includeArchived: includeArchivedSchema,
  dateKey: dateKeySchema.optional(),
  collectionId: idSchema.optional(),
});

export const collectionDetailQuerySchema = z.strictObject({
  range: z.enum(['7d', '30d', '90d', 'all']).default('30d'),
  cadence: z.enum(['all', ...cadenceSchema.options]).default('all'),
  dateKey: dateKeySchema.optional(),
});

export const collectionListQuerySchema = collectionDetailQuerySchema.omit({ cadence: true }).extend({
  includeArchived: includeArchivedSchema,
});

export const analyticsQuerySchema = collectionDetailQuerySchema.extend({ collectionId: idSchema.optional() });

const periodKeySchema = z.union([
  dateKeySchema,
  z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  z.string().refine(
    (key) => weekKeyPattern.test(key) && key <= getIsoWeekKey(`${key.slice(0, 4)}-12-28`),
    'Invalid ISO week for this year',
  ),
]);

export const registerSchema = z.strictObject({
  email: z.email(),
  password: z.string().min(8).max(128),
  name: nameSchema.optional(),
});

export const loginSchema = z.strictObject({
  email: z.email(),
  password: z.string().min(1).max(128),
});

const collectionSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullable().optional(),
  color: z.string().trim().max(64).regex(/^(?:#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})|[a-z][a-z\d_-]*)$/i),
  startDate: dateKeySchema.nullable().optional(),
  targetDate: dateKeySchema.nullable().optional(),
});

function validCollectionDates({ startDate, targetDate }: { startDate?: string | null; targetDate?: string | null }) {
  return !startDate || !targetDate || targetDate >= startDate;
}

const collectionDateError = { path: ['targetDate'], message: 'targetDate must be on or after startDate' };

export const createCollectionSchema = collectionSchema.extend({
  color: collectionSchema.shape.color.default('#111111'),
}).refine(validCollectionDates, collectionDateError);

export const updateCollectionSchema = collectionSchema.partial().extend({
  archivedAt: z.iso.datetime({ offset: true }).nullable().optional(),
}).refine(validCollectionDates, collectionDateError)
  .refine((collection) => Object.values(collection).some((value) => value !== undefined), {
    message: 'Provide at least one collection field to update',
  });

export const createGoalSchema = z.strictObject({
  cadence: cadenceSchema,
  category: categorySchema,
  title: nameSchema,
  description: noteSchema.optional(),
  weight: z.number().int().min(1).max(10),
  collectionId: idSchema.nullable().optional(),
  /** Makes it a one-day goal. Only with the daily cadence. */
  onDate: dateKeySchema.optional(),
});

export const updateGoalSchema = createGoalSchema.partial().extend({
  description: noteSchema.nullable().optional(),
  archivedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  /** Moves a one-day goal; null makes it repeat from then on. */
  onDate: dateKeySchema.nullable().optional(),
}).refine((goal) => Object.values(goal).some((value) => value !== undefined), {
  message: 'Provide at least one goal field to update',
});

export const upsertCheckInSchema = z.strictObject({
  goalId: idSchema,
  periodKey: periodKeySchema,
  status: z.enum(['done', 'semi_done', 'not_done']),
  note: noteSchema.optional(),
});

/** Saves the reflection, the gratitude entry, or both. A field left out keeps its saved text. */
export const upsertDailyNoteSchema = z.strictObject({
  dateKey: dateKeySchema,
  content: z.string().max(10_000).optional(),
  gratitude: z.string().max(10_000).optional(),
}).refine((note) => note.content !== undefined || note.gratitude !== undefined, {
  message: 'Send content or gratitude',
});

const nutrients = {
  calories: z.number().nonnegative(),
  protein: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
  fat: z.number().nonnegative(),
};

export const nutritionTargetSchema = z.strictObject({
  ...nutrients,
  calories: z.number().positive(),
  waterMl: z.number().int().positive(),
});

export const createCalorieLogSchema = z.strictObject({
  id: z.uuid().optional(),
  ...nutrients,
  dateKey: dateKeySchema,
  mealType: mealTypeSchema,
  name: nameSchema,
  foodItemId: idSchema.optional(),
  servingLabel: servingLabelSchema.optional(),
});

export const createFoodItemSchema = z.strictObject({
  ...nutrients,
  name: nameSchema,
  servingLabel: servingLabelSchema,
  category: categorySchema,
});

export const createSavedMealSchema = z.strictObject({
  name: nameSchema,
  items: z.array(z.strictObject({
    foodItemId: idSchema,
    quantity: z.number().positive(),
  })).nonempty(),
});

export const logWaterSchema = z.strictObject({
  id: z.uuid().optional(),
  dateKey: dateKeySchema,
  amountMl: z.number().int().positive(),
});

export const createWeightLogSchema = z.strictObject({
  dateKey: dateKeySchema,
  weightKg: z.number().positive(),
});

const reminderChannelSchema = z.enum(['goal', 'checkin', 'nutrition', 'water', 'weight']);
const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM (24h)');
const daysOfWeekSchema = z.array(z.number().int().min(0).max(6)).max(7);

export const createReminderSchema = z.strictObject({
  goalId: idSchema.nullable().optional(),
  title: nameSchema,
  message: noteSchema.nullable().optional(),
  channel: reminderChannelSchema.default('goal'),
  timeOfDay: timeOfDaySchema,
  daysOfWeek: daysOfWeekSchema.default([]),
  enabled: z.boolean().default(true),
  email: z.boolean().default(false),
  /** Set for a one-off reminder on that local date; omitted or `null` repeats on `daysOfWeek`. */
  dateKey: dateKeySchema.nullable().optional(),
});

export const updateReminderSchema = z.strictObject({
  goalId: idSchema.nullable().optional(),
  title: nameSchema.optional(),
  message: noteSchema.nullable().optional(),
  channel: reminderChannelSchema.optional(),
  timeOfDay: timeOfDaySchema.optional(),
  daysOfWeek: daysOfWeekSchema.optional(),
  enabled: z.boolean().optional(),
  lastDismissedDate: dateKeySchema.nullable().optional(),
  email: z.boolean().optional(),
  dateKey: dateKeySchema.nullable().optional(),
}).refine((r) => Object.values(r).some((v) => v !== undefined), {
  message: 'Provide at least one reminder field to update',
});

const doneAtSchema = z.iso.datetime({ offset: true }).nullable();

/** The same `id` again returns the saved task, so a retry never makes a second one. */
export const createTaskSchema = z.strictObject({
  id: z.uuid().optional(),
  title: nameSchema,
  dateKey: dateKeySchema,
  weight: createGoalSchema.shape.weight.optional(),
  category: categorySchema.optional(),
  description: noteSchema.nullable().optional(),
  doneAt: doneAtSchema.optional(),
  /** Reminds once at this local time on `dateKey`. */
  remindAt: timeOfDaySchema.nullable().optional(),
});

/** Ticking a task removes its reminder, whatever `remindAt` says. */
export const updateTaskSchema = createTaskSchema.omit({ id: true }).partial().refine((task) => Object.values(task).some((value) => value !== undefined), {
  message: 'Provide at least one task field to update',
});

// ---------------------------------------------------------------------------
// Feature preferences & gym progress
// ---------------------------------------------------------------------------

export const weightUnitSchema = z.enum(['kg', 'lb']);
export const muscleGroupSchema = z.enum(MUSCLE_GROUPS);
export const equipmentTypeSchema = z.enum(EQUIPMENT_TYPES);

const workoutScheduleDaySchema = z.strictObject({
  label: z.string().trim().max(MAX_WORKOUT_SPLIT_LABEL),
  isRest: z.boolean().optional(),
}).transform((day): WorkoutScheduleDay => (day.isRest ? { label: day.label, isRest: true } : { label: day.label }));

/** Exactly seven days, Sunday first. */
export const workoutScheduleSchema = z.array(workoutScheduleDaySchema).length(7);

/** Partial update: omitted toggles keep their stored (or default) value. `workoutSchedule: null` clears it. */
export const updatePreferencesSchema = z.strictObject({
  gymEnabled: z.boolean().optional(),
  nutritionEnabled: z.boolean().optional(),
  weightUnit: weightUnitSchema.optional(),
  workoutSchedule: workoutScheduleSchema.nullable().optional(),
  timeZone: z.string().refine(isTimeZone, 'Time zone must be an IANA zone such as Asia/Kathmandu').optional(),
  documentsEnabled: z.boolean().optional(),
}).refine((prefs) => Object.values(prefs).some((value) => value !== undefined), {
  message: 'Provide at least one preference to update',
});

export const createCustomExerciseSchema = z.strictObject({
  name: nameSchema,
  muscleGroup: muscleGroupSchema,
  equipment: equipmentTypeSchema,
  notes: noteSchema.nullable().optional(),
});

export const exerciseListQuerySchema = z.strictObject({
  q: z.string().trim().max(120).default(''),
  muscleGroup: muscleGroupSchema.optional(),
  equipment: equipmentTypeSchema.optional(),
});

/** Canonical kilograms. 0 kg is allowed for unloaded bodyweight movements. */
const weightKgSchema = z.number().nonnegative().max(2_000);
const repsSchema = z.int().min(1).max(1_000);
const rpeSchema = z.number().min(1).max(10).multipleOf(0.5);
const setNumberSchema = z.int().min(1).max(500);

export const createWorkoutSetSchema = z.strictObject({
  id: z.uuid().optional(),
  exerciseId: idSchema,
  /** Optional snapshot overrides; the server resolves them from the exercise catalog when omitted. */
  exerciseName: nameSchema.optional(),
  muscleGroup: muscleGroupSchema.optional(),
  equipment: equipmentTypeSchema.optional(),
  /** Defaults to the next set number in the session. */
  setNumber: setNumberSchema.optional(),
  weightKg: weightKgSchema,
  reps: repsSchema,
  rpe: rpeSchema.nullable().optional(),
  isWarmup: z.boolean().default(false),
});

export const updateWorkoutSetSchema = z.strictObject({
  setNumber: setNumberSchema.optional(),
  weightKg: weightKgSchema.optional(),
  reps: repsSchema.optional(),
  rpe: rpeSchema.nullable().optional(),
  isWarmup: z.boolean().optional(),
}).refine((set) => Object.values(set).some((value) => value !== undefined), {
  message: 'Provide at least one set field to update',
});

const workoutTitleSchema = z.string().trim().min(1).max(120);
const durationMinSchema = z.int().min(0).max(1_440);

export const createWorkoutSessionSchema = z.strictObject({
  id: z.uuid().optional(),
  title: workoutTitleSchema.default('Workout'),
  dateKey: dateKeySchema,
  durationMin: durationMinSchema.nullable().optional(),
  notes: noteSchema.nullable().optional(),
  /** Omitted by apps that predate variations. */
  variationId: z.uuid().nullable().optional(),
  sets: z.array(createWorkoutSetSchema).max(200).default([]),
});

export const updateWorkoutSessionSchema = z.strictObject({
  title: workoutTitleSchema.optional(),
  dateKey: dateKeySchema.optional(),
  durationMin: durationMinSchema.nullable().optional(),
  notes: noteSchema.nullable().optional(),
  variationId: z.uuid().nullable().optional(),
  /** Replaces every set of the workout, as when a saved workout is reopened and finished again. */
  sets: z.array(createWorkoutSetSchema).max(200).optional(),
}).refine((session) => Object.values(session).some((value) => value !== undefined), {
  message: 'Provide at least one workout field to update',
});

const splitLabelSchema = z.string().trim().min(1).max(MAX_WORKOUT_SPLIT_LABEL);
const variationNameSchema = z.string().trim().min(1).max(MAX_VARIATION_NAME);

export const variationExerciseSchema = z.strictObject({
  exerciseId: idSchema,
  exerciseName: nameSchema,
  muscleGroup: muscleGroupSchema,
  equipment: equipmentTypeSchema,
  sets: z.int().min(1).max(20),
  warmupSets: z.int().min(0).max(10).default(0),
});

/** Each machine once, in the order the logger lists them. */
const variationExercisesSchema = z.array(variationExerciseSchema).max(MAX_VARIATION_EXERCISES).refine(
  (exercises) => new Set(exercises.map((exercise) => exercise.exerciseId)).size === exercises.length,
  { message: 'List each machine once' },
);

export const createWorkoutVariationSchema = z.strictObject({
  split: splitLabelSchema,
  name: variationNameSchema,
  exercises: variationExercisesSchema.default([]),
  /** The first variation of a split becomes its default either way. */
  isDefault: z.boolean().optional(),
});

export const updateWorkoutVariationSchema = z.strictObject({
  name: variationNameSchema.optional(),
  exercises: variationExercisesSchema.optional(),
  /** True makes it the split's default and clears the others; false leaves the split without one. */
  isDefault: z.boolean().optional(),
}).refine((variation) => Object.values(variation).some((value) => value !== undefined), {
  message: 'Provide at least one variation field to update',
});

/** The full order of one split's variations, first to last. */
export const reorderWorkoutVariationsSchema = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100).refine((ids) => new Set(ids).size === ids.length, {
    message: 'List each variation once',
  }),
});

export const variationListQuerySchema = z.strictObject({
  split: splitLabelSchema.optional(),
});

export const variationComparisonQuerySchema = z.strictObject({
  split: splitLabelSchema,
});

export const workoutListQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  dateKey: dateKeySchema.optional(),
});

export const gymAnalyticsQuerySchema = z.strictObject({
  exerciseId: idSchema.optional(),
  range: z.enum(['30d', '90d', 'all']).default('90d'),
  /** The client's civil "today"; defaults to the server's UTC date. */
  dateKey: dateKeySchema.optional(),
});

export const releaseChannelSchema = z.enum(['production', 'staging']);

/** Not strict: older APKs may add cache-busting params, and a missing channel means production. */
export const appLatestQuerySchema = z.object({
  channel: releaseChannelSchema.default('production'),
});

const otaRuntimeVersionSchema = z.string().regex(/^[a-z0-9][a-z0-9.+_-]{0,127}$/i);

export const otaRequestSchema = z.object({
  platform: z.enum(['android', 'ios']),
  runtimeVersion: otaRuntimeVersionSchema,
  channel: releaseChannelSchema,
  currentUpdateId: z.string().nullable(),
});

const otaAssetSchema = z.object({
  hash: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
  key: z.string().min(1),
  contentType: z.string().min(1),
  fileExtension: z.string().regex(/^\.[a-zA-Z0-9]+$/).optional(),
  url: z.url(),
});

export const otaManifestSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  runtimeVersion: otaRuntimeVersionSchema,
  launchAsset: otaAssetSchema,
  assets: z.array(otaAssetSchema),
  metadata: z.record(z.string(), z.string()),
  extra: z.record(z.string(), z.unknown()),
});

export const otaReleaseSchema = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  assets: z.array(z.object({ name: z.string(), browser_download_url: z.url() })),
});
