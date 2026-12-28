/**
 * Replays an offline backup into the signed-in account through the ordinary
 * API, one request at a time. The server gives collections, goals, custom
 * exercises, variations, custom foods and meals new ids, so each new id is
 * mapped from the offline one and every later reference is rewritten.
 *
 * Every finished item is written to a ledger before the next starts. Running
 * the same backup into the same account again skips what is done, so a retry
 * after a crash or a failed item never stores anything twice.
 */
import type { ApiClient } from './api';
import type { OfflineSnapshot } from './local/snapshot';

/** The endpoints the import uses; the real `api` satisfies it. */
export interface ImportClient {
  collections: Pick<ApiClient['collections'], 'create' | 'update'>;
  goals: Pick<ApiClient['goals'], 'create' | 'update'>;
  checkIns: Pick<ApiClient['checkIns'], 'upsert'>;
  notes: Pick<ApiClient['notes'], 'save'>;
  gym: Pick<ApiClient['gym'], 'createExercise' | 'createVariation' | 'createWorkout'>;
  nutrition: Pick<ApiClient['nutrition'], 'createFood' | 'createMeal' | 'log' | 'logWater' | 'saveTarget'>;
  weight: Pick<ApiClient['weight'], 'save'>;
  reminders: Pick<ApiClient['reminders'], 'create'>;
  tasks: Pick<ApiClient['tasks'], 'create'>;
  preferences: Pick<ApiClient['preferences'], 'update'>;
}

export interface ImportLedger {
  /** The backup and the account this progress belongs to; see `ledgerSource`. */
  source: string;
  /** Keys of finished items. */
  completed: string[];
  /** `kind:offlineId` → the id the server gave the copy. */
  ids: Record<string, string>;
}

export interface LedgerStore {
  read(): Promise<ImportLedger | null>;
  write(ledger: ImportLedger): Promise<void>;
}

export interface ImportProgress {
  done: number;
  total: number;
}

export interface ImportFailure {
  /** What the item is, for the summary, e.g. `Goal “Read 20 pages”`. */
  item: string;
  message: string;
}

export interface ImportResult {
  total: number;
  /** Items finished in this run. */
  imported: number;
  /** Items an earlier run already finished. */
  alreadyDone: number;
  failures: ImportFailure[];
  /** Starter foods marked favorite. The server keeps no row for them, so the app stores these on the device. */
  starterFavoriteIds: string[];
}

interface Task {
  key: string;
  item: string;
  /** Resolves with the server's id when the copy gets a new one. */
  run: () => Promise<string | void>;
}

export function ledgerSource(snapshot: OfflineSnapshot, accountId: string): string {
  return `${snapshot.profile.id}|${snapshot.exportedAt}|${accountId}`;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function importIntoAccount({
  snapshot,
  accountId,
  client,
  ledger: store,
  onProgress,
}: {
  snapshot: OfflineSnapshot;
  /** The signed-in user's id, so progress made for one account is never reused for another. */
  accountId: string;
  client: ImportClient;
  ledger: LedgerStore;
  onProgress?: (progress: ImportProgress) => void;
}): Promise<ImportResult> {
  const source = ledgerSource(snapshot, accountId);
  const stored = await store.read();
  const ledger: ImportLedger =
    stored?.source === source
      ? { source, completed: [...stored.completed], ids: { ...stored.ids } }
      : { source, completed: [], ids: {} };
  const completed = new Set(ledger.completed);
  const failures: ImportFailure[] = [];

  /** The copy's id for an offline record that was given a new one. */
  const required = (kind: string, offlineId: string, what: string): string => {
    const id = ledger.ids[`${kind}:${offlineId}`];
    if (!id) throw new Error(`Its ${what} wasn’t imported`);
    return id;
  };
  /** Built-in exercises and starter foods keep their ids; only custom ones were given new ones. */
  const catalog = (kind: 'exercise' | 'food', id: string) => ledger.ids[`${kind}:${id}`] ?? id;

  const { data } = snapshot;
  const tasks: Task[] = [];

  for (const collection of data.collections) {
    tasks.push({
      key: `collection:${collection.id}`,
      item: `Collection “${collection.name}”`,
      run: async () =>
        (
          await client.collections.create({
            name: collection.name,
            description: collection.description ?? null,
            color: collection.color,
            startDate: collection.startDate ?? null,
            targetDate: collection.targetDate ?? null,
          })
        ).collection.id,
    });
    if (collection.archivedAt) {
      tasks.push({
        key: `collection-archive:${collection.id}`,
        item: `Collection “${collection.name}”`,
        run: async () => {
          await client.collections.update(required('collection', collection.id, 'collection'), {
            archivedAt: collection.archivedAt,
          });
        },
      });
    }
  }

  for (const goal of [...data.goals].sort((a, b) => a.sortOrder - b.sortOrder)) {
    tasks.push({
      key: `goal:${goal.id}`,
      item: `Goal “${goal.title}”`,
      run: async () =>
        (
          await client.goals.create({
            cadence: goal.cadence,
            category: goal.category,
            title: goal.title,
            ...(goal.description ? { description: goal.description } : {}),
            weight: goal.weight,
            // A collection that failed to import leaves the goal ungrouped rather than lost.
            collectionId: goal.collectionId ? (ledger.ids[`collection:${goal.collectionId}`] ?? null) : null,
          })
        ).goal.id,
    });
    if (goal.archivedAt) {
      tasks.push({
        key: `goal-archive:${goal.id}`,
        item: `Goal “${goal.title}”`,
        run: async () => {
          await client.goals.update(required('goal', goal.id, 'goal'), { archivedAt: goal.archivedAt });
        },
      });
    }
  }

  for (const checkIn of data.checkIns) {
    tasks.push({
      key: `checkin:${checkIn.id}`,
      item: `Check-in for ${checkIn.periodKey}`,
      run: async () => {
        await client.checkIns.upsert({
          goalId: required('goal', checkIn.goalId, 'goal'),
          periodKey: checkIn.periodKey,
          status: checkIn.status,
          ...(checkIn.note ? { note: checkIn.note } : {}),
        });
      },
    });
  }

  for (const note of data.notes) {
    if (note.content) {
      tasks.push({
        key: `note:${note.dateKey}:content`,
        item: `Reflection for ${note.dateKey}`,
        run: async () => {
          await client.notes.save(note.dateKey, note.content, 'content');
        },
      });
    }
    if (note.gratitude) {
      const gratitude = note.gratitude;
      tasks.push({
        key: `note:${note.dateKey}:gratitude`,
        item: `Gratitude for ${note.dateKey}`,
        run: async () => {
          await client.notes.save(note.dateKey, gratitude, 'gratitude');
        },
      });
    }
  }

  for (const exercise of data.exercises) {
    tasks.push({
      key: `exercise:${exercise.id}`,
      item: `Exercise “${exercise.name}”`,
      run: async () =>
        (
          await client.gym.createExercise({
            name: exercise.name,
            muscleGroup: exercise.muscleGroup,
            equipment: exercise.equipment,
            notes: exercise.notes ?? null,
          })
        ).exercise.id,
    });
  }

  for (const variation of [...data.variations].sort((a, b) => a.position - b.position)) {
    tasks.push({
      key: `variation:${variation.id}`,
      item: `Variation “${variation.name}”`,
      run: async () =>
        (
          await client.gym.createVariation({
            split: variation.split,
            name: variation.name,
            exercises: variation.exercises.map((entry) => ({ ...entry, exerciseId: catalog('exercise', entry.exerciseId) })),
            isDefault: variation.isDefault,
          })
        ).variation.id,
    });
  }

  for (const workout of data.workouts) {
    tasks.push({
      key: `workout:${workout.id}`,
      item: `Workout “${workout.title}” on ${workout.dateKey}`,
      run: async () => {
        // Workouts and their sets keep their client ids, which the server treats as a replay guard.
        await client.gym.createWorkout({
          id: workout.id,
          title: workout.title,
          dateKey: workout.dateKey,
          durationMin: workout.durationMin ?? null,
          notes: workout.notes ?? null,
          variationId: workout.variationId ? (ledger.ids[`variation:${workout.variationId}`] ?? null) : null,
          sets: workout.sets.map((set) => ({
            id: set.id,
            exerciseId: catalog('exercise', set.exerciseId),
            exerciseName: set.exerciseName,
            muscleGroup: set.muscleGroup,
            equipment: set.equipment,
            setNumber: set.setNumber,
            weightKg: set.weightKg,
            reps: set.reps,
            rpe: set.rpe ?? null,
            isWarmup: set.isWarmup,
          })),
        });
      },
    });
  }

  const starterFavoriteIds: string[] = [];
  for (const food of data.foods) {
    if (!food.isCustom) {
      if (food.isFavorite) starterFavoriteIds.push(food.id);
      continue;
    }
    tasks.push({
      key: `food:${food.id}`,
      item: `Food “${food.name}”`,
      run: async () =>
        (
          await client.nutrition.createFood({
            name: food.name,
            servingLabel: food.servingLabel,
            category: food.category,
            calories: food.calories,
            protein: food.protein,
            carbs: food.carbs,
            fat: food.fat,
            isFavorite: food.isFavorite,
          })
        ).food.id,
    });
  }

  for (const meal of data.meals) {
    tasks.push({
      key: `meal:${meal.id}`,
      item: `Meal “${meal.name}”`,
      run: async () => {
        // The server builds a meal from saved foods; an item whose food is gone can't be rebuilt.
        const items = meal.items.flatMap((entry) =>
          entry.foodItemId ? [{ foodItemId: catalog('food', entry.foodItemId), quantity: entry.quantity }] : [],
        );
        if (items.length === 0) throw new Error('None of its foods are saved, so it can’t be rebuilt');
        const { meal: copy } = await client.nutrition.createMeal({ name: meal.name, items });
        const left = meal.items.length - items.length;
        if (left > 0) {
          failures.push({
            item: `Meal “${meal.name}”`,
            message: `${left} ${left === 1 ? 'item was' : 'items were'} left out because the food is no longer saved`,
          });
        }
        return copy.id;
      },
    });
  }

  for (const log of data.calorieLogs) {
    tasks.push({
      key: `calories:${log.id}`,
      item: `“${log.name}” on ${log.dateKey}`,
      run: async () => {
        await client.nutrition.log({
          id: log.id,
          dateKey: log.dateKey,
          mealType: log.mealType,
          name: log.name,
          calories: log.calories,
          protein: log.protein,
          carbs: log.carbs,
          fat: log.fat,
          ...(log.foodItemId ? { foodItemId: catalog('food', log.foodItemId) } : {}),
          ...(log.servingLabel ? { servingLabel: log.servingLabel } : {}),
        });
      },
    });
  }

  for (const water of data.waterLogs) {
    tasks.push({
      key: `water:${water.id}`,
      item: `Water on ${water.dateKey}`,
      run: async () => {
        await client.nutrition.logWater({ id: water.id, dateKey: water.dateKey, amountMl: water.amountMl });
      },
    });
  }

  for (const weight of data.weightLogs) {
    tasks.push({
      key: `weight:${weight.dateKey}`,
      item: `Weight on ${weight.dateKey}`,
      run: async () => {
        await client.weight.save(weight.dateKey, weight.weightKg);
      },
    });
  }

  const oneTimeIds = new Set(data.tasks.map((task) => task.id));
  for (const { id, title, dateKey, doneAt, weight, category, description } of data.tasks) {
    tasks.push({
      key: `task:${id}`,
      item: `Task “${title}”`,
      run: async () => {
        // Tasks keep their ids, which the server treats as a replay guard, and bring their reminder along.
        const reminder = data.reminders.find((entry) => entry.goalId === id && entry.enabled);
        await client.tasks.create({ id, title, dateKey, doneAt, weight, category, description, ...(reminder && !doneAt ? { remindAt: reminder.timeOfDay } : {}) });
      },
    });
  }

  for (const reminder of data.reminders) {
    if (reminder.goalId && oneTimeIds.has(reminder.goalId)) continue;
    tasks.push({
      key: `reminder:${reminder.id}`,
      item: `Reminder “${reminder.title}”`,
      run: async () => {
        await client.reminders.create({
          // A goal that failed to import leaves a general reminder rather than none.
          goalId: reminder.goalId ? (ledger.ids[`goal:${reminder.goalId}`] ?? null) : null,
          title: reminder.title,
          message: reminder.message ?? null,
          channel: reminder.channel,
          timeOfDay: reminder.timeOfDay,
          daysOfWeek: reminder.daysOfWeek,
          enabled: reminder.enabled,
          ...(reminder.email !== undefined ? { email: reminder.email } : {}),
          ...(reminder.dateKey ? { dateKey: reminder.dateKey } : {}),
        });
      },
    });
  }

  const target = data.nutritionTarget;
  if (target) {
    tasks.push({
      key: 'nutrition-target',
      item: 'Nutrition targets',
      run: async () => {
        await client.nutrition.saveTarget(target);
      },
    });
  }

  const preferences = data.preferences;
  if (preferences) {
    tasks.push({
      key: 'preferences',
      item: 'Preferences',
      run: async () => {
        // The time zone stays the one this phone reports to the account.
        const { timeZone: _timeZone, ...rest } = preferences;
        await client.preferences.update(rest);
      },
    });
  }

  const total = tasks.length;
  let done = 0;
  let imported = 0;
  let alreadyDone = 0;
  onProgress?.({ done, total });

  for (const task of tasks) {
    if (completed.has(task.key)) {
      alreadyDone++;
    } else {
      try {
        const id = await task.run();
        if (id) ledger.ids[task.key] = id;
        ledger.completed.push(task.key);
        completed.add(task.key);
        imported++;
        await store.write({ ...ledger, completed: [...ledger.completed], ids: { ...ledger.ids } });
      } catch (error) {
        failures.push({ item: task.item, message: messageOf(error) });
      }
    }
    done++;
    onProgress?.({ done, total });
  }

  return { total, imported, alreadyDone, failures, starterFavoriteIds };
}
