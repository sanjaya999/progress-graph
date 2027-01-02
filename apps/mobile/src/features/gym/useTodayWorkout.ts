/**
 * Today's training: the split's saved exercises and the sets done today. Every tick, edit and undo saves
 * today's workout through the outbox, so there is nothing to finish and the day can be picked up any
 * time. It also keeps the live notification in step.
 */
import { getLastSessionSetsByExercise, toKg } from '@progress-graph/core';
import type { PreviousExerciseSets, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { WorkoutLive } from '../../../modules/workout-live';
import { errorMessage } from '../../lib/api';
import type { ServerWorkout } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { requestNotificationPermission } from '../../lib/notifications';
import { usePreferences } from '../../lib/preferences';
import { APP_SCHEME } from '../../lib/scheme';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';
import { outbox } from '../../lib/sync';
import { generateUuid } from '../../lib/uuid';
import { emptyDraft, parseRow } from './draft';
import type { WorkoutDraft } from './draft';
import { savedWorkout } from './savedWorkout';
import type { WorkoutOp } from './savedWorkout';
import { weightNumber } from './shared';
import {
  editSet,
  freshLocal,
  isTodayLiveActive,
  numberedSets,
  previousForToday,
  restoreLocal,
  rowKey,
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
import { carriedPrevious } from './trainingSteps';
import { useLiveWorkout } from './useLiveWorkout';
import { defaultVariation, savedToday, variationsOf } from './variations';
import { IDLE_CLOCK, doneCount, liveState, matchPrevious, nextSet, prefill, restStart, stepClock } from './workoutClock';
import type { ClockEvent } from './workoutClock';

type Previous = Record<string, PreviousExerciseSets>;

/** Where tapping the live notification leads: back into training. It also marks the notification as today's. */
const TODAY_URL = `${APP_SCHEME}://gym?workout=train`;
/** The same from an app that led to the page only; its notification can still be up after an update. */
const OLD_TODAY_URL = `${APP_SCHEME}://gym`;
/** How long after the last tick the live notification stays up. */
const LIVE_IDLE_MS = 2 * 60 * 60_000;
/** A change of a saved set waits this long for the next tap before it is saved. */
const SETTLE_MS = 700;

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

export type TodayWorkout = ReturnType<typeof useTodayWorkout>;

export function useTodayWorkout({
  today,
  unit,
  split: chosenSplit,
  variations,
  workouts,
  previousByExercise,
  local: stored,
  update,
  paused,
  onSaved,
}: {
  today: string;
  unit: WeightUnit;
  /** Null on a rest day without training, and while the schedule loads. */
  split: string | null;
  /** Undefined until loaded, and from servers that predate variations. */
  variations: readonly WorkoutVariation[] | undefined;
  /** Recent workouts, holding today's. Undefined until loaded. */
  workouts: readonly ServerWorkout[] | undefined;
  previousByExercise: Previous;
  /** Undefined until loaded. */
  local: TodayLocal | undefined;
  update: (change: (current: TodayLocal) => TodayLocal) => void;
  /** The logger is open and owns the live notification. */
  paused: boolean;
  /** Today's workout as queued; null removes it again after a failed save. */
  onSaved: (id: string, workout: ServerWorkout | null) => void;
}) {
  const { restSeconds, restSound } = usePreferences();
  const split = chosenSplit ?? '';
  /** What is saved and what is typed are both known, so a tick can build on them. */
  const ready = chosenSplit !== null && stored !== undefined && workouts !== undefined;
  const blank = useMemo(() => freshLocal('', today, unit), [today, unit]);
  const local = stored ?? blank;

  const own = useMemo(() => (variations && chosenSplit !== null ? variationsOf(variations, split) : []), [variations, chosenSplit, split]);
  const saved = useMemo(() => (workouts && chosenSplit !== null ? savedToday(workouts, today, split, own) : null), [workouts, today, chosenSplit, split, own]);
  const variation =
    own.find((v) => v.id === local.variationId) ?? own.find((v) => v.id === saved?.variationId) ?? defaultVariation(own);
  const plan = useMemo(() => variation?.exercises ?? [], [variation]);
  const sets = useMemo(() => setsOf(saved), [saved]);
  const machines = useMemo(() => todayMachines(plan, sets), [plan, sets]);
  const weightOf = useCallback((kg: number) => weightNumber(kg, unit), [unit]);
  const blocks = useMemo(() => todayBlocks(machines, sets, local, weightOf), [machines, sets, local, weightOf]);

  // A variation's own last sets come first; today's workout never shows as last time.
  const variationId = variation?.id ?? null;
  const lastTime = useMemo<Previous>(
    () => previousForToday(workouts, previousByExercise, today, variationId, getLastSessionSetsByExercise),
    [workouts, previousByExercise, today, variationId],
  );
  const previous = useMemo(() => carriedPrevious(blocks, sets, lastTime), [blocks, sets, lastTime]);

  const draft = useMemo<WorkoutDraft>(
    () => ({ ...emptyDraft(today, unit), title: split, blocks, clock: local.clock }),
    [today, unit, split, blocks, local.clock],
  );
  const rest = local.clock.rest;
  const done = doneCount(draft);
  // Without a set it begins at the top, also when today's workout was deleted after a rest.
  const after = done > 0 ? (rest?.setKey ?? '') : '';
  const next = useMemo(() => nextSet(draft, after, previous, weightOf), [draft, after, previous, weightOf]);
  const total = blocks.reduce((sum, block) => sum + block.sets.length, 0);

  // Taps read these, so two quick ticks never save over each other.
  const latest = useRef({ saved, sets, machines, blocks, previous, variationId, local });
  latest.current = { saved, sets, machines, blocks, previous, variationId, local };

  // The notification shows from the first tick until every set is done, the user ends the workout,
  // or the last tick is LIVE_IDLE_MS old. The timer re-renders the page when that time comes.
  const lastActive = rest ? restStart(rest) : local.clock.startedAt;
  const [, wake] = useState(0);
  useEffect(() => {
    const wait = lastActive === null ? 0 : lastActive + LIVE_IDLE_MS - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => wake((count) => count + 1), wait);
    return () => clearTimeout(timer);
  }, [lastActive]);
  const ended = local.endedAt != null;
  const active = ready && isTodayLiveActive(done, next !== null, lastActive, local.endedAt, Date.now(), LIVE_IDLE_MS);
  // Inactive: clear today's notification, including one left from an earlier day, but leave the logger's alone.
  const ownsLive = useMemo(
    () => ready && !paused && !active && [TODAY_URL, OLD_TODAY_URL].includes(WorkoutLive.getState()?.url ?? ''),
    [ready, paused, active],
  );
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
      const startedAt = (current ? day.clock.startedAt : null) ?? (current?.createdAt ? Date.parse(current.createdAt) : now);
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

  const edit = useCallback(
    (setKey: string, typed: RowEdit) =>
      update((current) => ({ ...current, edits: { ...current.edits, [setKey]: { ...current.edits[setKey], ...typed } } })),
    [update],
  );

  /** Saves the changes typed into a set that is done. */
  const commit = useCallback(
    (setKey: string) => {
      const { blocks: rows, sets: current, local: day } = latest.current;
      const ref = rowRef(setKey);
      const block = rows.find((one) => one.sets.some((set) => set.key === setKey));
      const row = block?.sets.find((set) => set.key === setKey);
      if (!ref || !block || !row?.done || !day.edits[setKey]) return;
      const parsed = parseRow(row, block.equipment === 'bodyweight', (typed) => toKg(typed, unit));
      const withoutIt = ({ edits: { [setKey]: _, ...edits }, ...state }: TodayLocal): TodayLocal => ({ ...state, edits });
      latest.current = { ...latest.current, local: withoutIt(day) };
      update(withoutIt);
      if ('error' in parsed) {
        haptics.error();
        toast(`${capitalized(parsed.error)}. The set keeps what was saved.`, { alert: true });
        return;
      }
      save(editSet(current, ref, parsed), false);
    },
    [save, unit, update],
  );

  /** The field that has the keyboard; its set is saved when the typing ends. */
  const typing = useRef<string | null>(null);
  const waiting = useCallback(
    () => latest.current.blocks.flatMap((block) => block.sets).filter((set) => set.done && latest.current.local.edits[set.key]).map((set) => set.key),
    [],
  );
  /** Saves what still waits for another tap, before anything moves the sets. */
  const settle = useCallback(() => {
    typing.current = null;
    waiting().forEach(commit);
  }, [commit, waiting]);
  const setTyping = useCallback(
    (setKey: string | null) => {
      const before = typing.current;
      typing.current = setKey;
      if (before !== null && setKey === null) commit(before);
    },
    [commit],
  );
  const edits = local.edits;
  useEffect(() => {
    if (!ready) return;
    const keys = waiting().filter((key) => key !== typing.current);
    if (keys.length === 0) return;
    const timer = setTimeout(() => waiting().filter((key) => key !== typing.current).forEach(commit), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [ready, edits, commit, waiting]);

  /** Does a set, or undoes one that is done. Returns the row that is done or open now; null when something is missing. */
  const toggle = useCallback(
    (blockKey: string, setKey: string): { did: 'done' | 'undone'; setKey: string } | null => {
      settle();
      const { blocks: rows, sets: current, machines: order, previous: last } = latest.current;
      const ref = rowRef(setKey);
      const block = rows.find((b) => b.key === blockKey);
      const machine = order.find((m) => m.exerciseId === blockKey);
      if (!ref || !block || !machine) return null;
      const matched = matchPrevious(block, last);
      const index = matched.findIndex((entry) => entry.set.key === setKey);
      const row = matched[index];
      if (!row) return null;
      const sameKind = current.filter((set) => set.exerciseId === ref.exerciseId && set.isWarmup === ref.warmup).length;
      if (row.set.done) {
        haptics.tap();
        // Later sets of the machine move up a row, which opens the last of them. It keeps what was undone.
        const opened = rowKey({ ...ref, index: sameKind - 1 });
        const { weight, reps, rpe } = row.set;
        update((state) => ({
          ...state,
          edits: {
            // Typing in later rows no longer lines up.
            ...Object.fromEntries(
              Object.entries(state.edits).filter(([key]) => {
                const other = rowRef(key);
                return !other || other.exerciseId !== ref.exerciseId || other.warmup !== ref.warmup || other.index < ref.index;
              }),
            ),
            [opened]: { weight, reps, rpe },
          },
          clock: stepClock(state.clock, { type: 'setUndone', setKey }),
        }));
        save(untickSet(current, ref), false);
        return { did: 'undone', setKey: opened };
      }
      const { weight, reps } = prefill(matched, index, weightOf);
      if (!reps || (!weight && block.equipment !== 'bodyweight')) {
        haptics.error();
        toast('Enter weight and reps first', { alert: true });
        return null;
      }
      const parsed = parseRow({ weight, reps, rpe: row.set.rpe }, block.equipment === 'bodyweight', (typed) => toKg(typed, unit));
      if ('error' in parsed) {
        haptics.error();
        toast(capitalized(parsed.error), { alert: true });
        return null;
      }
      haptics.success();
      const at = Date.now();
      // The rows fill from the top, so the set may land above the one that was open, and the rest is its.
      const landed = rowKey({ ...ref, index: sameKind });
      update((state) => ({
        ...state,
        endedAt: null,
        edits: shiftEditsOnTick(state.edits, ref, sameKind),
        clock: stepClock(current.length ? state.clock : IDLE_CLOCK, { type: 'setDone', setKey: landed, at, restMs: restSeconds * 1000 }),
      }));
      save(tickSet(current, machine, ref.warmup, parsed), true);
      return { did: 'done', setKey: landed };
    },
    [restSeconds, save, settle, unit, update, weightOf],
  );

  const addSet = useCallback(
    (exerciseId: string) => {
      haptics.tap();
      update((state) => ({ ...state, extra: { ...state.extra, [exerciseId]: (state.extra[exerciseId] ?? 0) + 1 } }));
    },
    [update],
  );

  const end = useCallback(() => {
    haptics.tap();
    settle();
    update((current) => ({ ...current, endedAt: Date.now(), clock: { ...current.clock, rest: null } }));
    WorkoutLive.stop();
  }, [settle, update]);

  const setVariation = useCallback((id: string) => update((state) => ({ ...state, variationId: id })), [update]);

  return {
    ready,
    split,
    /** The ways this split is trained, and the one chosen. */
    versions: own,
    variation,
    setVariation,
    saved,
    blocks,
    /** Last session's sets, and the same with the weight on the bar carried on: what a set starts from. */
    lastTime,
    previous,
    weightOf,
    done,
    total,
    next,
    /** The row the next one follows. */
    after,
    clock: local.clock,
    rest: done > 0 ? rest : null,
    /** The user ended it; another set starts it again. */
    ended,
    /** The notification is up, or would be. */
    active: active || live.showing,
    /** The notification shows, so it does the alerting. */
    liveShowing: live.showing,
    toggle,
    edit,
    setTyping,
    settle,
    addSet,
    end,
    stepRest,
  };
}
