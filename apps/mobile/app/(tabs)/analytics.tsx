/** Analytics: the 90-day map with any day or week of it, Momentum and the weekdays, how it went, collections, and what was written. */
import { computeHeatmap } from '@progress-graph/core';
import type { AnalyticsRange } from '@progress-graph/core';
import { Calendar } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBarSpace } from '../../src/components/BottomBar';
import { CalendarModal } from '../../src/components/CalendarModal';
import { PageHeader } from '../../src/components/PageHeader';
import { TextTabs } from '../../src/components/TextTabs';
import { ErrorBanner, Loading, T } from '../../src/components/ui';
import { Collections } from '../../src/features/analytics/Collections';
import { Facts } from '../../src/features/analytics/Facts';
import { Graphs } from '../../src/features/analytics/Graphs';
import { Heatmap } from '../../src/features/analytics/Heatmap';
import { PeriodCard } from '../../src/features/analytics/PeriodCard';
import { useMap, usePeriod, useSpan } from '../../src/features/analytics/useAnalytics';
import { Went } from '../../src/features/analytics/Went';
import { Words } from '../../src/features/analytics/Words';
import { useCollections } from '../../src/features/collections/useCollections';
import { BarFade } from '../../src/features/today/BarFade';
import { useUnsentPoints } from '../../src/features/today/useIndexMoves';
import { useStreak } from '../../src/features/useStreaks';
import { MAP_DAYS, bodyText, factsOf, figuresOf, periodBounds, writtenOf } from '../../src/lib/analyticsView';
import type { Period } from '../../src/lib/analyticsView';
import { useToday } from '../../src/lib/hooks';
import { motionOff } from '../../src/lib/motion';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme, useTint } from '../../src/lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../src/lib/tokens';

/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;
/** As much of a chosen day as should be in sight under the map. */
const DAY_ROOM = 190;
const ALL = 'all';

export default function AnalyticsPage() {
  const today = useToday();
  const { colors, surfaces } = useTheme();
  const { preferences } = usePreferences();
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  const [selected, setSelected] = useState<string | undefined>();
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [period, setPeriod] = useState<Period | null>(null);
  const [picking, setPicking] = useState(false);

  const collections = useCollections(today);
  const groups = collections.data?.collections;
  const group = groups?.find((one) => one.id === selected);
  const tint = useTint(group?.color);
  // Deleted or archived, here or on another device.
  const gone = Boolean(selected && groups && !group);
  useEffect(() => {
    if (gone) setSelected(undefined);
  }, [gone]);

  const map = useMap(today, selected);
  const { span, waiting, syncedAt, error, reload } = useSpan(today, range, selected, map);
  const { streak, reload: reloadStreak } = useStreak(today, selected, groups);
  const answers = useUnsentPoints(syncedAt);

  const days = map.data?.points;
  const cells = useMemo(() => (map.data ? (map.data.heatmap ?? computeHeatmap(map.data.points, MAP_DAYS, today)) : null), [map.data, today]);
  const facts = useMemo(() => (days ? factsOf(days, streak) : null), [days, streak]);

  const bounds = useMemo(() => (period ? periodBounds(period, today) : null), [period, today]);
  const chosen = usePeriod(today, period, selected, map.data);
  const figures = useMemo(() => (bounds && chosen.days ? figuresOf(chosen.days.points, bounds) : undefined), [bounds, chosen.days]);
  const periodNotes = useMemo(() => (bounds && chosen.notes ? writtenOf(chosen.notes.dailyNotes, [], bounds) : undefined), [bounds, chosen.notes]);
  const body = period && bounds && chosen.days && preferences.nutritionEnabled ? bodyText(chosen.days, period.mode, bounds, preferences.weightUnit) : '';

  // All time can reach further back than the map.
  const longest = span?.range === 'all' ? span.data : map.data;
  const written = useMemo(() => (longest ? writtenOf(longest.dailyNotes, longest.points) : []), [longest]);
  const summaries = span?.data.collectionSummaries;
  const streaks = useMemo(() => new Map((groups ?? []).map((one) => [one.id, one.streakDays])), [groups]);
  const tabs = useMemo(() => [{ value: ALL, label: 'All goals' }, ...(groups ?? []).map((one) => ({ value: one.id, label: one.name }))], [groups]);

  const page = useRef<ScrollView>(null);
  /** Where the map's heading and what stands under the map are, and how tall the page in sight is. */
  const places = useRef({ map: 0, under: 0, sight: 0 });
  const toTop = useCallback((y = 0) => page.current?.scrollTo({ y, animated: !motionOff() }), []);
  /** To the top, or on a short phone as far down as it takes to see the chosen day under the map. */
  const toDay = useCallback(() => {
    const { map: heading, under, sight } = places.current;
    toTop(Math.max(0, Math.min(heading, under + DAY_ROOM - (sight - barSpace))));
  }, [toTop, barSpace]);

  const chooseDay = useCallback((dateKey: string | null) => setPeriod(dateKey ? { mode: 'day', dateKey } : null), []);
  const openDay = useCallback(
    (dateKey: string) => {
      chooseDay(dateKey);
      toDay();
    },
    [chooseDay, toDay],
  );
  const clear = useCallback(() => setPeriod(null), []);
  const swap = useCallback(() => setPeriod((now) => now && { ...now, mode: now.mode === 'week' ? 'day' : 'week' }), []);
  const openCollection = useCallback(
    (id: string) => {
      setSelected(id);
      toTop();
    },
    [toTop],
  );

  const refresh = async () => {
    void collections.reload();
    void reloadStreak();
    if (range !== '90d') void reload();
    await map.refresh();
  };

  const dimmed = (when: boolean) => ({ opacity: when ? 0.5 : 1 });
  return (
    <>
      <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
        <ScrollView
          ref={page}
          showsVerticalScrollIndicator={false}
          onLayout={({ nativeEvent }) => {
            places.current.sight = nativeEvent.layout.height;
          }}
          contentContainerStyle={{ paddingBottom: barSpace + ABOVE_BAR }}
          refreshControl={
            <RefreshControl refreshing={map.refreshing} onRefresh={() => void refresh()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />
          }
        >
          <PageHeader title="Analytics" />
          {groups?.length ? (
            <TextTabs label="Collection" size={17} options={tabs} value={selected ?? ALL} onChange={(value) => setSelected(value === ALL ? undefined : value)} color={tint.tone} />
          ) : null}

          <View
            style={styles.mapHead}
            onLayout={({ nativeEvent }) => {
              places.current.map = nativeEvent.layout.y;
            }}
          >
            <T accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.3} style={[styles.heading, styles.fill]}>
              90-day consistency
            </T>
            <Pressable accessibilityRole="button" accessibilityLabel="Pick a day or week" onPress={() => setPicking(true)} style={({ pressed }) => [styles.calendar, { opacity: pressed ? 0.6 : 1 }]}>
              <Calendar size={23} color={colors.ink2} strokeWidth={1.9} />
            </Pressable>
          </View>
          <ErrorBanner message={map.error} onRetry={map.reload} />
          {!map.data ? (
            map.error ? null : (
              <Loading />
            )
          ) : (
            <View style={dimmed(map.placeholder)}>
              {cells?.length ? (
                <View style={[styles.map, { backgroundColor: surfaces.card }]}>
                  <Heatmap cells={cells} chosen={bounds} onChoose={chooseDay} />
                </View>
              ) : null}
            </View>
          )}
          <View
            style={dimmed(map.placeholder)}
            onLayout={({ nativeEvent }) => {
              places.current.under = nativeEvent.layout.y;
            }}
          >
            {period ? (
              <PeriodCard
                period={period}
                today={today}
                figures={figures}
                notes={periodNotes}
                body={body}
                tint={tint}
                error={chosen.error}
                onRetry={chosen.reload}
                onClear={clear}
                onSwap={swap}
                onDay={chooseDay}
              />
            ) : facts ? (
              <Facts facts={facts} tone={tint.tone} />
            ) : null}
          </View>

          {map.data || span || error ? (
            <>
              {range === '90d' ? null : <ErrorBanner message={error} onRetry={reload} />}
              <View style={dimmed(waiting && span !== undefined)}>
                <Graphs today={today} span={span} range={range} onRange={setRange} recent={map.placeholder ? undefined : days} unsent={selected ? 0 : answers} tint={tint} />
                <Went data={span?.data} range={range} onRange={setRange} tint={tint} />
                {!selected && summaries?.length ? (
                  <>
                    <Heading>Collections</Heading>
                    <Collections collections={summaries} streaks={streaks} onOpen={openCollection} />
                  </>
                ) : null}
              </View>
              <Heading>In your words</Heading>
              <Words notes={written} today={today} tint={tint} onDay={openDay} />
            </>
          ) : null}
        </ScrollView>
        <BarFade height={barSpace + ABOVE_BAR} />
      </View>
      {picking ? (
        <CalendarModal
          allowWeek
          selected={period?.dateKey ?? today}
          initialMode={period?.mode ?? 'day'}
          today={today}
          onSelect={(dateKey, mode) => {
            setPeriod({ dateKey, mode });
            toDay();
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={[styles.heading, styles.part]}>
      {children}
    </T>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  part: { paddingHorizontal: GUTTER, paddingTop: 32, paddingBottom: SPACE.md },
  mapHead: { flexDirection: 'row', alignItems: 'center', paddingTop: 10, paddingBottom: SPACE.xs, paddingLeft: GUTTER, paddingRight: SPACE.sm },
  calendar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  map: {
    marginHorizontal: SPACE.lg,
    paddingHorizontal: GUTTER,
    paddingTop: SPACE.lg,
    paddingBottom: 14,
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
  },
});
