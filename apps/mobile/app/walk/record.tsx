/**
 * The page a walk is recorded on: the live map with the route, and under it distance, time, steps
 * toward the day's goal, pace and calories, with Pause and Hold to finish. What it does is in
 * `useRecorder`; here is only how it looks. Before the start it looks for GPS.
 */
import { router } from 'expo-router';
import { ChevronDown, Map as MapIcon, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { WalkTracker } from '../../modules/walk-tracker';
import { T } from '../../src/components/ui';
import { AutoPause, StartButtons, WalkButtons } from '../../src/features/walk/record/Controls';
import { DistanceAndTime, StepsTank } from '../../src/features/walk/record/Figures';
import { Strip } from '../../src/features/walk/record/Strip';
import { useDaySteps } from '../../src/features/walk/record/useDaySteps';
import { useRecorder } from '../../src/features/walk/record/useRecorder';
import { Tiles } from '../../src/features/walk/Tiles';
import { WalkMap } from '../../src/features/walk/WalkMap';
import { useTheme } from '../../src/lib/theme';
import { RADIUS, SPACE } from '../../src/lib/tokens';
import { previewLines } from '../../src/lib/walk/ground';
import { formatWalkSteps } from '../../src/lib/walk/math';
import { noticeOf, recorderWord } from '../../src/lib/walk/notices';
import type { Notice } from '../../src/lib/walk/notices';
import { realWalks } from '../../src/lib/walk/ride';
import { updateWalkSettings, useWalkStore } from '../../src/lib/walk/store';
import { againstGoal, goalWord, paceClock } from '../../src/lib/walk/view';

/** How far the sheet with the figures lies over the map. */
const OVERLAP = RADIUS.ribbon;
const HEADER = 48;
/** The header's fade into the map. */
const FADE = 84;

export default function WalkRecordScreen() {
  const rec = useRecorder();
  const { isReady, isPaused, meta, figures, permissions, startedWithoutGps, hasPoints, showMap, mapUnavailable } = rec;
  const { colors, surfaces } = useTheme();
  const { settings, walks } = useWalkStore();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isWide = width > height;
  const isSmall = height < 700;
  const panelWidth = isWide && showMap ? Math.min(380, Math.round(width * 0.5)) : width;

  // ---- What is said above the map ----
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const facts = {
    isReady,
    permissions,
    walk: meta,
    hasNoRoute: startedWithoutGps && !hasPoints,
    isMapMissing: showMap && mapUnavailable,
    isMapNew: showMap && !settings.mapNoticeSeen,
  };
  const notice = noticeOf(facts, closed);
  const act = ({ id, act: what }: Notice) => {
    if (what === 'allowLocation') rec.allowLocation();
    else if (what === 'openLocation') WalkTracker.openLocationSettings();
    else if (what === 'openApp') WalkTracker.openAppSettings();
    else if (what === 'allowSteps') rec.allowSteps();
    else if (what === 'openMaps') router.push('/walk/offline-maps');
    else {
      setClosed((ids) => new Set([...ids, id]));
      if (id === 'credit') void updateWalkSettings({ mapNoticeSeen: true }).catch(() => {});
    }
  };
  const word = recorderWord(facts);

  // ---- The figures ----
  const counted = rec.countsSteps === true;
  const daySteps = useDaySteps(isReady ? 0 : figures.steps);
  const goal = settings.dailyStepTarget;
  // Estimated steps are not in the day's count, so nothing is said about the goal.
  const isEstimate = figures.steps === 0 && !counted;
  const pace = isPaused ? '–' : paceClock(figures.currentPace);
  const average = paceClock(figures.avgPace);
  const tiles = [
    { name: 'Pace now', value: pace, unit: pace === '–' ? undefined : 'a km', spoken: pace === '–' ? 'none' : undefined },
    { name: 'Average', value: average, unit: average === '–' ? undefined : 'a km', spoken: average === '–' ? 'none' : undefined },
    figures.caloriesKcal === null
      ? { name: 'Calories', value: '–', spoken: 'not known without your weight' }
      : { name: 'Calories', value: `~${Math.round(figures.caloriesKcal)}`, unit: 'kcal' },
  ];
  const room = panelWidth - 2 * SPACE.lg - 12;
  const big = (tall: boolean) => <DistanceAndTime distanceM={figures.distanceM} movingMs={figures.movingMs} isStill={isPaused} room={room} tall={tall} small={isSmall} />;

  // Where you walked before, faint under the route.
  const past = useMemo(() => realWalks(walks).flatMap(previewLines), [walks]);
  // Until GPS answers, the streets where the last walk began, without a dot.
  const around = useMemo(() => {
    const start = realWalks(walks).map(previewLines).find((lines) => lines.length)?.[0][0];
    return start ? { lng: start[0], lat: start[1] } : null;
  }, [walks]);

  const top = (
    <View style={[styles.top, showMap && styles.over, { paddingTop: insets.top + SPACE.xs }]}>
      <View style={styles.header}>
        <HeaderButton label="Back to Walk" onPress={rec.leave}>
          <ChevronDown size={26} color={colors.ink} strokeWidth={2.2} />
        </HeaderButton>
        <View style={styles.space} />
        <View pointerEvents="none" style={styles.word}>
          {word ? (
            <T accessibilityLiveRegion="polite" accessibilityLabel={`Walk status: ${word}`} numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.status}>
              {word}
            </T>
          ) : null}
        </View>
        {rec.canDiscard ? (
          <HeaderButton label="Discard walk" onPress={rec.discard}>
            <Trash2 size={22} color={colors.miss} strokeWidth={2} />
          </HeaderButton>
        ) : null}
        <HeaderButton label={showMap ? 'Hide map' : 'Show map'} onPress={rec.toggleMap}>
          <MapIcon size={23} color={showMap ? colors.ink : colors.ink3} strokeWidth={1.9} />
        </HeaderButton>
      </View>
      {notice ? <Strip notice={notice} onPress={act} /> : null}
    </View>
  );

  return (
    <View style={{ flex: 1, flexDirection: showMap && isWide ? 'row' : 'column', backgroundColor: surfaces.canvas }}>
      {showMap ? (
        <View style={styles.map}>
          <WalkMap
            points={rec.route}
            current={rec.current}
            followCurrent={!rec.finishing}
            showWaitingLabel={false}
            onMapUnavailable={rec.setMapUnavailable}
            around={around}
            past={past}
            creditAbove={SPACE.sm + (isWide ? insets.bottom : OVERLAP)}
            style={StyleSheet.absoluteFill}
          />
          <Fade height={insets.top + FADE} width={width} />
          {top}
        </View>
      ) : (
        <>
          {top}
          {/* Without a map the two figures that matter take its place. */}
          <View style={styles.middle}>{isReady ? null : big(true)}</View>
        </>
      )}

      <View
        style={[
          styles.panel,
          {
            backgroundColor: surfaces.canvas,
            paddingTop: showMap ? (isSmall ? SPACE.md : 18) : SPACE.sm,
            paddingBottom: Math.max(isSmall ? SPACE.lg : SPACE.xxl, insets.bottom + SPACE.md),
          },
          showMap && (isWide ? { width: panelWidth, justifyContent: 'center', paddingTop: insets.top + SPACE.lg } : styles.sheet),
          // Very large text on a low screen scrolls; the buttons under it always stay.
          showMap && !isWide && { maxHeight: Math.round(height * 0.78) },
        ]}
      >
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={styles.figures}>
          {isReady ? (
            <View style={styles.ready}>
              <T accessibilityRole="header" accessibilityLiveRegion="polite" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.15} style={styles.title}>
                {rec.hasFix ? 'Ready' : 'Looking for GPS'}
              </T>
              <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.sub}>
                {rec.hasFix ? 'Time starts when you press Start' : 'It works best under open sky'}
              </T>
            </View>
          ) : (
            <>
              {showMap ? big(false) : null}
              <StepsTank
                steps={formatWalkSteps(figures.steps, figures.distanceM, counted)}
                word={isEstimate ? 'from your distance' : goalWord(daySteps, goal)}
                level={isEstimate ? 0 : againstGoal(daySteps, goal).level}
                small={isSmall}
              />
              <Tiles facts={tiles} ends="right" inset={false} />
            </>
          )}
          <AutoPause value={rec.autoPause} onChange={rec.setAutoPause} />
        </ScrollView>
        {isReady ? (
          <StartButtons isReady={rec.hasFix} isStarting={rec.starting} offersNoGps={rec.offersNoGps} onStart={rec.start} small={isSmall} />
        ) : (
          <WalkButtons isPaused={isPaused} isFinishing={rec.finishing} onPause={rec.togglePause} onFinish={rec.finish} small={isSmall} />
        )}
      </View>
    </View>
  );
}

function HeaderButton({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.icon, { opacity: pressed ? 0.6 : 1 }]}>
      {children}
    </Pressable>
  );
}

/** The header's ground, so that its words can be read on any street. */
function Fade({ width, height }: { width: number; height: number }) {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={styles.fade}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="walkFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.3" stopColor={colors.canvas} stopOpacity={1} />
            <Stop offset="1" stopColor={colors.canvas} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#walkFade)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1, minHeight: 150 },
  top: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.sm, gap: SPACE.sm },
  over: { position: 'absolute', left: 0, right: 0, top: 0 },
  header: { height: HEADER, flexDirection: 'row', alignItems: 'center', marginHorizontal: -SPACE.sm },
  space: { flex: 1 },
  word: { ...StyleSheet.absoluteFillObject, left: 2 * HEADER, right: 2 * HEADER, alignItems: 'center', justifyContent: 'center' },
  status: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  icon: { width: HEADER, height: HEADER, alignItems: 'center', justifyContent: 'center' },
  fade: { position: 'absolute', left: 0, top: 0 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  panel: { paddingHorizontal: SPACE.lg },
  sheet: { marginTop: -OVERLAP, borderTopLeftRadius: RADIUS.ribbon, borderTopRightRadius: RADIUS.ribbon },
  figures: { flexGrow: 0, flexShrink: 1 },
  ready: { paddingHorizontal: 6, paddingBottom: SPACE.xs },
  title: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.68 },
  sub: { fontSize: 16, lineHeight: 22 },
});
