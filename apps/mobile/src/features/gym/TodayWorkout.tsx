/**
 * Today's machines on the Gym tab: the split's saved exercises, collapsed until
 * tapped. Tap a machine to open its sets, tick each set as it is done. Every tick saves today's workout through the outbox, so
 * there is nothing to finish and the day can be picked up any time.
 */
import { getLastSessionSetsByExercise, toKg } from '@progress-graph/core';
import type { PreviousExerciseSets, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { Check, ChevronDown, ChevronRight, Plus } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { WorkoutLive } from '../../../modules/workout-live';
import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, PillRow, T } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import type { ServerWorkout } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { requestNotificationPermission } from '../../lib/notifications';
import { usePreferences } from '../../lib/preferences';
import { APP_SCHEME } from '../../lib/scheme';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';
import { outbox } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { GUTTER, HAIRLINE, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { emptyDraft, parseRow } from './draft';
import type { DraftBlock, DraftSet, WorkoutDraft } from './draft';
import { RestBar } from './RestBar';
import { savedWorkout } from './savedWorkout';
import type { WorkoutOp } from './savedWorkout';
import { SetHeader, SetRow } from './SetRow';
import { weightNumber, weightText } from './shared';
import {
  bestSet,
  editSet,
  isTodayLiveActive,
  numberedSets,
  previousForToday,
  restoreLocal,
  rowRef,
  setsOf,
  shiftEditsOnTick,
  tickDuration,
  tickSet,
  todayBlocks,
  todayMachines,
  untickSet,
} from './today';
import type { RowEdit, TodayLocal, TodaySet } from './today';
import { useLiveWorkout } from './useLiveWorkout';
import { defaultVariation, savedToday, variationsOf } from './variations';
import { doneCount, liveState, matchPrevious, nextSet, nextText, prefill, restStart, rowPlaceholder, stepClock } from './workoutClock';
import type { ClockEvent } from './workoutClock';

type Previous = Record<string, PreviousExerciseSets>;

/** Where tapping the live notification leads; it also marks the notification as today's. */
const TODAY_URL = `${APP_SCHEME}://gym`;
/** How long after the last tick the live notification stays up. */
const LIVE_IDLE_MS = 2 * 60 * 60_000;

/** Today's typing, extra rows, picks and rest clock, kept on the device for the signed-in account. Undefined while it loads. */
export function useTodayLocal(today: string, unit: WeightUnit) {
  const { account } = useAuth();
  const userId = account?.id ?? '';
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
  previousByExercise,
  local,
  update,
  paused,
  onSaved,
  onPlan,
}: {
  today: string;
  unit: WeightUnit;
  split: string;
  /** Undefined until loaded, and from servers that predate variations. */
  variations: readonly WorkoutVariation[] | undefined;
  /** Recent workouts, holding today's. Undefined until loaded. */
  workouts: readonly ServerWorkout[] | undefined;
  previousByExercise: Previous;
  local: TodayLocal;
  update: (change: (current: TodayLocal) => TodayLocal) => void;
  /** The logger is open and owns the live notification. */
  paused: boolean;
  /** Today's workout as queued; null removes it again after a failed save. */
  onSaved: (id: string, workout: ServerWorkout | null) => void;
  /** Opens this split's exercise editor. */
  onPlan: (variationId: string | null) => void;
}) {
  const { restSeconds, restSound } = usePreferences();
  /** The machine shown open; null keeps all collapsed, undefined follows the next set to do. */
  const [open, setOpen] = useState<string | null | undefined>(null);

  const own = useMemo(() => (variations ? variationsOf(variations, split) : []), [variations, split]);
  const saved = useMemo(() => (workouts ? savedToday(workouts, today, split, own) : null), [workouts, today, split, own]);
  const variation =
    own.find((v) => v.id === local.variationId) ?? own.find((v) => v.id === saved?.variationId) ?? defaultVariation(own);
  const plan = useMemo(() => variation?.exercises ?? [], [variation]);
  const sets = useMemo(() => setsOf(saved), [saved]);
  const machines = useMemo(() => todayMachines(plan, sets), [plan, sets]);
  const weightOf = useCallback((kg: number) => weightNumber(kg, unit), [unit]);
  const blocks = useMemo(() => todayBlocks(machines, sets, local, weightOf), [machines, sets, local, weightOf]);

  // A variation's own last sets come first; today's workout never shows as last time.
  const variationId = variation?.id ?? null;
  const previous = useMemo<Previous>(
    () => previousForToday(workouts, previousByExercise, today, variationId, getLastSessionSetsByExercise),
    [workouts, previousByExercise, today, variationId],
  );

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

  // The notification shows from the first tick until every set is done, the user taps End workout,
  // or the last tick is LIVE_IDLE_MS old. The timer re-renders the card when that time comes.
  const lastActive = rest ? restStart(rest) : local.clock.startedAt;
  const [, wake] = useState(0);
  useEffect(() => {
    const wait = lastActive === null ? 0 : lastActive + LIVE_IDLE_MS - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => wake((count) => count + 1), wait);
    return () => clearTimeout(timer);
  }, [lastActive]);
  const ended = local.endedAt != null;
  const active = isTodayLiveActive(done, next !== null, lastActive, local.endedAt, Date.now(), LIVE_IDLE_MS);
  // Inactive: clear today's notification, including one left from an earlier day, but leave the logger's alone.
  const ownsLive = useMemo(() => !paused && !active && WorkoutLive.getState()?.url === TODAY_URL, [paused, active]);
  const handleLiveEnded = useCallback(() => {
    update((current) =>
      current.endedAt != null ? current : { ...current, endedAt: Date.now(), clock: { ...current.clock, rest: null } },
    );
  }, [update]);
  const live = useLiveWorkout(
    paused ? undefined : active ? liveState(draft, local.clock, next, TODAY_URL, restSeconds * 1000, restSound) : ownsLive ? null : undefined,
    useCallback((native) => update((current) => ({ ...current, clock: stepClock(current.clock, { type: 'synced', rest: native }) })), [update]),
    handleLiveEnded,
  );
  const endWorkout = useCallback(() => {
    haptics.tap();
    update((current) => ({ ...current, endedAt: Date.now(), clock: { ...current.clock, rest: null } }));
    WorkoutLive.stop();
  }, [update]);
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
        toast(`${capitalized(parsed.error)}. The set keeps what was saved.`, { alert: true });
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
        toast('Enter weight and reps first', { alert: true });
        return;
      }
      const parsed = parseRow({ weight, reps, rpe: row.set.rpe }, block.equipment === 'bodyweight', (typed) => toKg(typed, unit));
      if ('error' in parsed) {
        haptics.error();
        toast(capitalized(parsed.error), { alert: true });
        return;
      }
      haptics.success();
      const at = Date.now();
      const landingIndex = current.filter((set) => set.exerciseId === ref.exerciseId && set.isWarmup === ref.warmup).length;
      update((state) => ({
        ...state,
        endedAt: null,
        edits: shiftEditsOnTick(state.edits, ref, landingIndex),
        clock: stepClock(state.clock, { type: 'setDone', setKey, at, restMs: restSeconds * 1000 }),
      }));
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

  const canPlan = variations !== undefined;

  if (!workouts) return null;

  if (machines.length === 0) {
    return (
      <View style={{ gap: SPACE.md, paddingVertical: SPACE.sm }}>
        <T variant="label">{`No exercises saved for ${split} yet.`}</T>
        {canPlan ? (
          <Button variant="secondary" icon={Plus} label={`Add ${split} exercises`} onPress={() => onPlan(variation?.id ?? null)} />
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ gap: SPACE.sm }}>
      {own.length > 1 ? (
        <View style={{ marginHorizontal: -GUTTER }}>
          <PillRow
            options={own.map((v) => ({ value: v.id, label: v.isDefault ? `★ ${v.name}` : v.name }))}
            value={variation?.id ?? null}
            onChange={(id) => {
              setOpen(null);
              update((state) => ({ ...state, variationId: id }));
            }}
          />
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.sm }}>
        <T variant="label" style={{ flex: 1 }}>
          {done > 0
            ? `${done} ${done === 1 ? 'set' : 'sets'} done${saved?.durationMin ? ` · ${saved.durationMin} min` : ''}${ended ? ' · Ended' : ''}`
            : 'Tap a machine, then tick each set'}
        </T>
        {active || live.showing ? <Button small variant="ghost" label="End workout" onPress={endWorkout} /> : null}
      </View>

      <View style={{ marginHorizontal: -GUTTER }}>
        {blocks.map((block) => (
          <Machine
            key={block.key}
            block={block}
            unit={unit}
            previous={previous}
            open={shown === block.key}
            rest={shown === block.key ? rest : null}
            nextLabel={nextText(next, unit)}
            onOpen={() => {
              haptics.tap();
              setOpen(shown === block.key ? null : block.key);
            }}
            onChange={editRow}
            onToggle={toggle}
            onCommit={commitRow}
            onAddRow={addRow}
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
    </View>
  );
}

function Machine({
  block,
  unit,
  previous,
  open,
  rest,
  nextLabel,
  onOpen,
  onChange,
  onToggle,
  onCommit,
  onAddRow,
  onAdjust,
  onSkip,
  onRunOut,
}: {
  block: DraftBlock;
  unit: WeightUnit;
  previous: Previous;
  open: boolean;
  /** The rest, shown under the open machine. */
  rest: TodayLocal['clock']['rest'];
  nextLabel: string;
  onOpen: () => void;
  onChange: (blockKey: string, setKey: string, patch: Partial<DraftSet>) => void;
  onToggle: (blockKey: string, setKey: string) => void;
  onCommit: (blockKey: string, setKey: string) => void;
  onAddRow: (exerciseId: string) => void;
  onAdjust: (byMs: number) => void;
  onSkip: () => void;
  onRunOut: () => void;
}) {
  const { colors } = useTheme();
  const done = block.sets.filter((set) => set.done).length;
  const complete = done > 0 && done === block.sets.length;
  const best = bestSet(previous[block.exerciseId]);
  const detail = best ? `Last ${weightText(best.weightKg, unit)} × ${best.reps}` : 'First time';
  return (
    <View style={{ borderTopWidth: HAIRLINE, borderTopColor: colors.hairline }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${block.name}, ${done} of ${block.sets.length} sets done, ${detail}`}
        onPress={onOpen}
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
        {complete ? <Check size={16} strokeWidth={3} color={colors.done} /> : null}
        <T variant="strong" color={complete ? colors.done : done > 0 ? colors.ink : colors.ink2} style={{ fontVariant: ['tabular-nums'] }}>
          {`${done}/${block.sets.length}`}
        </T>
        {open ? <ChevronDown size={18} color={colors.ink3} /> : <ChevronRight size={18} color={colors.ink3} />}
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.md, gap: SPACE.sm }}>
          <SetHeader unit={unit} />
          {(() => {
            const matched = matchPrevious(block, previous);
            const weightOf = (kg: number) => weightNumber(kg, unit);
            return matched.map((row, index) => (
              <SetRow
                key={row.set.key}
                blockKey={block.key}
                set={row.set}
                label={row.label}
                previous={row.previous}
                placeholder={rowPlaceholder(matched, index, weightOf)}
                unit={unit}
                onChange={onChange}
                onToggle={onToggle}
                onCommit={onCommit}
              />
            ));
          })()}
          <Button small variant="ghost" icon={Plus} label="Add set" onPress={() => onAddRow(block.exerciseId)} />
          <RestBar rest={rest} next={nextLabel} onAdjust={onAdjust} onSkip={onSkip} onRunOut={onRunOut} />
        </View>
      ) : null}
    </View>
  );
}
