import { sql } from 'drizzle-orm';
import {
  boolean, check, foreignKey, index, integer, jsonb, pgTable, real,
  text, timestamp, unique, uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { Nutrients } from '@progress-graph/core';

const id = () => text('id').primaryKey().default(sql`gen_random_uuid()::text`);
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

const nutrients = () => ({
  calories: real('calories').notNull(),
  protein: real('protein').notNull(),
  carbs: real('carbs').notNull(),
  fat: real('fat').notNull(),
});

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  googleId: text('google_id').unique(),
  avatarUrl: text('avatar_url'),
  createdAt: createdAt(),
});

const userId = () => text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' });

export const goals = pgTable('goals', {
  id: id(),
  userId: userId(),
  title: text('title').notNull(),
  category: text('category').notNull().default('General'),
  description: text('description'),
  cadence: text('cadence', { enum: ['daily', 'weekly', 'monthly'] }).notNull(),
  weight: integer('weight').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
}, (table) => [
  unique('goals_id_user_id_unique').on(table.id, table.userId),
  index('goals_user_order_idx').on(table.userId, table.cadence, table.sortOrder, table.createdAt),
  check('goals_valid_cadence', sql`${table.cadence} in ('daily', 'weekly', 'monthly')`),
  check('goals_valid_weight', sql`${table.weight} between 1 and 10`),
]);

export const checkIns = pgTable('check_ins', {
  id: id(),
  userId: userId(),
  goalId: text('goal_id').notNull(),
  periodKey: text('period_key').notNull(),
  status: text('status', { enum: ['done', 'semi_done', 'not_done'] }).notNull(),
  note: text('note'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  foreignKey({
    name: 'check_ins_goal_owner_fk',
    columns: [table.goalId, table.userId],
    foreignColumns: [goals.id, goals.userId],
  }).onDelete('cascade'),
  uniqueIndex('check_ins_goal_period_uidx').on(table.goalId, table.periodKey),
  index('check_ins_user_period_idx').on(table.userId, table.periodKey),
  check('check_ins_valid_status', sql`${table.status} in ('done', 'semi_done', 'not_done')`),
]);

export const dailyNotes = pgTable('daily_notes', {
  id: id(),
  userId: userId(),
  dateKey: text('date_key').notNull(),
  content: text('content').notNull(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex('daily_notes_user_date_uidx').on(table.userId, table.dateKey),
]);

export const DEFAULT_NUTRITION_TARGET = {
  calories: 2200,
  protein: 160,
  carbs: 220,
  fat: 70,
  waterMl: 3000,
} as const;

export const nutritionTargets = pgTable('nutrition_targets', {
  userId: userId().primaryKey(),
  calories: integer('calories').notNull().default(DEFAULT_NUTRITION_TARGET.calories),
  protein: integer('protein').notNull().default(DEFAULT_NUTRITION_TARGET.protein),
  carbs: integer('carbs').notNull().default(DEFAULT_NUTRITION_TARGET.carbs),
  fat: integer('fat').notNull().default(DEFAULT_NUTRITION_TARGET.fat),
  waterMl: integer('water_ml').notNull().default(DEFAULT_NUTRITION_TARGET.waterMl),
  updatedAt: updatedAt(),
});

export const foodItems = pgTable('food_items', {
  id: id(),
  userId: userId(),
  name: text('name').notNull(),
  servingLabel: text('serving_label').notNull(),
  category: text('category').notNull(),
  ...nutrients(),
  isFavorite: boolean('is_favorite').notNull().default(false),
  createdAt: createdAt(),
}, (table) => [
  index('food_items_user_name_idx').on(table.userId, table.name),
]);

export interface SavedMealSnapshot extends Nutrients {
  foodItemId?: string;
  name: string;
  servingLabel?: string;
  quantity: number;
}

export const savedMeals = pgTable('saved_meals', {
  id: id(),
  userId: userId(),
  name: text('name').notNull(),
  itemsJson: jsonb('items_json').$type<SavedMealSnapshot[]>().notNull(),
  createdAt: createdAt(),
}, (table) => [
  index('saved_meals_user_created_idx').on(table.userId, table.createdAt),
]);

export const calorieLogs = pgTable('calorie_logs', {
  id: id(),
  userId: userId(),
  dateKey: text('date_key').notNull(),
  mealType: text('meal_type', { enum: ['breakfast', 'lunch', 'dinner', 'snack'] }).notNull(),
  name: text('name').notNull(),
  // IDs can refer to starter foods. The logged snapshot survives food edits or deletions.
  foodItemId: text('food_item_id'),
  servingLabel: text('serving_label'),
  ...nutrients(),
  createdAt: createdAt(),
}, (table) => [
  index('calorie_logs_user_date_idx').on(table.userId, table.dateKey, table.createdAt),
  check('calorie_logs_valid_meal_type', sql`${table.mealType} in ('breakfast', 'lunch', 'dinner', 'snack')`),
]);

export const waterLogs = pgTable('water_logs', {
  id: id(),
  userId: userId(),
  dateKey: text('date_key').notNull(),
  amountMl: integer('amount_ml').notNull(),
  createdAt: createdAt(),
}, (table) => [
  index('water_logs_user_date_idx').on(table.userId, table.dateKey, table.createdAt),
  check('water_logs_positive_amount', sql`${table.amountMl} > 0`),
]);

export const weightLogs = pgTable('weight_logs', {
  id: id(),
  userId: userId(),
  dateKey: text('date_key').notNull(),
  weightKg: real('weight_kg').notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('weight_logs_user_date_uidx').on(table.userId, table.dateKey),
  check('weight_logs_positive_weight', sql`${table.weightKg} > 0`),
]);

export const reminders = pgTable('reminders', {
  id: id(),
  userId: userId(),
  goalId: text('goal_id'),
  title: text('title').notNull(),
  message: text('message'),
  channel: text('channel', { enum: ['goal', 'checkin', 'nutrition', 'water', 'weight'] }).notNull().default('goal'),
  timeOfDay: text('time_of_day').notNull(),
  daysOfWeek: jsonb('days_of_week').$type<number[]>().notNull().default([]),
  enabled: boolean('enabled').notNull().default(true),
  lastDismissedDate: text('last_dismissed_date'),
  createdAt: createdAt(),
}, (table) => [
  index('reminders_user_time_idx').on(table.userId, table.timeOfDay),
  check('reminders_valid_channel', sql`${table.channel} in ('goal', 'checkin', 'nutrition', 'water', 'weight')`),
]);
