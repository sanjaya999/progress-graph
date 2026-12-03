'use client';

import { estimate1RM, toKg } from '@progress-graph/core';
import type { EquipmentType, MuscleGroup, PreviousExerciseSets, WeightUnit } from '@progress-graph/core';
import { Check, LoaderCircle, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { EquipmentTile, MUSCLE_LABEL } from '@/components/EquipmentIcon';
import { usePreferences } from '@/components/providers/preferences-provider';
import { useToast } from '@/components/providers/toast-provider';
import { Button, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Field, Input, TextArea } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api-client';
import type { ExerciseRecord, WorkoutRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatWeekdayDate } from '@/lib/format';
import { ExercisePicker } from './exercise-picker';
import { SetSliders } from './set-sliders';
import { inputWeight, refreshGym, volumeValue, weightText } from './use-gym';

export const SPLIT_PRESETS = ['Push', 'Pull', 'Legs', 'Upper', 'Lower', 'Full Body'] as const;

/* ------------------------------------------------------------------ */
/* Draft model                                                          */
/* ------------------------------------------------------------------ */

interface DraftSet {
  key: string;
  /** Server ID once saved. */
  id?: string;
  /** Last saved canonical weight, so unit switches never drift saved values. */
  savedKg?: number;
  weight: string;
  reps: string;
  rpe: string;
  isWarmup: boolean;
  dirty: boolean;
  saving?: boolean;
}

interface DraftExercise {
  key: string;
  exerciseId: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  sets: DraftSet[];
}

export interface WorkoutDraft {
  sessionId: string | null;
  /** True when editing a workout that already existed before this draft. */
  existing: boolean;
  title: string;
  dateKey: string;
  duration: string;
  notes: string;
  exercises: DraftExercise[];
  /** Prior best estimated 1RM (kg) per exercise, frozen when the draft starts. */
  baseline: Record<string, number>;
  previous: Record<string, PreviousExerciseSets>;
  /** Unit the weight strings are typed in. */
  unit: WeightUnit;
}

let localId = 0;
const nextKey = () => `local-${++localId}`;

interface ParsedSet {
  weightKg: number;
  reps: number;
  rpe: number | null;
}

function parseSet(set: DraftSet, unit: WeightUnit): ParsedSet | string {
  const weight = Number(set.weight);
  const reps = Number(set.reps);
  if (set.weight.trim() === '' || !Number.isFinite(weight) || weight < 0) return 'Enter a weight (0 for bodyweight)';
  if (!Number.isInteger(reps) || reps < 1 || reps > 1000) return 'Reps must be a whole number from 1';
  let rpe: number | null = null;
  if (set.rpe.trim() !== '') {
    rpe = Number(set.rpe);
    if (!Number.isFinite(rpe) || rpe < 1 || rpe > 10 || Math.round(rpe * 2) !== rpe * 2) return 'RPE is 1–10 in steps of 0.5';
  }
  const weightKg = set.savedKg !== undefined && !set.dirty ? set.savedKg : toKg(weight, unit);
  if (weightKg > 2000) return 'That weight looks too heavy';
  return { weightKg, reps, rpe };
}

/** Estimated 1RM PR: a working set that beats the frozen all-time best for that exercise. */
function isPr(set: DraftSet, unit: WeightUnit, baseline: number | undefined) {
  if (set.isWarmup || !baseline) return false;
  const parsed = parseSet(set, unit);
  if (typeof parsed === 'string') return false;
  return estimate1RM(parsed.weightKg, parsed.reps) > baseline + 0.01;
}

/* ------------------------------------------------------------------ */
/* Session hook: draft state + server sync                              */
/* ------------------------------------------------------------------ */

export function useWorkoutSession() {
  const { preferences } = usePreferences();
  const unit = preferences.weightUnit;
  const toast = useToast();
  const [draft, setDraftState] = useState<WorkoutDraft | null>(null);
  const draftRef = useRef<WorkoutDraft | null>(null);
  const sessionPromise = useRef<Promise<string> | null>(null);

  // The ref is the source of truth so async save flows always read the latest draft.
  const setDraft = useCallback((updater: (current: WorkoutDraft | null) => WorkoutDraft | null) => {
    const next = updater(draftRef.current);
    if (next === draftRef.current) return;
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const patchDraft = useCallback((patch: Partial<WorkoutDraft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }, [setDraft]);

  const patchSet = useCallback((blockKey: string, setKey: string, patch: Partial<DraftSet>) => {
    setDraft((current) => current && {
      ...current,
      exercises: current.exercises.map((block) => (block.key !== blockKey ? block : {
        ...block,
        sets: block.sets.map((set) => (set.key === setKey ? { ...set, ...patch } : set)),
      })),
    });
  }, [setDraft]);

  // Re-express typed weights when the unit changes mid-workout.
  useEffect(() => {
    setDraft((current) => {
      if (!current || current.unit === unit) return current;
      return {
        ...current,
        unit,
        exercises: current.exercises.map((block) => ({
          ...block,
          sets: block.sets.map((set) => {
            if (set.savedKg !== undefined && !set.dirty) return { ...set, weight: inputWeight(set.savedKg, unit) };
            const typed = Number(set.weight);
            if (set.weight.trim() === '' || !Number.isFinite(typed)) return set;
            return { ...set, weight: inputWeight(toKg(typed, current.unit), unit) };
          }),
        })),
      };
    });
  }, [unit, setDraft]);

  const start = useCallback((dateKey: string, baseline: Record<string, number>, previous: Record<string, PreviousExerciseSets>) => {
    if (draftRef.current) return;
    sessionPromise.current = null;
    setDraft((current) => current ?? {
      sessionId: null, existing: false, title: '', dateKey, duration: '', notes: '',
      exercises: [], baseline, previous, unit,
    });
  }, [setDraft, unit]);

  const load = useCallback((workout: WorkoutRecord, baseline: Record<string, number>, previous: Record<string, PreviousExerciseSets>) => {
    sessionPromise.current = null;
    const blocks = new Map<string, DraftExercise>();
    for (const set of workout.sets) {
      let block = blocks.get(set.exerciseId);
      if (!block) {
        block = { key: nextKey(), exerciseId: set.exerciseId, name: set.exerciseName, muscleGroup: set.muscleGroup, equipment: set.equipment, sets: [] };
        blocks.set(set.exerciseId, block);
      }
      block.sets.push({
        key: nextKey(), id: set.id, savedKg: set.weightKg, weight: inputWeight(set.weightKg, unit), reps: String(set.reps),
        rpe: set.rpe == null ? '' : String(set.rpe), isWarmup: set.isWarmup, dirty: false,
      });
    }
    // "Prev" must come from an earlier session, never the one being edited.
    const priorPrevious = Object.fromEntries(Object.entries(previous).filter(([, value]) => value.sessionId !== workout.id));
    setDraft(() => ({
      sessionId: workout.id, existing: true, title: workout.title, dateKey: workout.dateKey,
      duration: workout.durationMin == null ? '' : String(workout.durationMin), notes: workout.notes ?? '',
      exercises: [...blocks.values()], baseline, previous: priorPrevious, unit,
    }));
  }, [setDraft, unit]);

  const ensureSession = useCallback(async () => {
    const current = draftRef.current;
    if (!current) throw new Error('No active workout');
    if (current.sessionId) return current.sessionId;
    if (!sessionPromise.current) {
      const duration = Number(current.duration);
      sessionPromise.current = api.gym.createWorkout({
        title: current.title.trim() || 'Workout',
        dateKey: current.dateKey,
        durationMin: current.duration.trim() && Number.isInteger(duration) ? duration : null,
        notes: current.notes.trim() || null,
      }).then(({ workout }) => {
        patchDraft({ sessionId: workout.id });
        return workout.id;
      }).catch((error: unknown) => {
        sessionPromise.current = null;
        throw error;
      });
    }
    return sessionPromise.current;
  }, [patchDraft]);

  const addExercise = useCallback((exercise: Pick<ExerciseRecord, 'id' | 'name' | 'muscleGroup' | 'equipment'>) => {
    setDraft((current) => {
      if (!current) return current;
      if (current.exercises.some((block) => block.exerciseId === exercise.id)) return current;
      const prev = current.previous[exercise.id]?.sets[0];
      return {
        ...current,
        exercises: [...current.exercises, {
          key: nextKey(), exerciseId: exercise.id, name: exercise.name, muscleGroup: exercise.muscleGroup, equipment: exercise.equipment,
          sets: [{
            key: nextKey(), weight: prev ? inputWeight(prev.weightKg, current.unit) : '', reps: prev ? String(prev.reps) : '',
            rpe: '', isWarmup: false, dirty: true,
          }],
        }],
      };
    });
  }, [setDraft]);

  /** New set pre-filled from the previous row (or last session) for zero-friction logging. */
  const addSet = useCallback((blockKey: string) => {
    setDraft((current) => current && {
      ...current,
      exercises: current.exercises.map((block) => {
        if (block.key !== blockKey) return block;
        const last = block.sets.at(-1);
        const prev = current.previous[block.exerciseId]?.sets[block.sets.length] ?? current.previous[block.exerciseId]?.sets.at(-1);
        return {
          ...block,
          sets: [...block.sets, {
            key: nextKey(),
            weight: last?.weight ?? (prev ? inputWeight(prev.weightKg, current.unit) : ''),
            reps: last?.reps ?? (prev ? String(prev.reps) : ''),
            rpe: '',
            isWarmup: false,
            dirty: true,
          }],
        };
      }),
    });
  }, [setDraft]);

  const saveSet = useCallback(async (blockKey: string, setKey: string, { quiet = false } = {}) => {
    const current = draftRef.current;
    const block = current?.exercises.find((item) => item.key === blockKey);
    const set = block?.sets.find((item) => item.key === setKey);
    if (!current || !block || !set || set.saving) return true;
    if (set.id && !set.dirty) return true;
    const parsed = parseSet(set, current.unit);
    if (typeof parsed === 'string') {
      if (!quiet) toast(parsed, { tone: 'error' });
      return false;
    }
    patchSet(blockKey, setKey, { saving: true });
    try {
      if (set.id) {
        await api.gym.updateSet(set.id, { weightKg: parsed.weightKg, reps: parsed.reps, rpe: parsed.rpe, isWarmup: set.isWarmup });
        patchSet(blockKey, setKey, { saving: false, dirty: false, savedKg: parsed.weightKg });
      } else {
        const sessionId = await ensureSession();
        const { set: saved } = await api.gym.addSet(sessionId, {
          exerciseId: block.exerciseId, exerciseName: block.name, muscleGroup: block.muscleGroup, equipment: block.equipment,
          weightKg: parsed.weightKg, reps: parsed.reps, rpe: parsed.rpe, isWarmup: set.isWarmup,
        });
        patchSet(blockKey, setKey, { saving: false, dirty: false, id: saved.id, savedKg: saved.weightKg });
      }
      void refreshGym();
      return true;
    } catch (error) {
      patchSet(blockKey, setKey, { saving: false });
      toast(errorMessage(error, 'Could not save set'), { tone: 'error' });
      return false;
    }
  }, [ensureSession, patchSet, toast]);

  const removeSet = useCallback(async (blockKey: string, setKey: string) => {
    const set = draftRef.current?.exercises.find((item) => item.key === blockKey)?.sets.find((item) => item.key === setKey);
    if (!set) return;
    if (set.id) {
      try {
        await api.gym.removeSet(set.id);
        void refreshGym();
      } catch (error) {
        toast(errorMessage(error, 'Could not delete set'), { tone: 'error' });
        return;
      }
    }
    setDraft((current) => current && {
      ...current,
      exercises: current.exercises.map((block) => (block.key !== blockKey ? block : {
        ...block, sets: block.sets.filter((item) => item.key !== setKey),
      })),
    });
  }, [setDraft, toast]);

  const removeExercise = useCallback(async (blockKey: string) => {
    const block = draftRef.current?.exercises.find((item) => item.key === blockKey);
    if (!block) return;
    try {
      for (const set of block.sets) if (set.id) await api.gym.removeSet(set.id);
      if (block.sets.some((set) => set.id)) void refreshGym();
    } catch (error) {
      toast(errorMessage(error, 'Could not remove exercise'), { tone: 'error' });
      return;
    }
    setDraft((current) => current && { ...current, exercises: current.exercises.filter((item) => item.key !== blockKey) });
  }, [setDraft, toast]);

  /** Save every pending set, sync title/date/notes, drop empty sessions. Returns true when done. */
  const finish = useCallback(async () => {
    const snapshot = draftRef.current;
    if (!snapshot) return true;
    const pending = snapshot.exercises.flatMap((block) => block.sets
      .filter((set) => set.dirty || !set.id)
      .map((set) => ({ block, set })));
    let failed = 0;
    for (const { block, set } of pending) {
      // Untouched blank rows are simply dropped.
      if (!set.id && set.weight.trim() === '' && set.reps.trim() === '') continue;
      if (!(await saveSet(block.key, set.key, { quiet: true }))) failed++;
    }
    if (failed) {
      toast(`${failed} set${failed === 1 ? '' : 's'} need${failed === 1 ? 's' : ''} a valid weight and reps`, { tone: 'error' });
      return false;
    }
    const current = draftRef.current!;
    const savedCount = current.exercises.reduce((total, block) => total + block.sets.filter((set) => set.id).length, 0);
    try {
      if (current.sessionId && savedCount === 0) {
        await api.gym.removeWorkout(current.sessionId);
      } else if (current.sessionId) {
        const duration = Number(current.duration);
        await api.gym.updateWorkout(current.sessionId, {
          title: current.title.trim() || 'Workout',
          dateKey: current.dateKey,
          durationMin: current.duration.trim() && Number.isInteger(duration) && duration >= 0 ? duration : null,
          notes: current.notes.trim() || null,
        });
      }
    } catch (error) {
      toast(errorMessage(error, 'Could not save workout'), { tone: 'error' });
      return false;
    }
    await refreshGym();
    sessionPromise.current = null;
    setDraft(() => null);
    if (savedCount) toast(current.existing ? 'Workout updated' : 'Workout logged', { tone: 'success' });
    return true;
  }, [saveSet, setDraft, toast]);

  /** Throw away a new workout (and anything already saved for it). Existing workouts are left intact. */
  const discard = useCallback(async () => {
    const current = draftRef.current;
    if (current?.sessionId && !current.existing) {
      try {
        await api.gym.removeWorkout(current.sessionId);
      } catch (error) {
        toast(errorMessage(error, 'Could not discard workout'), { tone: 'error' });
        throw error;
      }
    }
    sessionPromise.current = null;
    setDraft(() => null);
    void refreshGym();
  }, [setDraft, toast]);

  return {
    draft, unit, start, load, patchDraft, patchSet, addExercise, addSet, saveSet, removeSet, removeExercise, finish, discard,
  };
}

export type WorkoutSession = ReturnType<typeof useWorkoutSession>;

/* ------------------------------------------------------------------ */
/* UI                                                                   */
/* ------------------------------------------------------------------ */

const cellInput = 'num h-10 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-2 text-center text-[15px] font-semibold text-ink placeholder:font-normal placeholder:text-ink-3 transition-[border-color,box-shadow] focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink';
const rowGrid = 'grid grid-cols-[34px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,52px)_34px_34px_30px] items-center gap-1.5 sm:gap-2';

interface ActiveRowProps {
  /** Key of the one set row whose sliders are expanded (null = all rows collapsed). */
  activeSet: string | null;
  setActiveSet: (updater: (current: string | null) => string | null) => void;
}

function SetRow({ block, set, index, session, activeSet, setActiveSet }: { block: DraftExercise; set: DraftSet; index: number; session: WorkoutSession } & ActiveRowProps) {
  const { draft, patchSet, saveSet, removeSet } = session;
  const unit = draft!.unit;
  const pr = isPr(set, unit, draft!.baseline[block.exerciseId]);
  const saved = Boolean(set.id) && !set.dirty;
  const label = `${block.name} set ${index + 1}`;
  const active = activeSet === set.key;
  const rowRef = useRef<HTMLLIElement>(null);
  const slidersId = useId();
  const expand = () => setActiveSet(() => set.key);
  const collapse = useCallback(() => setActiveSet((current) => (current === set.key ? null : current)), [setActiveSet, set.key]);
  const commit = async () => {
    if (await saveSet(block.key, set.key)) collapse();
  };
  const onEnter = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void commit();
    }
  };

  // Tap anywhere outside the row (and its sliders) to tuck the sliders away.
  useEffect(() => {
    if (!active) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rowRef.current && !rowRef.current.contains(event.target as Node)) collapse();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [active, collapse]);

  return (
    <li
      ref={rowRef}
      onKeyDown={(event) => {
        // Escape folds the sliders first; the sheet only closes on a second Escape.
        if (active && event.key === 'Escape') {
          event.stopPropagation();
          collapse();
        }
      }}
    >
      <div className={rowGrid}>
        <span className="flex justify-center">
          {pr ? (
            <span className="num rounded-full bg-done px-1.5 py-0.5 text-[11px] font-bold text-white" title={`Set ${index + 1}: new estimated 1RM`}>PR</span>
          ) : (
            <span className={cn('num text-[13px] font-semibold', set.isWarmup ? 'text-ink-3' : 'text-ink-2')}>{set.isWarmup ? 'W' : index + 1}</span>
          )}
        </span>
        <input
          aria-label={`${label} weight in ${unit}`}
          className={cellInput}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          placeholder={unit}
          value={set.weight}
          aria-controls={active ? slidersId : undefined}
          onFocus={expand}
          onKeyDown={onEnter}
          onChange={(event) => patchSet(block.key, set.key, { weight: event.target.value, dirty: true })}
        />
        <input
          aria-label={`${label} reps`}
          className={cellInput}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          placeholder="reps"
          value={set.reps}
          aria-controls={active ? slidersId : undefined}
          onFocus={expand}
          onKeyDown={onEnter}
          onChange={(event) => patchSet(block.key, set.key, { reps: event.target.value, dirty: true })}
        />
        <input
          aria-label={`${label} RPE (optional)`}
          className={cn(cellInput, 'text-[13px]')}
          type="number"
          inputMode="decimal"
          min={1}
          max={10}
          step={0.5}
          placeholder="—"
          value={set.rpe}
          onKeyDown={onEnter}
          onChange={(event) => patchSet(block.key, set.key, { rpe: event.target.value, dirty: true })}
        />
        <button
          type="button"
          aria-pressed={set.isWarmup}
          aria-label={`${label} warm-up`}
          title="Warm-up set (excluded from volume and PRs)"
          onClick={() => patchSet(block.key, set.key, { isWarmup: !set.isWarmup, dirty: true })}
          className={cn(
            'h-10 rounded-lg border text-xs font-bold transition-[background-color,border-color,color,transform] active:scale-[0.94]',
            set.isWarmup ? 'border-ink bg-subtle text-ink' : 'border-line text-ink-3 hover:border-line-strong hover:text-ink',
          )}
        >
          W
        </button>
        <button
          type="button"
          aria-label={saved ? `${label} saved` : `Save ${label}`}
          title={saved ? 'Saved' : 'Save set'}
          disabled={set.saving}
          onClick={() => void commit()}
          className={cn(
            'flex h-10 items-center justify-center rounded-lg border transition-[background-color,border-color,color,transform] active:scale-[0.94]',
            saved ? 'border-done bg-done text-white' : 'border-line-strong text-ink hover:border-ink',
          )}
        >
          {set.saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" strokeWidth={2.6} aria-hidden />}
        </button>
        <IconButton label={`Delete ${label}`} size="sm" className="size-[30px] text-ink-3 hover:text-miss" onClick={() => void removeSet(block.key, set.key)}>
          <Trash2 className="size-3.5" aria-hidden />
        </IconButton>
      </div>
      {active && (
        <SetSliders
          id={slidersId}
          name={label}
          unit={unit}
          weight={set.weight}
          reps={set.reps}
          onWeight={(weight) => patchSet(block.key, set.key, { weight, dirty: true })}
          onReps={(reps) => patchSet(block.key, set.key, { reps, dirty: true })}
          onCommit={() => void commit()}
        />
      )}
    </li>
  );
}

function ExerciseBlock({ block, session, activeSet, setActiveSet }: { block: DraftExercise; session: WorkoutSession } & ActiveRowProps) {
  const { draft, addSet, removeExercise } = session;
  const unit = draft!.unit;
  const prev = draft!.previous[block.exerciseId];
  const top = prev?.sets.reduce<{ weightKg: number; reps: number } | null>(
    (best, set) => (!best || set.weightKg > best.weightKg || (set.weightKg === best.weightKg && set.reps > best.reps) ? set : best),
    null,
  );

  return (
    <section aria-label={block.name} className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <div className="flex items-start gap-3">
        <EquipmentTile equipment={block.equipment} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">{block.name}</p>
          <p className="num mt-0.5 text-[13px] text-ink-2">
            {MUSCLE_LABEL[block.muscleGroup]}
            <span aria-hidden> · </span>
            {top ? <>Prev: <span className="font-semibold text-ink">{weightText(top.weightKg, unit)} × {top.reps}</span></> : 'First time'}
          </p>
        </div>
        <IconButton label={`Remove ${block.name}`} size="sm" className="text-ink-3 hover:text-ink" onClick={() => void removeExercise(block.key)}>
          <X className="size-4" aria-hidden />
        </IconButton>
      </div>

      <div className={cn(rowGrid, 'mt-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-2')} aria-hidden>
        <span className="text-center">Set</span>
        <span className="text-center">{unit}</span>
        <span className="text-center">Reps</span>
        <span className="text-center">RPE</span>
        <span />
        <span />
        <span />
      </div>
      <ol className="mt-1.5 flex flex-col gap-1.5">
        {block.sets.map((set, index) => (
          <SetRow key={set.key} block={block} set={set} index={index} session={session} activeSet={activeSet} setActiveSet={setActiveSet} />
        ))}
      </ol>
      <button
        type="button"
        onClick={() => addSet(block.key)}
        className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-ink transition-[background-color,transform] hover:bg-subtle active:scale-[0.97]"
      >
        <Plus className="size-4" aria-hidden /> Add set
      </button>
    </section>
  );
}

export function WorkoutLogger({ open, onClose, session }: { open: boolean; onClose: () => void; session: WorkoutSession }) {
  const { draft, patchDraft, addExercise, finish, discard } = session;
  const formId = useId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [activeSet, setActiveSet] = useState<string | null>(null);

  if (!draft) return null;
  const unit = draft.unit;
  const working = draft.exercises.flatMap((block) => block.sets).filter((set) => !set.isWarmup);
  const liveVolumeKg = working.reduce((total, set) => {
    const parsed = parseSet(set, unit);
    return typeof parsed === 'string' ? total : total + parsed.weightKg * parsed.reps;
  }, 0);
  const savedSets = draft.exercises.reduce((total, block) => total + block.sets.filter((set) => set.id).length, 0);

  async function onFinish() {
    setFinishing(true);
    try {
      if (await finish()) onClose();
    } finally {
      setFinishing(false);
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        size="lg"
        title={draft.existing ? 'Edit workout' : 'Active workout'}
        description={
          <span className="num">
            {formatWeekdayDate(draft.dateKey)} · {working.length} working set{working.length === 1 ? '' : 's'} · {volumeValue(liveVolumeKg, unit)} {unit}
          </span>
        }
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => (draft.existing ? onClose() : setConfirmDiscard(true))}>
              {draft.existing ? 'Close' : 'Discard'}
            </Button>
            <Button className="flex-[2]" loading={finishing} onClick={() => void onFinish()}>
              {draft.existing ? 'Save workout' : 'Finish workout'}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Field label="Title" htmlFor={`${formId}-title`}>
              <Input
                id={`${formId}-title`}
                placeholder="Workout"
                value={draft.title}
                maxLength={120}
                onChange={(event) => patchDraft({ title: event.target.value })}
              />
            </Field>
            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1" role="group" aria-label="Split presets">
              {SPLIT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={draft.title === preset}
                  onClick={() => patchDraft({ title: preset })}
                  className={cn(
                    'h-8 shrink-0 rounded-full border px-3 text-[13px] font-semibold transition-[background-color,border-color,color,transform] active:scale-[0.97]',
                    draft.title === preset ? 'border-primary bg-primary text-primary-ink' : 'border-line text-ink-2 hover:border-ink hover:text-ink',
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" htmlFor={`${formId}-date`}>
              <Input
                id={`${formId}-date`}
                type="date"
                className="num"
                value={draft.dateKey}
                onChange={(event) => event.target.value && patchDraft({ dateKey: event.target.value })}
              />
            </Field>
            <Field label="Duration" htmlFor={`${formId}-duration`}>
              <div className="relative">
                <Input
                  id={`${formId}-duration`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={1440}
                  step={1}
                  placeholder="Optional"
                  className="num pr-12"
                  value={draft.duration}
                  onChange={(event) => patchDraft({ duration: event.target.value })}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[13px] text-ink-2">min</span>
              </div>
            </Field>
          </div>

          <div className="flex flex-col gap-5 border-t border-line pt-5">
            {draft.exercises.length === 0 ? (
              <p className="text-[15px] text-ink-2">Add a machine to start logging sets.</p>
            ) : draft.exercises.map((block) => <ExerciseBlock key={block.key} block={block} session={session} activeSet={activeSet} setActiveSet={setActiveSet} />)}
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong text-[15px] font-semibold transition-[border-color,transform] hover:border-ink active:scale-[0.99]"
            >
              <Plus className="size-4" aria-hidden /> Add machine
            </button>
          </div>

          <Field label="Notes" htmlFor={`${formId}-notes`} hint={savedSets ? `${savedSets} set${savedSets === 1 ? '' : 's'} saved. Unsaved sets are saved when you finish.` : 'Sets save as you tap ✓, or all at once when you finish.'}>
            <TextArea
              id={`${formId}-notes`}
              className="min-h-20"
              value={draft.notes}
              maxLength={2000}
              placeholder="Optional. Seat height 4, felt strong."
              onChange={(event) => patchDraft({ notes: event.target.value })}
            />
          </Field>
        </div>
      </Sheet>
      <ExercisePicker
        open={open && pickerOpen}
        onClose={() => setPickerOpen(false)}
        selectedIds={draft.exercises.map((block) => block.exerciseId)}
        onPick={(exercise) => {
          addExercise(exercise);
          setPickerOpen(false);
        }}
      />
      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title="Discard this workout?"
        body={savedSets ? `${savedSets} saved set${savedSets === 1 ? '' : 's'} will be deleted.` : 'Nothing has been saved yet.'}
        confirmLabel="Discard"
        onConfirm={async () => {
          await discard();
          onClose();
        }}
      />
    </>
  );
}

/** Frozen PR baselines (kg) from logged exercise summaries. */
export function baselineFrom(logged: Array<{ exerciseId: string; estimated1RMKg: number }>) {
  return Object.fromEntries(logged.map((item) => [item.exerciseId, item.estimated1RMKg]));
}

