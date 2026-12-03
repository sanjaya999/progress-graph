BEGIN;

CREATE TABLE user_preferences (
  user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  gym_enabled boolean NOT NULL DEFAULT true,
  nutrition_enabled boolean NOT NULL DEFAULT true,
  weight_unit text NOT NULL DEFAULT 'kg',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_preferences_valid_weight_unit CHECK (weight_unit IN ('kg', 'lb'))
);

CREATE TABLE custom_exercises (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL,
  muscle_group text NOT NULL,
  equipment text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_exercises_valid_muscle_group
    CHECK (muscle_group IN ('chest', 'back', 'shoulders', 'legs', 'arms', 'core')),
  CONSTRAINT custom_exercises_valid_equipment CHECK (equipment IN (
    'machine_press', 'machine_pull', 'machine_leg', 'cable', 'barbell',
    'dumbbell', 'smith', 'kettlebell', 'bodyweight'
  ))
);

CREATE INDEX custom_exercises_user_name_idx ON custom_exercises (user_id, name);

CREATE TABLE workout_sessions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title text NOT NULL,
  date_key text NOT NULL,
  duration_min integer,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workout_sessions_id_user_id_unique UNIQUE (id, user_id),
  CONSTRAINT workout_sessions_valid_duration CHECK (duration_min >= 0)
);

CREATE INDEX workout_sessions_user_date_idx ON workout_sessions (user_id, date_key);

CREATE TABLE workout_sets (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  session_id text NOT NULL,
  exercise_id text NOT NULL,
  exercise_name text NOT NULL,
  muscle_group text NOT NULL,
  equipment text NOT NULL,
  set_number integer NOT NULL,
  weight_kg real NOT NULL,
  reps integer NOT NULL,
  rpe real,
  is_warmup boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workout_sets_session_owner_fk
    FOREIGN KEY (session_id, user_id) REFERENCES workout_sessions (id, user_id) ON DELETE CASCADE,
  CONSTRAINT workout_sets_valid_muscle_group
    CHECK (muscle_group IN ('chest', 'back', 'shoulders', 'legs', 'arms', 'core')),
  CONSTRAINT workout_sets_valid_equipment CHECK (equipment IN (
    'machine_press', 'machine_pull', 'machine_leg', 'cable', 'barbell',
    'dumbbell', 'smith', 'kettlebell', 'bodyweight'
  )),
  CONSTRAINT workout_sets_nonnegative_weight CHECK (weight_kg >= 0),
  CONSTRAINT workout_sets_positive_reps CHECK (reps > 0),
  CONSTRAINT workout_sets_valid_rpe CHECK (rpe BETWEEN 1 AND 10)
);

CREATE INDEX workout_sets_user_exercise_created_idx ON workout_sets (user_id, exercise_id, created_at);
CREATE INDEX workout_sets_session_set_number_idx ON workout_sets (session_id, set_number);

COMMIT;
