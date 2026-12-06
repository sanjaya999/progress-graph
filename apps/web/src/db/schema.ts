import { sql } from 'drizzle-orm';
import {
  boolean, check, foreignKey, index, integer, jsonb, pgTable, real,
  text, timestamp, unique, uniqueIndex,
} from 'drizzle-orm/pg-core';
import { EQUIPMENT_TYPES, MUSCLE_GROUPS } from '@progress-graph/core';
import type { Nutrients, WeeklyWorkoutSchedule } from '@progress-graph/core';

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

export const collections = pgTable('collections', {
  id: id(),
  userId: userId(),
  name: text('name').notNull(),
  description: text('description'),
  color: text('color').notNull().default('#111111'),
  startDate: text('start_date'),
  targetDate: text('target_date'),
  createdAt: createdAt(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
}, (table) => [
  unique('collections_id_user_id_unique').on(table.id, table.userId),
  index('collections_user_created_idx').on(table.userId, table.createdAt),
  check('collections_valid_dates', sql`${table.targetDate} >= ${table.startDate}`),
]);

export const goals = pgTable('goals', {
  id: id(),
  userId: userId(),
  collectionId: text('collection_id'),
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
  index('goals_user_collection_idx').on(table.userId, table.collectionId),
  // PostgreSQL supports a column list for SET NULL. Drizzle Kit emits the action
  // verbatim, but its type and schema introspection only cover unqualified actions.
  foreignKey({
    name: 'goals_collection_owner_fk',
    columns: [table.collectionId, table.userId],
    foreignColumns: [collections.id, collections.userId],
  }).onDelete('set null ("collection_id")' as 'set null'),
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
  gratitude: text('gratitude'),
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

const MUSCLE_GROUP_SQL = sql.raw(`('chest', 'back', 'shoulders', 'legs', 'arms', 'core')`);
const EQUIPMENT_SQL = sql.raw(
  `('machine_press', 'machine_pull', 'machine_leg', 'cable', 'barbell', 'dumbbell', 'smith', 'kettlebell', 'bodyweight')`,
);

export const DEFAULT_USER_PREFERENCES = {
  gymEnabled: true,
  nutritionEnabled: true,
  weightUnit: 'kg',
  workoutSchedule: null,
} as const;

export const userPreferences = pgTable('user_preferences', {
  userId: userId().primaryKey(),
  gymEnabled: boolean('gym_enabled').notNull().default(DEFAULT_USER_PREFERENCES.gymEnabled),
  nutritionEnabled: boolean('nutrition_enabled').notNull().default(DEFAULT_USER_PREFERENCES.nutritionEnabled),
  weightUnit: text('weight_unit', { enum: ['kg', 'lb'] }).notNull().default(DEFAULT_USER_PREFERENCES.weightUnit),
  /** Seven days, Sunday first; null until the user sets one. */
  workoutSchedule: jsonb('workout_schedule').$type<WeeklyWorkoutSchedule>(),
  updatedAt: updatedAt(),
}, (table) => [
  check('user_preferences_valid_weight_unit', sql`${table.weightUnit} in ('kg', 'lb')`),
]);

export const customExercises = pgTable('custom_exercises', {
  id: id(),
  userId: userId(),
  name: text('name').notNull(),
  muscleGroup: text('muscle_group', { enum: MUSCLE_GROUPS }).notNull(),
  equipment: text('equipment', { enum: EQUIPMENT_TYPES }).notNull(),
  notes: text('notes'),
  createdAt: createdAt(),
}, (table) => [
  index('custom_exercises_user_name_idx').on(table.userId, table.name),
  check('custom_exercises_valid_muscle_group', sql`${table.muscleGroup} in ${MUSCLE_GROUP_SQL}`),
  check('custom_exercises_valid_equipment', sql`${table.equipment} in ${EQUIPMENT_SQL}`),
]);

export const workoutSessions = pgTable('workout_sessions', {
  id: id(),
  userId: userId(),
  title: text('title').notNull(),
  dateKey: text('date_key').notNull(),
  durationMin: integer('duration_min'),
  notes: text('notes'),
  createdAt: createdAt(),
}, (table) => [
  unique('workout_sessions_id_user_id_unique').on(table.id, table.userId),
  index('workout_sessions_user_date_idx').on(table.userId, table.dateKey),
  check('workout_sessions_valid_duration', sql`${table.durationMin} >= 0`),
]);

export const workoutSets = pgTable('workout_sets', {
  id: id(),
  userId: userId(),
  sessionId: text('session_id').notNull(),
  // Starter catalog ID or custom exercise ID. The snapshot below survives exercise deletion.
  exerciseId: text('exercise_id').notNull(),
  exerciseName: text('exercise_name').notNull(),
  muscleGroup: text('muscle_group', { enum: MUSCLE_GROUPS }).notNull(),
  equipment: text('equipment', { enum: EQUIPMENT_TYPES }).notNull(),
  setNumber: integer('set_number').notNull(),
  /** Canonical kilograms; the display unit is a user preference. */
  weightKg: real('weight_kg').notNull(),
  reps: integer('reps').notNull(),
  rpe: real('rpe'),
  isWarmup: boolean('is_warmup').notNull().default(false),
  createdAt: createdAt(),
}, (table) => [
  // Composite FK guarantees a set can only belong to a session owned by the same user.
  foreignKey({
    name: 'workout_sets_session_owner_fk',
    columns: [table.sessionId, table.userId],
    foreignColumns: [workoutSessions.id, workoutSessions.userId],
  }).onDelete('cascade'),
  index('workout_sets_user_exercise_created_idx').on(table.userId, table.exerciseId, table.createdAt),
  index('workout_sets_session_set_number_idx').on(table.sessionId, table.setNumber),
  check('workout_sets_valid_muscle_group', sql`${table.muscleGroup} in ${MUSCLE_GROUP_SQL}`),
  check('workout_sets_valid_equipment', sql`${table.equipment} in ${EQUIPMENT_SQL}`),
  check('workout_sets_nonnegative_weight', sql`${table.weightKg} >= 0`),
  check('workout_sets_positive_reps', sql`${table.reps} > 0`),
  check('workout_sets_valid_rpe', sql`${table.rpe} between 1 and 10`),
]);

// ---------------------------------------------------------------------------
// AI assistant
// ---------------------------------------------------------------------------

/** One OpenAI-compatible endpoint per user. The key is AES-256-GCM ciphertext (see lib/assistant/secret.ts). */
export const assistantSettings = pgTable('assistant_settings', {
  userId: userId().primaryKey(),
  baseUrl: text('base_url').notNull(),
  model: text('model').notNull(),
  apiKeyCiphertext: text('api_key_ciphertext'),
  apiKeyHint: text('api_key_hint'),
  updatedAt: updatedAt(),
});

export const assistantConversations = pgTable('assistant_conversations', {
  id: id(),
  userId: userId(),
  title: text('title').notNull().default(''),
  /** History before this message seq is no longer sent to the model. Moves rarely, in large steps. */
  windowStartSeq: integer('window_start_seq').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  unique('assistant_conversations_id_user_id_unique').on(table.id, table.userId),
  index('assistant_conversations_user_updated_idx').on(table.userId, table.updatedAt),
]);

export const ASSISTANT_MESSAGE_ROLES = ['user', 'assistant', 'tool'] as const;

export const assistantMessages = pgTable('assistant_messages', {
  id: id(),
  userId: userId(),
  conversationId: text('conversation_id').notNull(),
  seq: integer('seq').notNull(),
  role: text('role', { enum: ASSISTANT_MESSAGE_ROLES }).notNull(),
  /** The exact JSON sent to the provider. Text, not jsonb: jsonb would reorder keys and break prompt caching. */
  wire: text('wire').notNull(),
  promptTokens: integer('prompt_tokens'),
  completionTokens: integer('completion_tokens'),
  cachedTokens: integer('cached_tokens'),
  createdAt: createdAt(),
}, (table) => [
  foreignKey({
    name: 'assistant_messages_conversation_owner_fk',
    columns: [table.conversationId, table.userId],
    foreignColumns: [assistantConversations.id, assistantConversations.userId],
  }).onDelete('cascade'),
  uniqueIndex('assistant_messages_conversation_seq_uidx').on(table.conversationId, table.seq),
  index('assistant_messages_user_idx').on(table.userId),
  check('assistant_messages_valid_role', sql`${table.role} in ('user', 'assistant', 'tool')`),
]);

export const ASSISTANT_ACTION_STATUSES = ['pending', 'applying', 'applied', 'rejected', 'failed', 'expired'] as const;

/** Every tool call the model made. Writes wait here as `pending` until the user decides. */
export const assistantActions = pgTable('assistant_actions', {
  id: id(),
  userId: userId(),
  conversationId: text('conversation_id').notNull(),
  /** Seq of the assistant message that made the call. */
  messageSeq: integer('message_seq').notNull(),
  callIndex: integer('call_index').notNull(),
  toolCallId: text('tool_call_id').notNull(),
  name: text('name').notNull(),
  effect: text('effect', { enum: ['read', 'write'] }).notNull(),
  /** Validated, canonical arguments. Confirming runs exactly these. */
  arguments: text('arguments').notNull(),
  summary: text('summary').notNull(),
  status: text('status', { enum: ASSISTANT_ACTION_STATUSES }).notNull(),
  /** The tool message content sent back to the model. */
  result: text('result'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  foreignKey({
    name: 'assistant_actions_conversation_owner_fk',
    columns: [table.conversationId, table.userId],
    foreignColumns: [assistantConversations.id, assistantConversations.userId],
  }).onDelete('cascade'),
  uniqueIndex('assistant_actions_message_call_uidx').on(table.conversationId, table.messageSeq, table.callIndex),
  index('assistant_actions_conversation_status_idx').on(table.conversationId, table.status),
  check('assistant_actions_valid_effect', sql`${table.effect} in ('read', 'write')`),
  check('assistant_actions_valid_status',
    sql`${table.status} in ('pending', 'applying', 'applied', 'rejected', 'failed', 'expired')`),
]);
