/**
 * Training: one set at a time over the whole screen, then the rest, then the end. It only shows and
 * presses; useTodayWorkout saves. Closing it, going back and leaving the app keep the workout.
 */
import type { WeightUnit } from '@progress-graph/core';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge } from '../../components/Badge';
import { EquipmentIcon } from '../../components/EquipmentIcon';
import { MaterialSymbol } from '../../components/MaterialSymbol';
import { SLIDE_SPRING } from '../../components/SlidingPill';
import { T } from '../../components/ui';
import { BODIES } from '../../lib/body';
import { useBody } from '../../lib/bodyChoice';
import { haptics } from '../../lib/haptics';
import { useKeyboardUp } from '../../lib/hooks';
import { glide, motionOff } from '../../lib/motion';
import { MUSCLE_NAME, bestSide, worksOf, worksTogether } from '../../lib/muscles';
import type { Works } from '../../lib/muscles';
import { useTheme } from '../../lib/theme';
import { mix } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { BigButton } from './BigButton';
import { BodyFigure, bodyHeight, trainedLook } from './BodyFigure';
import type { DraftBlock } from './draft';
import { Tick, doneIn } from './MachineRows';
import { useNow } from './RestBar';
import { SetEditor } from './SetEditor';
import { volumeText, weightText } from './shared';
import { entryOf, minutesOf, nextPlace, placeOf } from './trainingSteps';
import type { Place } from './trainingSteps';
import type { TodayWorkout } from './useTodayWorkout';
import { REST_STEP_MS, formatClock, loadText } from './workoutClock';
import type { RestPeriod } from './workoutClock';

/** Where training stands; the page keeps it, so a tap on a machine can open it there. */
export interface TrainingState {
  open: boolean;
  /** The set that was gone to; null follows the workout. */
  at: string | null;
  /** Looking at a set while the rest runs. */
  peek: boolean;
}

/** With less room than this under the status bar, everything takes less. */
const ROOMY = 690;
const REST_BADGE = 252;
const MARGIN = SPACE.lg;

export function Training({
  workout,
  tint,
  unit,
  resting,
  state,
  onState,
}: {
  workout: TodayWorkout;
  tint: Tint;
  unit: WeightUnit;
  resting: boolean;
  state: TrainingState;
  onState: (next: TrainingState) => void;
}) {
  const { height } = useWindowDimensions();
  const { open } = state;
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  // From under the screen and back. It stays until it is out of sight.
  const [down] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (motionOff()) {
      down.setValue(open ? 0 : 1);
      if (!open) setMounted(false);
      return;
    }
    const animation = Animated.spring(down, { ...SLIDE_SPRING, toValue: open ? 0 : 1, restDisplacementThreshold: 0.002, restSpeedThreshold: 0.02 });
    animation.start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
    return () => animation.stop();
  }, [down, open]);

  const { settle } = workout;
  const close = useCallback(() => {
    Keyboard.dismiss();
    settle();
    onState({ open: false, at: null, peek: false });
  }, [settle, onState]);

  if (!mounted) return null;
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Animated.View style={[styles.sheet, { backgroundColor: tint.stage, transform: [{ translateY: down.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) }] }]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
          <Stage workout={workout} tint={tint} unit={unit} resting={resting} state={state} onState={onState} onClose={close} />
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

function Stage({
  workout,
  tint,
  unit,
  resting,
  state: { at, peek },
  onState,
  onClose,
}: {
  workout: TodayWorkout;
  tint: Tint;
  unit: WeightUnit;
  resting: boolean;
  state: TrainingState;
  onState: (next: TrainingState) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const typing = useKeyboardUp();
  // Back puts the keyboard away but leaves the field chosen, and what was typed would wait for ever.
  useEffect(() => {
    if (!typing) Keyboard.dismiss();
  }, [typing]);
  const { blocks, rest, next, settle, toggle } = workout;
  const [height, setHeight] = useState(0);
  const room = height - insets.top - insets.bottom;
  const roomy = room >= ROOMY;

  const place = useMemo(() => placeOf(blocks, at) ?? nextPlace(blocks, rest?.setKey ?? ''), [blocks, at, rest?.setKey]);
  const view = !place ? 'won' : resting && !peek && !at ? 'rest' : 'set';

  const go = useCallback(
    (setKey: string) => {
      haptics.select();
      Keyboard.dismiss();
      settle();
      onState({ open: true, at: setKey, peek: true });
    },
    [settle, onState],
  );
  const press = (now: Place) => {
    Keyboard.dismiss();
    const result = toggle(now.block.key, now.set.key);
    // On to the next one, or the same one once more.
    if (result) onState({ open: true, at: result.did === 'undone' ? result.setKey : null, peek: result.did === 'undone' });
  };
  const end = () => {
    // Without a set there is nothing to end.
    if (workout.done > 0) workout.end();
    onClose();
  };

  return (
    <View
      onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
      style={[styles.fill, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: typing ? SPACE.sm : Math.max(insets.bottom + SPACE.md, roomy ? 28 : SPACE.lg) }]}
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to Gym" onPress={onClose} style={styles.corner}>
          <MaterialSymbol name="expandMore" color={colors.ink} size={30} />
        </Pressable>
        <HeaderTime workout={workout} rest={resting && view === 'set' ? rest : null} done={view === 'won'} />
        <Pressable accessibilityRole="button" accessibilityLabel="End workout" onPress={end} style={styles.corner}>
          <T maxFontSizeMultiplier={1.1} color={tint.tone} style={styles.end}>
            End
          </T>
        </Pressable>
      </View>
      {height === 0 ? null : (
        <>
          {typing ? null : <Pips blocks={blocks} now={place?.block.key ?? null} tint={tint} size={roomy ? 60 : 48} onGo={go} />}
          <Rise step={`${view} ${place?.set.key ?? ''}`}>
            {place && view === 'set' ? (
              <>
                <ScrollView
                  style={styles.fill}
                  contentContainerStyle={styles.middle}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  overScrollMode="never"
                >
                  <SetHead place={place} workout={workout} tint={tint} unit={unit} figure={roomy && !typing} small={!roomy} onGo={go} />
                  <SetEditor key={place.set.key} place={place} workout={workout} tint={tint} unit={unit} small={!roomy} />
                </ScrollView>
                <BigButton label={place.set.done ? 'Undo set' : 'Done'} tint={tint} height={roomy ? 76 : 64} onPress={() => press(place)} style={styles.press} />
              </>
            ) : place && rest ? (
              <>
                <ScrollView style={styles.fill} contentContainerStyle={styles.middle} showsVerticalScrollIndicator={false} overScrollMode="never">
                  <View style={styles.centered}>
                    <SetBadges block={place.block} now={place.set.key} tint={tint} onGo={go} />
                  </View>
                  <View style={styles.rest}>
                    <RestBadge rest={rest} tint={tint} size={Math.max(128, Math.min(REST_BADGE, room - (roomy ? 440 : 392)))} />
                    <View style={styles.adjust}>
                      {([['15 seconds less', '−15', -REST_STEP_MS], ['15 seconds more', '+15', REST_STEP_MS]] as const).map(([label, words, byMs], index) => (
                        <Pressable
                          key={words}
                          accessibilityRole="button"
                          accessibilityLabel={label}
                          onPress={() => {
                            haptics.tap();
                            workout.stepRest({ type: 'adjust', byMs, at: Date.now() });
                          }}
                          style={({ pressed }) => [styles.adjustButton, index ? styles.rightEnd : styles.leftEnd, { backgroundColor: blockOf(tint), opacity: pressed ? 0.7 : 1 }]}
                        >
                          <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.adjustLabel}>
                            {words}
                          </T>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                  {next ? (
                    <View style={[styles.centered, styles.next]}>
                      <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.nextWord}>
                        Next
                      </T>
                      <T numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.nextName}>
                        {`${next.exercise}, ${next.label}`}
                      </T>
                      <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.nextLoad}>
                        {loadText(next, unit)}
                      </T>
                    </View>
                  ) : null}
                </ScrollView>
                <BigButton
                  label="Skip rest"
                  tint={tint}
                  height={roomy ? 76 : 64}
                  onPress={() => {
                    haptics.tap();
                    workout.stepRest({ type: 'skip', at: Date.now() });
                  }}
                  style={styles.press}
                />
              </>
            ) : (
              <>
                <Won workout={workout} tint={tint} unit={unit} room={room - (roomy ? 340 : 300)} />
                <BigButton label="Finish" tint={tint} height={roomy ? 76 : 64} onPress={end} style={styles.press} />
              </>
            )}
          </Rise>
        </>
      )}
    </View>
  );
}

/** The blocks that lie on the split's quiet color. */
export const blockOf = ({ stage, tone }: Tint) => mix(stage, tone, 0.13);

/** Comes up a little whenever `step` changes. */
function Rise({ step, children }: { step: string; children: ReactNode }) {
  const [shown] = useState(() => new Animated.Value(1));
  const before = useRef(step);
  useEffect(() => {
    if (before.current === step) return;
    before.current = step;
    shown.setValue(0);
    return glide(shown, 1);
  }, [shown, step]);
  return (
    <Animated.View style={[styles.fill, { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** How long it has taken, or what is left of the rest while another set is looked at. */
function HeaderTime({ workout: { saved, split, clock, done }, rest, done: won }: { workout: TodayWorkout; rest: RestPeriod | null; done: boolean }) {
  const now = useNow(rest !== null || done > 0);
  const minutes = minutesOf(clock.startedAt, now) ?? saved?.durationMin ?? null;
  const left = rest ? rest.endsAt - now : 0;
  const words = left > 0 ? `Rest ${formatClock(left)}` : !won && done > 0 && minutes !== null ? `${minutes} min` : split;
  return (
    <T numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.time}>
      {words}
    </T>
  );
}

const Pips = memo(function Pips({ blocks, now, tint, size, onGo }: { blocks: readonly DraftBlock[]; now: string | null; tint: Tint; size: number; onGo: (setKey: string) => void }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const gap = 10;
  const row = useRef<ScrollView>(null);
  const index = blocks.findIndex((block) => block.key === now);
  useEffect(() => {
    if (index >= 0) row.current?.scrollTo({ x: Math.max(0, index * (size + gap) + size / 2 + MARGIN - width / 2), animated: !motionOff() });
  }, [index, size, width]);
  return (
    <View style={{ marginTop: size < 60 ? SPACE.xs : SPACE.sm, marginBottom: size < 60 ? SPACE.sm : SPACE.xl }}>
      <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.pips, { gap }]}>
        {blocks.map((block) => {
          const done = doneIn(block);
          const full = done > 0 && done === block.sets.length;
          return (
            <Pressable
              key={block.key}
              accessibilityRole="button"
              accessibilityLabel={`${block.name}, ${done} of ${block.sets.length} sets done`}
              accessibilityState={{ selected: block.key === now }}
              onPress={() => {
                const entry = entryOf(block);
                if (entry) onGo(entry.key);
              }}
            >
              <Badge
                shape={full ? 'sun' : 'clover'}
                size={size}
                {...(full ? { fill: tint.tone, ink: tint.onTone } : { fill: tint.soft, ink: tint.onSoft })}
                ring={block.key === now ? colors.ink : undefined}
                icon={(ink) => (full ? <Tick color={ink} size={Math.round(size * 0.46)} /> : <EquipmentIcon equipment={block.equipment} size={Math.round(size * 0.48)} color={ink} />)}
              />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
});

function SetBadges({ block, now, tint, onGo, children }: { block: DraftBlock; now: string; tint: Tint; onGo: (setKey: string) => void; children?: ReactNode }) {
  const { colors } = useTheme();
  let working = 0;
  return (
    <View style={styles.sets}>
      {block.sets.map((set) => {
        const label = set.warmup ? 'W' : String(++working);
        return (
          <Pressable
            key={set.key}
            accessibilityRole="button"
            accessibilityLabel={`${set.warmup ? 'Warm-up set' : `Set ${label}`}${set.done ? ', done' : ''}`}
            accessibilityState={{ selected: set.key === now }}
            onPress={() => onGo(set.key)}
            style={styles.set}
          >
            <Badge
              shape={set.done ? 'sun' : 'clover'}
              size={44}
              {...(set.done ? { fill: tint.tone, ink: tint.onTone } : { fill: tint.soft, ink: tint.onSoft })}
              ring={set.key === now ? colors.ink : undefined}
              label={label}
              type={18}
            />
          </Pressable>
        );
      })}
      {children}
    </View>
  );
}

/** The machine, what was lifted last time, its sets, and the muscles it works. */
function SetHead({
  place: { block, index, set },
  workout: { lastTime, addSet },
  tint,
  unit,
  figure,
  small,
  onGo,
}: {
  place: Place;
  workout: TodayWorkout;
  tint: Tint;
  unit: WeightUnit;
  figure: boolean;
  small: boolean;
  onGo: (setKey: string) => void;
}) {
  const last = lastTime[block.exerciseId];
  const warmups = block.sets.filter((row) => row.warmup).length;
  const then = set.warmup ? last?.warmups?.[index] : last?.sets[index - warmups];
  const words = !last ? 'First time' : !then ? 'New set' : `Last time ${then.weightKg > 0 ? `${weightText(then.weightKg, unit)} × ${then.reps}` : `${then.reps} reps`}`;
  return (
    <View style={styles.head}>
      <View style={styles.fill}>
        <T accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.1} style={[styles.name, small && styles.smallName]}>
          {block.name}
        </T>
        <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.last}>
          {words}
        </T>
        <View style={{ marginTop: small ? SPACE.sm : 14, marginBottom: small ? SPACE.sm : SPACE.lg }}>
          <SetBadges block={block} now={set.key} tint={tint} onGo={onGo}>
            <Pressable accessibilityRole="button" accessibilityLabel="Add set" onPress={() => addSet(block.exerciseId)} style={({ pressed }) => [styles.add, { opacity: pressed ? 0.5 : 1 }]}>
              <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.addLabel}>
                Add set
              </T>
            </Pressable>
          </SetBadges>
        </View>
      </View>
      {figure ? <WorksFigure exerciseId={block.exerciseId} group={block.muscleGroup} tint={tint} /> : null}
    </View>
  );
}

const sayMuscles = (muscles: Works[0]) => muscles.map((muscle) => MUSCLE_NAME[muscle]).join(', ');

const WorksFigure = memo(function WorksFigure({ exerciseId, group, tint }: { exerciseId: string; group: DraftBlock['muscleGroup']; tint: Tint }) {
  const body = useBody();
  const { works, look } = useMemo(() => {
    const own = worksOf(exerciseId, group);
    return { works: own, look: trainedLook(tint, own) };
  }, [exerciseId, group, tint]);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Works ${sayMuscles(works[0])}`} style={styles.figure}>
      <BodyFigure view={BODIES[body][bestSide(works[0][0])]} width={92} {...look} />
    </View>
  );
});

/** What is left of the rest. Only this redraws as it runs down. */
function RestBadge({ rest, tint, size }: { rest: RestPeriod; tint: Tint; size: number }) {
  const left = Math.max(0, rest.endsAt - useNow(true));
  const clock = formatClock(left);
  return (
    <View accessible accessibilityRole="timer" accessibilityLabel={`Rest, ${clock} left`}>
      <Badge
        shape="clover"
        size={size}
        fill={tint.tone}
        ink={tint.onTone}
        empty={{ fill: tint.soft, ink: tint.onSoft }}
        level={rest.totalMs > 0 ? Math.min(1, left / rest.totalMs) : 0}
        label={clock}
        type={size * 0.3}
      />
    </View>
  );
}

function Won({ workout: { split, blocks, saved, done }, tint, unit, room }: { workout: TodayWorkout; tint: Tint; unit: WeightUnit; room: number }) {
  const body = useBody();
  const { width } = useWindowDimensions();
  const works = useMemo(() => worksTogether(blocks.filter((block) => doneIn(block) > 0)), [blocks]);
  const look = useMemo(() => trainedLook(tint, works), [tint, works]);
  const each = Math.max(64, Math.min(168, (width - 2 * MARGIN - SPACE.md) / 2, room / (bodyHeight(100) / 100)));
  const facts = [
    ['Sets', String(done)],
    ['Time', saved?.durationMin ? `${saved.durationMin} min` : '—'],
    ['Lifted', `${volumeText(saved?.totalVolumeKg ?? 0, unit)} ${unit}`],
  ] as const;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.middle} showsVerticalScrollIndicator={false} overScrollMode="never">
      <View style={styles.won}>
        <T accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.1} style={styles.wonName}>
          {`${split} done`}
        </T>
        <View accessible accessibilityRole="image" accessibilityLabel={`You worked ${sayMuscles(works[0])}`} style={styles.bodies}>
          <BodyFigure view={BODIES[body].front} width={each} {...look} />
          <BodyFigure view={BODIES[body].back} width={each} {...look} />
        </View>
      </View>
      <View style={styles.facts}>
        {facts.map(([name, value], index) => (
          <View key={name} accessible accessibilityLabel={`${name}: ${value}`} style={[styles.fact, { backgroundColor: blockOf(tint) }, index === 0 && styles.leftEnd, index === 2 && styles.rightEnd]}>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.1} style={styles.factValue}>
              {value}
            </T>
            <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.factName}>
              {name}
            </T>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheet: { ...StyleSheet.absoluteFillObject },
  fill: { flex: 1 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACE.sm },
  corner: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  time: { flex: 1, textAlign: 'center', fontSize: 17, lineHeight: 23, fontWeight: '700' },
  end: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  pips: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: MARGIN },
  middle: { flexGrow: 1, paddingHorizontal: MARGIN },
  press: { marginHorizontal: MARGIN, marginTop: SPACE.md },
  head: { flexDirection: 'row', gap: SPACE.sm },
  name: { marginHorizontal: SPACE.xs, fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.7 },
  smallName: { fontSize: 28, lineHeight: 34 },
  last: { marginHorizontal: SPACE.xs, marginTop: 2, fontSize: 17, lineHeight: 24, fontWeight: '500' },
  sets: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SPACE.xs },
  set: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  add: { height: 48, paddingHorizontal: 10, justifyContent: 'center' },
  addLabel: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  figure: { marginTop: -6, marginRight: SPACE.xs, marginBottom: SPACE.md },
  centered: { alignItems: 'center' },
  rest: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.xl, paddingVertical: SPACE.sm },
  adjust: { flexDirection: 'row', gap: SPACE.sm },
  adjustButton: { width: 96, height: 60, borderRadius: RADIUS.sm, alignItems: 'center', justifyContent: 'center' },
  adjustLabel: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  leftEnd: { borderTopLeftRadius: RADIUS.group, borderBottomLeftRadius: RADIUS.group },
  rightEnd: { borderTopRightRadius: RADIUS.group, borderBottomRightRadius: RADIUS.group },
  next: { paddingBottom: SPACE.sm },
  nextWord: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  nextName: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  nextLoad: { fontSize: 17, lineHeight: 24 },
  won: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.xl, paddingVertical: SPACE.sm },
  wonName: { fontSize: 40, lineHeight: 46, fontWeight: '700', letterSpacing: -0.8 },
  bodies: { flexDirection: 'row', gap: SPACE.md },
  facts: { flexDirection: 'row', gap: SPACE.xs, paddingBottom: SPACE.sm },
  fact: { flex: 1, borderRadius: RADIUS.sm, paddingHorizontal: 14, paddingVertical: 14 },
  factValue: { fontSize: 23, lineHeight: 30, fontWeight: '700' },
  factName: { fontSize: 14, lineHeight: 19 },
});
