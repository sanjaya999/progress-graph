import { computeDailyNutritionSummary } from '@progress-graph/core';
import type { FoodItem, MealType, Nutrients } from '@progress-graph/core';

import type { CalorieLogInput, MealSnapshot, NutritionDay, ServerCalorieLog, ServerWaterLog } from '../../lib/api';
import { formatAmount, formatNumber, round1 } from '../../lib/format';

export const MEAL_TYPES: ReadonlyArray<{ value: MealType; label: string; title: string }> = [
  { value: 'breakfast', label: 'Breakfast', title: 'Breakfast' },
  { value: 'lunch', label: 'Lunch', title: 'Lunch' },
  { value: 'dinner', label: 'Dinner', title: 'Dinner' },
  { value: 'snack', label: 'Snack', title: 'Snacks' },
];

export function mealTypeForNow(): MealType {
  const hour = new Date().getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  return hour >= 17 && hour < 22 ? 'dinner' : 'snack';
}

export function macroLine(food: Nutrients): string {
  return `P ${formatAmount(food.protein)} · C ${formatAmount(food.carbs)} · F ${formatAmount(food.fat)}`;
}

export function kcal(value: number): string {
  return `${formatNumber(value)} kcal`;
}

/** A log stores the whole portion, so nutrients are multiplied here. */
export function logForServings(food: FoodItem, servings: number, dateKey: string, mealType: MealType): CalorieLogInput {
  const label = servings === 1 ? food.servingLabel : `${formatAmount(servings)} × ${food.servingLabel}`;
  return {
    dateKey,
    mealType,
    name: food.name.slice(0, 120),
    foodItemId: food.id,
    servingLabel: label.slice(0, 120),
    calories: round1(food.calories * servings),
    protein: round1(food.protein * servings),
    carbs: round1(food.carbs * servings),
    fat: round1(food.fat * servings),
  };
}

export function mealTotals(items: MealSnapshot[]): Nutrients {
  return items.reduce<Nutrients>(
    (total, item) => ({
      calories: total.calories + item.calories * item.quantity,
      protein: total.protein + item.protein * item.quantity,
      carbs: total.carbs + item.carbs * item.quantity,
      fat: total.fat + item.fat * item.quantity,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

/** The day with its entries replaced and totals recomputed, for edits the server hasn't confirmed. */
export function withEntries(
  day: NutritionDay,
  { logs = day.logs, waterLogs = day.waterLogs }: { logs?: ServerCalorieLog[]; waterLogs?: ServerWaterLog[] },
): NutritionDay {
  return { ...day, logs, waterLogs, summary: computeDailyNutritionSummary(day.target, logs, waterLogs) };
}
