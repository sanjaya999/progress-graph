/**
 * Today's machines on the Gym tab. Tap a machine to open its sets, tick each
 * set as it is done. Every tick saves today's workout through the outbox, so
 * there is nothing to finish and the day can be picked up any time.
 */
import { getLastSessionSetsByExercise, toKg } from '@progress-graph/core';
import type { PreviousExerciseSets, VariationExercise, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { Check, ChevronDown, ChevronRight, ChevronUp, Plus, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { WorkoutLive } from '../../../modules/workout-live';
import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, IconButton, PillRow, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerExercise, ServerWorkout } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { requestNotificationPermission } from '../../lib/notifications';
import { usePreferences } from '../../lib/preferences';
import { APP_SCHEME } from '../../lib/scheme';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';
import { outbox } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { emptyDraft, parseRow } from './draft';
import type { DraftBlock, DraftSet, WorkoutDraft } from './draft';
import { ExercisePicker } from './ExercisePicker';
import { RestBar } from './RestBar';
import { savedWorkout } from './savedWorkout';
import type { WorkoutOp } from './savedWorkout';
import { SetHeader, SetRow } from './SetRow';
import { SPLITS, weightNumber, weightText } from './shared';
import {
  bestSet,
  editSet,
  move,
  numberedSets,
  planEntry,
  restoreLocal,
  rowRef,
  setsOf,
  tickDuration,
  tickSet,
  todayBlocks,
  todayMachines,
  untickSet,
} from './today';
import type { RowEdit, TodayLocal, TodaySet } from './today';
import { useExercises } from './useExercises';
import { useLiveWorkout } from './useLiveWorkout';
import { defaultVariation, exercisesFromSets, nextVariationName, savedToday, splitKey, variationsOf } from './variations';
import { doneCount, liveState, matchPrevious, nextSet, nextText, prefill, restStart, stepClock } from './workoutClock';
import type { ClockEvent } from './workoutClock';

type Previous = Record<string, PreviousExerciseSets>;

/** Where tapping the live notification leads; it also marks the notification as today's. */
const TODAY_URL = `${APP_SCHEME}://gym`;
/** How long after the last tick the live notification stays up. */
const LIVE_IDLE_MS = 2 * 60 * 60_000;

/** Today's typing, extra rows, picks and rest clock, kept on the device for the signed-in account. Undefined while it loads. */
export function useTodayLocal(today: string, unit: WeightUnit) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [local, setLocal] = useState<TodayLocal | undefined>(undefined);

  useEffect(() => {
    let active = true;
    readJson<TodayLocal>(STORAGE_KEYS.gymToday).then((stored) => {
      if (active) setLocal(restoreLocal(stored, userId, today, unit));
    });
    return () => {
      active = false;
    };
  }, [userId, today, unit]);

  useEffect(() => {
    if (local?.userId) writeJson(STORAGE_KEYS.gymToday, local);
  }, [local]);

  const update = useCallback((change: (current: TodayLocal) => TodayLocal) => {
    setLocal((current) => (current ? change(current) : current));
  }, []);

  return [local, update] as const;
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function TodayWorkout({
  today,
  unit,
  split,
  variations,
  workouts,
  template,
  previousByExercise,
  local,
  update,
  paused,
  onSaved,
  onVariationSaved,
  onPlan,
}: {
  today: string;
  unit: WeightUnit;
  split: string;
  /** Undefined until loaded, and from servers that predate variations. */
  variations: readonly WorkoutVariation[] | undefined;
  /** Recent workouts, holding today's. Undefined until loaded. */
  workouts: readonly ServerWorkout[] | undefined;
  /** The split's last session, offered as the machines of a split with none planned. */
  template: ServerWorkout | null;
  previousByExercise: Previous;
  local: TodayLocal;
  update: (change: (current: TodayLocal) => TodayLocal) => void;
  /** The logger is open and owns the live notification. */
  paused: boolean;
  /** Today's workout as queued; null removes it again after a failed save. */
  onSaved: (id: string, workout: ServerWorkout | null) => void;
  onVariationSaved: (variation: WorkoutVariation) => void;
  /** Opens the full plan editor for this split. */
  onPlan: (variationId: string | null) => void;
}) {
  const { restSeconds } = usePreferences();
  const catalog = useExercises();
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  /** Machines being saved to the plan, shown before the server answers. */
  const [pendingPlan, setPendingPlan] = useState<{ variationId: string | null; exercises: VariationExercise[] } | null>(null);

  const own = useMemo(() => (variations ? variationsOf(variations, split) : []), [variations, split]);
  const saved = useMemo(() => (workouts ? savedToday(workouts, today, split, own) : null), [workouts, today, split, own]);
  const variation =
    own.find((v) => v.id === local.variationId) ?? own.find((v) => v.id === saved?.variationId) ?? defaultVariation(own);
  const plan = useMemo(
    () =>
      pendingPlan && pendingPlan.variationId === (variation?.id ?? null) ? pendingPlan.exercises : (variation?.exercises ?? []),
    [pendingPlan, variation],
  );
  const sets = useMemo(() => setsOf(saved), [saved]);
  const machines = useMemo(() => todayMachines(plan, sets), [plan, sets]);
  const weightOf = useCallback((kg: number) => weightNumber(kg, unit), [unit]);
  const blocks = useMemo(() => todayBlocks(machines, sets, local, weightOf), [machines, sets, local, weightOf]);

  // A variation's own last sets come first; today's workout never shows as last time.
  const variationId = variation?.id ?? null;
  const previous = useMemo<Previous>(() => {
    const before = (workouts ?? []).filter((workout) => workout.dateKey !== today);
    const server = Object.fromEntries(Object.entries(previousByExercise).filter(([, last]) => last.dateKey !== today));
    const pool = variationId ? before.filter((workout) => workout.variationId === variationId) : before;
    return { ...server, ...getLastSessionSetsByExercise(pool) };
  }, [workouts, previousByExercise, today, variationId]);

  const draft = useMemo<WorkoutDraft>(
    () => ({ ...emptyDraft(today, unit), title: split, blocks, clock: local.clock }),
    [today, unit, split, blocks, local.clock],
  );
  const rest = local.clock.rest;
  const next = useMemo(() => nextSet(draft, rest?.setKey ?? '', previous, weightOf), [draft, rest, previous, weightOf]);
  const done = doneCount(draft);
  const shown = open === undefined ? (next?.blockKey ?? null) : open;

  // Taps read these, so two quick ticks never save over each other.
  const latest = useRef({ saved, sets, machines, blocks, previous, variationId, local });
  latest.current = { saved, sets, machines, blocks, previous, variationId, local };

  // With no Finish, the notification shows from the first tick until every set is done or the
  // last tick is LIVE_IDLE_MS old. The timer re-renders the card when that time comes.
  const lastActive = rest ? restStart(rest) : local.clock.startedAt;
  const [, wake] = useState(0);
  useEffect(() => {
    const wait = lastActive === null ? 0 : lastActive + LIVE_IDLE_MS - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => wake((count) => count + 1), wait);
    return () => clearTimeout(timer);
  }, [lastActive]);
  const active = done > 0 && next !== null && lastActive !== null && Date.now() - lastActive < LIVE_IDLE_MS;
  // Inactive: clear today's notification, including one left from an earlier day, but leave the logger's alone.
  const ownsLive = useMemo(() => !paused && !active && WorkoutLive.getState()?.url === TODAY_URL, [paused, active]);
  const live = useLiveWorkout(
    paused ? undefined : active ? liveState(draft, local.clock, next, TODAY_URL, restSeconds * 1000) : ownsLive ? null : undefined,
    useCallback((native) => update((current) => ({ ...current, clock: stepClock(current.clock, { type: 'synced', rest: native }) })), [update]),
  );
  const refreshLive = live.refresh;
  // The first tick brings up the notification: the moment to ask for permission to show it.
  useEffect(() => {
    if (!active || paused || Platform.OS !== 'android') return;
    requestNotificationPermission()
      .then((granted) => granted && refreshLive())
      .catch(() => {});
  }, [active, paused, refreshLive]);

  const stepRest = useCallback(
    (event: ClockEvent) => update((current) => ({ ...current, clock: stepClock(current.clock, event) })),
    [update],
  );

  /** Queues today's workout with `next` as its sets. The first save of the day creates it. */
  const save = useCallback(
    (next: TodaySet[], ticked: boolean) => {
      const { saved: current, machines: order, variationId: trainedAs, local: day } = latest.current;
      // Every set unticked: delete the workout rather than keep an empty one in the history.
      if (next.length === 0) {
        if (!current) return;
        latest.current = { ...latest.current, saved: null, sets: next };
        onSaved(current.id, null);
        outbox
          .enqueue({ kind: 'workout.delete', id: current.id, title: current.title.trim() || split, dateKey: today })
          .catch((error: unknown) => {
            latest.current = { ...latest.current, saved: current, sets: setsOf(current) };
            onSaved(current.id, current);
            haptics.error();
            toast(`Couldn’t remove the set: ${errorMessage(error)}`, { alert: true });
          });
        return;
      }
      const now = Date.now();
      const createdAt = current?.createdAt ?? new Date(now).toISOString();
      const startedAt = day.clock.startedAt ?? (current?.createdAt ? Date.parse(current.createdAt) : now);
      const op: WorkoutOp = {
        kind: current ? 'workout.update' : 'workout.create',
        id: current?.id ?? generateUuid(),
        title: current?.title.trim() || split,
        dateKey: today,
        durationMin: (ticked ? tickDuration(startedAt, now) : null) ?? current?.durationMin ?? null,
        notes: current?.notes ?? null,
        // Left out without one, so servers that predate variations still accept the save.
        ...(trainedAs ? { variationId: trainedAs } : {}),
        // Client UUIDs let the server recognise a replay after a lost response.
        sets: numberedSets(order, next).map((set) => ({ ...set, id: generateUuid() })),
      };
      const queued = savedWorkout(op, createdAt);
      latest.current = { ...latest.current, saved: queued, sets: next };
      onSaved(op.id, queued);
      outbox.enqueue(op).catch((error: unknown) => {
        latest.current = { ...latest.current, saved: current, sets: setsOf(current) };
        onSaved(op.id, current);
        haptics.error();
        toast(`Couldn’t save the set: ${errorMessage(error)}`, { alert: true });
      });
    },
    [onSaved, split, today],
  );

  const editRow = useCallback(
    (_blockKey: string, setKey: string, patch: Partial<DraftSet>) => {
      const { weight, reps, rpe } = patch;
      const typed: RowEdit = {
        ...(weight !== undefined ? { weight } : {}),
        ...(reps !== undefined ? { reps } : {}),
        ...(rpe !== undefined ? { rpe } : {}),
      };
      update((current) => ({ ...current, edits: { ...current.edits, [setKey]: { ...current.edits[setKey], ...typed } } }));
    },
    [update],
  );

  /** A ticked row's typed changes, saved when its field loses focus. */
  const commitRow = useCallback(
    (blockKey: string, setKey: string) => {
      const { blocks: rows, sets: current, local: day } = latest.current;
      const ref = rowRef(setKey);
      const block = rows.find((b) => b.key === blockKey);
      const row = block?.sets.find((set) => set.key === setKey);
      if (!ref || !block || !row?.done || !day.edits[setKey]) return;
      const parsed = parseRow(row, block.equipment === 'bodyweight', (typed) => toKg(typed, unit));
      update((state) => {
        const { [setKey]: _, ...edits } = state.edits;
        return { ...state, edits };
      });
      if ('error' in parsed) {
        haptics.error();
        toast(`${capitalized(parsed.error)}. The set keeps what was saved.`);
        return;
      }
      save(editSet(current, ref, parsed), false);
    },
    [save, unit, update],
  );

  const toggle = useCallback(
    (blockKey: string, setKey: string) => {
      const { blocks: rows, sets: current, machines: order, previous: last } = latest.current;
      const ref = rowRef(setKey);
      const block = rows.find((b) => b.key === blockKey);
      const machine = order.find((m) => m.exerciseId === blockKey);
      if (!ref || !block || !machine) return;
      const matched = matchPrevious(block, last);
      const index = matched.findIndex((entry) => entry.set.key === setKey);
      const row = matched[index];
      if (!row) return;
      if (row.set.done) {
        haptics.tap();
        // Later rows of the machine move up, so their typing no longer lines up.
        update((state) => ({
          ...state,
          edits: Object.fromEntries(
            Object.entries(state.edits).filter(([key]) => {
              const other = rowRef(key);
              return !other || other.exerciseId !== ref.exerciseId || other.warmup !== ref.warmup || other.index < ref.index;
            }),
          ),
          clock: stepClock(state.clock, { type: 'setUndone', setKey }),
        }));
        save(untickSet(current, ref), false);
        return;
      }
      const { weight, reps } = prefill(matched, index, weightOf);
      if (!reps || (!weight && block.equipment !== 'bodyweight')) {
        haptics.error();
        toast('Enter weight and reps first');
        return;
      }
      const parsed = parseRow({ weight, reps, rpe: row.set.rpe }, block.equipment === 'bodyweight', (typed) => toKg(typed, unit));
      if ('error' in parsed) {
        haptics.error();
        toast(capitalized(parsed.error));
        return;
      }
      haptics.success();
      const at = Date.now();
      update((state) => {
        const { [setKey]: _, ...edits } = state.edits;
        return { ...state, edits, clock: stepClock(state.clock, { type: 'setDone', setKey, at, restMs: restSeconds * 1000 }) };
      });
      // The machine's last set moves on to the next unfinished one.
      if (block.sets.filter((set) => !set.done).length === 1) setOpen(undefined);
      save(tickSet(current, machine, ref.warmup, parsed), true);
    },
    [restSeconds, save, unit, update, weightOf],
  );

  const addRow = useCallback(
    (exerciseId: string) => {
      haptics.tap();
      update((state) => ({ ...state, extra: { ...state.extra, [exerciseId]: (state.extra[exerciseId] ?? 0) + 1 } }));
    },
    [update],
  );

  /** Saves the plan's machines, creating the split's first variation when it has none. */
  const savePlan = async (exercises: VariationExercise[]) => {
    const target = variation;
    setPendingPlan({ variationId: target?.id ?? null, exercises });
    try {
      const { variation: savedVariation } = target
        ? await api.gym.updateVariation(target.id, { exercises })
        : await api.gym.createVariation({ split, name: nextVariationName(split, []), exercises });
      onVariationSaved(savedVariation);
      if (!target) update((state) => ({ ...state, variationId: savedVariation.id }));
    } catch (error) {
      haptics.error();
      toast(`Couldn’t change ${target?.name ?? split}: ${errorMessage(error)}`, { alert: true });
    } finally {
      setPendingPlan(null);
    }
  };

  const addMachine = (exercise: ServerExercise) => {
    haptics.tap();
    setPicking(false);
    setEditing(false);
    setOpen(exercise.id);
    const entry = planEntry(
      { exerciseId: exercise.id, exerciseName: exercise.name, muscleGroup: exercise.muscleGroup, equipment: exercise.equipment },
      previous[exercise.id]?.sets.length,
    );
    void savePlan([...plan, entry]);
  };

  const planIndex = (exerciseId: string) => plan.findIndex((m) => m.exerciseId === exerciseId);
  const moveMachine = (exerciseId: string, by: -1 | 1) => {
    const from = planIndex(exerciseId);
    if (from < 0 || from + by < 0 || from + by >= plan.length) return;
    haptics.tap();
    void savePlan(move(plan, from, from + by));
  };
  const removeMachine = (exerciseId: string) => {
    haptics.tap();
    void savePlan(plan.filter((m) => m.exerciseId !== exerciseId));
  };

  const addedIds = useMemo(() => new Set(machines.map((m) => m.exerciseId)), [machines]);
  const splitMuscles = SPLITS.find((s) => splitKey(s.value) === splitKey(split));
  const canPlan = variations !== undefined;

  if (!workouts) return null;

  return (
    <View style={{ gap: SPACE.sm }}>
      {own.length > 0 ? (
        <View style={{ marginHorizontal: -GUTTER }}>
          <PillRow
            options={own.map((v) => ({ value: v.id, label: v.isDefault ? `★ ${v.name}` : v.name }))}
            value={variation?.id ?? null}
            onChange={(id) => {
              setOpen(undefined);
              update((state) => ({ ...state, variationId: id }));
            }}
          />
        </View>
      ) : null}

      {machines.length > 0 ? (
        <Row style={{ gap: SPACE.sm }}>
          <T variant="label" style={{ flex: 1 }}>
            {done > 0
              ? `${done} ${done === 1 ? 'set' : 'sets'} done${saved?.durationMin ? ` · ${saved.durationMin} min` : ''}`
              : 'Tap a machine, then tick each set'}
          </T>
          {canPlan ? (
            <Button
              small
              variant="ghost"
              label={editing ? 'Done' : 'Edit'}
              onPress={() => {
                haptics.tap();
                setEditing((value) => !value);
              }}
            />
          ) : null}
        </Row>
      ) : canPlan ? (
        <T variant="label">{`Add the machines you train on ${split} days. They come back every ${split} day.`}</T>
      ) : null}

      <View style={{ marginHorizontal: -GUTTER }}>
        {blocks.map((block) => (
          <Machine
            key={block.key}
            block={block}
            unit={unit}
            previous={previous}
            open={!editing && shown === block.key}
            planned={planIndex(block.key)}
            planLength={plan.length}
            editing={editing}
            rest={shown === block.key ? rest : null}
            nextLabel={nextText(next, unit)}
            onOpen={() => {
              haptics.tap();
              setOpen(shown === block.key ? null : block.key);
            }}
            onLongPress={canPlan ? () => setEditing(true) : undefined}
            onChange={editRow}
            onToggle={toggle}
            onCommit={commitRow}
            onAddRow={addRow}
            onMove={moveMachine}
            onRemove={removeMachine}
            onAdjust={(byMs) => stepRest({ type: 'adjust', byMs, at: Date.now() })}
            onSkip={() => stepRest({ type: 'skip', at: Date.now() })}
            onRunOut={() => {
              // The notification alerts when it shows; otherwise the app does.
              if (!live.showing) haptics.success();
            }}
          />
        ))}
      </View>
      {shown === null ? (
        <RestBar
          rest={rest}
          next={nextText(next, unit)}
          onAdjust={(byMs) => stepRest({ type: 'adjust', byMs, at: Date.now() })}
          onSkip={() => stepRest({ type: 'skip', at: Date.now() })}
          onRunOut={() => {
            if (!live.showing) haptics.success();
          }}
        />
      ) : null}

      {canPlan ? (
        <>
          {template && plan.length === 0 && !pendingPlan ? (
            <Button
              variant="secondary"
              label={`Use last ${template.title.trim()} session’s machines`}
              onPress={() => {
                haptics.tap();
                void savePlan(exercisesFromSets(template.sets));
              }}
            />
          ) : null}
          <Button variant={machines.length ? 'ghost' : 'secondary'} icon={Plus} label="Add machine" onPress={() => setPicking(true)} />
          {editing ? (
            <Button small variant="ghost" label="Sets, warm-ups and variations" onPress={() => onPlan(variation?.id ?? null)} />
          ) : null}
        </>
      ) : null}

      {picking ? (
        <Sheet visible full scroll={false} title={`Add to ${variation?.name ?? split}`} onClose={() => setPicking(false)}>
          <ExercisePicker catalog={catalog} split={splitMuscles} addedIds={addedIds} onPick={addMachine} />
        </Sheet>
      ) : null}
    </View>
  );
}

function Machine({
  block,
  unit,
  previous,
  open,
  planned,
  planLength,
  editing,
  rest,
  nextLabel,
  onOpen,
  onLongPress,
  onChange,
  onToggle,
  onCommit,
  onAddRow,
  onMove,
  onRemove,
  onAdjust,
  onSkip,
  onRunOut,
}: {
  block: DraftBlock;
  unit: WeightUnit;
  previous: Previous;
  open: boolean;
  /** Its place in the plan; -1 for a machine only trained today. */
  planned: number;
  planLength: number;
  editing: boolean;
  /** The rest, shown under the open machine. */
  rest: TodayLocal['clock']['rest'];
  nextLabel: string;
  onOpen: () => void;
  onLongPress: (() => void) | undefined;
  onChange: (blockKey: string, setKey: string, patch: Partial<DraftSet>) => void;
  onToggle: (blockKey: string, setKey: string) => void;
  onCommit: (blockKey: string, setKey: string) => void;
  onAddRow: (exerciseId: string) => void;
  onMove: (exerciseId: string, by: -1 | 1) => void;
  onRemove: (exerciseId: string) => void;
  onAdjust: (byMs: number) => void;
  onSkip: () => void;
  onRunOut: () => void;
}) {
  const { colors } = useTheme();
  const done = block.sets.filter((set) => set.done).length;
  const complete = done > 0 && done === block.sets.length;
  const best = bestSet(previous[block.exerciseId]);
  const detail = best ? `Last ${weightText(best.weightKg, unit)} × ${best.reps}` : 'First time';
  const first = planned <= 0;
  const last = planned < 0 || planned === planLength - 1;
  return (
    <View style={{ borderTopWidth: HAIRLINE, borderTopColor: colors.hairline }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${block.name}, ${done} of ${block.sets.length} sets done, ${detail}`}
        disabled={editing}
        onPress={onOpen}
        onLongPress={onLongPress}
        android_ripple={{ color: colors.hairline }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}
      >
        <EquipmentIcon equipment={block.equipment} size={28} />
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={1}>
            {block.name}
          </T>
          <T variant="caption" numberOfLines={1}>
            {detail}
          </T>
        </View>
        {editing ? (
          planned >= 0 ? (
            <>
              <IconButton
                plain
                icon={ChevronUp}
                size={CONTROL.buttonSmall}
                color={first ? colors.strong : colors.ink}
                label={`Move ${block.name} up`}
                onPress={() => !first && onMove(block.exerciseId, -1)}
              />
              <IconButton
                plain
                icon={ChevronDown}
                size={CONTROL.buttonSmall}
                color={last ? colors.strong : colors.ink}
                label={`Move ${block.name} down`}
                onPress={() => !last && onMove(block.exerciseId, 1)}
              />
              <IconButton
                plain
                icon={Trash2}
                size={CONTROL.buttonSmall}
                color={colors.ink2}
                label={`Remove ${block.name} from the plan`}
                onPress={() => onRemove(block.exerciseId)}
              />
            </>
          ) : (
            <T variant="caption">Today only</T>
          )
        ) : (
          <>
            {complete ? <Check size={16} strokeWidth={3} color={colors.done} /> : null}
            <T variant="strong" color={complete ? colors.done : done > 0 ? colors.ink : colors.ink2}>
              {`${done}/${block.sets.length}`}
            </T>
            {open ? <ChevronDown size={18} color={colors.ink3} /> : <ChevronRight size={18} color={colors.ink3} />}
          </>
        )}
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.md, gap: SPACE.sm }}>
          <SetHeader unit={unit} />
          {matchPrevious(block, previous).map((row) => (
            <SetRow
              key={row.set.key}
              blockKey={block.key}
              set={row.set}
              label={row.label}
              previous={row.previous}
              unit={unit}
              onChange={onChange}
              onToggle={onToggle}
              onCommit={onCommit}
            />
          ))}
          <Button small variant="ghost" icon={Plus} label="Add set" onPress={() => onAddRow(block.exerciseId)} />
          <RestBar rest={rest} next={nextLabel} onAdjust={onAdjust} onSkip={onSkip} onRunOut={onRunOut} />
        </View>
      ) : null}
    </View>
  );
}
