'use client';

import type { MealType } from '@progress-graph/core';
import { Bookmark, ChevronLeft, ChevronRight, Copy, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LogFoodDrawer } from '@/components/nutrition/log-food-drawer';
import { MacroHero } from '@/components/nutrition/macro-hero';
import { MealSections } from '@/components/nutrition/meal-sections';
import { SavedMealsDrawer } from '@/components/nutrition/saved-meals-drawer';
import { appendLogs, useNutritionDay } from '@/components/nutrition/use-nutrition';
import { WaterWeight } from '@/components/nutrition/water-weight';
import { useToast } from '@/components/providers/toast-provider';
import { ModuleGate } from '@/components/shell/module-gate';
import { Button, IconButton } from '@/components/ui/button';
import { ErrorNotice } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import { formatLongDate, mealForTime, relativeDayLabel, shiftDateKey } from '@/lib/format';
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
        <nav aria-label="Choose day" className="flex items-center gap-1">
          <IconButton label="Previous day" tone="outline" size="sm" onClick={() => setDateKey((key) => shiftDateKey(key, -1))}>
            <ChevronLeft className="size-4" aria-hidden />
          </IconButton>
          <span className="num min-w-[116px] text-center text-[15px] font-semibold" aria-live="polite">{formatLongDate(dateKey)}</span>
          <IconButton
            label="Next day"
            tone="outline"
            size="sm"
            disabled={dateKey >= today}
            onClick={() => setDateKey((key) => shiftDateKey(key, 1))}
          >
            <ChevronRight className="size-4" aria-hidden />
          </IconButton>
          {dateKey !== today ? (
            <Button size="sm" variant="ghost" className="ml-1" onClick={() => setDateKey(today)}>Today</Button>
          ) : null}
        </nav>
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

      <MealSections day={data} isLoading={isLoading} onAdd={setLogMeal} mutate={mutate} />

      <div className="border-t border-line pt-10">
        <WaterWeight day={data} dateKey={dateKey} addWater={addWater} undoWater={undoWater} />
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
