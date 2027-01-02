/** Logging what was eaten before: yesterday's food and saved meals. Free of React Native, so it runs under `node --test`. */
import type { CalorieLog, MealType } from '@progress-graph/core';

import type { MealSnapshot, ServerCalorieLog } from './api';
import { md5 } from './md5.ts';
import { formatAmount } from './numbers.ts';

/** What a log holds besides its id, day and meal. */
export type Portion = Pick<CalorieLog, 'name' | 'servingLabel' | 'foodItemId' | 'calories' | 'protein' | 'carbs' | 'fat'>;

/**
 * The id the server gives the copy of a log on the day after it, in its copy-yesterday route. A copy made
 * here while offline carries the same one, so it and the server's own can never both exist.
 */
export function copyId(logId: string, dateKey: string): string {
  const digest = md5(`copy-yesterday:${logId}:${dateKey}`);
  const hex = `${digest.slice(0, 12)}3${digest.slice(13, 16)}8${digest.slice(17)}`;
  return [[0, 8], [8, 12], [12, 16], [16, 20], [20, 32]].map(([from, to]) => hex.slice(from, to)).join('-');
}

const alike = (a: ServerCalorieLog, b: ServerCalorieLog) =>
  a.name === b.name && a.mealType === b.mealType && Math.round(a.calories) === Math.round(b.calories);

/** What of the day before is not on this day yet. Each log here stands for one of there. */
export function notYet(before: readonly ServerCalorieLog[], here: readonly ServerCalorieLog[], dateKey: string): ServerCalorieLog[] {
  const left = [...here];
  const take = (test: (log: ServerCalorieLog) => boolean) => {
    const at = left.findIndex(test);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  };
  const uncopied = before.filter((log) => !take((other) => other.id === copyId(log.id, dateKey)));
  return uncopied.filter((log) => !take((other) => alike(log, other)));
}

const tenth = (value: number) => Math.round(value * 10) / 10;

/** A saved meal's food as it is logged: the whole portion, with its servings in the label. */
export function portionOf({ name, servingLabel, foodItemId, quantity, calories, protein, carbs, fat }: MealSnapshot): Portion {
  const label = servingLabel && quantity !== 1 ? `${formatAmount(quantity)} × ${servingLabel}` : servingLabel;
  return {
    name: name.slice(0, 120),
    ...(label ? { servingLabel: label.slice(0, 120) } : {}),
    ...(foodItemId ? { foodItemId } : {}),
    calories: tenth(calories * quantity), protein: tenth(protein * quantity), carbs: tenth(carbs * quantity), fat: tenth(fat * quantity),
  };
}

const MEALS: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

/** The meal a saved meal's name speaks of, such as "Usual breakfast"; else the one of this hour. */
export const mealNamed = (name: string, now: MealType): MealType => MEALS.find((meal) => name.toLowerCase().includes(meal)) ?? now;
