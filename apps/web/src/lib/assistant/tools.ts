import {
  analyticsQuerySchema, createCollectionSchema, createGoalSchema, createReminderSchema, createWorkoutSessionSchema,
  createWorkoutSetSchema, exerciseListQuerySchema, updateGoalSchema, updatePreferencesSchema, updateReminderSchema,
  upsertCheckInSchema,
} from '@progress-graph/core';
import { z } from 'zod';
import * as analyticsRoute from '@/app/api/analytics/route';
import * as weightRoute from '@/app/api/body/weight/route';
import * as checkInsRoute from '@/app/api/checkins/route';
import * as collectionsRoute from '@/app/api/collections/route';
import * as goalRoute from '@/app/api/goals/[id]/route';
import * as goalsRoute from '@/app/api/goals/route';
import * as exercisesRoute from '@/app/api/gym/exercises/route';
import * as workoutsRoute from '@/app/api/gym/workouts/route';
import * as foodsRoute from '@/app/api/nutrition/foods/route';
import * as nutritionLogsRoute from '@/app/api/nutrition/logs/route';
import * as waterRoute from '@/app/api/nutrition/water/route';
import * as preferencesRoute from '@/app/api/preferences/route';
import * as reminderRoute from '@/app/api/reminders/[id]/route';
import * as remindersRoute from '@/app/api/reminders/route';
import * as summaryRoute from '@/app/api/widget/summary/route';
import { dateKeySchema } from '@/lib/dates';
import { periodCadence } from '@/lib/goals';
import { calorieInput, waterInput, weightInput } from '@/lib/nutrition-schemas';

/**
 * The assistant's whole reach into the app. Each tool names one route module
 * and one HTTP method, fixed here; the model picks a tool name and supplies
 * arguments, never a URL, path, method, or user. Read tools are typed to GET
 * handlers. No tool maps to a DELETE handler, auth, account, or AI settings.
 */

export type RouteHandler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
type WriteMethod = 'POST' | 'PUT' | 'PATCH';

/** One in-process call to a route handler. */
export interface RouteCall {
  handler: RouteHandler;
  method: 'GET' | WriteMethod;
  path: string;
  id?: string;
  query?: Record<string, string>;
  body?: unknown;
}

export type Invoker = (call: RouteCall) => Promise<{ status: number; body: unknown }>;

/** Thrown while describing a call whose arguments are valid but point at nothing (an unknown goal id). */
export class ToolInputError extends Error {}

/** Read-only lookups used to describe a proposed write in human terms. */
export interface Lookup {
  goal(id: string): Promise<{ title: string; cadence: string }>;
  reminder(id: string): Promise<{ title: string }>;
}

interface ToolBase<Schema extends z.ZodType> {
  name: string;
  description: string;
  input: Schema;
  /** Shown to the person: an activity caption for reads, the confirmation card for writes. */
  summarize(args: z.output<Schema>, lookup: Lookup): string | Promise<string>;
}

export interface ReadTool<Schema extends z.ZodType = z.ZodType> extends ToolBase<Schema> {
  effect: 'read';
  method: 'GET';
  route: { GET: RouteHandler };
  request(args: z.output<Schema>): { path: string; query?: Record<string, string> };
  /** Projects the route's JSON onto what the model needs. */
  shape?(body: never): unknown;
}

export interface WriteTool<Schema extends z.ZodType = z.ZodType> extends ToolBase<Schema> {
  effect: 'write';
  method: WriteMethod;
  route: Partial<Record<WriteMethod, RouteHandler>>;
  request(args: z.output<Schema>): { path: string; id?: string; body: unknown };
}

export type Tool = ReadTool | WriteTool;

const read = <Schema extends z.ZodType>(tool: Omit<ReadTool<Schema>, 'effect' | 'method'>) =>
  ({ ...tool, effect: 'read', method: 'GET' }) as unknown as ReadTool;
const write = <Schema extends z.ZodType>(tool: Omit<WriteTool<Schema>, 'effect'>) =>
  ({ ...tool, effect: 'write' }) as unknown as WriteTool;

const empty = z.strictObject({});
const idSchema = z.string().trim().min(1).max(128);
const dated = z.strictObject({ dateKey: dateKeySchema });
const STATUS_LABEL = { done: 'done', semi_done: 'partly done', not_done: 'not done' } as const;
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function query(values: Record<string, string | number | boolean | undefined>) {
  return Object.fromEntries(Object.entries(values).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])));
}

function quoted(text: string) {
  return `“${text}”`;
}

function days(daysOfWeek: number[]) {
  return daysOfWeek.length === 0 || daysOfWeek.length === 7
    ? 'every day'
    : [...daysOfWeek].sort().map((day) => WEEKDAY_SHORT[day]).join(', ');
}

function changeList(changes: Record<string, unknown>, labels: Record<string, (value: never) => string>) {
  return Object.entries(changes).flatMap(([key, value]) => (value === undefined || !labels[key] ? [] : [labels[key](value as never)]))
    .join(', ');
}

function macros(input: { calories: number; protein: number; carbs: number; fat: number }) {
  const round = (value: number) => Math.round(value * 10) / 10;
  return `${round(input.calories)} kcal · P ${round(input.protein)} g · C ${round(input.carbs)} g · F ${round(input.fat)} g`;
}

const updateGoalInput = z.strictObject({ goalId: idSchema, changes: updateGoalSchema });
const updateReminderInput = z.strictObject({ reminderId: idSchema, changes: updateReminderSchema });
const logWorkoutInput = createWorkoutSessionSchema.omit({ id: true }).extend({
  sets: z.array(createWorkoutSetSchema.omit({ id: true })).min(1).max(200),
});
const scheduleInput = z.strictObject({ workoutSchedule: updatePreferencesSchema.shape.workoutSchedule.unwrap().unwrap() });

const goalChangeLabels = {
  title: (value: string) => `title ${quoted(value)}`,
  category: (value: string) => `category ${value}`,
  cadence: (value: string) => value,
  weight: (value: number) => `weight ${value}`,
  description: (value: string | null) => (value ? 'new description' : 'no description'),
  collectionId: (value: string | null) => (value ? 'moved to a collection' : 'removed from its collection'),
};

export const TOOLS: readonly Tool[] = [
  read({
    name: 'get_overview',
    description: 'Today at a glance: momentum index, 7-day trend and streak, today\'s goal completion, the three heaviest goals, nutrition totals against targets, latest weight, and top collections.',
    input: dated,
    route: summaryRoute,
    request: ({ dateKey }) => ({ path: 'widget/summary', query: { dateKey } }),
    summarize: () => 'Read your overview',
  }),
  read({
    name: 'list_goals',
    description: 'All goals with id, title, category, cadence, weight and collectionId, plus check-ins for the current day, ISO week and month as of dateKey.',
    input: z.strictObject({ dateKey: dateKeySchema, includeArchived: z.boolean().optional() }),
    route: goalsRoute,
    request: ({ dateKey, includeArchived }) => ({ path: 'goals', query: query({ dateKey, includeArchived }) }),
    summarize: () => 'Read your goals',
  }),
  read({
    name: 'get_analytics',
    description: 'Momentum analytics for a range ending at dateKey: trend summary, outcome split, weekday pattern, ghost comparison with the previous range, collection summaries, and recent daily points, nutrition and weight.',
    input: analyticsQuerySchema,
    route: analyticsRoute,
    request: (args) => ({ path: 'analytics', query: query(args) }),
    shape: (body: {
      summary: unknown; outcomeDistribution: unknown; weekdayPattern: unknown; ghost: unknown; collectionSummaries: unknown;
      points: Array<{ periodKey: string; index: number; delta: number; completionRate: number | null }>;
      nutritionTrend: unknown[]; weightSeries: unknown[];
    }) => ({
      summary: body.summary,
      outcomeDistribution: body.outcomeDistribution,
      weekdayPattern: body.weekdayPattern,
      ghost: body.ghost,
      collectionSummaries: body.collectionSummaries,
      recentPoints: body.points.slice(-14).map(({ periodKey, index, delta, completionRate }) => ({ periodKey, index, delta, completionRate })),
      nutritionTrend: body.nutritionTrend.slice(-7),
      weightSeries: body.weightSeries.slice(-7),
    }),
    summarize: ({ range }) => `Read your analytics (${range})`,
  }),
  read({
    name: 'list_collections',
    description: 'Collections (groups of goals with optional start and target dates) with id, name, goal count, momentum, streak and days remaining.',
    input: z.strictObject({ dateKey: dateKeySchema, includeArchived: z.boolean().optional() }),
    route: collectionsRoute,
    request: ({ dateKey, includeArchived }) => ({ path: 'collections', query: query({ dateKey, includeArchived }) }),
    summarize: () => 'Read your collections',
  }),
  read({
    name: 'list_reminders',
    description: 'All reminders with id, title, message, channel, timeOfDay (HH:MM), daysOfWeek (0 = Sunday, empty = every day) and enabled.',
    input: empty,
    route: remindersRoute,
    request: () => ({ path: 'reminders' }),
    summarize: () => 'Read your reminders',
  }),
  read({
    name: 'get_nutrition_day',
    description: 'One day of nutrition: targets, logged foods by meal, water logs, totals, and that day\'s weight.',
    input: dated,
    route: nutritionLogsRoute,
    request: ({ dateKey }) => ({ path: 'nutrition/logs', query: { dateKey } }),
    summarize: ({ dateKey }) => `Read nutrition for ${dateKey}`,
  }),
  read({
    name: 'search_foods',
    description: 'Search the food catalog (starter foods and the person\'s custom foods) by name, category or serving. Values are per serving.',
    input: z.strictObject({ q: z.string().trim().max(120) }),
    route: foodsRoute,
    request: ({ q }) => ({ path: 'nutrition/foods', query: { q } }),
    shape: (body: { foods: unknown[] }) => ({ foods: body.foods.slice(0, 20) }),
    summarize: ({ q }) => (q ? `Searched foods for ${quoted(q)}` : 'Read your foods'),
  }),
  read({
    name: 'get_weight_history',
    description: 'Body weight logs (kg) and the 7-day moving average for a range ending at the latest log.',
    input: z.strictObject({ range: z.enum(['30d', '90d', 'all']).default('30d') }),
    route: weightRoute,
    request: ({ range }) => ({ path: 'body/weight', query: { range } }),
    shape: (body: { weightLogs: unknown[]; series: unknown[] }) => ({
      weightLogs: body.weightLogs.slice(-30),
      series: body.series.slice(-30),
    }),
    summarize: () => 'Read your weight history',
  }),
  read({
    name: 'list_workouts',
    description: 'Recent workouts, newest first, with their sets (exercise, kg, reps, RPE). Optionally only one date.',
    input: z.strictObject({ limit: z.int().min(1).max(20).default(5), dateKey: dateKeySchema.optional() }),
    route: workoutsRoute,
    request: ({ limit, dateKey }) => ({ path: 'gym/workouts', query: query({ limit, dateKey }) }),
    summarize: () => 'Read your workouts',
  }),
  read({
    name: 'search_exercises',
    description: 'Search the exercise catalog (starter and custom) for exercise ids to use in log_workout.',
    input: exerciseListQuerySchema,
    route: exercisesRoute,
    request: (args) => ({ path: 'gym/exercises', query: query(args) }),
    shape: (body: { exercises: unknown[] }) => ({ exercises: body.exercises.slice(0, 25) }),
    summarize: ({ q }) => (q ? `Searched exercises for ${quoted(q)}` : 'Read the exercise list'),
  }),
  read({
    name: 'get_preferences',
    description: 'Display unit for weights (kg or lb), which modules are on, and the weekly workout schedule (seven days, Sunday first).',
    input: empty,
    route: preferencesRoute,
    request: () => ({ path: 'preferences' }),
    summarize: () => 'Read your preferences',
  }),

  write({
    name: 'create_goal',
    description: 'Add a goal. weight is 1-10 (importance in the momentum index). collectionId is optional.',
    input: createGoalSchema,
    method: 'POST',
    route: goalsRoute,
    request: (args) => ({ path: 'goals', body: args }),
    summarize: ({ title, cadence, category, weight }) => `Add goal ${quoted(title)} · ${cadence} · ${category} · weight ${weight}`,
  }),
  write({
    name: 'update_goal',
    description: 'Change a goal. Put only the fields to change in changes. To archive, set changes.archivedAt to the current ISO 8601 time; set it to null to restore.',
    input: updateGoalInput,
    method: 'PATCH',
    route: goalRoute,
    request: ({ goalId, changes }) => ({ path: `goals/${encodeURIComponent(goalId)}`, id: goalId, body: changes }),
    summarize: async ({ goalId, changes: { archivedAt, ...changes } }, lookup) => {
      const { title } = await lookup.goal(goalId);
      const edits = changeList(changes, goalChangeLabels);
      const verb = archivedAt ? 'Archive' : archivedAt === null ? 'Restore' : 'Update';
      return `${verb} goal ${quoted(title)}${edits ? `: ${edits}` : ''}`;
    },
  }),
  write({
    name: 'check_in',
    description: 'Record a goal\'s status for one period: done, semi_done or not_done. periodKey must match the goal\'s cadence.',
    input: upsertCheckInSchema,
    method: 'POST',
    route: checkInsRoute,
    request: (args) => ({ path: 'checkins', body: args }),
    summarize: async ({ goalId, periodKey, status }, lookup) => {
      const goal = await lookup.goal(goalId);
      if (periodCadence(periodKey) !== goal.cadence) {
        throw new ToolInputError(`${quoted(goal.title)} is a ${goal.cadence} goal; use a ${goal.cadence} periodKey`);
      }
      return `Mark ${quoted(goal.title)} ${STATUS_LABEL[status]} for ${periodKey}`;
    },
  }),
  write({
    name: 'create_collection',
    description: 'Add a collection to group goals, with optional startDate and targetDate.',
    input: createCollectionSchema,
    method: 'POST',
    route: collectionsRoute,
    request: (args) => ({ path: 'collections', body: args }),
    summarize: ({ name, startDate, targetDate }) =>
      `Create collection ${quoted(name)}${startDate ? ` from ${startDate}` : ''}${targetDate ? ` until ${targetDate}` : ''}`,
  }),
  write({
    name: 'create_reminder',
    description: 'Add a reminder at timeOfDay (HH:MM, 24h) on daysOfWeek (0 = Sunday; empty = every day). channel picks what it opens.',
    input: createReminderSchema,
    method: 'POST',
    route: remindersRoute,
    request: (args) => ({ path: 'reminders', body: args }),
    summarize: ({ title, timeOfDay, daysOfWeek, enabled }) =>
      `Add reminder ${quoted(title)} at ${timeOfDay} · ${days(daysOfWeek)}${enabled ? '' : ' · off'}`,
  }),
  write({
    name: 'update_reminder',
    description: 'Change a reminder. Put only the fields to change in changes.',
    input: updateReminderInput,
    method: 'PATCH',
    route: reminderRoute,
    request: ({ reminderId, changes }) => ({ path: `reminders/${encodeURIComponent(reminderId)}`, id: reminderId, body: changes }),
    summarize: async ({ reminderId, changes }, lookup) => {
      const { title } = await lookup.reminder(reminderId);
      const edits = changeList(changes, {
        title: (value: string) => `title ${quoted(value)}`,
        timeOfDay: (value: string) => `at ${value}`,
        daysOfWeek: (value: number[]) => days(value),
        enabled: (value: boolean) => (value ? 'on' : 'off'),
        message: (value: string | null) => (value ? 'new message' : 'no message'),
        channel: (value: string) => `opens ${value}`,
      });
      return `Update reminder ${quoted(title)}${edits ? `: ${edits}` : ''}`;
    },
  }),
  write({
    name: 'log_food',
    description: 'Log a food to a meal on dateKey with its total calories and macros (grams) for the amount eaten. Pass foodItemId when it came from search_foods.',
    input: calorieInput.omit({ id: true }),
    method: 'POST',
    route: nutritionLogsRoute,
    request: (args) => ({ path: 'nutrition/logs', body: args }),
    summarize: (args) => `Log ${quoted(args.name)} to ${args.mealType} on ${args.dateKey} · ${macros(args)}`,
  }),
  write({
    name: 'log_water',
    description: 'Add water in millilitres on dateKey.',
    input: waterInput.omit({ id: true }),
    method: 'POST',
    route: waterRoute,
    request: (args) => ({ path: 'nutrition/water', body: args }),
    summarize: ({ amountMl, dateKey }) => `Log ${amountMl} ml of water on ${dateKey}`,
  }),
  write({
    name: 'log_weight',
    description: 'Record body weight in kilograms for dateKey, replacing that day\'s reading.',
    input: weightInput,
    method: 'POST',
    route: weightRoute,
    request: (args) => ({ path: 'body/weight', body: args }),
    summarize: ({ weightKg, dateKey }) => `Log weight ${Math.round(weightKg * 100) / 100} kg on ${dateKey}`,
  }),
  write({
    name: 'log_workout',
    description: 'Log a workout on dateKey with its sets. Each set needs an exerciseId from search_exercises, weightKg (0 for bodyweight) and reps.',
    input: logWorkoutInput,
    method: 'POST',
    route: workoutsRoute,
    request: (args) => ({ path: 'gym/workouts', body: args }),
    summarize: ({ title, dateKey, sets }) => {
      const exercises = new Set(sets.map((set) => set.exerciseId)).size;
      return `Log workout ${quoted(title)} on ${dateKey} · ${exercises} exercise${exercises === 1 ? '' : 's'}, ${sets.length} set${sets.length === 1 ? '' : 's'}`;
    },
  }),
  write({
    name: 'set_workout_schedule',
    description: 'Replace the weekly workout schedule: exactly seven days, Sunday first, each { label, isRest }.',
    input: scheduleInput,
    method: 'PUT',
    route: preferencesRoute,
    request: ({ workoutSchedule }) => ({ path: 'preferences', body: { workoutSchedule } }),
    summarize: ({ workoutSchedule }) => `Set weekly schedule: ${workoutSchedule
      .map((day, index) => `${WEEKDAY_SHORT[index]} ${day.isRest ? 'Rest' : day.label || '—'}`).join(', ')}`,
  }),
];

export const TOOLS_BY_NAME: ReadonlyMap<string, Tool> = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** JSON Schema for a tool's input, trimmed of keywords that only cost tokens. */
function parametersFor(schema: z.ZodType) {
  return trimSchema(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'throw' }));
}

function trimSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(trimSchema);
  if (typeof node !== 'object' || node === null) return node;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === '$schema') continue;
    if (key === 'pattern' && 'format' in node) continue;
    if ((key === 'maximum' || key === 'minimum') && typeof value === 'number' && Math.abs(value) > 1e9) continue;
    result[key] = trimSchema(value);
  }
  return result;
}

/**
 * Rewrites a schema into the OpenAPI subset Gemini's function declarations
 * accept: no `additionalProperties`, `multipleOf` or exclusive bounds, only
 * `date-time` as a string format, and `nullable` instead of a `null` branch.
 * Inputs are still checked against the full Zod schema when a tool runs.
 */
function portableSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(portableSchema);
  if (typeof node !== 'object' || node === null) return node;
  const source = node as Record<string, unknown>;
  const branches = source.anyOf;
  if (Array.isArray(branches) && branches.length === 2 && isNullType(branches[1])) {
    const { anyOf: _anyOf, ...rest } = source;
    return portableSchema({ ...(branches[0] as object), ...rest, nullable: true });
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === 'additionalProperties' || key === 'multipleOf') continue;
    if (key === 'exclusiveMinimum') {
      if (source.type === 'integer' && typeof value === 'number') result.minimum = value + 1;
      continue;
    }
    if (key === 'format' && value === 'date') {
      result.pattern = '^\\d{4}-\\d{2}-\\d{2}$';
      continue;
    }
    if (key === 'format' && value !== 'date-time') continue;
    result[key] = portableSchema(value);
  }
  return result;
}

function isNullType(node: unknown) {
  return typeof node === 'object' && node !== null && (node as { type?: unknown }).type === 'null';
}

function serializeTools(transform: (schema: unknown) => unknown = (schema) => schema) {
  return JSON.stringify(TOOLS.map((tool) => ({
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: transform(parametersFor(tool.input)) },
  })));
}

/** Serialized once per process: identical bytes on every request. */
export const TOOLS_JSON = serializeTools();

/** The same tools for providers that only accept the OpenAPI schema subset. */
export const PORTABLE_TOOLS_JSON = serializeTools(portableSchema);
