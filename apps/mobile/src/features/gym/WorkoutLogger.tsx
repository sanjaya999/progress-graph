import { addDays } from '@progress-graph/core';
import type { PreviousExerciseSets, WeightUnit } from '@progress-graph/core';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, Platform, ScrollView, View } from 'react-native';

import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Field, GUTTER, IconButton, Loading, PillRow, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerExercise } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { longDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { STORAGE_KEYS, readJson, removeKeys, writeJson } from '../../lib/storage';
import { useTheme } from '../../lib/theme';
import { convertDraft, draftSets, emptyDraft, newBlock, newSet, parseDecimal } from './draft';
import type { DraftBlock, DraftSet, StoredDraft, WorkoutDraft } from './draft';
import { ExercisePicker } from './ExercisePicker';
import { SetHeader, SetRow } from './SetRow';
import type { PreviousSet } from './SetRow';
import { SPLITS, weightNumber } from './shared';
import { useExercises } from './useExercises';

type Previous = Record<string, PreviousExerciseSets>;

/**
 * Pairs each row with last session's set: working sets match by position, and
 * warm-ups have none because history only keeps working sets. An empty row
 * suggests last session's numbers, or else those of the set done above it.
 */
function matchPrevious(block: DraftBlock, previous: Previous, unit: WeightUnit) {
  let working = 0;
  return block.sets.map((set, index) => {
    let match: PreviousSet | undefined;
    let label = 'W';
    if (!set.warmup) {
      match = previous[block.exerciseId]?.sets[working];
      working++;
      label = String(working);
    }
    const above = block.sets.slice(0, index).reverse().find((s) => s.warmup === set.warmup && s.done);
    return {
      set,
      label,
      previous: match,
      suggestedWeight: match ? weightNumber(match.weightKg, unit) : (above?.weight ?? ''),
      suggestedReps: match ? String(match.reps) : (above?.reps ?? ''),
    };
  });
}

/**
 * Which set shows the slider tray. "auto" follows the current set: the first
 * unticked one in the exercise last worked on, or else in the whole workout.
 */
type Tray = { kind: 'auto'; blockKey?: string } | { kind: 'set'; setKey: string } | { kind: 'closed' };

function openSetKey(blocks: DraftBlock[], tray: Tray): string | null {
  if (tray.kind === 'closed') return null;
  if (tray.kind === 'set') return tray.setKey;
  const current =
    blocks.find((b) => b.key === tray.blockKey)?.sets.find((s) => !s.done) ??
    blocks.flatMap((b) => b.sets).find((s) => !s.done);
  return current?.key ?? null;
}

export function WorkoutLogger({
  today,
  unit,
  previousByExercise,
  onClose,
  onSaved,
}: {
  today: string;
  unit: WeightUnit;
  previousByExercise: Previous;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const catalog = useExercises();
  const [draft, setDraft] = useState<WorkoutDraft | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tray, setTray] = useState<Tray>({ kind: 'auto' });
  const scroll = useRef<ScrollView>(null);
  /** A just-added exercise to bring into view once it has been laid out. */
  const scrollToBlock = useRef<string | null>(null);
  /** Set once saved or discarded, so the draft isn't written back. */
  const finished = useRef(false);
  const history = useRef(previousByExercise);
  history.current = previousByExercise;

  useEffect(() => {
    let active = true;
    readJson<StoredDraft>(STORAGE_KEYS.workoutDraft).then((stored) => {
      if (!active) return;
      const mine = stored?.userId === userId && stored.draft?.blocks ? stored.draft : null;
      setDraft(mine ? convertDraft(mine, unit) : emptyDraft(today, unit));
    });
    return () => {
      active = false;
    };
    // The draft is read once; later unit changes are converted below.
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
    (blockKey: string, setKey: string, patch: Partial<DraftSet>) => {
      if (patch.warmup !== undefined) haptics.select();
      editBlock(blockKey, (block) => ({
        ...block,
        sets: block.sets.map((set) => (set.key === setKey ? { ...set, ...patch } : set)),
      }));
    },
    [editBlock],
  );

  const draftRef = useRef(draft);
  draftRef.current = draft;

  const openKey = draft ? openSetKey(draft.blocks, tray) : null;
  const openKeyRef = useRef(openKey);
  openKeyRef.current = openKey;

  const toggleTray = useCallback((setKey: string) => {
    Keyboard.dismiss();
    haptics.select();
    setTray(openKeyRef.current === setKey ? { kind: 'closed' } : { kind: 'set', setKey });
  }, []);

  /** Ticking an empty row adopts the set above it, or else last session's. */
  const toggleSet = useCallback(
    (blockKey: string, setKey: string) => {
      const current = draftRef.current;
      const block = current?.blocks.find((b) => b.key === blockKey);
      if (!current || !block) return;
      const row = matchPrevious(block, history.current, current.unit).find((r) => r.set.key === setKey);
      if (!row) return;
      if (row.set.done) {
        haptics.tap();
        changeSet(blockKey, setKey, { done: false });
        setTray({ kind: 'set', setKey });
        return;
      }
      const weight = row.set.weight || row.suggestedWeight;
      const reps = row.set.reps || row.suggestedReps;
      const loaded = block.equipment === 'bodyweight' || parseDecimal(weight) !== null;
      if (!loaded || !parseDecimal(reps)) {
        haptics.error();
        setTray({ kind: 'set', setKey });
        toast('Enter weight and reps first', { alert: true });
        return;
      }
      haptics.success();
      changeSet(blockKey, setKey, { weight, reps, done: true });
      // Move straight on to the next set.
      setTray({ kind: 'auto', blockKey });
    },
    [changeSet],
  );

  const removeSet = useCallback(
    (blockKey: string, setKey: string) => {
      haptics.tap();
      editBlock(blockKey, (block) => ({ ...block, sets: block.sets.filter((set) => set.key !== setKey) }));
      setTray((t) => (t.kind === 'set' && t.setKey === setKey ? { kind: 'auto', blockKey } : t));
    },
    [editBlock],
  );

  const addExercise = useCallback(
    (exercise: ServerExercise) => {
      haptics.tap();
      const setCount = history.current[exercise.id]?.sets.length ?? 3;
      const block = newBlock(exercise, Math.min(setCount, 10));
      scrollToBlock.current = block.key;
      edit((current) => ({ ...current, blocks: [...current.blocks, block] }));
      setPicking(false);
    },
    [edit],
  );

  const addedIds = useMemo(() => new Set(draft?.blocks.map((block) => block.exerciseId)), [draft?.blocks]);
  const split = SPLITS.find((s) => s.value === draft?.title);
  const completed = draft?.blocks.reduce((sum, block) => sum + block.sets.filter((s) => s.done).length, 0) ?? 0;

  const discard = () =>
    Alert.alert('Discard this workout?', 'Nothing from it will be saved.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          finished.current = true;
          removeKeys(STORAGE_KEYS.workoutDraft).then(onClose);
        },
      },
    ]);

  const save = async () => {
    if (!draft) return;
    let sets;
    try {
      sets = draftSets(draft);
      if (sets.length === 0) throw new Error('Log at least one set with reps.');
      if (sets.length > 200) throw new Error('A workout holds up to 200 sets.');
    } catch (error) {
      haptics.error();
      return Alert.alert('Check your sets', errorMessage(error));
    }
    const duration = parseDecimal(draft.duration);
    if (duration !== null && duration > 1440) return Alert.alert('Check the duration', 'Enter minutes, up to 1440.');
    setBusy(true);
    try {
      await api.gym.createWorkout({
        title: draft.title.trim() || 'Workout',
        dateKey: draft.dateKey,
        durationMin: duration === null ? null : Math.round(duration),
        notes: draft.notes.trim() || null,
        sets,
      });
      finished.current = true;
      await removeKeys(STORAGE_KEYS.workoutDraft);
      haptics.success();
      toast('Workout saved');
      onSaved();
      onClose();
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', `${errorMessage(error)}\n\nYour entries are kept.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible
      full
      scroll={false}
      title={picking ? 'Add machine' : 'Log workout'}
      onClose={() => {
        if (picking) return setPicking(false);
        if (draft?.blocks.length) toast('Draft kept. Log Workout resumes it.');
        onClose();
      }}
      footer={
        picking ? undefined : (
          <>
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
          // iOS number pads have no Done key, so dragging the list closes them.
          keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : 'none'}
          contentContainerStyle={{ paddingVertical: 16, gap: 16 }}
        >
          <View>
            <PillRow
              options={SPLITS.map((s) => ({ value: s.value, label: s.value }))}
              value={draft.title}
              onChange={(title) => edit((current) => ({ ...current, title }))}
            />
          </View>
          <View style={{ paddingHorizontal: GUTTER, gap: 12 }}>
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
                size={36}
                onPress={() => edit((current) => ({ ...current, dateKey: addDays(current.dateKey, -1) }))}
              />
              <T variant="strong">{draft.dateKey === today ? `Today · ${longDate(draft.dateKey)}` : longDate(draft.dateKey)}</T>
              <IconButton
                icon={ChevronRight}
                label="Next day"
                size={36}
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
              onLayout={(event) => {
                if (scrollToBlock.current !== block.key) return;
                scrollToBlock.current = null;
                const { y } = event.nativeEvent.layout;
                requestAnimationFrame(() => scroll.current?.scrollTo({ y, animated: true }));
              }}
              style={{ borderTopWidth: 1, borderTopColor: colors.hairline, paddingHorizontal: GUTTER, paddingTop: 14, gap: 8 }}
            >
              <Row style={{ gap: 12 }}>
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
              {matchPrevious(block, previousByExercise, draft.unit).map((row) => (
                <SetRow
                  key={row.set.key}
                  blockKey={block.key}
                  set={row.set}
                  label={row.label}
                  previous={row.previous}
                  unit={draft.unit}
                  expanded={row.set.key === openKey}
                  suggestedWeight={row.suggestedWeight}
                  suggestedReps={row.suggestedReps}
                  onChange={changeSet}
                  onToggle={toggleSet}
                  onRemove={removeSet}
                  onToggleTray={toggleTray}
                />
              ))}
              <Button
                small
                variant="ghost"
                icon={Plus}
                label="Add set"
                onPress={() => {
                  editBlock(block.key, (b) => ({ ...b, sets: [...b.sets, newSet()] }));
                  setTray({ kind: 'auto', blockKey: block.key });
                }}
              />
            </View>
          ))}

          <View style={{ paddingHorizontal: GUTTER, gap: 12 }}>
            {draft.blocks.length > 0 ? (
              <T variant="caption">Tap weight or reps to adjust. Tap a set number to mark a warm-up; long-press it to delete the set.</T>
            ) : (
              <T variant="label">Pick a split, then add the machines you use.</T>
            )}
            <Button variant="secondary" icon={Plus} label="Add machine or exercise" onPress={() => setPicking(true)} />
            <Field
              label="Duration in minutes (optional)"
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
