'use client';

import type { MealType } from '@progress-graph/core';
import { Check, Search, Star } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { Button } from '@/components/ui/button';
import { Field, Input, NumberField, PillGroup, Segmented, Skeleton, Switch } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api-client';
import type { FoodRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatAmount, MEAL_LABEL, MEAL_TYPES, roundTo } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { parseAmount } from '@/lib/validation';
import { logFood, readStarterFavorites, writeStarterFavorites } from './use-nutrition';

type Tab = 'search' | 'custom' | 'quick';
const MULTIPLIERS = [0.5, 1, 1.5, 2] as const;

export function scaledServing(label: string, multiplier: number) {
  return multiplier === 1 ? label : `${formatAmount(multiplier, 2)} × ${label}`;
}

export function LogFoodDrawer({
  open, onClose, dateKey, initialMeal,
}: {
  open: boolean;
  onClose: () => void;
  dateKey: string;
  initialMeal: MealType;
}) {
  const [tab, setTab] = useState<Tab>('search');
  const [meal, setMeal] = useState<MealType>(initialMeal);

  useEffect(() => {
    if (open) {
      setMeal(initialMeal);
      setTab('search');
    }
  }, [open, initialMeal]);

  return (
    <Sheet open={open} onClose={onClose} title="Log food" size="lg" description={`Adding to ${MEAL_LABEL[meal]}`}>
      <div className="flex flex-col gap-4">
        <PillGroup<MealType>
          label="Meal"
          size="sm"
          value={meal}
          onChange={setMeal}
          options={MEAL_TYPES.map((value) => ({ value, label: MEAL_LABEL[value] }))}
        />
        <Segmented<Tab>
          label="Log method"
          className="self-start"
          value={tab}
          onChange={setTab}
          options={[{ value: 'search', label: 'Search' }, { value: 'custom', label: 'Custom food' }, { value: 'quick', label: 'Quick add' }]}
        />
        {tab === 'search' ? <SearchTab dateKey={dateKey} meal={meal} /> : null}
        {tab === 'custom' ? <CustomFoodTab dateKey={dateKey} meal={meal} onDone={() => setTab('search')} /> : null}
        {tab === 'quick' ? <QuickAddTab dateKey={dateKey} meal={meal} /> : null}
      </div>
    </Sheet>
  );
}

function SearchTab({ dateKey, meal }: { dateKey: string; meal: MealType }) {
  const toast = useToast();
  const { data, isLoading, mutate } = useApi('foods', () => api.nutrition.foods());
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [starterFavorites, setStarterFavorites] = useState<string[]>([]);
  const [selected, setSelected] = useState<FoodRecord | null>(null);
  const [multiplier, setMultiplier] = useState<number>(1);
  const [custom, setCustom] = useState('');
  const [logging, setLogging] = useState(false);
  const [justLogged, setJustLogged] = useState<string | null>(null);

  useEffect(() => setStarterFavorites(readStarterFavorites()), []);

  const foods = useMemo(() => {
    const favorites = new Set(starterFavorites);
    const all = (data?.foods ?? []).map((food) => ({ ...food, isFavorite: food.isCustom ? food.isFavorite : favorites.has(food.id) }));
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return all
      .filter((food) => !favoritesOnly || food.isFavorite)
      .filter((food) => {
        const haystack = `${food.name} ${food.category} ${food.servingLabel}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || Number(b.isCustom) - Number(a.isCustom) || a.name.localeCompare(b.name));
  }, [data, query, favoritesOnly, starterFavorites]);

  const effective = custom ? parseAmount(custom, { allowEmpty: false }) ?? 0 : multiplier;

  async function toggleFavorite(food: FoodRecord) {
    if (!food.isCustom) {
      const next = food.isFavorite ? starterFavorites.filter((id) => id !== food.id) : [...starterFavorites, food.id];
      setStarterFavorites(next);
      writeStarterFavorites(next);
      return;
    }
    const rollback = mutate((current) => current && {
      foods: current.foods.map((item) => (item.id === food.id ? { ...item, isFavorite: !food.isFavorite } : item)),
    });
    try {
      await api.nutrition.updateFood(food.id, { isFavorite: !food.isFavorite });
    } catch (error) {
      rollback();
      toast(errorMessage(error), { tone: 'error' });
    }
  }

  async function onLog() {
    if (!selected || effective <= 0) return;
    setLogging(true);
    try {
      await logFood({
        dateKey,
        mealType: meal,
        name: selected.name,
        foodItemId: selected.id,
        servingLabel: scaledServing(selected.servingLabel, effective),
        calories: roundTo(selected.calories * effective, 1),
        protein: roundTo(selected.protein * effective, 1),
        carbs: roundTo(selected.carbs * effective, 1),
        fat: roundTo(selected.fat * effective, 1),
      });
      setJustLogged(selected.id);
      toast(`Added ${selected.name} to ${MEAL_LABEL[meal]}`, { tone: 'success' });
      setSelected(null);
      setMultiplier(1);
      setCustom('');
      window.setTimeout(() => setJustLogged(null), 1600);
    } catch (error) {
      toast(errorMessage(error, 'Could not log food'), { tone: 'error' });
    } finally {
      setLogging(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-ink-2" aria-hidden />
        <Input
          data-autofocus
          type="search"
          placeholder={`Search ${data?.foods.length ?? ''} foods`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="rounded-full pl-11 shadow-pill"
          aria-label="Search foods"
        />
      </div>
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-pressed={favoritesOnly}
          onClick={() => setFavoritesOnly((value) => !value)}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors',
            favoritesOnly ? 'border-primary bg-primary text-primary-ink' : 'border-line text-ink hover:border-ink',
          )}
        >
          <Star className={cn('size-3.5', favoritesOnly && 'fill-current')} aria-hidden /> Favorites
        </button>
        <span className="num text-[13px] text-ink-2">{foods.length} results</span>
      </div>

      {selected ? (
        <div className="pg-pop-in sticky top-0 z-10 rounded-2xl border border-line bg-surface p-4 shadow-pop">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-semibold">{selected.name}</p>
              <p className="text-[13px] text-ink-2">{scaledServing(selected.servingLabel, effective || 1)}</p>
            </div>
            <button type="button" className="text-[13px] font-semibold text-ink-2 hover:text-ink" onClick={() => setSelected(null)}>Cancel</button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Servings">
            {MULTIPLIERS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={!custom && multiplier === value}
                onClick={() => {
                  setMultiplier(value);
                  setCustom('');
                }}
                className={cn(
                  'num h-9 min-w-12 rounded-full border px-3 text-[13px] font-semibold transition-colors active:scale-[0.96]',
                  !custom && multiplier === value ? 'border-primary bg-primary text-primary-ink' : 'border-line-strong hover:border-ink',
                )}
              >
                {value}×
              </button>
            ))}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              placeholder="Custom"
              aria-label="Custom servings"
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
              className={cn(
                'num h-9 w-24 rounded-full border bg-surface px-3 text-base font-semibold focus:border-ink focus:outline-none sm:text-[13px]',
                custom ? 'border-ink' : 'border-line-strong',
              )}
            />
          </div>
          <div className="num mt-3 grid grid-cols-4 gap-2 border-t border-line pt-3 text-center text-[13px]">
            {([['kcal', selected.calories], ['Protein', selected.protein], ['Carbs', selected.carbs], ['Fat', selected.fat]] as const).map(([label, value]) => (
              <div key={label}>
                <p className="text-base font-bold">{formatAmount(value * effective, label === 'kcal' ? 0 : 1)}</p>
                <p className="text-xs text-ink-2">{label === 'kcal' ? 'kcal' : `${label} g`}</p>
              </div>
            ))}
          </div>
          <Button className="mt-4 w-full" loading={logging} disabled={effective <= 0} onClick={() => void onLog()}>
            Add to {MEAL_LABEL[meal]}
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex flex-col gap-3">{[0, 1, 2, 3, 4].map((index) => <Skeleton key={index} className="h-12" />)}</div>
      ) : foods.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-2">
          {favoritesOnly ? 'No favorites yet. Tap the star on any food.' : 'No matches. Try Quick add or create a custom food.'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {foods.map((food) => (
            <li key={food.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelected(food);
                  setMultiplier(1);
                  setCustom('');
                }}
                className={cn(
                  '-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-hover active:bg-subtle',
                  selected?.id === food.id && 'bg-subtle',
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium">
                    {food.name}
                    {food.isCustom ? <span className="ml-2 text-xs font-semibold text-ink-2">Custom</span> : null}
                  </p>
                  <p className="num truncate text-[13px] text-ink-2">
                    {food.servingLabel} · P {formatAmount(food.protein)} · C {formatAmount(food.carbs)} · F {formatAmount(food.fat)}
                  </p>
                </div>
                <span className="num shrink-0 text-sm font-semibold">
                  {justLogged === food.id ? <Check className="size-4 text-done" aria-label="Logged" /> : `${formatAmount(food.calories, 0)} kcal`}
                </span>
              </button>
              <button
                type="button"
                aria-pressed={food.isFavorite}
                aria-label={food.isFavorite ? `Unfavorite ${food.name}` : `Favorite ${food.name}`}
                onClick={() => void toggleFavorite(food)}
                className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-subtle hover:text-ink"
              >
                <Star className={cn('size-[18px]', food.isFavorite && 'fill-current text-ink')} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type MacroValues = { calories: string; protein: string; carbs: string; fat: string };
const EMPTY_MACROS: MacroValues = { calories: '', protein: '', carbs: '', fat: '' };

function parseMacros(values: MacroValues) {
  const errors: Partial<Record<keyof MacroValues, string>> = {};
  const result = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const key of Object.keys(values) as Array<keyof MacroValues>) {
    const parsed = parseAmount(values[key], { allowEmpty: key !== 'calories' });
    if (parsed === null) errors[key] = key === 'calories' ? 'Enter calories' : 'Invalid';
    else result[key] = parsed;
  }
  return { result, errors };
}

function MacroInputs({ values, onChange, errors }: {
  values: MacroValues;
  onChange: (values: MacroValues) => void;
  errors: Partial<Record<keyof MacroValues, string>>;
}) {
  const set = (key: keyof MacroValues) => (value: string) => onChange({ ...values, [key]: value });
  return (
    <div className="grid grid-cols-2 gap-4">
      <NumberField label="Calories" suffix="kcal" value={values.calories} onChange={set('calories')} error={errors.calories} />
      <NumberField label="Protein" suffix="g" value={values.protein} onChange={set('protein')} error={errors.protein} />
      <NumberField label="Carbs" suffix="g" value={values.carbs} onChange={set('carbs')} error={errors.carbs} />
      <NumberField label="Fat" suffix="g" value={values.fat} onChange={set('fat')} error={errors.fat} />
    </div>
  );
}

function CustomFoodTab({ dateKey, meal, onDone }: { dateKey: string; meal: MealType; onDone: () => void }) {
  const toast = useToast();
  const id = useId();
  const { mutate } = useApi('foods', () => api.nutrition.foods());
  const [name, setName] = useState('');
  const [serving, setServing] = useState('1 serving');
  const [category, setCategory] = useState('Custom');
  const [favorite, setFavorite] = useState(true);
  const [macros, setMacros] = useState<MacroValues>(EMPTY_MACROS);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState<'save' | 'log' | null>(null);

  async function submit(andLog: boolean) {
    const { result, errors: macroErrors } = parseMacros(macros);
    const nextErrors: Record<string, string | undefined> = { ...macroErrors };
    if (!name.trim()) nextErrors.name = 'Name your food';
    if (!serving.trim()) nextErrors.serving = 'Describe one serving';
    if (!category.trim()) nextErrors.category = 'Add a category';
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setSaving(andLog ? 'log' : 'save');
    try {
      const { food } = await api.nutrition.createFood({
        name: name.trim(), servingLabel: serving.trim(), category: category.trim(), isFavorite: favorite, ...result,
      });
      mutate((current) => current && { foods: [{ ...food, isFavorite: favorite }, ...current.foods] });
      if (andLog) {
        await logFood({ dateKey, mealType: meal, name: food.name, foodItemId: food.id, servingLabel: food.servingLabel, ...result });
        toast(`Saved and added to ${MEAL_LABEL[meal]}`, { tone: 'success' });
      } else {
        toast(`${food.name} saved to your foods`, { tone: 'success' });
      }
      setName('');
      setMacros(EMPTY_MACROS);
      onDone();
    } catch (error) {
      toast(errorMessage(error, 'Could not save food'), { tone: 'error' });
    } finally {
      setSaving(null);
    }
  }

  return (
    <form noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(true); }} className="flex flex-col gap-4">
      <Field label="Name" htmlFor={`${id}-name`} error={errors.name}>
        <Input id={`${id}-name`} data-autofocus value={name} maxLength={120} placeholder="Mom’s lentil soup" onChange={(event) => setName(event.target.value)} invalid={Boolean(errors.name)} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Serving" htmlFor={`${id}-serving`} error={errors.serving}>
          <Input id={`${id}-serving`} value={serving} maxLength={120} onChange={(event) => setServing(event.target.value)} invalid={Boolean(errors.serving)} />
        </Field>
        <Field label="Category" htmlFor={`${id}-category`} error={errors.category}>
          <Input id={`${id}-category`} value={category} maxLength={80} onChange={(event) => setCategory(event.target.value)} invalid={Boolean(errors.category)} />
        </Field>
      </div>
      <MacroInputs values={macros} onChange={setMacros} errors={errors} />
      <div className="flex items-center justify-between border-t border-line pt-4">
        <span className="flex items-center gap-2 text-[15px] font-medium"><Star className="size-4" aria-hidden />Add to favorites</span>
        <Switch checked={favorite} onChange={setFavorite} label="Add to favorites" />
      </div>
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" loading={saving === 'save'} disabled={saving !== null} onClick={() => void submit(false)}>Save food</Button>
        <Button type="submit" className="flex-1" loading={saving === 'log'} disabled={saving !== null}>Save & add</Button>
      </div>
    </form>
  );
}

function QuickAddTab({ dateKey, meal }: { dateKey: string; meal: MealType }) {
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState('');
  const [macros, setMacros] = useState<MacroValues>(EMPTY_MACROS);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { result, errors: macroErrors } = parseMacros(macros);
    setErrors(macroErrors);
    if (Object.values(macroErrors).some(Boolean)) return;
    setSaving(true);
    try {
      await logFood({ dateKey, mealType: meal, name: name.trim() || 'Quick add', servingLabel: 'Quick add', ...result });
      toast(`Added ${formatAmount(result.calories, 0)} kcal to ${MEAL_LABEL[meal]}`, { tone: 'success' });
      setName('');
      setMacros(EMPTY_MACROS);
    } catch (error) {
      toast(errorMessage(error, 'Could not log'), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">Know the numbers? Log them directly without saving a food.</p>
      <Field label="Name" htmlFor={`${id}-name`} hint="Optional">
        <Input id={`${id}-name`} data-autofocus value={name} maxLength={120} placeholder="Restaurant pasta" onChange={(event) => setName(event.target.value)} />
      </Field>
      <MacroInputs values={macros} onChange={setMacros} errors={errors} />
      <Button type="submit" loading={saving}>Add to {MEAL_LABEL[meal]}</Button>
    </form>
  );
}
