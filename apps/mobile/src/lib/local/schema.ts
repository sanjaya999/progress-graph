/**
 * SQLite schema history. Migration `n` (1-based) moves `PRAGMA user_version`
 * from n - 1 to n. Never edit a shipped migration: append one that alters the
 * tables, and keep `tables.ts` matching the result.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE IF NOT EXISTS collections (
    "id" TEXT PRIMARY KEY NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL,
    "startDate" TEXT,
    "targetDate" TEXT,
    "createdAt" TEXT NOT NULL,
    "archivedAt" TEXT
  );
  CREATE TABLE IF NOT EXISTS goals (
    "id" TEXT PRIMARY KEY NOT NULL,
    "collectionId" TEXT,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "cadence" TEXT NOT NULL,
    "weight" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "createdAt" TEXT NOT NULL,
    "archivedAt" TEXT
  );
  CREATE INDEX IF NOT EXISTS goals_collection_idx ON goals ("collectionId");
  CREATE TABLE IF NOT EXISTS check_ins (
    "id" TEXT PRIMARY KEY NOT NULL,
    "goalId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS check_ins_goal_period_uidx ON check_ins ("goalId", "periodKey");
  CREATE INDEX IF NOT EXISTS check_ins_period_idx ON check_ins ("periodKey");
  CREATE TABLE IF NOT EXISTS daily_notes (
    "id" TEXT PRIMARY KEY NOT NULL,
    "dateKey" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "gratitude" TEXT,
    "updatedAt" TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS daily_notes_date_uidx ON daily_notes ("dateKey");
  CREATE TABLE IF NOT EXISTS preferences (
    "gymEnabled" INTEGER NOT NULL,
    "nutritionEnabled" INTEGER NOT NULL,
    "weightUnit" TEXT NOT NULL,
    "workoutSchedule" TEXT,
    "timeZone" TEXT,
    "documentsEnabled" INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS nutrition_target (
    "calories" REAL NOT NULL,
    "protein" REAL NOT NULL,
    "carbs" REAL NOT NULL,
    "fat" REAL NOT NULL,
    "waterMl" INTEGER NOT NULL,
    "updatedAt" TEXT
  );
  CREATE TABLE IF NOT EXISTS food_items (
    "id" TEXT PRIMARY KEY NOT NULL,
    "name" TEXT NOT NULL,
    "servingLabel" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "calories" REAL NOT NULL,
    "protein" REAL NOT NULL,
    "carbs" REAL NOT NULL,
    "fat" REAL NOT NULL,
    "isFavorite" INTEGER NOT NULL,
    "createdAt" TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS saved_meals (
    "id" TEXT PRIMARY KEY NOT NULL,
    "name" TEXT NOT NULL,
    "items" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS calorie_logs (
    "id" TEXT PRIMARY KEY NOT NULL,
    "dateKey" TEXT NOT NULL,
    "mealType" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "foodItemId" TEXT,
    "servingLabel" TEXT,
    "calories" REAL NOT NULL,
    "protein" REAL NOT NULL,
    "carbs" REAL NOT NULL,
    "fat" REAL NOT NULL,
    "createdAt" TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS calorie_logs_date_idx ON calorie_logs ("dateKey", "createdAt");
  CREATE TABLE IF NOT EXISTS water_logs (
    "id" TEXT PRIMARY KEY NOT NULL,
    "dateKey" TEXT NOT NULL,
    "amountMl" INTEGER NOT NULL,
    "createdAt" TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS water_logs_date_idx ON water_logs ("dateKey", "createdAt");
  CREATE TABLE IF NOT EXISTS weight_logs (
    "id" TEXT PRIMARY KEY NOT NULL,
    "dateKey" TEXT NOT NULL,
    "weightKg" REAL NOT NULL,
    "createdAt" TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS weight_logs_date_uidx ON weight_logs ("dateKey");
  CREATE TABLE IF NOT EXISTS reminders (
    "id" TEXT PRIMARY KEY NOT NULL,
    "goalId" TEXT,
    "title" TEXT NOT NULL,
    "message" TEXT,
    "channel" TEXT NOT NULL,
    "timeOfDay" TEXT NOT NULL,
    "daysOfWeek" TEXT NOT NULL,
    "enabled" INTEGER NOT NULL,
    "lastDismissedDate" TEXT,
    "email" INTEGER NOT NULL,
    "dateKey" TEXT,
    "lastEmailedAt" TEXT,
    "createdAt" TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS custom_exercises (
    "id" TEXT PRIMARY KEY NOT NULL,
    "name" TEXT NOT NULL,
    "muscleGroup" TEXT NOT NULL,
    "equipment" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workout_variations (
    "id" TEXT PRIMARY KEY NOT NULL,
    "split" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "exercises" TEXT NOT NULL,
    "isDefault" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workout_sessions (
    "id" TEXT PRIMARY KEY NOT NULL,
    "title" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "durationMin" INTEGER,
    "notes" TEXT,
    "variationId" TEXT,
    "createdAt" TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS workout_sessions_date_idx ON workout_sessions ("dateKey");
  CREATE TABLE IF NOT EXISTS workout_sets (
    "id" TEXT PRIMARY KEY NOT NULL,
    "sessionId" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "exerciseName" TEXT NOT NULL,
    "muscleGroup" TEXT NOT NULL,
    "equipment" TEXT NOT NULL,
    "setNumber" INTEGER NOT NULL,
    "weightKg" REAL NOT NULL,
    "reps" INTEGER NOT NULL,
    "rpe" REAL,
    "isWarmup" INTEGER NOT NULL,
    "createdAt" TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS workout_sets_session_idx ON workout_sets ("sessionId", "setNumber");
  `,
  `
  CREATE TABLE IF NOT EXISTS tasks (
    "id" TEXT PRIMARY KEY NOT NULL,
    "title" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "doneAt" TEXT,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tasks_date_idx ON tasks ("dateKey");
  `,
  // One-day goals replace the separate tasks. Each task moves into goals under its own id, so its
  // reminder keeps pointing at it, and its tick becomes a check-in. See `oneDaySpan` for the dates.
  `
  ALTER TABLE goals ADD COLUMN "onDate" TEXT;
  INSERT OR IGNORE INTO goals ("id", "collectionId", "title", "category", "description", "cadence", "weight", "sortOrder", "createdAt", "archivedAt", "onDate")
    SELECT "id", NULL, "title", 'General', NULL, 'daily', 5, 0, "dateKey" || 'T12:00:00.000Z', "dateKey" || 'T12:00:00.000Z', "dateKey" FROM tasks;
  INSERT OR IGNORE INTO check_ins ("id", "goalId", "periodKey", "status", "note", "createdAt", "updatedAt")
    SELECT "id", "id", "dateKey", 'done', NULL, "doneAt", "doneAt" FROM tasks WHERE "doneAt" IS NOT NULL;
  DROP TABLE tasks;
  `,
];
