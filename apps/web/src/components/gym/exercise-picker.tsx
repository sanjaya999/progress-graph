'use client';

import { EQUIPMENT_TYPES, MUSCLE_GROUPS } from '@progress-graph/core';
import type { EquipmentType, MuscleGroup } from '@progress-graph/core';
import { Check, Plus, Search, Trash2, X } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { EQUIPMENT_LABEL, EquipmentIcon, EquipmentTile, MUSCLE_LABEL } from '@/components/EquipmentIcon';
import { useToast } from '@/components/providers/toast-provider';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, PillGroup, Skeleton } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api-client';
import type { ExerciseRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { invalidate } from '@/lib/use-api';
import { useExercises } from './use-gym';

type MuscleFilter = 'all' | MuscleGroup;
type EquipmentFilter = 'all' | EquipmentType;

const MUSCLE_OPTIONS: Array<{ value: MuscleFilter; label: string }> = [
  { value: 'all', label: 'All' },
  ...MUSCLE_GROUPS.map((group) => ({ value: group, label: MUSCLE_LABEL[group] })),
];

function EquipmentChips({
  value, onChange, allowAll = true, label,
}: {
  value: EquipmentFilter;
  onChange: (value: EquipmentFilter) => void;
  allowAll?: boolean;
  label: string;
}) {
  const options: EquipmentFilter[] = allowAll ? ['all', ...EQUIPMENT_TYPES] : [...EQUIPMENT_TYPES];
  return (
    <div role="radiogroup" aria-label={label} className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 py-1">
      {options.map((option) => {
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            title={option === 'all' ? 'All equipment' : EQUIPMENT_LABEL[option]}
            onClick={() => onChange(option)}
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[13px] font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97]',
              selected ? 'border-primary bg-primary text-primary-ink' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
            )}
          >
            {option === 'all' ? 'Any equipment' : (
              <>
                <EquipmentIcon equipment={option} size={16} />
                {EQUIPMENT_LABEL[option]}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

function CustomMachineForm({ onCreated, onCancel, initialName }: {
  onCreated: (exercise: ExerciseRecord) => void;
  onCancel: () => void;
  initialName: string;
}) {
  const toast = useToast();
  const formId = useId();
  const [name, setName] = useState(initialName);
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup>('chest');
  const [equipment, setEquipment] = useState<EquipmentType>('machine_press');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!name.trim()) {
      setError('Name the machine');
      return;
    }
    setSaving(true);
    try {
      const { exercise } = await api.gym.createExercise({ name: name.trim(), muscleGroup, equipment });
      await invalidate('gym:exercises');
      toast('Custom machine added', { tone: 'success' });
      onCreated(exercise);
    } catch (cause) {
      toast(errorMessage(cause, 'Could not add machine'), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-2xl border border-line p-4 shadow-pill">
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-semibold">Create custom machine</p>
        <IconButton label="Cancel" size="sm" onClick={onCancel}><X className="size-4" aria-hidden /></IconButton>
      </div>
      <Field label="Name" htmlFor={`${formId}-name`} error={error}>
        <Input
          id={`${formId}-name`}
          autoFocus
          value={name}
          maxLength={120}
          placeholder="e.g. Hammer Strength Iso Row"
          invalid={Boolean(error)}
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
          }}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">Muscle group</span>
        <PillGroup<MuscleGroup>
          size="sm"
          label="Muscle group"
          value={muscleGroup}
          onChange={setMuscleGroup}
          options={MUSCLE_GROUPS.map((group) => ({ value: group, label: MUSCLE_LABEL[group] }))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">Equipment</span>
        <EquipmentChips label="Equipment" value={equipment} allowAll={false} onChange={(value) => value !== 'all' && setEquipment(value)} />
      </div>
      <Button type="submit" loading={saving} icon={<Check className="size-4" aria-hidden />}>Add machine</Button>
    </form>
  );
}

/** Searchable catalog of curated machines, free weights and the user's custom machines. */
export function ExercisePicker({
  open, onClose, onPick, selectedIds = [],
}: {
  open: boolean;
  onClose: () => void;
  onPick: (exercise: ExerciseRecord) => void;
  selectedIds?: string[];
}) {
  const toast = useToast();
  const { exercises, isLoading, error, reload } = useExercises(open);
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleFilter>('all');
  const [equipment, setEquipment] = useState<EquipmentFilter>('all');
  const [creating, setCreating] = useState(false);
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCreating(false);
    }
  }, [open]);

  const visible = useMemo(() => {
    const search = deferredQuery.trim().toLowerCase();
    return exercises.filter((exercise) => (muscle === 'all' || exercise.muscleGroup === muscle)
      && (equipment === 'all' || exercise.equipment === equipment)
      && (!search || [exercise.name, MUSCLE_LABEL[exercise.muscleGroup], EQUIPMENT_LABEL[exercise.equipment]]
        .some((value) => value.toLowerCase().includes(search))));
  }, [exercises, deferredQuery, muscle, equipment]);

  const selected = new Set(selectedIds);

  async function removeCustom(exercise: ExerciseRecord) {
    try {
      await api.gym.removeExercise(exercise.id);
      await invalidate('gym:exercises');
      toast('Custom machine removed. Logged sets keep their history.');
    } catch (cause) {
      toast(errorMessage(cause), { tone: 'error' });
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Add machine or exercise" size="lg" description={`${exercises.length || '…'} machines, free weights and your custom ones.`}>
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-2" aria-hidden />
          <Input
            data-autofocus
            type="search"
            aria-label="Search machines"
            placeholder="Search chest press, row, squat…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-10"
          />
        </div>
        <PillGroup<MuscleFilter> size="sm" label="Muscle group" value={muscle} onChange={setMuscle} options={MUSCLE_OPTIONS} />
        <EquipmentChips label="Equipment" value={equipment} onChange={setEquipment} />
      </div>

      <div className="mt-4">
        {creating ? (
          <CustomMachineForm
            initialName={query.trim()}
            onCancel={() => setCreating(false)}
            onCreated={(exercise) => {
              setCreating(false);
              onPick(exercise);
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex w-full items-center gap-3 rounded-xl border border-dashed border-line-strong px-3 py-3 text-left text-[15px] font-semibold transition-[border-color,transform] hover:border-ink active:scale-[0.99]"
          >
            <span className="flex size-11 items-center justify-center rounded-xl bg-subtle"><Plus className="size-5" aria-hidden /></span>
            Create custom machine
            {query.trim() ? <span className="truncate text-[13px] font-medium text-ink-2">“{query.trim()}”</span> : null}
          </button>
        )}
      </div>

      <div className="mt-3">
        {error && !exercises.length ? (
          <button type="button" onClick={() => void reload()} className="py-6 text-sm text-ink-2 underline">Could not load the catalog. Retry</button>
        ) : isLoading ? (
          <div className="flex flex-col gap-3 pt-2">{[0, 1, 2, 3, 4].map((index) => <Skeleton key={index} className="h-14" />)}</div>
        ) : visible.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-2">No match. Create it as a custom machine.</p>
        ) : (
          <ul className="divide-y divide-line">
            {visible.map((exercise) => {
              const added = selected.has(exercise.id);
              return (
                <li key={exercise.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPick(exercise)}
                    className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-[background-color,transform] duration-150 hover:bg-hover active:scale-[0.99]"
                  >
                    <EquipmentTile equipment={exercise.equipment} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{exercise.name}</span>
                      <span className="mt-0.5 flex items-center gap-2 text-[13px] text-ink-2">
                        <span className="rounded-full bg-subtle px-2 py-0.5 text-xs font-semibold text-ink">{MUSCLE_LABEL[exercise.muscleGroup]}</span>
                        {EQUIPMENT_LABEL[exercise.equipment]}
                        {exercise.isCustom ? <span className="text-xs font-semibold uppercase tracking-[0.06em]">· Custom</span> : null}
                      </span>
                    </span>
                    {added ? <span className="text-xs font-semibold text-ink-2">Added</span> : <Plus className="size-4 text-ink-2" aria-hidden />}
                  </button>
                  {exercise.isCustom ? (
                    <IconButton label={`Remove ${exercise.name}`} size="sm" className="text-ink-2 hover:text-miss" onClick={() => void removeCustom(exercise)}>
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
