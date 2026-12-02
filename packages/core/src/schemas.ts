import { z } from 'zod';
import { getIsoWeekKey } from './periods';

const dateKeySchema = z.iso.date();
const cadenceSchema = z.enum(['daily', 'weekly', 'monthly']);
const mealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
const idSchema = z.string().trim().min(1).max(128);
const categorySchema = z.string().trim().min(1).max(80);
const nameSchema = z.string().trim().min(1).max(120);
const servingLabelSchema = z.string().trim().min(1).max(120);
const noteSchema = z.string().trim().max(2_000);
const weekKeyPattern = /^\d{4}-W(0[1-9]|[1-5]\d)$/;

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

export const createGoalSchema = z.strictObject({
  cadence: cadenceSchema,
  category: categorySchema,
  title: nameSchema,
  description: noteSchema.optional(),
  weight: z.number().int().min(1).max(10),
});

export const updateGoalSchema = createGoalSchema.partial().extend({
  description: noteSchema.nullable().optional(),
  archivedAt: z.iso.datetime({ offset: true }).nullable().optional(),
}).refine((goal) => Object.values(goal).some((value) => value !== undefined), {
  message: 'Provide at least one goal field to update',
});

export const upsertCheckInSchema = z.strictObject({
  goalId: idSchema,
  periodKey: periodKeySchema,
  status: z.enum(['done', 'semi_done', 'not_done']),
  note: noteSchema.optional(),
});

export const upsertDailyNoteSchema = z.strictObject({
  dateKey: dateKeySchema,
  content: z.string().max(10_000),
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
}).refine((r) => Object.values(r).some((v) => v !== undefined), {
  message: 'Provide at least one reminder field to update',
});
