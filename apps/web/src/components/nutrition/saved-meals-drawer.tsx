'use client';

import type { MealType } from '@progress-graph/core';
import { ArrowLeft, Bookmark, Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { Button, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { EmptyState, Field, Input, PillGroup, Skeleton } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api-client';
import type { CalorieLogRecord, SavedMealItemInput, SavedMealRecord } from '@/lib/api-client';
import { formatAmount, MEAL_LABEL, MEAL_TYPES, roundTo } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { appendLogs } from './use-nutrition';

type DraftItem = { key: string; label: string; serving?: string; kcalPerUnit: number; quantity: number; input: SavedMealItemInput };

function mealTotals(meal: SavedMealRecord) {
  return meal.items.reduce((totals, item) => ({
    calories: totals.calories + item.calories * item.quantity,
    protein: totals.protein + item.protein * item.quantity,
    carbs: totals.carbs + item.carbs * item.quantity,
    fat: totals.fat + item.fat * item.quantity,
  }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
}

export function SavedMealsDrawer({
  open, onClose, dateKey, initialMeal, dayLogs,
}: {
  open: boolean;
  onClose: () => void;
  dateKey: string;
  initialMeal: MealType;
  dayLogs: CalorieLogRecord[];
}) {
  const toast = useToast();
  const { data, isLoading, mutate } = useApi(open ? 'meals' : null, api.nutrition.meals);
  const [meal, setMeal] = useState<MealType>(initialMeal);
  const [view, setView] = useState<'list' | 'create'>('list');
  const [logging, setLogging] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SavedMealRecord | null>(null);

  useEffect(() => {
    if (open) {
      setMeal(initialMeal);
      setView('list');
    }
  }, [open, initialMeal]);

  async function logMeal(saved: SavedMealRecord) {
    setLogging(saved.id);
    try {
      const { logs } = await api.nutrition.logMeal(saved.id, { dateKey, mealType: meal });
      appendLogs(dateKey, logs);
      toast(`Logged ${saved.name} to ${MEAL_LABEL[meal]}`, { tone: 'success' });
    } catch (error) {
      toast(errorMessage(error, 'Could not log meal'), { tone: 'error' });
    } finally {
      setLogging(null);
    }
  }

  async function remove(saved: SavedMealRecord) {
    try {
      await api.nutrition.removeMeal(saved.id);
      mutate((current) => current && { meals: current.meals.filter((item) => item.id !== saved.id) });
      toast('Saved meal deleted');
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
      throw error;
    }
  }

  const meals = data?.meals ?? [];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={view === 'list' ? 'Saved meals' : 'New saved meal'}
      description={view === 'list' ? 'Your go-to combos, logged in one tap.' : 'Combine foods you often eat together.'}
      size="lg"
      headerAction={view === 'create' ? (
        <IconButton label="Back to saved meals" size="sm" tone="subtle" onClick={() => setView('list')}>
          <ArrowLeft className="size-4" aria-hidden />
        </IconButton>
      ) : undefined}
    >
      {view === 'create' ? (
        <CreateMeal
          dayLogs={dayLogs}
          onCreated={(created) => {
            mutate((current) => ({ meals: [...(current?.meals ?? []), created] }));
            setView('list');
          }}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PillGroup<MealType>
              label="Log into meal"
              size="sm"
              value={meal}
              onChange={setMeal}
              options={MEAL_TYPES.map((value) => ({ value, label: MEAL_LABEL[value] }))}
            />
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setView('create')}>
              New meal
            </Button>
          </div>
          {isLoading ? (
            <div className="flex flex-col gap-3">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-16" />)}</div>
          ) : meals.length === 0 ? (
            <EmptyState
              icon={<Bookmark className="size-5" aria-hidden />}
              title="No saved meals yet"
              body="Save your usual breakfast or post-workout combo once, then log it with one tap."
              action={<Button onClick={() => setView('create')} icon={<Plus className="size-4" aria-hidden />}>Create a saved meal</Button>}
            />
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {meals.map((saved) => {
                const totals = mealTotals(saved);
                return (
                  <li key={saved.id} className="flex items-center gap-3 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold">{saved.name}</p>
                      <p className="num truncate text-[13px] text-ink-2">
                        {saved.items.length} item{saved.items.length === 1 ? '' : 's'} · {formatAmount(totals.calories, 0)} kcal · P {formatAmount(totals.protein, 0)} · C {formatAmount(totals.carbs, 0)} · F {formatAmount(totals.fat, 0)}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-ink-3">{saved.items.map((item) => item.name).join(', ')}</p>
                    </div>
                    <Button size="sm" loading={logging === saved.id} onClick={() => void logMeal(saved)}>Log</Button>
                    <IconButton label={`Delete ${saved.name}`} size="sm" onClick={() => setDeleting(saved)} className="hover:text-miss">
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete saved meal?"
        body={<>“{deleting?.name}” will be removed. Meals you already logged stay in your diary.</>}
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
      />
    </Sheet>
  );
}

function CreateMeal({ dayLogs, onCreated }: { dayLogs: CalorieLogRecord[]; onCreated: (meal: SavedMealRecord) => void }) {
  const toast = useToast();
  const { data } = useApi('foods', () => api.nutrition.foods());
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<DraftItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return (data?.foods ?? []).filter((food) => food.name.toLowerCase().includes(term)).slice(0, 8);
  }, [data, query]);

  const loggedMeals = MEAL_TYPES.filter((type) => dayLogs.some((log) => log.mealType === type));

  function addItem(item: DraftItem) {
    setItems((current) => {
      const existing = current.find((entry) => entry.key === item.key);
      if (existing) return current.map((entry) => (entry.key === item.key ? { ...entry, quantity: entry.quantity + 1 } : entry));
      return [...current, item];
    });
  }

  function fromDay(type: (typeof MEAL_TYPES)[number]) {
    for (const log of dayLogs.filter((entry) => entry.mealType === type)) {
      addItem({
        key: `log-${log.id}`,
        label: log.name,
        serving: log.servingLabel,
        kcalPerUnit: log.calories,
        quantity: 1,
        input: {
          name: log.name,
          ...(log.servingLabel ? { servingLabel: log.servingLabel } : {}),
          quantity: 1,
          calories: log.calories,
          protein: log.protein,
          carbs: log.carbs,
          fat: log.fat,
        },
      });
    }
    if (!name.trim()) setName(MEAL_LABEL[type]);
  }

  function setQuantity(key: string, delta: number) {
    setItems((current) => current
      .map((entry) => (entry.key === key ? { ...entry, quantity: roundTo(Math.max(0, entry.quantity + delta), 2) } : entry))
      .filter((entry) => entry.quantity > 0));
  }

  async function save() {
    if (!name.trim()) return setError('Name this meal');
    if (!items.length) return setError('Add at least one food');
    setError(null);
    setSaving(true);
    try {
      const { meal } = await api.nutrition.createMeal({
        name: name.trim(),
        items: items.map((item) => ({ ...item.input, quantity: item.quantity })),
      });
      toast(`${meal.name} saved`, { tone: 'success' });
      onCreated(meal);
    } catch (cause) {
      toast(errorMessage(cause, 'Could not save meal'), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const total = items.reduce((sum, item) => sum + item.kcalPerUnit * item.quantity, 0);

  return (
    <div className="flex flex-col gap-5">
      <Field label="Meal name" htmlFor="saved-meal-name">
        <Input id="saved-meal-name" data-autofocus value={name} maxLength={120} placeholder="Weekday breakfast" onChange={(event) => setName(event.target.value)} />
      </Field>

      {loggedMeals.length ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">Start from this day</span>
          <div className="flex flex-wrap gap-1.5">
            {loggedMeals.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => fromDay(type)}
                className="h-8 rounded-full border border-line-strong px-3 text-[13px] font-semibold hover:border-ink"
              >
                + {MEAL_LABEL[type]}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">Add foods</span>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-ink-2" aria-hidden />
          <Input type="search" aria-label="Search foods to add" placeholder="Search foods" value={query} onChange={(event) => setQuery(event.target.value)} className="rounded-full pl-11" />
        </div>
        {results.length ? (
          <ul className="divide-y divide-line">
            {results.map((food) => (
              <li key={food.id}>
                <button
                  type="button"
                  onClick={() => {
                    addItem({
                      key: food.id, label: food.name, serving: food.servingLabel, kcalPerUnit: food.calories, quantity: 1,
                      input: { foodItemId: food.id, quantity: 1 },
                    });
                    setQuery('');
                  }}
                  className="-mx-2 flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-hover"
                >
                  <Plus className="size-4 shrink-0 text-ink-2" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{food.name}</span>
                  <span className="num text-[13px] text-ink-2">{formatAmount(food.calories, 0)} kcal</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="border-t border-line pt-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[13px] font-semibold">In this meal</span>
          <span className="num text-[13px] text-ink-2">{formatAmount(total, 0)} kcal</span>
        </div>
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-2">Search above to add foods.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {items.map((item) => (
              <li key={item.key} className="flex items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.label}</p>
                  {item.serving ? <p className="truncate text-xs text-ink-2">{item.serving}</p> : null}
                </div>
                <IconButton label={`Less ${item.label}`} size="sm" tone="outline" onClick={() => setQuantity(item.key, -0.5)}>
                  <Minus className="size-3.5" aria-hidden />
                </IconButton>
                <span className="num w-10 text-center text-sm font-semibold">{formatAmount(item.quantity, 2)}×</span>
                <IconButton label={`More ${item.label}`} size="sm" tone="outline" onClick={() => setQuantity(item.key, 0.5)}>
                  <Plus className="size-3.5" aria-hidden />
                </IconButton>
                <IconButton label={`Remove ${item.label}`} size="sm" onClick={() => setQuantity(item.key, -item.quantity)}>
                  <X className="size-4" aria-hidden />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error ? <p role="alert" className="text-[13px] font-medium text-miss">{error}</p> : null}
      <Button loading={saving} onClick={() => void save()}>Save meal</Button>
    </div>
  );
}
