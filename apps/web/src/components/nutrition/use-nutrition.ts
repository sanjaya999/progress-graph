'use client';

import { computeDailyNutritionSummary } from '@progress-graph/core';
import type { CalorieLog } from '@progress-graph/core';
import { useCallback } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { api, errorMessage } from '@/lib/api-client';
import type { CalorieLogRecord, NutritionDay, WaterLogRecord } from '@/lib/api-client';
import { nutritionKey, queries } from '@/lib/api-queries';
import { invalidate, mutateCache, useApi } from '@/lib/use-api';

let nextWaterId = 0;
const pendingWater = new Map<string, Promise<WaterLogRecord | null>>();

/** Recompute the summary locally so optimistic writes render correct totals. */
export function withSummary(day: NutritionDay): NutritionDay {
  return { ...day, summary: computeDailyNutritionSummary(day.target, day.logs, day.waterLogs) };
}

export function useNutritionDay(dateKey: string) {
  const query = useApi(...queries.nutrition(dateKey));
  const toast = useToast();
  const { mutate } = query;

  const addWater = useCallback(async (amountMl: number) => {
    const temp: WaterLogRecord = { id: `optimistic-water-${++nextWaterId}`, dateKey, amountMl, createdAt: new Date().toISOString() };
    mutate((day) => day && withSummary({ ...day, waterLogs: [...day.waterLogs, temp] }));
    const request = api.nutrition.addWater(dateKey, amountMl).then(
      ({ waterLog }) => {
        mutate((day) => day && withSummary({
          ...day,
          waterLogs: day.waterLogs.map((log) => (log.id === temp.id ? waterLog : log)),
        }));
        return waterLog;
      },
      (error: unknown) => {
        mutate((day) => day && withSummary({ ...day, waterLogs: day.waterLogs.filter((log) => log.id !== temp.id) }));
        toast(errorMessage(error, 'Could not log water'), { tone: 'error' });
        return null;
      },
    ).finally(() => pendingWater.delete(temp.id));
    pendingWater.set(temp.id, request);
    await request;
  }, [dateKey, mutate, toast]);

  const undoWater = useCallback(async (log: WaterLogRecord) => {
    const pending = pendingWater.get(log.id);
    mutate((day) => day && withSummary({ ...day, waterLogs: day.waterLogs.filter((item) => item.id !== log.id) }));
    if (pending) {
      const saved = await pending;
      if (!saved) return;
      log = saved;
    }
    try {
      await api.nutrition.removeWater(log.id);
    } catch (error) {
      mutate((day) => {
        if (!day || day.waterLogs.some((item) => item.id === log.id)) return day;
        const waterLogs = [...day.waterLogs, log].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return withSummary({ ...day, waterLogs });
      });
      toast(errorMessage(error, 'Could not undo'), { tone: 'error' });
    }
  }, [mutate, toast]);

  const refreshAll = useCallback(() => invalidate(nutritionKey(dateKey), 'analytics'), [dateKey]);

  return { ...query, addWater, undoWater, refreshAll };
}

export function useWeightHistory() {
  return useApi(...queries.weight);
}

/** Append server-created logs to a day's cached nutrition and refresh dependents. */
export function appendLogs(dateKey: string, logs: CalorieLogRecord[]) {
  mutateCache<NutritionDay>(nutritionKey(dateKey), (day) => day && withSummary({ ...day, logs: [...day.logs, ...logs] }));
  void invalidate('analytics');
}

export async function logFood(input: Omit<CalorieLog, 'id'>) {
  const { log } = await api.nutrition.log(input);
  appendLogs(input.dateKey, [log]);
  return log;
}

const FAVORITES_KEY = 'pg-fav-foods';

/** Starter foods are read-only on the server, so their stars live on this device. */
export function readStarterFavorites(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function writeStarterFavorites(ids: string[]) {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids));
  } catch {
    // Storage unavailable: favorites last for this session only.
  }
}
