'use client';

import type { NutritionTarget } from '@progress-graph/core';
import { SlidersHorizontal } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { Button } from '@/components/ui/button';
import { NumberField, ProgressBar, Skeleton } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api-client';
import type { NutritionDay } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatAmount, formatNumber } from '@/lib/format';
import { invalidate } from '@/lib/use-api';

function MacroBar({ label, grams, target, percent }: { label: string; grams: number; target: number; percent: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-ink">{label}</span>
        <span className="num text-ink-2">
          <span className="font-semibold text-ink">{formatAmount(grams, 0)}</span> / {target} g
          <span className="ml-2 inline-block w-10 text-right">{formatNumber(percent)}%</span>
        </span>
      </div>
      <ProgressBar className="mt-2" value={percent} tone={percent > 110 ? 'semi' : 'neutral'} label={`${label} vs target`} />
    </div>
  );
}

export function MacroHero({ day, isLoading }: { day?: NutritionDay; isLoading: boolean }) {
  const [editing, setEditing] = useState(false);

  if (isLoading || !day) {
    return (
      <div className="grid gap-8 md:grid-cols-[1fr_1fr]">
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
    );
  }

  const { summary, target } = day;
  const over = summary.surplusCalories > 0;
  const percent = target.calories ? (summary.calories / target.calories) * 100 : 0;

  return (
    <section aria-labelledby="calories-heading" className="grid gap-8 md:grid-cols-[1fr_1fr] md:gap-14">
      <div>
        <div className="flex items-center justify-between">
          <h2 id="calories-heading" className="text-[13px] font-medium text-ink-2">{over ? 'Over target' : 'Remaining'}</h2>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-ink hover:bg-subtle"
          >
            <SlidersHorizontal className="size-3.5" aria-hidden /> Edit targets
          </button>
        </div>
        <p className="mt-1 flex items-baseline gap-2">
          <span className={cn('num text-[52px] font-bold leading-none tracking-[-0.04em]', over && 'text-miss')}>
            {over ? '+' : ''}{formatNumber(over ? summary.surplusCalories : summary.remainingCalories)}
          </span>
          <span className="text-base font-medium text-ink-2">kcal</span>
        </p>
        <ProgressBar className="mt-5" height="h-2" value={percent} tone={over ? 'miss' : 'neutral'} label="Calories vs target" />
        <p className="num mt-2.5 text-[13px] text-ink-2">
          <span className="font-semibold text-ink">{formatNumber(summary.calories)}</span> eaten · {formatNumber(target.calories)} target
        </p>
      </div>
      <div className="flex flex-col justify-center gap-5">
        <MacroBar label="Protein" grams={summary.protein} target={target.protein} percent={summary.proteinPercent} />
        <MacroBar label="Carbs" grams={summary.carbs} target={target.carbs} percent={summary.carbsPercent} />
        <MacroBar label="Fat" grams={summary.fat} target={target.fat} percent={summary.fatPercent} />
      </div>
      <TargetsModal open={editing} onClose={() => setEditing(false)} target={target} />
    </section>
  );
}

function TargetsModal({ open, onClose, target }: { open: boolean; onClose: () => void; target: NutritionTarget }) {
  const toast = useToast();
  const formId = useId();
  const [values, setValues] = useState<Record<keyof NutritionTarget, string>>({ calories: '', protein: '', carbs: '', fat: '', waterMl: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof NutritionTarget, string>>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValues({
      calories: String(target.calories), protein: String(target.protein), carbs: String(target.carbs),
      fat: String(target.fat), waterMl: String(target.waterMl),
    });
    setErrors({});
  }, [open, target]);

  const macroKcal = (Number(values.protein) || 0) * 4 + (Number(values.carbs) || 0) * 4 + (Number(values.fat) || 0) * 9;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = {} as NutritionTarget;
    const nextErrors: typeof errors = {};
    for (const key of Object.keys(values) as Array<keyof NutritionTarget>) {
      const number = Number(values[key]);
      const positive = key === 'calories' || key === 'waterMl';
      if (values[key].trim() === '' || !Number.isInteger(number) || number < 0 || (positive && number === 0)) {
        nextErrors[key] = positive ? 'Enter a whole number above 0' : 'Enter a whole number';
      }
      parsed[key] = number;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await api.nutrition.setTargets(parsed);
      await invalidate('nutrition:', 'analytics');
      toast('Targets updated', { tone: 'success' });
      onClose();
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const set = (key: keyof NutritionTarget) => (value: string) => setValues((current) => ({ ...current, [key]: value }));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      variant="modal"
      title="Daily targets"
      description="Used for remaining calories, macro bars and protein hit-rate."
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} className="flex-1" loading={saving}>Save targets</Button>
        </div>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit} className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <NumberField label="Calories" suffix="kcal" step={1} value={values.calories} onChange={set('calories')} error={errors.calories} />
        </div>
        <NumberField label="Protein" suffix="g" step={1} value={values.protein} onChange={set('protein')} error={errors.protein} />
        <NumberField label="Carbs" suffix="g" step={1} value={values.carbs} onChange={set('carbs')} error={errors.carbs} />
        <NumberField label="Fat" suffix="g" step={1} value={values.fat} onChange={set('fat')} error={errors.fat} />
        <NumberField label="Water" suffix="ml" step={50} value={values.waterMl} onChange={set('waterMl')} error={errors.waterMl} />
        <p className="num col-span-2 text-[13px] text-ink-2">
          Macros add up to <span className="font-semibold text-ink">{formatNumber(macroKcal)} kcal</span>
          {values.calories ? ` (${formatNumber(macroKcal - Number(values.calories))} vs calorie target)` : ''}.
        </p>
      </form>
    </Sheet>
  );
}
