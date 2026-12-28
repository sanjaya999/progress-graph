/**
 * Every offline table, described once. A record is exactly what the server's
 * API returns for that entity, so a row maps to a response with no per-route
 * conversion. Columns carry the record's field names.
 */
import type {
  Cadence,
  EquipmentType,
  MealType,
  MuscleGroup,
  RecordedCheckInStatus,
  ReminderChannel,
  Task,
  VariationExercise,
  WeeklyWorkoutSchedule,
  WeightUnit,
} from '@progress-graph/core';

import type { MealSnapshot } from '../api';

export type Kind = 'text' | 'int' | 'real' | 'bool' | 'json';

export interface Table<T> {
  readonly name: string;
  readonly columns: { readonly [K in keyof T & string]-?: Kind };
  /** Fields left out of the record when NULL, where the server sends `undefined`. */
  readonly omitNull?: ReadonlyArray<keyof T & string>;
}

export type BindValue = string | number | null;
export type Row = Record<string, unknown>;

export interface GoalRecord {
  id: string;
  collectionId: string | null;
  title: string;
  category: string;
  description: string | null;
  cadence: Cadence;
  weight: number;
  sortOrder: number;
  createdAt: string;
  archivedAt: string | null;
}

export interface CheckInRecord {
  id: string;
  goalId: string;
  periodKey: string;
  status: RecordedCheckInStatus;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NoteRecord {
  id: string;
  dateKey: string;
  content: string;
  gratitude: string | null;
  updatedAt: string;
}

export interface CollectionRecord {
  id: string;
  name: string;
  description: string | null;
  color: string;
  startDate: string | null;
  targetDate: string | null;
  createdAt: string;
  archivedAt: string | null;
}

export interface PreferencesRecord {
  gymEnabled: boolean;
  nutritionEnabled: boolean;
  weightUnit: WeightUnit;
  workoutSchedule: WeeklyWorkoutSchedule | null;
  timeZone: string | null;
  documentsEnabled: boolean;
}

export interface TargetRecord {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  waterMl: number;
  /** Null until the user saves a target. */
  updatedAt: string | null;
}

export interface FoodRecord {
  id: string;
  name: string;
  servingLabel: string;
  category: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  isFavorite: boolean;
  createdAt: string;
}

export interface MealRecord {
  id: string;
  name: string;
  items: MealSnapshot[];
  createdAt: string;
}

export interface CalorieLogRecord {
  id: string;
  dateKey: string;
  mealType: MealType;
  name: string;
  foodItemId?: string;
  servingLabel?: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  createdAt: string;
}

export interface WaterLogRecord {
  id: string;
  dateKey: string;
  amountMl: number;
  createdAt: string;
}

export interface WeightLogRecord {
  id: string;
  dateKey: string;
  weightKg: number;
  createdAt: string;
}

export interface ReminderRecord {
  id: string;
  goalId: string | null;
  title: string;
  message: string | null;
  channel: ReminderChannel;
  timeOfDay: string;
  daysOfWeek: number[];
  enabled: boolean;
  lastDismissedDate: string | null;
  email: boolean;
  dateKey: string | null;
  lastEmailedAt: string | null;
  createdAt: string;
}

/** `remindAt` is the time of the one-off reminder that points at the task, so it has no column. */
export type TaskRecord = Omit<Task, 'remindAt'>;

export interface ExerciseRecord {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  notes: string | null;
  createdAt: string;
}

export interface VariationRecord {
  id: string;
  split: string;
  name: string;
  exercises: VariationExercise[];
  isDefault: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecord {
  id: string;
  title: string;
  dateKey: string;
  durationMin: number | null;
  notes: string | null;
  variationId: string | null;
  createdAt: string;
}

export interface SetRecord {
  id: string;
  sessionId: string;
  exerciseId: string;
  exerciseName: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  setNumber: number;
  weightKg: number;
  reps: number;
  rpe: number | null;
  isWarmup: boolean;
  createdAt: string;
}

const nutrients = { calories: 'real', protein: 'real', carbs: 'real', fat: 'real' } as const;

export const goals: Table<GoalRecord> = {
  name: 'goals',
  columns: {
    id: 'text', collectionId: 'text', title: 'text', category: 'text', description: 'text', cadence: 'text',
    weight: 'int', sortOrder: 'int', createdAt: 'text', archivedAt: 'text',
  },
};

export const checkIns: Table<CheckInRecord> = {
  name: 'check_ins',
  columns: {
    id: 'text', goalId: 'text', periodKey: 'text', status: 'text', note: 'text', createdAt: 'text', updatedAt: 'text',
  },
};

export const notes: Table<NoteRecord> = {
  name: 'daily_notes',
  columns: { id: 'text', dateKey: 'text', content: 'text', gratitude: 'text', updatedAt: 'text' },
};

export const collections: Table<CollectionRecord> = {
  name: 'collections',
  columns: {
    id: 'text', name: 'text', description: 'text', color: 'text', startDate: 'text', targetDate: 'text',
    createdAt: 'text', archivedAt: 'text',
  },
};

/** At most one row. */
export const preferences: Table<PreferencesRecord> = {
  name: 'preferences',
  columns: {
    gymEnabled: 'bool', nutritionEnabled: 'bool', weightUnit: 'text', workoutSchedule: 'json', timeZone: 'text',
    documentsEnabled: 'bool',
  },
};

/** At most one row. */
export const targets: Table<TargetRecord> = {
  name: 'nutrition_target',
  columns: { ...nutrients, waterMl: 'int', updatedAt: 'text' },
};

export const foods: Table<FoodRecord> = {
  name: 'food_items',
  columns: {
    id: 'text', name: 'text', servingLabel: 'text', category: 'text', ...nutrients, isFavorite: 'bool', createdAt: 'text',
  },
};

export const meals: Table<MealRecord> = {
  name: 'saved_meals',
  columns: { id: 'text', name: 'text', items: 'json', createdAt: 'text' },
};

export const calorieLogs: Table<CalorieLogRecord> = {
  name: 'calorie_logs',
  columns: {
    id: 'text', dateKey: 'text', mealType: 'text', name: 'text', foodItemId: 'text', servingLabel: 'text',
    ...nutrients, createdAt: 'text',
  },
  omitNull: ['foodItemId', 'servingLabel'],
};

export const waterLogs: Table<WaterLogRecord> = {
  name: 'water_logs',
  columns: { id: 'text', dateKey: 'text', amountMl: 'int', createdAt: 'text' },
};

export const weightLogs: Table<WeightLogRecord> = {
  name: 'weight_logs',
  columns: { id: 'text', dateKey: 'text', weightKg: 'real', createdAt: 'text' },
};

export const reminders: Table<ReminderRecord> = {
  name: 'reminders',
  columns: {
    id: 'text', goalId: 'text', title: 'text', message: 'text', channel: 'text', timeOfDay: 'text',
    daysOfWeek: 'json', enabled: 'bool', lastDismissedDate: 'text', email: 'bool', dateKey: 'text',
    lastEmailedAt: 'text', createdAt: 'text',
  },
};

export const tasks: Table<TaskRecord> = {
  name: 'tasks',
  columns: {
    id: 'text', title: 'text', dateKey: 'text', doneAt: 'text', createdAt: 'text', updatedAt: 'text',
    weight: 'int', category: 'text', description: 'text',
  },
};

export const exercises: Table<ExerciseRecord> = {
  name: 'custom_exercises',
  columns: { id: 'text', name: 'text', muscleGroup: 'text', equipment: 'text', notes: 'text', createdAt: 'text' },
};

export const variations: Table<VariationRecord> = {
  name: 'workout_variations',
  columns: {
    id: 'text', split: 'text', name: 'text', exercises: 'json', isDefault: 'bool', position: 'int',
    createdAt: 'text', updatedAt: 'text',
  },
};

export const sessions: Table<SessionRecord> = {
  name: 'workout_sessions',
  columns: {
    id: 'text', title: 'text', dateKey: 'text', durationMin: 'int', notes: 'text', variationId: 'text',
    createdAt: 'text',
  },
};

export const sets: Table<SetRecord> = {
  name: 'workout_sets',
  columns: {
    id: 'text', sessionId: 'text', exerciseId: 'text', exerciseName: 'text', muscleGroup: 'text', equipment: 'text',
    setNumber: 'int', weightKg: 'real', reps: 'int', rpe: 'real', isWarmup: 'bool', createdAt: 'text',
  },
};

/** Any table, for code that walks all of them. */
export interface TableInfo {
  readonly name: string;
  readonly columns: Readonly<Record<string, Kind>>;
}

export const TABLES: readonly TableInfo[] = [
  goals, checkIns, notes, collections, preferences, targets, foods, meals, calorieLogs, waterLogs, weightLogs,
  reminders, tasks, exercises, variations, sessions, sets,
];

export function columnsOf<T>(table: Table<T>): Array<keyof T & string> {
  return Object.keys(table.columns) as Array<keyof T & string>;
}

function encode(kind: Kind, value: unknown): BindValue {
  if (value === undefined || value === null) return null;
  if (kind === 'bool') return value ? 1 : 0;
  if (kind === 'json') return JSON.stringify(value);
  return value as string | number;
}

/** Bind values for `keys`, in that order. */
export function toParams<T>(table: Table<T>, record: Partial<T>, keys = columnsOf(table)): BindValue[] {
  return keys.map((key) => encode(table.columns[key], record[key]));
}

export function fromRow<T>(table: Table<T>, row: Row): T {
  const record: Row = {};
  for (const key of columnsOf(table)) {
    const value = row[key];
    const kind = table.columns[key];
    if (value === null || value === undefined) {
      if (!table.omitNull?.includes(key)) record[key] = null;
    } else if (kind === 'bool') {
      record[key] = value === 1 || value === true;
    } else if (kind === 'json') {
      record[key] = JSON.parse(String(value));
    } else {
      record[key] = value;
    }
  }
  return record as T;
}

const quoted = (column: string) => `"${column}"`;

export function insertSql<T>(table: Table<T>, conflict?: 'IGNORE' | 'REPLACE'): string {
  const columns = columnsOf(table);
  return `INSERT${conflict ? ` OR ${conflict}` : ''} INTO ${table.name} (${columns.map(quoted).join(', ')}) `
    + `VALUES (${columns.map(() => '?').join(', ')})`;
}

/** Inserts, or on a clash over `target` overwrites only `overwrite` with the new row's values. */
export function upsertSql<T>(table: Table<T>, target: ReadonlyArray<keyof T & string>, overwrite: ReadonlyArray<keyof T & string>): string {
  return `${insertSql(table)} ON CONFLICT (${target.map(quoted).join(', ')}) DO UPDATE SET `
    + overwrite.map((column) => `${quoted(column)} = excluded.${quoted(column)}`).join(', ');
}

export function updateSql<T>(table: Table<T>, keys: ReadonlyArray<keyof T & string>): string {
  return `UPDATE ${table.name} SET ${keys.map((key) => `${quoted(key)} = ?`).join(', ')} WHERE "id" = ?`;
}
