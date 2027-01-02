/**
 * Walk: the day's steps and the week, start or return to a walk, steps over time, friends, your
 * ground, the walks, and maps and health. A tab when it fits the bottom bar, else a page of its own.
 */
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WalkTracker } from '../../../../modules/walk-tracker';
import { BackHeader } from '../../../components/BackHeader';
import { useBarSpace } from '../../../components/BottomBar';
import { PageHeader } from '../../../components/PageHeader';
import { Loading, T } from '../../../components/ui';
import { useAuth } from '../../../lib/auth';
import { haptics, toast } from '../../../lib/haptics';
import { requestNotificationPermission } from '../../../lib/notifications';
import { useTheme, useTint } from '../../../lib/theme';
import { GUTTER, JOINT, RADIUS, SPACE } from '../../../lib/tokens';
import { hasWalked } from '../../../lib/walk/ready';
import { updateWalkSettings } from '../../../lib/walk/store';
import { dayFigures, isCalm, stepWeek, walkTime, withLive } from '../../../lib/walk/view';
import { BarFade } from '../../today/BarFade';
import { finishWalk } from '../finishWalk';
import { Tiles } from '../Tiles';
import type { TileFact } from '../Tiles';
import { useWalkData } from '../useWalkData';
import { Cover } from './Cover';
import { FriendsCard } from './FriendsCard';
import { GroundCard } from './GroundCard';
import { MapsAndHealth } from './MapsAndHealth';
import { KeptCard, LiveCard, StartButton } from './NowCard';
import { TargetSheet, WeightSheet } from './Sheets';
import { StepsCard } from './StepsCard';
import { useGround } from './useGround';
import { WalkRows } from './WalkRows';

/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;
const openWalk = (id: string) => router.push(`/walk/${id}`);

export function WalkPage({ isTab }: { isTab: boolean }) {
  const data = useWalkData();
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  const floor = isTab ? barSpace + ABOVE_BAR : insets.bottom + SPACE.xxl;
  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      {isTab ? null : <BackHeader title="Walk" />}
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: floor }}
        refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={() => void data.reload()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />}
      >
        {isTab ? <PageHeader title="Walk" /> : null}
        {!data.available ? <Elsewhere /> : data.loading ? <Loading /> : <Content data={data} />}
      </ScrollView>
      {isTab ? <BarFade height={barSpace + ABOVE_BAR} /> : null}
    </View>
  );
}

/** On an iPhone, which records nothing. */
function Elsewhere() {
  const tint = useTint();
  return (
    <View style={[styles.elsewhere, { backgroundColor: tint.stage }]}>
      <T maxFontSizeMultiplier={1.3} style={styles.heading}>
        Android only for now
      </T>
    </View>
  );
}

function Content({ data }: { data: ReturnType<typeof useWalkData> }) {
  const { account } = useAuth();
  const { permissions, settings, feed, activeWalk, today, days, readOfWalk, weightKg } = data;
  const goal = settings.dailyStepTarget;
  const [chosen, setChosen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'target' | 'weight' | null>(null);
  const [isFinishing, setFinishing] = useState(false);
  const places = useGround(feed);

  // ---- The days, with the walk that is being recorded ----
  const live = activeWalk?.live ? activeWalk : null;
  const todayNow = useMemo(() => withLive(dayFigures(today, days, feed, weightKg), live, readOfWalk), [today, days, feed, weightKg, live, readOfWalk]);
  const steps = useMemo(() => (days.steps[today] === undefined && todayNow.steps === 0 ? days.steps : { ...days.steps, [today]: todayNow.steps }), [days, today, todayNow.steps]);
  const week = useMemo(() => stepWeek(steps, today), [steps, today]);
  // A new week starts on its own today.
  const dateKey = chosen && week.some((day) => day.dateKey === chosen) ? chosen : today;
  const day = useMemo(() => (dateKey === today ? todayNow : dayFigures(dateKey, days, feed, weightKg)), [dateKey, today, todayNow, days, feed, weightKg]);
  const calm = isCalm(steps, goal, today);
  const isCounted = permissions.activityRecognition || permissions.healthConnectReadGranted;
  const isOff = !isCounted && todayNow.steps === 0;

  const choose = useCallback((next: string) => setChosen(next === today ? null : next), [today]);
  const { requestActivityPermission } = data;
  const allowSteps = useCallback(() => void requestActivityPermission(true), [requestActivityPermission]);
  const editGoal = useCallback(() => setSheet('target'), []);

  const time = walkTime(day.movingMs);
  const facts: TileFact[] = [
    { name: 'Distance', value: (day.distanceM / 1000).toFixed(2), unit: 'km' },
    { name: 'Walk time', ...time },
    day.caloriesKcal !== null
      ? { name: 'Calories', value: `~${Math.round(day.caloriesKcal).toLocaleString('en-US')}` }
      : data.weightLoaded
        ? { name: 'Calories', value: 'Add weight', onPress: () => setSheet('weight') }
        : { name: 'Calories', value: '–', spoken: 'not known yet' },
  ];

  // ---- A walk ----
  const start = async () => {
    haptics.tap();
    if (permissions.location === 'none') {
      const granted = await data.requestLocationPermission();
      if (granted === 'none') {
        toast('Location permission is needed to record a route', { alert: true });
        return;
      }
    }
    // Asked here too: without it the walk has no counted steps, and the setup row above is easily missed.
    if (permissions.hasStepSensor && !permissions.activityRecognition) {
      await data.requestActivityPermission().catch(() => false);
    }
    // Ask notification permission before opening the map; recording still works if refused.
    await requestNotificationPermission().catch(() => {});
    router.push('/walk/record');
  };

  const saveKept = async () => {
    if (!activeWalk || !account) return;
    setFinishing(true);
    try {
      const walk = await finishWalk(account.id, activeWalk, weightKg);
      data.setActiveWalk(null);
      await data.reload();
      if (walk) router.push(`/walk/${walk.id}?saved=1`);
    } catch {
      toast('Could not save walk. Your recording is still kept — try Finish again.', { alert: true });
    } finally {
      setFinishing(false);
    }
  };

  const finishKept = () => {
    if (!activeWalk || !account) return;
    if (hasWalked(activeWalk)) {
      void saveKept();
      return;
    }
    Alert.alert('No walk yet', 'Discard it?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Save anyway', onPress: () => void saveKept() },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          WalkTracker.discardActiveWalk(account.id);
          data.setActiveWalk(null);
        },
      },
    ]);
  };

  const saveToHealth = async (on: boolean) => {
    if (!on) {
      await updateWalkSettings({ saveToHealthConnect: false });
      return;
    }
    if (!permissions.healthConnectWriteGranted) {
      const res = await data.requestHealthConnect(true);
      if (!res.writeGranted) {
        toast('Allow write access in Health Connect to save walks there', { alert: true });
        return;
      }
    }
    await updateWalkSettings({ saveToHealthConnect: true });
    haptics.success();
  };

  return (
    <>
      <Cover
        dateKey={dateKey}
        today={today}
        steps={day.steps}
        goal={goal}
        week={week}
        isCalm={calm}
        isOff={isOff}
        onAllow={allowSteps}
        onGoal={editGoal}
        onDay={choose}
      />
      <Tiles facts={facts} />
      {!isOff && !permissions.activityRecognition ? <AllowSteps onPress={allowSteps} /> : null}

      {activeWalk && !activeWalk.live ? (
        <KeptCard walk={activeWalk} isSaving={isFinishing} onResume={() => router.push('/walk/record')} onFinish={finishKept} onAllow={WalkTracker.openAppSettings} />
      ) : live ? (
        <LiveCard walk={live} onOpen={() => router.push('/walk/record')} />
      ) : (
        <StartButton isCalm={calm} onPress={() => void start()} />
      )}

      <Heading>Steps</Heading>
      <StepsCard days={steps} goal={goal} today={today} />
      <FriendsCard />
      <GroundCard places={places} feed={feed} today={today} onOpen={openWalk} />
      {feed.length ? (
        <>
          <Heading>Walks</Heading>
          <WalkRows walks={feed} today={today} onOpen={openWalk} />
        </>
      ) : null}
      <Heading>Maps and health</Heading>
      <MapsAndHealth permissions={permissions} isSaving={settings.saveToHealthConnect} onConnect={() => void data.requestHealthConnect(false)} onSave={(on) => void saveToHealth(on)} />
      <Private />

      <TargetSheet visible={sheet === 'target'} target={goal} onClose={() => setSheet(null)} />
      <WeightSheet visible={sheet === 'weight'} onClose={() => setSheet(null)} onSaved={data.setWeightKg} />
    </>
  );
}

/** Steps come from elsewhere, such as recorded walks, and the phone's own counter is not allowed yet. */
function AllowSteps({ onPress }: { onPress: () => void }) {
  const { colors, surfaces } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Allow step counter" onPress={onPress} style={({ pressed }) => [styles.allow, { backgroundColor: surfaces.card, opacity: pressed ? 0.7 : 1 }]}>
      <T maxFontSizeMultiplier={1.3} style={styles.allowText}>
        Count your daily steps too
      </T>
      <T maxFontSizeMultiplier={1.3} color={colors.primary} style={styles.allowName}>
        Allow
      </T>
    </Pressable>
  );
}

function Private() {
  const { colors } = useTheme();
  return (
    <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.private}>
      Walks stay private to your account.
    </T>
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
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  part: { paddingHorizontal: GUTTER, paddingTop: 30, paddingBottom: SPACE.md },
  elsewhere: { marginHorizontal: SPACE.lg, marginTop: SPACE.xs, padding: SPACE.xl, paddingBottom: 56, borderRadius: RADIUS.ribbon },
  allow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginHorizontal: SPACE.lg, marginTop: JOINT, paddingLeft: SPACE.xl, paddingRight: SPACE.lg, paddingVertical: SPACE.sm, borderRadius: RADIUS.group },
  allowText: { flex: 1, fontSize: 16, lineHeight: 22 },
  allowName: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  private: { paddingHorizontal: GUTTER, paddingTop: 14, fontSize: 14, lineHeight: 19 },
});
