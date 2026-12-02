import { and, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb } from '@/db';
import { foodItems, savedMeals } from '@/db/schema';
import type { SavedMealSnapshot } from '@/db/schema';
import { HttpError, readInput } from './http';
import { starterFoodById } from './nutrition';
import { calorieInput } from './nutrition-schemas';
import type { mealInput } from './nutrition-schemas';

const portionInput = calorieInput.omit({ dateKey: true, mealType: true });

export function mealRecord(row: typeof savedMeals.$inferSelect) {
  return { id: row.id, name: row.name, items: row.itemsJson, createdAt: row.createdAt };
}

export function mealPortion(item: SavedMealSnapshot) {
  return {
    name: item.name,
    foodItemId: item.foodItemId,
    servingLabel: item.servingLabel,
    calories: item.calories * item.quantity,
    protein: item.protein * item.quantity,
    carbs: item.carbs * item.quantity,
    fat: item.fat * item.quantity,
  };
}

export async function snapshotMeal(userId: string, items: z.output<typeof mealInput>['items']) {
  const customIds = [...new Set(items.flatMap((item) => (
    'foodItemId' in item && !starterFoodById.has(item.foodItemId) ? [item.foodItemId] : []
  )))];
  const customFoods = customIds.length ? await getDb().select().from(foodItems).where(and(
    eq(foodItems.userId, userId), inArray(foodItems.id, customIds),
  )) : [];
  const customById = new Map(customFoods.map((food) => [food.id, food]));

  return items.map((item): SavedMealSnapshot => {
    let snapshot: SavedMealSnapshot;
    if ('foodItemId' in item) {
      const food = starterFoodById.get(item.foodItemId) ?? customById.get(item.foodItemId);
      if (!food) throw new HttpError(404, 'Food not found');
      const { id, name, servingLabel, calories, protein, carbs, fat } = food;
      snapshot = { foodItemId: id, name, servingLabel, calories, protein, carbs, fat, quantity: item.quantity };
    } else {
      snapshot = item;
    }
    readInput(portionInput, mealPortion(snapshot));
    return snapshot;
  });
}
