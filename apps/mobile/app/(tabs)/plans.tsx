/** Plans: collections as covers, and the goals of the one in front by how often they come. */
import { repeatOf } from '@progress-graph/core';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBarSpace } from '../../src/components/BottomBar';
import { MaterialSymbol } from '../../src/components/MaterialSymbol';
import { PageHeader } from '../../src/components/PageHeader';
import { TextTabs } from '../../src/components/TextTabs';
import { ErrorBanner, Loading } from '../../src/components/ui';
import { usePager } from '../../src/components/usePager';
import { CollectionEditor } from '../../src/features/collections/CollectionEditor';
import { sprintLabel, sprintOf } from '../../src/features/collections/shared';
import { useCollections } from '../../src/features/collections/useCollections';
import { GoalEditor } from '../../src/features/GoalEditor';
import { Covers } from '../../src/features/plans/Covers';
import type { Cover, CoversHandle } from '../../src/features/plans/Covers';
import { PlanPane } from '../../src/features/plans/PlanPane';
import { BarFade } from '../../src/features/today/BarFade';
import { currentStatuses, useCheckInWriter, withCheckIn } from '../../src/features/useCheckInWriter';
import { api } from '../../src/lib/api';
import type { ServerGoal } from '../../src/lib/api';
import { patchGoals } from '../../src/lib/goalList';
import { useResource, useToday } from '../../src/lib/hooks';
import { REPEATS, REPEAT_NAME, goingGoals } from '../../src/lib/plansView';
import { useTheme, useTint } from '../../src/lib/theme';
import { RADIUS, SPACE } from '../../src/lib/tokens';

/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;
const ADD = 64;
/** The list keeps this much room, so the page does not jump between a long and an empty one. */
const LEAST_LIST = 360;

const NO_GOALS: ServerGoal[] = [];

export default function Plans() {
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  const width = useWindowDimensions().width - insets.left - insets.right;
  const today = useToday();
  const [front, setFront] = useState(0);
  const [editing, setEditing] = useState<{ goal?: ServerGoal } | null>(null);
  const [creating, setCreating] = useState(false);
  const collections = useCollections(today);
  const groups = collections.data?.collections;

  const goals = useResource('plans', async () => {
    const [{ goals: list, checkIns = [] }, { reminders }] = await Promise.all([
      // The date brings the check-ins along, also those of one-day goals.
      api.goals.list({ dateKey: today, includeArchived: true }),
      api.reminders.list().catch(() => ({ reminders: [] })),
    ]);
    return { list, checkIns, reminders };
  });
  const all = goals.data?.list ?? NO_GOALS;
  const checkIns = goals.data?.checkIns;
  const reminders = useMemo(() => goals.data?.reminders ?? [], [goals.data?.reminders]);
  const statuses = useMemo(() => currentStatuses(all, checkIns ?? [], today), [all, checkIns, today]);

  const setStatus = useCheckInWriter({
    today,
    rows: checkIns ?? [],
    apply: (goalId, periodKey, next) =>
      goals.mutate((current) => ({ ...current, checkIns: withCheckIn(current.checkIns ?? [], goalId, periodKey, next) })),
  });
  const edit = useCallback((goal: ServerGoal) => setEditing({ goal }), []);

  const covers = useMemo<Cover[]>(
    () => [
      { id: undefined, name: 'All goals', color: null, time: null },
      ...(groups ?? []).map((collection) => ({
        id: collection.id,
        name: collection.name,
        color: collection.color,
        time: sprintLabel(sprintOf(collection, today), collection.startDate, collection.targetDate),
      })),
    ],
    [groups, today],
  );
  const cover = covers[Math.min(front, covers.length - 1)];
  const selected = cover.id;
  const tint = useTint(cover.color);
  const going = useMemo(() => goingGoals(all, today, selected), [all, today, selected]);

  const tabsWidth = width - 2 * SPACE.lg;
  const pager = usePager(width, REPEATS.length, tabsWidth / REPEATS.length);
  const repeat = REPEATS[pager.index];
  // The list is as tall as the page in sight, and while one is turned as the taller of the two.
  const [heights, setHeights] = useState<readonly number[]>([]);
  const height = Math.max(LEAST_LIST, ...pager.sight.map((index) => heights[index] ?? 0));

  // A new collection comes to the front once its cover is there.
  const shelf = useRef<CoversHandle>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (!fresh || !covers.some((candidate) => candidate.id === fresh)) return;
    const timer = setTimeout(() => {
      shelf.current?.show(fresh);
      setFresh(null);
    }, 60);
    return () => clearTimeout(timer);
  }, [fresh, covers]);

  const openCollection = useCallback((id: string) => router.push(`/collection/${encodeURIComponent(id)}`), []);
  const startCollection = useCallback(() => setCreating(true), []);

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <ScrollView
        stickyHeaderIndices={[2]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: barSpace + ADD + SPACE.xl }}
        refreshControl={
          <RefreshControl
            refreshing={goals.refreshing}
            onRefresh={() => {
              void goals.refresh();
              void collections.reload();
            }}
            colors={[colors.ink]}
            progressBackgroundColor={colors.sheet}
          />
        }
      >
        <PageHeader title="Plans" />
        <View>
          <ErrorBanner message={collections.error} onRetry={collections.reload} />
          <Covers
            ref={shelf}
            covers={covers}
            goals={all}
            statuses={statuses}
            today={today}
            repeat={repeat}
            front={front}
            onFront={setFront}
            onOpen={openCollection}
            onNew={startCollection}
          />
        </View>
        <View style={[styles.tabs, { backgroundColor: surfaces.canvas }]} {...pager.tabs}>
          <TextTabs
            fill
            label="How often"
            width={tabsWidth}
            options={REPEATS.map((value) => ({ value, label: REPEAT_NAME[value], count: going.filter((goal) => repeatOf(goal) === value).length }))}
            value={repeat}
            onChange={(value) => pager.goTo(REPEATS.indexOf(value))}
            color={tint.tone}
            scroll={pager.scroll}
          />
        </View>
        <View>
          <ErrorBanner message={goals.error} onRetry={goals.reload} />
          {!goals.data ? (
            goals.error ? null : (
              <Loading />
            )
          ) : (
            <Animated.ScrollView {...pager.pages} style={{ height }} contentContainerStyle={styles.panes}>
              {REPEATS.map((value, index) => (
                <View
                  key={value}
                  style={{ width }}
                  // Only the page in front is read out.
                  accessibilityElementsHidden={value !== repeat}
                  importantForAccessibility={value === repeat ? 'auto' : 'no-hide-descendants'}
                  onLayout={({ nativeEvent }) => {
                    const next = Math.ceil(nativeEvent.layout.height);
                    setHeights((now) => (now[index] === next ? now : Object.assign([...now], { [index]: next })));
                  }}
                >
                  <PlanPane
                    repeat={value}
                    goals={all}
                    collections={groups}
                    selected={selected}
                    reminders={reminders}
                    statuses={statuses}
                    today={today}
                    onEdit={edit}
                    onAnswer={setStatus}
                  />
                </View>
              ))}
            </Animated.ScrollView>
          )}
        </View>
      </ScrollView>
      <BarFade height={barSpace + ABOVE_BAR} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New goal"
        accessibilityState={{ disabled: !goals.data }}
        disabled={!goals.data}
        onPress={() => setEditing({})}
        style={({ pressed }) => [
          styles.add,
          { bottom: barSpace, right: SPACE.lg + insets.right, backgroundColor: tint.tone, opacity: goals.data ? 1 : 0.4, transform: [{ scale: pressed ? 0.95 : 1 }] },
        ]}
      >
        <MaterialSymbol name="add" color={tint.onTone} size={32} />
      </Pressable>

      {editing ? (
        <GoalEditor
          goal={editing.goal}
          reminders={editing.goal ? reminders.filter((reminder) => reminder.goalId === editing.goal!.id) : []}
          defaultRepeat={repeat}
          defaultCollectionId={selected}
          onClose={() => setEditing(null)}
          onSaved={() => {
            goals.reload();
            collections.reload();
          }}
          applyLocally={(goalId, patch) => {
            let before: ServerGoal[] | undefined;
            goals.mutate((current) => {
              before = current.list;
              return { ...current, list: patchGoals(current.list, goalId, patch) };
            });
            return () => goals.mutate((current) => (before ? { ...current, list: before } : current));
          }}
        />
      ) : null}
      {creating ? (
        <CollectionEditor
          today={today}
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setFresh(saved.id);
            void collections.reload();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm },
  panes: { alignItems: 'flex-start' },
  add: { position: 'absolute', width: ADD, height: ADD, borderRadius: RADIUS.add, alignItems: 'center', justifyContent: 'center' },
});
