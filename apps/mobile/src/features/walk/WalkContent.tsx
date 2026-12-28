/**
 * Walk tab & sheet content: today's steps against target, start walk CTA,
 * recovered unfinished walk banner, permission rows (never auto-prompted),
 * weekly bars with target line, streak, best efforts, Strava-style walk feed,
 * and Health Connect controls.
 */
import { router } from 'expo-router';
import {
  Activity,
  ChevronRight,
  Download,
  HeartPulse,
  MapPin,
  Play,
  Scale,
  Target,
  X,
} from 'lucide-react-native';
import { memo, useCallback, useState } from 'react';
import { Alert, Pressable, View, useWindowDimensions } from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';

import { WalkTracker } from '../../../modules/walk-tracker';
import type { ActiveWalkSnapshot } from '../../../modules/walk-tracker';
import {
  Button,
  Divider,
  EmptyState,
  Field,
  IconButton,
  ListRow,
  Loading,
  ProgressBar,
  Row,
  Section,
  Sheet,
  T,
  Toggle,
} from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { longDate, todayKey } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { requestNotificationPermission } from '../../lib/notifications';
import { outbox } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';
import {
  formatCaloriesEstimate,
  formatDistanceKm,
  formatPace,
  formatTime12h,
  formatWalkDurationShort,
} from '../../lib/walk/math';
import { updateWalkSettings } from '../../lib/walk/store';
import type { WalkRecord } from '../../lib/walk/types';
import { finishWalk } from './finishWalk';
import { RoutePreview } from './RoutePreview';
import type { WeekBar } from './useWalkData';

type WalkData = ReturnType<typeof import('./useWalkData').useWalkData>;

function WeekStepBars({ bars, target }: { bars: readonly WeekBar[]; target: number }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const height = 148;
  const topPad = 14;
  const labelH = 22;
  const plotH = height - topPad - labelH;
  const maxVal = Math.max(target * 1.15, ...bars.map((b) => b.steps), 1000);
  const targetY = topPad + plotH - (target / maxVal) * plotH;

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ paddingHorizontal: GUTTER, height }}
    >
      {width > 0 ? (
        <Svg width={width - GUTTER * 2} height={height}>
          <Line
            x1={0}
            y1={targetY}
            x2={width - GUTTER * 2}
            y2={targetY}
            stroke={colors.ink3}
            strokeWidth={1}
            strokeDasharray="4 4"
          />
          {bars.map((bar, i) => {
            const innerW = width - GUTTER * 2;
            const slotW = innerW / bars.length;
            const barW = Math.min(28, Math.max(12, slotW * 0.48));
            const x = i * slotW + (slotW - barW) / 2;
            const h = bar.steps > 0 ? Math.max(4, (bar.steps / maxVal) * plotH) : 3;
            const y = topPad + plotH - h;
            const met = bar.steps >= target && target > 0;
            const fill = met ? colors.done : bar.isToday ? colors.primary : colors.strong;
            return (
              <G key={bar.dateKey}>
                <Rect x={x} y={y} width={barW} height={h} rx={4} fill={fill} />
                <SvgText
                  x={i * slotW + slotW / 2}
                  y={height - 4}
                  fontSize={11}
                  fontWeight={bar.isToday ? '700' : '500'}
                  fill={bar.isToday ? colors.ink : colors.ink2}
                  textAnchor="middle"
                >
                  {bar.label}
                </SvgText>
              </G>
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}

const WALK_PAGE_SIZE = 15;

const LIVE_LABEL: Record<ActiveWalkSnapshot['status'], string> = {
  recording: 'Walking now',
  paused: 'Walk paused',
  auto_paused: 'Auto-paused',
  permission_lost: 'Location permission needed',
};

const CLOSED_LABEL: Record<NonNullable<ActiveWalkSnapshot['closedBy']>, string> = {
  phone: 'The phone closed the app.',
  person: 'The app was closed.',
  update: 'The app was updated.',
  crash: 'The app crashed.',
};

const WalkCard = memo(function WalkCard({
  walk,
  compact,
  onSelect,
}: {
  walk: WalkRecord;
  compact: boolean;
  onSelect: (id: string) => void;
}) {
  const { colors } = useTheme();
  const dateText = `${longDate(walk.dateKey)} · ${formatTime12h(walk.startedAt)}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${walk.title}, ${formatDistanceKm(walk.distanceM)}, ${formatWalkDurationShort(walk.movingMs)}`}
      onPress={() => onSelect(walk.id)}
      style={({ pressed }) => ({
        paddingHorizontal: GUTTER,
        paddingVertical: SPACE.md,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <Row style={{ gap: SPACE.md, alignItems: 'center' }}>
        <RoutePreview
          routeEncoded={walk.previewRoute ?? walk.routeEncoded}
          width={compact ? 72 : 88}
          height={compact ? 56 : 68}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Row style={{ justifyContent: 'space-between', gap: SPACE.sm }}>
            <T variant="strong" numberOfLines={1} style={{ flex: 1 }}>
              {walk.title}
            </T>
            <ChevronRight size={16} color={colors.ink3} />
          </Row>
          <T variant="caption" numberOfLines={1}>
            {dateText}
            {walk.source === 'health_connect' && walk.sourceApp ? ` · ${walk.sourceApp}` : ''}
          </T>
          <Row style={{ gap: SPACE.sm, paddingTop: 2 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                {formatDistanceKm(walk.distanceM)}
              </T>
              <T variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                Distance
              </T>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                {formatWalkDurationShort(walk.movingMs)}
              </T>
              <T variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                Time
              </T>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                {formatPace(walk.avgPaceSecPerKm)}
              </T>
              <T variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                Pace
              </T>
            </View>
          </Row>
        </View>
      </Row>
    </Pressable>
  );
});

export function WalkContent({ data }: { data: WalkData }) {
  const { account } = useAuth();
  const { colors, surfaces } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const isCompactLarge = fontScale >= 1.25 && width <= 380;
  const [targetSheet, setTargetSheet] = useState(false);
  const [targetInput, setTargetInput] = useState(String(data.settings.dailyStepTarget));
  const [weightSheet, setWeightSheet] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [savingRecovered, setSavingRecovered] = useState(false);
  const [visibleCount, setVisibleCount] = useState(WALK_PAGE_SIZE);
  const handleSelectWalk = useCallback((id: string) => router.push(`/walk/${id}`), []);

  if (!data.available) {
    return <EmptyState text="Android only for now" />;
  }
  if (data.loading) {
    return <Loading />;
  }

  const { permissions, todaySummary, settings, weekBars, streak, efforts, feed, activeWalk } = data;
  const pct = settings.dailyStepTarget > 0 ? Math.min(1, todaySummary.steps / settings.dailyStepTarget) : 0;
  const targetMet = todaySummary.steps >= settings.dailyStepTarget && settings.dailyStepTarget > 0;
  const needsWeight = data.weightLoaded && data.weightKg === null && !settings.weightPromptDismissed;

  const handleStartWalk = async () => {
    haptics.tap();
    if (permissions.location === 'none') {
      const granted = await data.requestLocationPermission();
      if (granted === 'none') {
        toast('Location permission is needed to record a route', { alert: true });
        return;
      }
    }
    // Asked here too: without it the walk has no counted steps, and the setup row below is easily missed.
    if (permissions.hasStepSensor && !permissions.activityRecognition) {
      await data.requestActivityPermission().catch(() => false);
    }
    // Ask notification permission before opening the map; recording still works if refused.
    await requestNotificationPermission().catch(() => {});
    router.push('/walk/record');
  };

  const commitRecoveredWalk = async () => {
    if (!activeWalk || !account) return;
    setSavingRecovered(true);
    try {
      const walk = await finishWalk(account.id, activeWalk, data.weightKg);
      data.setActiveWalk(null);
      await data.reload();
      if (walk) router.push(`/walk/${walk.id}`);
    } catch {
      toast('Could not save walk. Your recording is still kept — try Finish again.', { alert: true });
    } finally {
      setSavingRecovered(false);
    }
  };

  const handleFinishRecovered = () => {
    if (!activeWalk || !account) return;
    if (activeWalk.distanceM < 30 || activeWalk.movingMs < 60_000) {
      Alert.alert(
        'Walk is very short',
        'Less than a minute or 30 m was recorded. Discard it instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save anyway', onPress: () => void commitRecoveredWalk() },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              WalkTracker.discardActiveWalk(account.id);
              data.setActiveWalk(null);
            },
          },
        ],
      );
      return;
    }
    void commitRecoveredWalk();
  };

  const handleDiscardRecovered = () => {
    if (!account) return;
    Alert.alert('Discard unfinished walk?', 'Its recorded route and steps will be removed.', [
      { text: 'Cancel', style: 'cancel' },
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

  const handleSaveTarget = async () => {
    const val = Math.round(Number(targetInput.replace(/[^\d]/g, '')));
    if (!(val >= 500 && val <= 100_000)) {
      toast('Enter a daily target between 500 and 100,000 steps', { alert: true });
      return;
    }
    await updateWalkSettings({ dailyStepTarget: val });
    haptics.success();
    setTargetSheet(false);
  };

  const handleSaveWeight = async () => {
    const val = Number(weightInput.trim().replace(',', '.'));
    if (!(val >= 25 && val <= 350)) {
      toast('Enter weight in kg between 25 and 350', { alert: true });
      return;
    }
    await outbox.enqueue({ kind: 'weight.save', dateKey: todayKey(), weightKg: val });
    await updateWalkSettings({ lastKnownWeightKg: val }).catch(() => {});
    data.setWeightKg(val);
    haptics.success();
    setWeightSheet(false);
  };

  const handleToggleHcWrite = async (on: boolean) => {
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
      {/* A walk being recorded right now, or what one left when the app was closed under it */}
      {activeWalk?.live ? (
        <Row
          style={{
            marginHorizontal: GUTTER,
            marginTop: SPACE.md,
            padding: SPACE.lg,
            borderRadius: RADIUS.lg,
            borderWidth: HAIRLINE,
            borderColor: colors.strong,
            backgroundColor: surfaces.raised,
            gap: SPACE.md,
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="strong">{LIVE_LABEL[activeWalk.status]}</T>
            <T variant="caption">
              {formatDistanceKm(activeWalk.distanceM)} · {formatWalkDurationShort(activeWalk.movingMs)} ·{' '}
              {activeWalk.steps.toLocaleString()} steps
            </T>
          </View>
          <Button small label="Open" onPress={() => router.push('/walk/record')} />
        </Row>
      ) : activeWalk ? (
        <View
          style={{
            marginHorizontal: GUTTER,
            marginTop: SPACE.md,
            padding: SPACE.lg,
            borderRadius: RADIUS.lg,
            borderWidth: HAIRLINE,
            borderColor: colors.strong,
            backgroundColor: surfaces.raised,
            gap: SPACE.md,
          }}
        >
          <View style={{ gap: 2 }}>
            <T variant="strong">Unfinished walk recovered</T>
            {activeWalk.interruptedByReboot ? (
              <T variant="caption" color={colors.semi}>
                Phone restarted during your walk.
              </T>
            ) : activeWalk.closedBy ? (
              <T variant="caption" color={colors.semi}>
                {CLOSED_LABEL[activeWalk.closedBy]}
              </T>
            ) : null}
            <T variant="caption">
              {formatDistanceKm(activeWalk.distanceM)} · {formatWalkDurationShort(activeWalk.movingMs)} ·{' '}
              {activeWalk.points.length} points saved
            </T>
          </View>
          <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
            <Button small label="Resume" onPress={() => router.push('/walk/record')} style={{ flex: 1, minWidth: 112 }} />
            <Button
              small
              variant="secondary"
              label="Finish"
              loading={savingRecovered}
              onPress={handleFinishRecovered}
              style={{ flex: 1, minWidth: 112 }}
            />
            <Button small variant="ghost" label="Discard" onPress={handleDiscardRecovered} style={{ minWidth: 96 }} />
          </Row>
          {activeWalk.closedBy === 'phone' ? (
            <Button small variant="ghost" label="Allow in background" onPress={WalkTracker.openAppSettings} />
          ) : null}
        </View>
      ) : null}

      {/* Today's hero summary */}
      <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg, paddingBottom: SPACE.lg, gap: SPACE.lg }}>
        <View style={{ gap: SPACE.xs }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: SPACE.xs }}>
            <T variant="label">Today&apos;s steps</T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Daily step target ${settings.dailyStepTarget.toLocaleString()}`}
              onPress={() => {
                setTargetInput(String(settings.dailyStepTarget));
                setTargetSheet(true);
              }}
              hitSlop={8}
            >
              <Row style={{ gap: 4 }}>
                <Target size={13} color={colors.ink2} />
                <T variant="label" style={{ textDecorationLine: 'underline' }}>
                  Target {settings.dailyStepTarget.toLocaleString()}
                </T>
              </Row>
            </Pressable>
          </Row>
          <Row style={{ alignItems: 'baseline', gap: SPACE.sm, flexWrap: 'wrap' }}>
            <T variant="hero">{todaySummary.steps.toLocaleString()}</T>
            {targetMet ? (
              <T variant="label" color={colors.done} style={{ fontWeight: '600' }}>
                Target reached
              </T>
            ) : null}
          </Row>
          <ProgressBar percent={pct * 100} color={targetMet ? colors.done : colors.primary} />
        </View>

        {/* Distance, Time, Est. Calories */}
        <Row>
          {[
            { label: 'Distance', value: formatDistanceKm(todaySummary.distanceM) },
            { label: 'Walk time', value: formatWalkDurationShort(todaySummary.movingMs) },
            {
              label: 'Est. calories',
              value: formatCaloriesEstimate(todaySummary.caloriesKcal),
            },
          ].map((stat, idx) => (
            <View
              key={stat.label}
              style={[
                { flex: 1, gap: 2 },
                idx > 0 && { borderLeftWidth: HAIRLINE, borderLeftColor: colors.hairline, paddingLeft: SPACE.md },
              ]}
            >
              <T variant="caption" numberOfLines={isCompactLarge ? 2 : 1} adjustsFontSizeToFit>
                {stat.label}
              </T>
              <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                {stat.value}
              </T>
            </View>
          ))}
        </Row>

        {/* Clear Start button above any quiet setup row */}
        <Button icon={Play} label={activeWalk ? 'Return to walk' : 'Start walk'} onPress={handleStartWalk} />

        {/* Single quiet setup row for the next pending item (Health Connect is offered once in its own section below) */}
        {(() => {
          const setup =
            permissions.location === 'none'
              ? {
                  icon: MapPin,
                  text: 'Allow location for GPS routes',
                  action: 'Allow',
                  onPress: () => void data.requestLocationPermission(),
                  onDismiss: null,
                }
              : !permissions.activityRecognition
                ? {
                    icon: Activity,
                    text: 'Allow step counter for daily steps',
                    action: 'Allow',
                    onPress: () => void data.requestActivityPermission(true),
                    onDismiss: null,
                  }
                : needsWeight
                  ? {
                      icon: Scale,
                      text: 'Add weight for calorie estimates',
                      action: 'Add weight',
                      onPress: () => setWeightSheet(true),
                      onDismiss: () => void updateWalkSettings({ weightPromptDismissed: true }).catch(() => {}),
                    }
                  : null;
          if (!setup) return null;
          const SetupIcon = setup.icon;
          return (
            <View
              style={{
                paddingHorizontal: SPACE.md,
                paddingVertical: SPACE.sm,
                borderRadius: RADIUS.md,
                borderWidth: HAIRLINE,
                borderColor: colors.hairline,
                backgroundColor: surfaces.sunken,
                gap: SPACE.sm,
              }}
            >
              <Row style={{ gap: SPACE.sm, alignItems: 'center' }}>
                <SetupIcon size={16} color={colors.ink2} />
                <T variant="caption" muted={false} style={{ flex: 1, minWidth: 0 }}>
                  {setup.text}
                </T>
                {setup.onDismiss ? (
                  <IconButton icon={X} label="Dismiss" size={28} plain onPress={setup.onDismiss} />
                ) : null}
              </Row>
              <Row style={{ justifyContent: 'flex-start' }}>
                <Button small variant="secondary" label={setup.action} onPress={setup.onPress} />
              </Row>
            </View>
          );
        })()}
      </View>

      {/* This week bars + streak */}
      <Divider />
      <Section
        title="This week"
        action={
          <T variant="label" color={streak > 0 ? colors.done : colors.ink2} style={{ fontWeight: '600' }}>
            {streak > 0 ? `${streak} day streak` : 'No streak yet'}
          </T>
        }
      >
        <WeekStepBars bars={weekBars} target={settings.dailyStepTarget} />
      </Section>

      {/* Best efforts */}
      <Divider />
      <Section title="Best efforts">
        <Row style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.lg }}>
          {[
            {
              label: 'Longest walk',
              value: efforts.longestWalkM !== null ? formatDistanceKm(efforts.longestWalkM) : '—',
            },
            {
              label: 'Fastest km',
              value: formatPace(efforts.fastestKmSec),
            },
            {
              label: 'Most steps',
              value: efforts.mostStepsDay !== null ? efforts.mostStepsDay.toLocaleString() : '—',
            },
          ].map((item, idx) => (
            <View
              key={item.label}
              style={[
                { flex: 1, gap: 2, paddingRight: SPACE.xs },
                idx > 0 && { borderLeftWidth: HAIRLINE, borderLeftColor: colors.hairline, paddingLeft: SPACE.md },
              ]}
            >
              <T variant="caption" numberOfLines={isCompactLarge ? 2 : 1} adjustsFontSizeToFit>
                {item.label}
              </T>
              <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                {item.value}
              </T>
            </View>
          ))}
        </Row>
      </Section>

      {/* Walks feed — paginated so 60+ walks open and scroll smoothly and Health Connect stays reachable */}
      <Divider />
      <Section title="Walks">
        {feed.length === 0 ? (
          <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.lg }}>
            <EmptyState text="No walks yet" />
          </View>
        ) : (
          <>
            {feed.slice(0, visibleCount).map((walk, idx) => (
              <View key={walk.id}>
                {idx > 0 ? <Divider inset={GUTTER} /> : null}
                <WalkCard walk={walk} compact={isCompactLarge} onSelect={handleSelectWalk} />
              </View>
            ))}
            {feed.length > visibleCount ? (
              <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.sm, paddingBottom: SPACE.md }}>
                <Button
                  small
                  variant="secondary"
                  label={`Show more (${feed.length - visibleCount})`}
                  onPress={() => setVisibleCount((c) => c + WALK_PAGE_SIZE)}
                />
              </View>
            ) : null}
          </>
        )}
      </Section>

      {/* Offline maps */}
      <Divider />
      <Section title="Maps">
        <ListRow
          icon={Download}
          title="Offline maps"
          detail="Save an area for walking offline"
          onPress={() => router.push('/walk/offline-maps')}
          right={<ChevronRight size={16} color={colors.ink3} />}
        />
      </Section>

      {/* Health Connect & privacy footer */}
      <Divider />
      <Section title="Health Connect">
        {permissions.healthConnectStatus === 'available' ? (
          <>
            <ListRow
              icon={HeartPulse}
              title={permissions.healthConnectReadGranted ? 'Health Connect connected' : 'Connect Health Connect'}
              detail={
                permissions.healthConnectReadGranted
                  ? '30-day steps and walks synced'
                  : 'Sync steps and walks'
              }
              right={
                permissions.healthConnectReadGranted ? (
                  <Button small variant="secondary" label="Manage" onPress={WalkTracker.openHealthConnectSettings} />
                ) : (
                  <Button small variant="secondary" label="Connect" onPress={() => data.requestHealthConnect(false)} />
                )
              }
            />
            <Divider inset={GUTTER} />
            <ListRow
              title="Save my walks to Health Connect"
              detail="Off until you turn it on"
              right={
                <Toggle
                  label="Save my walks to Health Connect"
                  value={settings.saveToHealthConnect}
                  onChange={handleToggleHcWrite}
                />
              }
            />
          </>
        ) : (
          <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.md }}>
            <T variant="caption">Health Connect unavailable. Using phone step sensor.</T>
          </View>
        )}
        <T variant="caption" style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.sm, paddingBottom: SPACE.lg }}>
          Private to your account.
        </T>
      </Section>

      {/* Daily step target sheet */}
      <Sheet visible={targetSheet} onClose={() => setTargetSheet(false)} title="Daily step target">
        <View style={{ gap: SPACE.lg }}>
          <Field
            label="Steps per day"
            value={targetInput}
            keyboardType="number-pad"
            onChangeText={setTargetInput}
            placeholder="8000"
          />
          <Row style={{ gap: SPACE.sm }}>
            {[6000, 8000, 10000, 12000].map((preset) => (
              <Pressable
                key={preset}
                accessibilityRole="button"
                onPress={() => setTargetInput(String(preset))}
                style={{
                  flex: 1,
                  minHeight: CONTROL.buttonSmall,
                  borderRadius: RADIUS.pill,
                  backgroundColor: surfaces.sunken,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <T variant="caption" muted={false} style={{ fontWeight: '600' }}>
                  {(preset / 1000).toFixed(0)}k
                </T>
              </Pressable>
            ))}
          </Row>
          <Button label="Save target" onPress={handleSaveTarget} />
        </View>
      </Sheet>

      {/* One-time weight sheet */}
      <Sheet visible={weightSheet} onClose={() => setWeightSheet(false)} title="Your weight">
        <View style={{ gap: SPACE.lg }}>
          <T variant="caption">Used to estimate calories. Saved to your weight log.</T>
          <Field
            label="Weight (kg)"
            value={weightInput}
            keyboardType="decimal-pad"
            onChangeText={setWeightInput}
            placeholder="70"
          />
          <Button label="Save weight" onPress={handleSaveWeight} />
        </View>
      </Sheet>
    </>
  );
}
