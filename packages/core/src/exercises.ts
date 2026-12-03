import type { EquipmentType, ExerciseDefinition, MuscleGroup } from './types';

function exercise(id: string, name: string, muscleGroup: MuscleGroup, equipment: EquipmentType): ExerciseDefinition {
  return { id, name, muscleGroup, equipment };
}

/**
 * Curated starter catalog of common commercial-gym machines, free weights, cables,
 * and bodyweight movements. IDs are stable: logged sets reference them, so never
 * rename or reuse an ID — add a new entry instead.
 */
export const STARTER_EXERCISES: readonly ExerciseDefinition[] = [
  // Chest
  exercise('chest-press-machine', 'Chest Press Machine', 'chest', 'machine_press'),
  exercise('incline-chest-press-machine', 'Incline Chest Press Machine', 'chest', 'machine_press'),
  exercise('decline-chest-press-machine', 'Decline Chest Press Machine', 'chest', 'machine_press'),
  exercise('pec-deck', 'Pec Deck / Chest Fly Machine', 'chest', 'machine_press'),
  exercise('smith-bench-press', 'Smith Machine Bench Press', 'chest', 'smith'),
  exercise('smith-incline-bench-press', 'Smith Machine Incline Bench Press', 'chest', 'smith'),
  exercise('barbell-bench-press', 'Barbell Bench Press', 'chest', 'barbell'),
  exercise('incline-barbell-bench-press', 'Incline Barbell Bench Press', 'chest', 'barbell'),
  exercise('dumbbell-bench-press', 'Dumbbell Bench Press', 'chest', 'dumbbell'),
  exercise('incline-dumbbell-press', 'Incline Dumbbell Press', 'chest', 'dumbbell'),
  exercise('dumbbell-fly', 'Dumbbell Fly', 'chest', 'dumbbell'),
  exercise('cable-crossover', 'Cable Crossover', 'chest', 'cable'),
  exercise('push-up', 'Push-Up', 'chest', 'bodyweight'),
  exercise('chest-dip', 'Chest Dip', 'chest', 'bodyweight'),

  // Back
  exercise('lat-pulldown-machine', 'Lat Pulldown Machine', 'back', 'machine_pull'),
  exercise('close-grip-lat-pulldown', 'Close-Grip Lat Pulldown', 'back', 'machine_pull'),
  exercise('seated-cable-row', 'Seated Cable Row', 'back', 'cable'),
  exercise('t-bar-row-machine', 'T-Bar Row Machine', 'back', 'machine_pull'),
  exercise('chest-supported-row-machine', 'Chest-Supported Row Machine', 'back', 'machine_pull'),
  exercise('assisted-pull-up-machine', 'Assisted Pull-Up Machine', 'back', 'machine_pull'),
  exercise('back-extension-machine', 'Back Extension Machine', 'back', 'machine_pull'),
  exercise('straight-arm-cable-pulldown', 'Straight-Arm Cable Pulldown', 'back', 'cable'),
  exercise('deadlift', 'Deadlift', 'back', 'barbell'),
  exercise('barbell-row', 'Barbell Row', 'back', 'barbell'),
  exercise('one-arm-dumbbell-row', 'One-Arm Dumbbell Row', 'back', 'dumbbell'),
  exercise('pull-up', 'Pull-Up', 'back', 'bodyweight'),
  exercise('chin-up', 'Chin-Up', 'back', 'bodyweight'),
  exercise('kettlebell-swing', 'Kettlebell Swing', 'back', 'kettlebell'),

  // Shoulders
  exercise('shoulder-press-machine', 'Shoulder Press Machine', 'shoulders', 'machine_press'),
  exercise('lateral-raise-machine', 'Lateral Raise Machine', 'shoulders', 'machine_press'),
  exercise('rear-delt-fly-machine', 'Rear Delt Fly Machine', 'shoulders', 'machine_pull'),
  exercise('smith-shoulder-press', 'Smith Machine Shoulder Press', 'shoulders', 'smith'),
  exercise('overhead-press', 'Overhead Press', 'shoulders', 'barbell'),
  exercise('seated-dumbbell-shoulder-press', 'Seated Dumbbell Shoulder Press', 'shoulders', 'dumbbell'),
  exercise('dumbbell-lateral-raise', 'Dumbbell Lateral Raise', 'shoulders', 'dumbbell'),
  exercise('cable-lateral-raise', 'Cable Lateral Raise', 'shoulders', 'cable'),
  exercise('cable-face-pull', 'Cable Face Pull', 'shoulders', 'cable'),
  exercise('dumbbell-shrug', 'Dumbbell Shrug', 'shoulders', 'dumbbell'),

  // Legs
  exercise('leg-press-machine', 'Leg Press Machine', 'legs', 'machine_leg'),
  exercise('hack-squat-machine', 'Hack Squat Machine', 'legs', 'machine_leg'),
  exercise('leg-extension-machine', 'Leg Extension Machine', 'legs', 'machine_leg'),
  exercise('lying-leg-curl-machine', 'Lying Leg Curl Machine', 'legs', 'machine_leg'),
  exercise('seated-leg-curl-machine', 'Seated Leg Curl Machine', 'legs', 'machine_leg'),
  exercise('standing-calf-raise-machine', 'Standing Calf Raise Machine', 'legs', 'machine_leg'),
  exercise('seated-calf-raise-machine', 'Seated Calf Raise Machine', 'legs', 'machine_leg'),
  exercise('hip-abductor-machine', 'Hip Abductor Machine', 'legs', 'machine_leg'),
  exercise('hip-adductor-machine', 'Hip Adductor Machine', 'legs', 'machine_leg'),
  exercise('glute-kickback-machine', 'Glute Kickback Machine', 'legs', 'machine_leg'),
  exercise('smith-squat', 'Smith Machine Squat', 'legs', 'smith'),
  exercise('barbell-squat', 'Barbell Squat', 'legs', 'barbell'),
  exercise('front-squat', 'Front Squat', 'legs', 'barbell'),
  exercise('romanian-deadlift', 'Romanian Deadlift', 'legs', 'barbell'),
  exercise('hip-thrust', 'Hip Thrust', 'legs', 'barbell'),
  exercise('bulgarian-split-squat', 'Bulgarian Split Squat', 'legs', 'dumbbell'),
  exercise('dumbbell-walking-lunge', 'Dumbbell Walking Lunge', 'legs', 'dumbbell'),
  exercise('goblet-squat', 'Goblet Squat', 'legs', 'kettlebell'),

  // Arms
  exercise('preacher-curl-machine', 'Preacher Curl Machine', 'arms', 'machine_pull'),
  exercise('cable-bicep-curl', 'Cable Bicep Curl', 'arms', 'cable'),
  exercise('cable-tricep-pushdown', 'Cable Tricep Pushdown', 'arms', 'cable'),
  exercise('overhead-cable-tricep-extension', 'Overhead Cable Tricep Extension', 'arms', 'cable'),
  exercise('assisted-dip-machine', 'Assisted Dip Machine', 'arms', 'machine_press'),
  exercise('tricep-dip-machine', 'Seated Tricep Dip Machine', 'arms', 'machine_press'),
  exercise('barbell-curl', 'Barbell Curl', 'arms', 'barbell'),
  exercise('ez-bar-skull-crusher', 'Skull Crushers', 'arms', 'barbell'),
  exercise('close-grip-bench-press', 'Close-Grip Bench Press', 'arms', 'barbell'),
  exercise('dumbbell-curl', 'Dumbbell Curl', 'arms', 'dumbbell'),
  exercise('hammer-curl', 'Hammer Curl', 'arms', 'dumbbell'),
  exercise('bench-dip', 'Bench Dip', 'arms', 'bodyweight'),

  // Core
  exercise('ab-crunch-machine', 'Ab Crunch Machine', 'core', 'machine_press'),
  exercise('rotary-torso-machine', 'Rotary Torso Machine', 'core', 'machine_press'),
  exercise('cable-woodchopper', 'Cable Woodchopper', 'core', 'cable'),
  exercise('cable-crunch', 'Cable Crunch', 'core', 'cable'),
  exercise('hanging-leg-raise', 'Hanging Leg Raise', 'core', 'bodyweight'),
  exercise('plank', 'Plank', 'core', 'bodyweight'),
  exercise('ab-wheel-rollout', 'Ab Wheel Rollout', 'core', 'bodyweight'),
  exercise('russian-twist', 'Kettlebell Russian Twist', 'core', 'kettlebell'),
];

const STARTER_EXERCISES_BY_ID = new Map(STARTER_EXERCISES.map((entry) => [entry.id, entry]));

export function findStarterExercise(id: string): ExerciseDefinition | undefined {
  return STARTER_EXERCISES_BY_ID.get(id);
}
