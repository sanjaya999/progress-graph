import { addDays, getLastSessionSetsByExercise } from '@progress-graph/core';
import type { PreviousExerciseSets, WeightUnit } from '@progress-graph/core';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, View } from 'react-native';

import { WorkoutLive } from '../../../modules/workout-live';
import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Field, IconButton, Loading, PillRow, Row, Segmented, Sheet, T, Toggle } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import type { ServerExercise, ServerWorkout } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { longDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { requestNotificationPermission } from '../../lib/notifications';
import { STORAGE_KEYS, readJson, removeKeys, writeJson } from '../../lib/storage';
import { usePreferences } from '../../lib/preferences';
import { APP_SCHEME } from '../../lib/scheme';
import { outbox, savedLabel } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { emptyDraft, newBlock, newSet, parseDecimal } from './draft';
import type { DraftBlock, DraftSet, StoredDraft, WorkoutDraft } from './draft';
import { convertDraft, draftSets } from './draftWeights';
import { ExercisePicker } from './ExercisePicker';
import { ElapsedClock, RestBar } from './RestBar';
import { savedWorkout } from './savedWorkout';
import type { WorkoutOp } from './savedWorkout';
import { SetHeader, SetRow } from './SetRow';
import { SPLITS, weightNumber } from './shared';
import { previousForToday } from './today';
import { useExercises } from './useExercises';
import { useLiveWorkout } from './useLiveWorkout';
import {
  IDLE_CLOCK,
  REST_PRESETS,
  doneCount,
  formatClock,
  liveState,
  matchPrevious,
  nextSet,
  nextText,
  prefill,
  rowPlaceholder,
  savedDuration,
  stepClock,
} from './workoutClock';
import type { ClockEvent } from './workoutClock';

type Previous = Record<string, PreviousExerciseSets>;
/** Where tapping the live notification leads: the Gym tab, which reopens this logger. */
const LIVE_URL = `${APP_SCHEME}://gym?workout=resume`;

const REST_OPTIONS = REST_PRESETS.map((seconds) => ({ value: String(seconds), label: formatClock(seconds * 1000) }));

/** Adopts rest changes the notification's buttons made while the logger was closed. */
function withNativeRest(draft: WorkoutDraft): WorkoutDraft {
  const native = WorkoutLive.getState();
  return native ? { ...draft, clock: stepClock(draft.clock, { type: 'synced', rest: native.rest }) } : draft;
}

/**
 * Logging a workout outside today's plan, or on another day, saved whole with
 * Finish. The draft is kept in storage until then.
 */
export function WorkoutLogger({
  today,
  unit,
  previousByExercise,
  workouts,
  onClose,
  onSaved,
}: {
  today: string;
  unit: WeightUnit;
  /** Each machine's last sets from the server. */
  previousByExercise: Previous;
  /** Recent workouts, for the last sets of a draft's variation, and a continued workout's save time. */
  workouts: readonly ServerWorkout[];
  onClose: () => void;
  onSaved: (workout: ServerWorkout) => void;
}) {
  const { colors } = useTheme();
  const { account } = useAuth();
  const userId = account?.id ?? '';
  const { restSeconds, setRestSeconds, restSound, setRestSound } = usePreferences();
  const restMs = useRef(restSeconds * 1000);
  restMs.current = restSeconds * 1000;
  const catalog = useExercises();
  const [draft, setDraft] = useState<WorkoutDraft | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const scrollToNewest = useRef(false);
  /** Set once saved or discarded, so the draft isn't written back. */
  const finished = useRef(false);
  const variationId = draft?.variationId ?? null;
  const workoutId = draft?.workoutId;
  const draftDateKey = draft?.dateKey ?? today;
  // A variation's own last sets come first; today's or a continued workout never shows itself as last time.
  const previous = useMemo<Previous>(
    () =>
      previousForToday(workouts, previousByExercise, draftDateKey, variationId, (pool) =>
        getLastSessionSetsByExercise(pool, { excludeSessionId: workoutId }),
      ),
    [previousByExercise, workouts, draftDateKey, variationId, workoutId],
  );
  const history = useRef(previous);
  history.current = previous;

  useEffect(() => {
    let active = true;
    readJson<StoredDraft>(STORAGE_KEYS.workoutDraft).then((stored) => {
      if (!active) return;
      // Drafts saved before the workout clock have none.
      const mine =
        stored?.userId === userId && stored.draft?.blocks
          ? withNativeRest(convertDraft({ ...stored.draft, clock: stored.draft.clock ?? IDLE_CLOCK }, unit))
          : null;
      setDraft(mine ?? emptyDraft(today, unit));
    });
    return () => {
      active = false;
    };
    // The draft is read once; later unit changes are converted below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setDraft((current) => (current ? convertDraft(current, unit) : current));
  }, [unit]);

  useEffect(() => {
    if (!draft || finished.current) return;
    if (draft.blocks.length === 0 && !draft.title && !draft.notes) removeKeys(STORAGE_KEYS.workoutDraft);
    else writeJson(STORAGE_KEYS.workoutDraft, { userId, draft } satisfies StoredDraft);
  }, [draft, userId]);

  const edit = useCallback((change: (current: WorkoutDraft) => WorkoutDraft) => {
    setDraft((current) => (current ? change(current) : current));
  }, []);

  const editBlock = useCallback(
    (blockKey: string, change: (block: DraftBlock) => DraftBlock) =>
      edit((current) => ({
        ...current,
        blocks: current.blocks.map((block) => (block.key === blockKey ? change(block) : block)),
      })),
    [edit],
  );

  const changeSet = useCallback(
    (blockKey: string, setKey: string, patch: Partial<DraftSet>, clockEvent?: ClockEvent) => {
      if (patch.warmup !== undefined) haptics.select();
      edit((current) => ({
        ...current,
        blocks: current.blocks.map((block) =>
          block.key === blockKey
            ? { ...block, sets: block.sets.map((set) => (set.key === setKey ? { ...set, ...patch } : set)) }
            : block,
        ),
        clock: clockEvent ? stepClock(current.clock, clockEvent) : current.clock,
      }));
    },
    [edit],
  );

  const stepRest = useCallback(
    (event: ClockEvent) => edit((current) => ({ ...current, clock: stepClock(current.clock, event) })),
    [edit],
  );

  const draftRef = useRef(draft);
  draftRef.current = draft;

  /** Ticking an empty row adopts the set above it, or else last session's. */
  const toggleSet = useCallback(
    (blockKey: string, setKey: string) => {
      const current = draftRef.current;
      const block = current?.blocks.find((b) => b.key === blockKey);
      if (!current || !block) return;
      const rows = matchPrevious(block, history.current);
      const index = rows.findIndex((row) => row.set.key === setKey);
      const row = rows[index];
      if (!row) return;
      if (row.set.done) {
        haptics.tap();
        changeSet(blockKey, setKey, { done: false }, { type: 'setUndone', setKey });
        return;
      }
      const { weight, reps } = prefill(rows, index, (kg) => weightNumber(kg, current.unit));
      const loaded = block.equipment === 'bodyweight' || parseDecimal(weight) !== null;
      if (!loaded || !parseDecimal(reps)) {
        haptics.error();
        toast('Enter weight and reps first', { alert: true });
        return;
      }
      if (!/^\d+$/.test(reps.trim())) {
        haptics.error();
        toast('Reps must be a whole number', { alert: true });
        return;
      }
      haptics.success();
      changeSet(
        blockKey,
        setKey,
        { weight, reps, done: true },
        { type: 'setDone', setKey, at: Date.now(), restMs: restMs.current },
      );
    },
    [changeSet],
  );

  const removeSet = useCallback(
    (blockKey: string, setKey: string) => {
      haptics.tap();
      editBlock(blockKey, (block) => ({ ...block, sets: block.sets.filter((set) => set.key !== setKey) }));
    },
    [editBlock],
  );

  const addExercise = useCallback(
    (exercise: ServerExercise) => {
      haptics.tap();
      const setCount = history.current[exercise.id]?.sets.length ?? 3;
      scrollToNewest.current = true;
      edit((current) => ({ ...current, blocks: [...current.blocks, newBlock(exercise, Math.min(setCount, 10))] }));
      setPicking(false);
    },
    [edit],
  );

  const addedIds = useMemo(() => new Set(draft?.blocks.map((block) => block.exerciseId)), [draft?.blocks]);
  const split = SPLITS.find((s) => s.value === draft?.title);
  const completed = draft ? doneCount(draft) : 0;
  const rest = draft?.clock.rest ?? null;
  // After the latest rest's set, or from the top before any rest.
  const next = useMemo(
    () => (draft ? nextSet(draft, rest?.setKey ?? '', previous, (kg) => weightNumber(kg, draft.unit)) : null),
    [draft, rest, previous],
  );
  const live = useLiveWorkout(
    draft ? liveState(draft, draft.clock, next, LIVE_URL, restSeconds * 1000, restSound) : undefined,
    useCallback((native) => stepRest({ type: 'synced', rest: native }), [stepRest]),
    useCallback(() => edit((current) => ({ ...current, clock: { ...current.clock, rest: null } })), [edit]),
  );
  const refreshLive = live.refresh;
  const hasExercises = Boolean(draft?.blocks.length);

  // The first exercise brings up the notification: the moment to ask for permission to show it.
  useEffect(() => {
    if (!hasExercises || Platform.OS !== 'android') return;
    requestNotificationPermission()
      .then((granted) => granted && refreshLive())
      .catch(() => {});
  }, [hasExercises, refreshLive]);

  const discard = () => {
    const continuing = Boolean(draft?.workoutId);
    Alert.alert(
      continuing ? 'Discard these changes?' : 'Discard this workout?',
      continuing ? 'The saved workout stays as it was.' : 'Nothing from it will be saved.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            finished.current = true;
            live.stop();
            removeKeys(STORAGE_KEYS.workoutDraft).then(onClose);
          },
        },
      ],
    );
  };

  /** The sets and duration to save, or null after telling the user what to fix. */
  const prepare = () => {
    if (!draft) return null;
    let sets;
    try {
      sets = draftSets(draft);
      if (sets.length === 0) throw new Error('Log at least one set with reps.');
      if (sets.length > 200) throw new Error('A workout holds up to 200 sets.');
    } catch (error) {
      haptics.error();
      Alert.alert('Check your sets', errorMessage(error));
      return null;
    }
    // An empty field takes the time since the first ticked set.
    const duration = parseDecimal(savedDuration(draft.duration, draft.clock, Date.now()));
    if (duration !== null && duration > 1440) {
      Alert.alert('Check the duration', 'Enter minutes, up to 1440.');
      return null;
    }
    return { draft, sets, durationMin: duration === null ? null : Math.round(duration) };
  };

  /** Queues the workout: a continued one replaces itself, so a session is never saved twice. */
  const save = async () => {
    const prepared = prepare();
    if (!prepared) return;
    const { draft: current, sets, durationMin } = prepared;
    // Client UUIDs let the server recognise a replay after a lost response.
    const op: WorkoutOp = {
      kind: current.workoutId ? 'workout.update' : 'workout.create',
      id: current.workoutId ?? generateUuid(),
      title: current.title.trim() || 'Workout',
      dateKey: current.dateKey,
      durationMin,
      notes: current.notes.trim() || null,
      // Left out without one, so servers that predate variations still accept the save.
      ...(current.variationId ? { variationId: current.variationId } : {}),
      sets: sets.map((set) => ({ ...set, id: generateUuid() })),
    };
    setBusy(true);
    try {
      await outbox.enqueue(op);
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', `${errorMessage(error)}\n\nYour entries are kept.`);
      return;
    } finally {
      setBusy(false);
    }
    finished.current = true;
    live.stop();
    await removeKeys(STORAGE_KEYS.workoutDraft);
    haptics.success();
    toast(savedLabel('Workout saved'));
    const before = workouts.find((workout) => workout.id === op.id)?.createdAt;
    onSaved(savedWorkout(op, before ?? new Date().toISOString()));
    onClose();
  };

  return (
    <Sheet
      visible
      full
      scroll={false}
      title={picking ? 'Add machine' : draft?.workoutId ? 'Continue workout' : 'Log workout'}
      headerAction={!picking && draft?.clock.startedAt ? <ElapsedClock startedAt={draft.clock.startedAt} /> : undefined}
      onBack={picking ? () => setPicking(false) : undefined}
      onClose={() => {
        if (draft?.blocks.length) toast('Draft kept. Log Workout resumes it.');
        onClose();
      }}
      footer={
        picking ? undefined : (
          <>
            <RestBar
              rest={rest}
              next={nextText(next, draft?.unit ?? unit)}
              onAdjust={(byMs) => stepRest({ type: 'adjust', byMs, at: Date.now() })}
              onSkip={() => stepRest({ type: 'skip', at: Date.now() })}
              onRunOut={() => {
                // The notification alerts when it shows; otherwise the app does.
                if (!live.showing) haptics.success();
              }}
            />
            <Button
              label={completed ? `Finish workout · ${completed} ${completed === 1 ? 'set' : 'sets'} done` : 'Finish workout'}
              onPress={save}
              loading={busy}
              disabled={!draft}
            />
            <Button small variant="ghost" label="Discard" onPress={discard} disabled={busy || !draft} />
          </>
        )
      }
    >
      {!draft ? (
        <Loading />
      ) : picking ? (
        <ExercisePicker catalog={catalog} split={split} addedIds={addedIds} onPick={addExercise} />
      ) : (
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: SPACE.lg, gap: SPACE.lg }}
          onContentSizeChange={() => {
            if (!scrollToNewest.current) return;
            scrollToNewest.current = false;
            scroll.current?.scrollToEnd({ animated: true });
          }}
        >
          <View>
            <PillRow
              options={SPLITS.map((s) => ({ value: s.value, label: s.value }))}
              value={draft.title}
              onChange={(title) => edit((current) => ({ ...current, title }))}
            />
          </View>
          <View style={{ paddingHorizontal: GUTTER, gap: SPACE.md }}>
            <Field
              label="Title"
              value={draft.title}
              onChangeText={(title) => edit((current) => ({ ...current, title }))}
              placeholder="Workout"
              maxLength={120}
            />
            <Row style={{ justifyContent: 'space-between' }}>
              <IconButton
                icon={ChevronLeft}
                label="Previous day"
                size={CONTROL.buttonSmall}
                onPress={() => edit((current) => ({ ...current, dateKey: addDays(current.dateKey, -1) }))}
              />
              <T variant="strong">{draft.dateKey === today ? `Today · ${longDate(draft.dateKey)}` : longDate(draft.dateKey)}</T>
              <IconButton
                icon={ChevronRight}
                label="Next day"
                size={CONTROL.buttonSmall}
                color={draft.dateKey >= today ? colors.strong : colors.ink}
                onPress={() => {
                  if (draft.dateKey < today) edit((current) => ({ ...current, dateKey: addDays(current.dateKey, 1) }));
                }}
              />
            </Row>
          </View>

          {draft.blocks.map((block) => (
            <View
              key={block.key}
              style={{
                borderTopWidth: HAIRLINE,
                borderTopColor: colors.hairline,
                paddingHorizontal: GUTTER,
                paddingTop: SPACE.lg,
                gap: SPACE.sm,
              }}
            >
              <Row style={{ gap: SPACE.md }}>
                <EquipmentIcon equipment={block.equipment} size={28} />
                <T variant="strong" style={{ flex: 1 }}>
                  {block.name}
                </T>
                <IconButton
                  plain
                  icon={Trash2}
                  size={32}
                  color={colors.ink2}
                  label={`Remove ${block.name}`}
                  onPress={() =>
                    edit((current) => ({ ...current, blocks: current.blocks.filter((b) => b.key !== block.key) }))
                  }
                />
              </Row>
              <SetHeader unit={draft.unit} />
              {(() => {
                const matched = matchPrevious(block, previous);
                const weightOf = (kg: number) => weightNumber(kg, draft.unit);
                return matched.map((row, index) => (
                  <SetRow
                    key={row.set.key}
                    blockKey={block.key}
                    set={row.set}
                    label={row.label}
                    previous={row.previous}
                    placeholder={rowPlaceholder(matched, index, weightOf)}
                    unit={draft.unit}
                    onChange={changeSet}
                    onToggle={toggleSet}
                    onRemove={removeSet}
                  />
                ));
              })()}
              <Button
                small
                variant="ghost"
                icon={Plus}
                label="Add set"
                onPress={() => editBlock(block.key, (b) => ({ ...b, sets: [...b.sets, newSet()] }))}
              />
            </View>
          ))}

          <View style={{ paddingHorizontal: GUTTER, gap: SPACE.md }}>
            {draft.blocks.length > 0 ? (
              <T variant="caption">Tap a set number to mark a warm-up. Long-press it to delete the set.</T>
            ) : (
              <T variant="label">Pick a split, then add the machines you use.</T>
            )}
            <Button variant="secondary" icon={Plus} label="Add machine or exercise" onPress={() => setPicking(true)} />
            <View style={{ gap: SPACE.sm }}>
              <T variant="label">Rest between sets</T>
              <Segmented
                options={REST_OPTIONS}
                value={String(restSeconds)}
                onChange={(seconds) => setRestSeconds(Number(seconds))}
              />
              <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
                <T style={{ flexShrink: 1 }}>Sound when rest ends</T>
                <Toggle label="Sound when rest ends" value={restSound} onChange={setRestSound} />
              </Row>
            </View>
            <Field
              label="Duration in minutes (optional)"
              placeholder={draft.clock.startedAt ? 'Uses the workout timer' : undefined}
              value={draft.duration}
              onChangeText={(duration) => edit((current) => ({ ...current, duration }))}
              keyboardType="number-pad"
              maxLength={4}
            />
            <Field
              label="Notes (optional)"
              value={draft.notes}
              onChangeText={(notes) => edit((current) => ({ ...current, notes }))}
              maxLength={2000}
              multiline
            />
          </View>
        </ScrollView>
      )}
    </Sheet>
  );
}
