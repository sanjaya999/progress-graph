/** Today: the graph on its ribbon, the goals, water and the day's note. */
import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBarSpace } from '../../src/components/BottomBar';
import { Button, EmptyState, ErrorBanner, Loading } from '../../src/components/ui';
import { UpdateStrip } from '../../src/features/AppUpdate';
import { SyncStatusStrip } from '../../src/features/SyncStatusStrip';
import { BarFade } from '../../src/features/today/BarFade';
import { NoteCard } from '../../src/features/today/NoteCard';
import { Ribbon, foldAt } from '../../src/features/today/Ribbon';
import type { Fold, RibbonHandle } from '../../src/features/today/Ribbon';
import { TodayGoals } from '../../src/features/today/TodayGoals';
import { WaterCard } from '../../src/features/today/WaterCard';
import { useIndexMoves } from '../../src/features/today/useIndexMoves';
import { currentStatuses } from '../../src/features/useCheckInWriter';
import { useStreak } from '../../src/features/useStreaks';
import { api } from '../../src/lib/api';
import { useKeyboardUp, useResource, useToday } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { goalTimes } from '../../src/lib/reminderPlan';
import { useTheme } from '../../src/lib/theme';
import { RIBBON_TRAVEL } from '../../src/lib/todayGraph';
import type { GraphRange } from '../../src/lib/todayGraph';
import { SPACE } from '../../src/lib/tokens';

/** Above the bar: where the fade begins and the last card ends. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;

export default function Today() {
  // Follows the clock, so the page rolls over at midnight.
  const today = useToday();
  const { colors, surfaces } = useTheme();
  const { preferences } = usePreferences();
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  const width = useWindowDimensions().width - insets.left - insets.right;
  /** Counts refreshes: as one starts, and once its goals are here. */
  const [refreshes, setRefreshes] = useState({ started: 0, done: 0 });

  // After midnight the goals stay, dimmed and inert, until the new day's check-ins arrive.
  const goals = useResource(`goals:${today}`, () => api.goals.list({ dateKey: today }), { keepPrevious: true });
  const [range, setRange] = useState<GraphRange>('30d');
  const chart = useResource(
    `chart:${today}:${range}:all:all`,
    () => api.analytics({ range, cadence: 'all', dateKey: today }),
    { keepPrevious: true },
  );
  const { streak, reload: reloadStreak } = useStreak(today, undefined, undefined);
  const reminders = useResource('reminders', () => api.reminders.list());

  const { answer, unsent } = useIndexMoves(goals, chart, today);
  const ribbon = useRef<RibbonHandle>(null);
  const clearDay = useCallback(() => ribbon.current?.clearDay(), []);
  const onSelect = useCallback<typeof answer>(
    (goal, status) => {
      clearDay();
      answer(goal, status);
    },
    [answer, clearDay],
  );

  const list = goals.data?.goals;
  const checkIns = goals.data?.checkIns;
  const statuses = useMemo(() => currentStatuses(list ?? [], checkIns ?? [], today), [list, checkIns, today]);
  const times = useMemo(
    () => goalTimes(reminders.data?.reminders ?? [], new Date(`${today}T12:00:00`)),
    [reminders.data, today],
  );

  const page = useRef<ScrollView>(null);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [fold, setFold] = useState<Fold>('open');
  const [onScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: true,
      listener: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => setFold(foldAt(nativeEvent.contentOffset.y)),
    }),
  );
  const unfold = useCallback(() => page.current?.scrollTo({ y: 0, animated: true }), []);
  // The tallest the page has been, so the keyboard never shortens what can be scrolled.
  const [viewport, setViewport] = useState(0);

  const refresh = async () => {
    setRefreshes((count) => ({ ...count, started: count.started + 1 }));
    void chart.reload();
    void reloadStreak();
    void reminders.reload();
    await goals.refresh();
    setRefreshes((count) => ({ ...count, done: count.done + 1 }));
  };

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingLeft: insets.left, paddingRight: insets.right }}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <Animated.ScrollView
          ref={page}
          onScroll={onScroll}
          scrollEventThrottle={1}
          onScrollBeginDrag={clearDay}
          onLayout={({ nativeEvent }) => {
            const { height } = nativeEvent.layout;
            setViewport((tallest) => Math.max(tallest, height));
          }}
          // Android's stretch at the end of the page would pull the folded ribbon off the top.
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          // Always long enough to fold the ribbon.
          contentContainerStyle={{ minHeight: viewport + RIBBON_TRAVEL, paddingBottom: barSpace + ABOVE_BAR }}
          refreshControl={
            <RefreshControl
              refreshing={goals.refreshing}
              onRefresh={refresh}
              progressViewOffset={insets.top}
              colors={[colors.ink]}
              progressBackgroundColor={colors.sheet}
            />
          }
        >
          <Ribbon
            ref={ribbon}
            data={chart.data}
            placeholder={chart.placeholder}
            today={today}
            range={range}
            onRange={setRange}
            unsent={unsent}
            answeredToday={unsent !== 0 || (chart.data?.points.at(-1)?.completionRate ?? null) !== null}
            streakDays={streak?.current ?? 0}
            width={width}
            inset={insets.top}
            scrollY={scrollY}
            fold={fold}
            onUnfold={unfold}
          />
          <View style={styles.goals}>
            <UpdateStrip />
            <ErrorBanner message={chart.error} onRetry={chart.reload} />
            <ErrorBanner message={goals.error} onRetry={goals.reload} />
            {!list ? (
              goals.error ? null : (
                <Loading />
              )
            ) : list.length === 0 ? (
              <EmptyState text="No goals yet" action={<Button small label="Add a goal" onPress={() => router.navigate('/plans')} />} />
            ) : (
              <View pointerEvents={goals.placeholder ? 'none' : 'auto'} style={{ opacity: goals.placeholder ? 0.5 : 1 }}>
                <TodayGoals
                  // Ordered again for a new day, its own check-ins, a refresh or other goals, never for an answer.
                  key={`${today}:${goals.placeholder}:${refreshes.done}:${list.map((goal) => goal.id).join(',')}`}
                  goals={list}
                  statuses={statuses}
                  times={times}
                  onSelect={onSelect}
                />
              </View>
            )}
          </View>
          <View style={styles.cards}>
            {preferences.nutritionEnabled ? <WaterCard dateKey={today} version={refreshes.started} /> : null}
            <NoteCard dateKey={today} version={refreshes.started} width={width} />
          </View>
        </Animated.ScrollView>
      </KeyboardAvoidingView>
      <BarFade height={barSpace + ABOVE_BAR} />
      <SyncStrip above={barSpace - SPACE.sm} />
    </View>
  );
}

/** Over the bar, or at the bottom while the bar makes way for the keyboard. */
function SyncStrip({ above }: { above: number }) {
  return <SyncStatusStrip bottom={useKeyboardUp() ? 0 : above} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  goals: { paddingTop: SPACE.sm },
  cards: { paddingTop: SPACE.xl, gap: SPACE.sm },
});
