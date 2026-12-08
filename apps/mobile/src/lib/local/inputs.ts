/**
 * Request schemas the server defines outside `@progress-graph/core`, copied
 * from progress-graph-web's `lib/dates.ts`, `lib/nutrition-schemas.ts` and its
 * route files, so offline input is refused exactly where the server would.
 */
import {
  createCalorieLogSchema,
  createFoodItemSchema,
  createSavedMealSchema,
  createWeightLogSchema,
  logWaterSchema,
  nutritionTargetSchema,
  upsertCheckInSchema,
} from '@progress-graph/core';
import { z } from 'zod';

export const dateKeySchema = z.iso.date();
export const dateQuerySchema = z.strictObject({ dateKey: dateKeySchema.optional() });

export const checkInFilterSchema = z.strictObject({
  from: dateKeySchema.optional(),
  to: dateKeySchema.optional(),
}).refine(({ from, to }) => !from || !to || from <= to, {
  path: ['to'],
  message: 'to must be on or after from',
});

export const checkInDeleteSchema = upsertCheckInSchema.pick({ goalId: true, periodKey: true });

const postgresIntMax = 2_147_483_647;
const postgresRealMax = 3.4028234e38;
const minPositiveReal = 1.401298464324817e-45;

const storedNutrient = z.number().nonnegative().max(postgresRealMax)
  .refine((value) => value === 0 || value >= minPositiveReal, 'Amount is too small to store');

const storedNutrients = {
  calories: storedNutrient,
  protein: storedNutrient,
  carbs: storedNutrient,
  fat: storedNutrient,
};

export const targetInput = nutritionTargetSchema.extend({
  calories: nutritionTargetSchema.shape.calories.int().max(postgresIntMax),
  protein: nutritionTargetSchema.shape.protein.int().max(postgresIntMax),
  carbs: nutritionTargetSchema.shape.carbs.int().max(postgresIntMax),
  fat: nutritionTargetSchema.shape.fat.int().max(postgresIntMax),
  waterMl: nutritionTargetSchema.shape.waterMl.max(postgresIntMax),
});

export const calorieInput = createCalorieLogSchema.extend(storedNutrients);

export const portionInput = calorieInput.omit({ dateKey: true, mealType: true });

export const foodInput = createFoodItemSchema.extend({
  ...storedNutrients,
  isFavorite: z.boolean().optional(),
});

export const foodUpdate = foodInput.partial().refine((food) => Object.keys(food).length > 0, {
  message: 'Provide at least one food field to update',
});

export const foodSearchInput = z.strictObject({ q: z.string().trim().max(120).default('') });

const referencedMealItem = createSavedMealSchema.shape.items.element;
const inlineMealItem = z.strictObject({
  name: createFoodItemSchema.shape.name,
  servingLabel: createFoodItemSchema.shape.servingLabel.optional(),
  quantity: referencedMealItem.shape.quantity,
  ...storedNutrients,
});

export const mealInput = createSavedMealSchema.extend({
  items: z.array(z.union([referencedMealItem, inlineMealItem])).min(1).max(100),
});

export const logMealInput = createCalorieLogSchema.pick({ dateKey: true, mealType: true });

export const copyYesterdayInput = z.strictObject({
  dateKey: dateKeySchema.refine((value) => value >= '0000-01-02', 'Date has no representable previous day'),
});

export const waterInput = logWaterSchema.extend({
  amountMl: logWaterSchema.shape.amountMl.max(postgresIntMax),
});

export const weightInput = createWeightLogSchema.extend({
  dateKey: dateKeySchema.refine((value) => value >= '0000-01-07', 'Date is too early for a seven-day weight average'),
  weightKg: createWeightLogSchema.shape.weightKg.min(minPositiveReal).max(postgresRealMax),
});

export const weightRangeInput = z.strictObject({ range: z.enum(['30d', '90d', 'all']).default('30d') });
