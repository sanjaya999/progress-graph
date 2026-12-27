/**
 * The offline backup file. Offline mode keeps every record in SQLite on the
 * device; this is the JSON a user exports, imports again, or uploads into an
 * online account. Each list holds the same shape the server's API returns, so
 * the upload replays them through the ordinary API client.
 */
import type {
  CheckIn,
  Collection,
  DailyNote,
  ExerciseDefinition,
  NutritionTarget,
  Task,
  UserPreferences,
  WorkoutVariation,
} from '@progress-graph/core';

import type {
  ServerCalorieLog,
  ServerFood,
  ServerGoal,
  ServerMeal,
  ServerReminder,
  ServerWaterLog,
  ServerWeightLog,
  ServerWorkout,
} from '../api';

export const OFFLINE_SNAPSHOT_FORMAT = 'progress-graph.offline';
export const OFFLINE_SNAPSHOT_VERSION = 1;

/** Who uses the app offline. Stored on the device as JSON, never sent anywhere. */
export interface OfflineProfile {
  id: string;
  name: string;
  createdAt: string;
  /** IANA zone, e.g. "Asia/Kathmandu". */
  timeZone: string;
}

export interface OfflineData {
  goals: ServerGoal[];
  checkIns: Array<CheckIn & { id: string }>;
  notes: DailyNote[];
  collections: Collection[];
  /** Custom exercises only; the built-in catalog ships with the app. */
  exercises: ExerciseDefinition[];
  workouts: ServerWorkout[];
  variations: WorkoutVariation[];
  calorieLogs: ServerCalorieLog[];
  /** Custom foods only; the starter catalog ships with the app and, as on the server, can't be favorited. */
  foods: ServerFood[];
  meals: ServerMeal[];
  waterLogs: ServerWaterLog[];
  weightLogs: ServerWeightLog[];
  reminders: ServerReminder[];
  /** Missing from files made before tasks; reading one gives an empty list. A task's reminder is among `reminders`. */
  tasks: Array<Omit<Task, 'remindAt'>>;
  nutritionTarget: NutritionTarget | null;
  preferences: UserPreferences | null;
}

export interface OfflineSnapshot {
  format: typeof OFFLINE_SNAPSHOT_FORMAT;
  version: typeof OFFLINE_SNAPSHOT_VERSION;
  exportedAt: string;
  profile: OfflineProfile;
  data: OfflineData;
}
