'use client';

import type { MealType } from '@progress-graph/core';
import { Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/components/providers/toast-provider';
import { IconButton } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import type { CalorieLogRecord, NutritionDay } from '@/lib/api-client';
import { formatAmount, MEAL_LABEL, MEAL_TYPES } from '@/lib/format';
import { invalidate } from '@/lib/use-api';
import { withSummary } from './use-nutrition';

export function MealSections({
  day, isLoading, onAdd, mutate,
}: {
  day?: NutritionDay;
  isLoading: boolean;
  onAdd: (meal: MealType) => void;
  mutate: (updater: (current: NutritionDay | undefined) => NutritionDay | undefined) => () => void;
}) {
  const toast = useToast();

  async function remove(log: CalorieLogRecord) {
    const rollback = mutate((current) => current && withSummary({ ...current, logs: current.logs.filter((item) => item.id !== log.id) }));
    try {
      await api.nutrition.removeLog(log.id);
      void invalidate('analytics');
    } catch (error) {
      rollback();
      toast(errorMessage(error, 'Could not delete'), { tone: 'error' });
    }
  }

  if (isLoading || !day) {
    return <div className="flex flex-col gap-6">{MEAL_TYPES.map((meal) => <Skeleton key={meal} className="h-20" />)}</div>;
  }

  return (
    <div className="flex flex-col gap-8">
      {MEAL_TYPES.map((meal) => {
        const logs = day.logs.filter((log) => log.mealType === meal);
        const kcal = logs.reduce((sum, log) => sum + log.calories, 0);
        return (
          <section key={meal} aria-labelledby={`meal-${meal}`}>
            <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
              <div className="flex items-baseline gap-3">
                <h3 id={`meal-${meal}`} className="text-lg font-bold tracking-[-0.01em]">{MEAL_LABEL[meal]}</h3>
                <span className="num text-[13px] text-ink-2">{formatAmount(kcal, 0)} kcal</span>
              </div>
              <button
                type="button"
                onClick={() => onAdd(meal)}
                className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-ink transition-[background-color,transform] hover:bg-subtle active:scale-[0.96]"
              >
                <Plus className="size-4" aria-hidden /> Add
              </button>
            </div>
            {logs.length === 0 ? (
              <p className="py-3.5 text-sm text-ink-2">Nothing logged</p>
            ) : (
              <ul className="divide-y divide-line">
                {logs.map((log) => (
                  <li key={log.id} className="group flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium">{log.name}</p>
                      <p className="num truncate text-[13px] text-ink-2">
                        {log.servingLabel ? `${log.servingLabel} · ` : ''}P {formatAmount(log.protein)} · C {formatAmount(log.carbs)} · F {formatAmount(log.fat)}
                      </p>
                    </div>
                    <span className="num shrink-0 text-sm font-semibold">{formatAmount(log.calories, 0)}</span>
                    <IconButton
                      label={`Delete ${log.name}`}
                      size="sm"
                      onClick={() => void remove(log)}
                      className="text-ink-2 hover:text-miss md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
