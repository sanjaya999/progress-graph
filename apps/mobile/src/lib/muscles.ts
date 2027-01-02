/**
 * Which muscles every exercise of the catalogue works, and how many sets each muscle got. A main muscle
 * gets the whole set, a helping one half. Free of React Native, so it runs under `node --test`.
 */
import type { MuscleGroup } from '@progress-graph/core';

import { daysApart } from './graph.ts';
import type { Muscle } from './body.ts';

/** Main muscles, then the ones that help. */
export type Works = readonly [main: readonly Muscle[], helping: readonly Muscle[]];

/** By the ids of `STARTER_EXERCISES` in core. A new exercise there needs its line here; a test says so. */
export const EXERCISE_MUSCLES: Readonly<Record<string, Works>> = {
  'chest-press-machine': [['chest'], ['triceps', 'front-delts']],
  'incline-chest-press-machine': [['chest', 'front-delts'], ['triceps']],
  'decline-chest-press-machine': [['chest'], ['triceps', 'front-delts']],
  'pec-deck': [['chest'], ['front-delts']],
  'smith-bench-press': [['chest'], ['triceps', 'front-delts']],
  'smith-incline-bench-press': [['chest', 'front-delts'], ['triceps']],
  'barbell-bench-press': [['chest'], ['triceps', 'front-delts']],
  'incline-barbell-bench-press': [['chest', 'front-delts'], ['triceps']],
  'dumbbell-bench-press': [['chest'], ['triceps', 'front-delts']],
  'incline-dumbbell-press': [['chest', 'front-delts'], ['triceps']],
  'dumbbell-fly': [['chest'], ['front-delts']],
  'cable-crossover': [['chest'], ['front-delts']],
  'push-up': [['chest'], ['triceps', 'front-delts', 'abs']],
  'chest-dip': [['chest', 'triceps'], ['front-delts']],
  'lat-pulldown-machine': [['lats'], ['biceps', 'upper-back', 'rear-delts']],
  'close-grip-lat-pulldown': [['lats'], ['biceps', 'upper-back']],
  'seated-cable-row': [['lats', 'upper-back'], ['biceps', 'rear-delts', 'trapezius']],
  't-bar-row-machine': [['lats', 'upper-back'], ['biceps', 'rear-delts', 'trapezius']],
  'chest-supported-row-machine': [['upper-back', 'lats'], ['biceps', 'rear-delts', 'trapezius']],
  'assisted-pull-up-machine': [['lats'], ['biceps', 'upper-back']],
  'back-extension-machine': [['lower-back'], ['glutes', 'hamstring']],
  'straight-arm-cable-pulldown': [['lats'], ['triceps', 'abs']],
  deadlift: [['lower-back', 'glutes', 'hamstring'], ['trapezius', 'upper-back', 'quadriceps', 'forearm']],
  'barbell-row': [['lats', 'upper-back'], ['biceps', 'rear-delts', 'lower-back', 'forearm']],
  'one-arm-dumbbell-row': [['lats', 'upper-back'], ['biceps', 'rear-delts']],
  'pull-up': [['lats'], ['biceps', 'upper-back', 'forearm']],
  'chin-up': [['lats', 'biceps'], ['upper-back', 'forearm']],
  'kettlebell-swing': [['glutes', 'hamstring'], ['lower-back', 'abs', 'front-delts']],
  'shoulder-press-machine': [['front-delts'], ['triceps']],
  'lateral-raise-machine': [['front-delts'], ['trapezius']],
  'rear-delt-fly-machine': [['rear-delts'], ['upper-back', 'trapezius']],
  'smith-shoulder-press': [['front-delts'], ['triceps']],
  'overhead-press': [['front-delts'], ['triceps', 'trapezius', 'abs']],
  'seated-dumbbell-shoulder-press': [['front-delts'], ['triceps']],
  'dumbbell-lateral-raise': [['front-delts'], ['trapezius']],
  'cable-lateral-raise': [['front-delts'], ['trapezius']],
  'cable-face-pull': [['rear-delts'], ['upper-back', 'trapezius']],
  'dumbbell-shrug': [['trapezius'], ['forearm']],
  'leg-press-machine': [['quadriceps'], ['glutes', 'hamstring', 'adductors']],
  'hack-squat-machine': [['quadriceps'], ['glutes', 'adductors']],
  'leg-extension-machine': [['quadriceps'], []],
  'lying-leg-curl-machine': [['hamstring'], ['calves']],
  'seated-leg-curl-machine': [['hamstring'], ['calves']],
  'standing-calf-raise-machine': [['calves'], []],
  'seated-calf-raise-machine': [['calves'], []],
  'hip-abductor-machine': [['abductors'], ['glutes']],
  'hip-adductor-machine': [['adductors'], []],
  'glute-kickback-machine': [['glutes'], ['hamstring']],
  'smith-squat': [['quadriceps', 'glutes'], ['adductors', 'hamstring']],
  'barbell-squat': [['quadriceps', 'glutes'], ['adductors', 'hamstring', 'lower-back']],
  'front-squat': [['quadriceps'], ['glutes', 'adductors', 'abs']],
  'romanian-deadlift': [['hamstring', 'glutes'], ['lower-back', 'forearm']],
  'hip-thrust': [['glutes'], ['hamstring', 'quadriceps']],
  'bulgarian-split-squat': [['quadriceps', 'glutes'], ['adductors', 'hamstring', 'abductors']],
  'dumbbell-walking-lunge': [['quadriceps', 'glutes'], ['hamstring', 'adductors', 'abductors']],
  'goblet-squat': [['quadriceps'], ['glutes', 'adductors', 'abs']],
  'preacher-curl-machine': [['biceps'], ['forearm']],
  'cable-bicep-curl': [['biceps'], ['forearm']],
  'cable-tricep-pushdown': [['triceps'], []],
  'overhead-cable-tricep-extension': [['triceps'], []],
  'assisted-dip-machine': [['triceps'], ['chest', 'front-delts']],
  'tricep-dip-machine': [['triceps'], ['chest', 'front-delts']],
  'barbell-curl': [['biceps'], ['forearm']],
  'ez-bar-skull-crusher': [['triceps'], []],
  'close-grip-bench-press': [['triceps'], ['chest', 'front-delts']],
  'dumbbell-curl': [['biceps'], ['forearm']],
  'hammer-curl': [['biceps', 'forearm'], []],
  'bench-dip': [['triceps'], ['chest', 'front-delts']],
  'ab-crunch-machine': [['abs'], []],
  'rotary-torso-machine': [['obliques'], ['abs']],
  'cable-woodchopper': [['obliques'], ['abs']],
  'cable-crunch': [['abs'], ['obliques']],
  'hanging-leg-raise': [['abs'], ['obliques', 'forearm']],
  plank: [['abs'], ['obliques', 'lower-back']],
  'ab-wheel-rollout': [['abs'], ['obliques', 'lats']],
  'russian-twist': [['obliques'], ['abs']],
};

/** An exercise somebody made has only its group, so all of the group's muscles light up. */
export const GROUP_MUSCLES: Readonly<Record<MuscleGroup, readonly Muscle[]>> = {
  chest: ['chest'],
  back: ['lats', 'upper-back', 'lower-back', 'trapezius'],
  shoulders: ['front-delts', 'rear-delts'],
  legs: ['quadriceps', 'hamstring', 'glutes', 'calves', 'adductors', 'abductors'],
  arms: ['biceps', 'triceps', 'forearm'],
  core: ['abs', 'obliques'],
};

/** In this order where two have the same number of sets. */
export const MUSCLE_NAME: Readonly<Record<Muscle, string>> = {
  chest: 'Chest',
  'front-delts': 'Shoulders',
  'rear-delts': 'Rear shoulders',
  trapezius: 'Traps',
  'upper-back': 'Upper back',
  lats: 'Lats',
  'lower-back': 'Lower back',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearm: 'Forearms',
  obliques: 'Side abs',
  glutes: 'Glutes',
  abductors: 'Side glutes',
  quadriceps: 'Quads',
  adductors: 'Inner thighs',
  hamstring: 'Hamstrings',
  calves: 'Calves',
  abs: 'Abs',
};

export function worksOf(exerciseId: string, group: MuscleGroup): Works {
  return Object.hasOwn(EXERCISE_MUSCLES, exerciseId) ? EXERCISE_MUSCLES[exerciseId] : [GROUP_MUSCLES[group] ?? [], []];
}

/** The main and helping muscles of several exercises together; one that is main anywhere is main. */
export function worksTogether(exercises: ReadonlyArray<{ exerciseId: string; muscleGroup: MuscleGroup }>): Works {
  const works = exercises.map(({ exerciseId, muscleGroup }) => worksOf(exerciseId, muscleGroup));
  const main = new Set(works.flatMap(([all]) => all));
  return [[...main], [...new Set(works.flatMap(([, all]) => all))].filter((muscle) => !main.has(muscle))];
}

/** Muscles that are best seen from the front. */
const AHEAD: ReadonlySet<Muscle> = new Set(['chest', 'front-delts', 'biceps', 'forearm', 'quadriceps', 'adductors', 'abs', 'obliques']);
export const bestSide = (muscle: Muscle | undefined) => (!muscle || AHEAD.has(muscle) ? 'front' : 'back');

interface Trained {
  dateKey: string;
  sets: ReadonlyArray<{ exerciseId: string; exerciseName: string; muscleGroup: MuscleGroup; isWarmup: boolean }>;
}

export interface MuscleSets {
  sets: number;
  /** The exercises behind it, most sets first. */
  work: Array<{ exerciseId: string; name: string; sets: number; helps: boolean }>;
  /** The last day it was trained. */
  last: string;
}

/** Working sets per muscle in the `days` days that end today. A muscle without any is left out. */
export function setsPerMuscle(workouts: readonly Trained[], today: string, days: number): Map<Muscle, MuscleSets> {
  const found = new Map<Muscle, MuscleSets>();
  for (const { dateKey, sets } of workouts) {
    const ago = daysApart(dateKey, today);
    if (ago < 0 || ago >= days) continue;
    for (const set of sets) {
      if (set.isWarmup) continue;
      worksOf(set.exerciseId, set.muscleGroup).forEach((muscles, helping) => {
        const share = helping ? 0.5 : 1;
        for (const muscle of muscles) {
          const entry = found.get(muscle) ?? { sets: 0, work: [], last: dateKey };
          entry.sets += share;
          if (dateKey > entry.last) entry.last = dateKey;
          const seen = entry.work.find((work) => work.exerciseId === set.exerciseId);
          if (seen) seen.sets += share;
          else entry.work.push({ exerciseId: set.exerciseId, name: set.exerciseName, sets: share, helps: helping === 1 });
          found.set(muscle, entry);
        }
      });
    }
  }
  for (const entry of found.values()) entry.work.sort((a, b) => b.sets - a.sets);
  return found;
}

/** Every muscle, most sets first. */
export function rankedMuscles(sets: ReadonlyMap<Muscle, MuscleSets>): Muscle[] {
  const of = (muscle: Muscle) => sets.get(muscle)?.sets ?? 0;
  return (Object.keys(MUSCLE_NAME) as Muscle[]).sort((a, b) => of(b) - of(a));
}

/** How much of the strong color each step of the map holds, from no set at all to plenty. */
export const HEAT = [0.22, 0.42, 0.6, 0.8, 1] as const;
/** From this many sets on a muscle is as bright as it gets. */
export const PLENTY = { week: 12, month: 48 } as const;

/** The step of `HEAT` for a number of sets. */
export function heatOf(sets: number, plenty: number): number {
  return sets <= 0 ? 0 : sets < plenty / 3 ? 1 : sets < plenty / 1.5 ? 2 : sets < plenty ? 3 : 4;
}

/** "1 set", "4.5 sets". */
export const setCount = (sets: number) => `${sets} ${sets === 1 ? 'set' : 'sets'}`;
