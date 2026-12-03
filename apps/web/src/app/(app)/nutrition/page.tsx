'use client';

import type { MealType } from '@progress-graph/core';
import { Bookmark, Copy, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LogFoodDrawer } from '@/components/nutrition/log-food-drawer';
import { MacroHero } from '@/components/nutrition/macro-hero';
import { MealSections } from '@/components/nutrition/meal-sections';
import { SavedMealsDrawer } from '@/components/nutrition/saved-meals-drawer';
import { appendLogs, useNutritionDay } from '@/components/nutrition/use-nutrition';
import { WaterWeight } from '@/components/nutrition/water-weight';
import { useToast } from '@/components/providers/toast-provider';
import { ModuleGate } from '@/components/shell/module-gate';
import { Button } from '@/components/ui/button';
import { DateStepper } from '@/components/ui/calendar-picker';
import { ErrorNotice } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import { mealForTime, relativeDayLabel } from '@/lib/format';
import { useToday } from '@/lib/use-today';

export default function NutritionPage() {
  return (
    <ModuleGate module="nutritionEnabled" name="Nutrition tracker">
      <NutritionView />
    </ModuleGate>
  );
}

function NutritionView() {
  const today = useToday();
  const toast = useToast();
  const [dateKey, setDateKey] = useState(today);
  const [logMeal, setLogMeal] = useState<MealType | null>(null);
  const [savedOpen, setSavedOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const { data, error, isLoading, reload, mutate, addWater, undoWater } = useNutritionDay(dateKey);

  // Follow the calendar when the day rolls over while viewing "today".
  const [lastToday, setLastToday] = useState(today);
  useEffect(() => {
    if (today !== lastToday) {
      if (dateKey === lastToday) setDateKey(today);
      setLastToday(today);
    }
  }, [today, lastToday, dateKey]);

  async function copyYesterday() {
    setCopying(true);
    try {
      const { logs, copiedCount } = await api.nutrition.copyYesterday(dateKey);
      if (copiedCount) appendLogs(dateKey, logs);
      toast(copiedCount ? `Copied ${copiedCount} item${copiedCount === 1 ? '' : 's'} from the day before` : 'Nothing new to copy from the day before');
    } catch (cause) {
      toast(errorMessage(cause), { tone: 'error' });
    } finally {
      setCopying(false);
    }
  }

  return (
    <div className="flex flex-col gap-10 md:gap-12">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[32px]">Nutrition</h1>
          <p className="mt-1 text-sm text-ink-2">{relativeDayLabel(dateKey, today)}</p>
        </div>
        <DateStepper value={dateKey} onChange={setDateKey} today={today} />
      </header>

      {error && !data ? <ErrorNotice message={errorMessage(error)} onRetry={() => void reload()} /> : null}

      <MacroHero day={data} isLoading={isLoading} />

      <div className="flex flex-wrap gap-2">
        <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setLogMeal(dateKey === today ? mealForTime() : 'breakfast')}>
          Log food
        </Button>
        <Button variant="secondary" icon={<Bookmark className="size-4" aria-hidden />} onClick={() => setSavedOpen(true)}>
          Saved meals
        </Button>
        <Button variant="secondary" icon={<Copy className="size-4" aria-hidden />} loading={copying} onClick={() => void copyYesterday()}>
          Copy yesterday
        </Button>
      </div>

      <div className="grid gap-10 md:gap-12 xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-16">
        <MealSections day={data} isLoading={isLoading} onAdd={setLogMeal} mutate={mutate} />
        <div className="min-w-0 border-t border-line pt-10 xl:border-t-0 xl:pt-0">
          <WaterWeight day={data} dateKey={dateKey} addWater={addWater} undoWater={undoWater} />
        </div>
      </div>

      <LogFoodDrawer
        open={logMeal !== null}
        onClose={() => setLogMeal(null)}
        dateKey={dateKey}
        initialMeal={logMeal ?? 'breakfast'}
      />
      <SavedMealsDrawer
        open={savedOpen}
        onClose={() => setSavedOpen(false)}
        dateKey={dateKey}
        initialMeal={dateKey === today ? mealForTime() : 'breakfast'}
        dayLogs={data?.logs ?? []}
      />
    </div>
  );
}
