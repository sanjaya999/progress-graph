'use client';

import type { Cadence } from '@progress-graph/core';
import { BellRing } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { ColorDot } from '@/components/collections/collection-parts';
import { ALL_COLLECTIONS, CollectionPills } from '@/components/collections/collection-pills';
import { useCollections } from '@/components/collections/use-collections';
import { useReminders } from '@/components/providers/reminders-provider';
import { useToast } from '@/components/providers/toast-provider';
import { ScheduleFields } from '@/components/reminders/schedule-fields';
import { Button } from '@/components/ui/button';
import { Field, Input, PillGroup, Switch, TextArea } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import type { GoalRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { CADENCE_LABEL } from '@/lib/format';
import { invalidate } from '@/lib/use-api';
import { useToday } from '@/lib/use-today';
import { validateGoalForm } from '@/lib/validation';
import type { GoalFormErrors } from '@/lib/validation';

const DEFAULT_CATEGORIES = ['Health', 'Fitness', 'Nutrition', 'Learning', 'Work', 'Mindfulness', 'Finance', 'Relationships'];

function WeightSelector({ value, onChange, error }: { value: number; onChange: (weight: number) => void; error?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold">Weight</span>
        <span className="num text-[13px] text-ink-2">{value} / 10</span>
      </div>
      <div role="radiogroup" aria-label="Goal weight" className="grid grid-cols-10 gap-1">
        {Array.from({ length: 10 }, (_, index) => index + 1).map((weight) => {
          const selected = weight === value;
          return (
            <button
              key={weight}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`Weight ${weight}`}
              onClick={() => onChange(weight)}
              className={cn(
                'num h-11 rounded-xl border text-sm font-semibold transition-[background-color,border-color,color,transform] active:scale-[0.94]',
                selected
                  ? 'border-primary bg-primary text-primary-ink'
                  : weight < value
                    ? 'border-line-strong bg-subtle text-ink'
                    : 'border-line text-ink-2 hover:border-ink hover:text-ink',
              )}
            >
              {weight}
            </button>
          );
        })}
      </div>
      <div className="num mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px]" aria-live="polite">
        <span className="text-ink-2">Momentum impact:</span>
        <span className="font-semibold text-done">✓ Done +{value}</span>
        <span className="font-semibold text-semi">◐ Semi 0</span>
        <span className="font-semibold text-miss">✕ Miss −{value}</span>
      </div>
      {error ? <p role="alert" className="text-[13px] font-medium text-miss">{error}</p> : null}
    </div>
  );
}

export function GoalEditor({
  open, onClose, goal, categories = [], defaultCadence = 'daily', defaultCollectionId = null,
}: {
  open: boolean;
  onClose: () => void;
  goal?: GoalRecord | null;
  categories?: string[];
  defaultCadence?: Cadence;
  defaultCollectionId?: string | null;
}) {
  const toast = useToast();
  const today = useToday();
  const { collections } = useCollections(today);
  const { reminders } = useReminders();
  const existingReminder = goal ? reminders.find((reminder) => reminder.goalId === goal.id) : undefined;
  const formId = useId();
  const listId = useId();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [cadence, setCadence] = useState<Cadence>('daily');
  const [weight, setWeight] = useState(5);
  const [description, setDescription] = useState('');
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [remind, setRemind] = useState(false);
  const [time, setTime] = useState('09:00');
  const [days, setDays] = useState<number[]>([]);
  const [errors, setErrors] = useState<GoalFormErrors>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(goal?.title ?? '');
    setCategory(goal?.category ?? '');
    setCadence(goal?.cadence ?? defaultCadence);
    setWeight(goal?.weight ?? 5);
    setDescription(goal?.description ?? '');
    setCollectionId(goal ? goal.collectionId ?? null : defaultCollectionId);
    setRemind(Boolean(existingReminder));
    setTime(existingReminder?.timeOfDay ?? '09:00');
    setDays(existingReminder?.daysOfWeek ?? []);
    setErrors({});
    // Only re-seed when the drawer opens or the edited goal changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal?.id]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const nextErrors = validateGoalForm({ title, category, weight });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      const input = { title: title.trim(), category: category.trim(), cadence, weight, collectionId };
      const saved = goal
        ? (await api.goals.update(goal.id, { ...input, description: description.trim() || null })).goal
        : (await api.goals.create({ ...input, ...(description.trim() ? { description: description.trim() } : {}) })).goal;

      if (remind && time) {
        const schedule = { title: saved.title, timeOfDay: time, daysOfWeek: days, enabled: true };
        if (existingReminder) await api.reminders.update(existingReminder.id, schedule);
        else await api.reminders.create({ ...schedule, goalId: saved.id, channel: 'goal' });
      } else if (existingReminder) {
        await api.reminders.remove(existingReminder.id);
      }

      await invalidate('goals:', 'analytics', 'reminders');
      toast(goal ? 'Goal updated' : 'Goal created', { tone: 'success' });
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        setErrors({ title: error.fieldError('title'), category: error.fieldError('category'), weight: error.fieldError('weight') });
      }
      toast(errorMessage(error, 'Could not save goal'), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const suggestions = [...new Set([...categories, ...DEFAULT_CATEGORIES])];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={goal ? 'Edit goal' : 'New goal'}
      description={goal ? undefined : 'Weight how much this goal moves your momentum.'}
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} className="flex-1" loading={saving}>{goal ? 'Save changes' : 'Create goal'}</Button>
        </div>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <Field label="Title" htmlFor={`${formId}-title`} error={errors.title}>
          <Input
            id={`${formId}-title`}
            data-autofocus
            placeholder="e.g. 30 minutes of deep work"
            value={title}
            maxLength={120}
            invalid={Boolean(errors.title)}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>

        <Field label="Category" htmlFor={`${formId}-category`} error={errors.category}>
          <Input
            id={`${formId}-category`}
            list={listId}
            placeholder="Health, Learning, Work…"
            value={category}
            maxLength={80}
            invalid={Boolean(errors.category)}
            onChange={(event) => setCategory(event.target.value)}
          />
          <datalist id={listId}>
            {suggestions.map((item) => <option key={item} value={item} />)}
          </datalist>
          <div className="no-scrollbar -mx-1 mt-1 flex gap-1.5 overflow-x-auto px-1">
            {suggestions.slice(0, 8).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                className={cn(
                  'h-8 shrink-0 rounded-full border px-3 text-[13px] font-medium transition-colors',
                  category === item ? 'border-primary bg-primary text-primary-ink' : 'border-line text-ink-2 hover:border-ink hover:text-ink',
                )}
              >
                {item}
              </button>
            ))}
          </div>
        </Field>

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">Cadence</span>
          <PillGroup<Cadence>
            label="Cadence"
            value={cadence}
            onChange={setCadence}
            options={(['daily', 'weekly', 'monthly'] as const).map((value) => ({ value, label: CADENCE_LABEL[value] }))}
          />
          {goal && goal.cadence !== cadence ? (
            <p className="text-[13px] text-ink-2">Existing check-ins stay with their original periods.</p>
          ) : null}
        </div>

        <WeightSelector value={weight} onChange={setWeight} error={errors.weight} />

        {collections.length || collectionId ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold">Collection</span>
            <CollectionPills
              collections={collections}
              value={collectionId ?? ALL_COLLECTIONS}
              onChange={(value) => setCollectionId(value === ALL_COLLECTIONS ? null : value)}
              allLabel="None"
              label="Collection"
            />
            {collectionId && !collections.some((item) => item.id === collectionId) ? (
              <p className="flex items-center gap-1.5 text-[13px] text-ink-2"><ColorDot color={null} />In an archived collection</p>
            ) : (
              <p className="text-[13px] text-ink-2">Collection goals also count toward your overall momentum.</p>
            )}
          </div>
        ) : null}

        <Field label="Description" htmlFor={`${formId}-description`} hint="Optional. Why this matters, or what counts as done.">
          <TextArea
            id={`${formId}-description`}
            value={description}
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Semi = 15 minutes. Done = 30+."
          />
        </Field>

        <div className="border-t border-line pt-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <BellRing className="mt-0.5 size-5" aria-hidden />
              <div>
                <p className="text-[15px] font-semibold">Set reminder</p>
                <p className="text-[13px] text-ink-2">Get a nudge in the bell and your browser.</p>
              </div>
            </div>
            <Switch checked={remind} onChange={setRemind} label="Set reminder" />
          </div>
          {remind ? (
            <div className="mt-5">
              <ScheduleFields time={time} onTimeChange={setTime} days={days} onDaysChange={setDays} />
            </div>
          ) : null}
        </div>
      </form>
    </Sheet>
  );
}
