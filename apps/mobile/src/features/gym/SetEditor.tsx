/** The set in front: its weight, its repetitions and how hard it was. Steps and typing go into the same edits. */
import type { WeightUnit } from '@progress-graph/core';
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Badge } from '../../components/Badge';
import { T } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { glide } from '../../lib/motion';
import { useTheme } from '../../lib/theme';
import { mix } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { parseDecimal } from './draft';
import { EFFORTS, pickEffort, stepReps, stepWeight, typedReps, typedWeight } from './trainingSteps';
import type { Place } from './trainingSteps';
import type { TodayWorkout } from './useTodayWorkout';
import { matchPrevious, prefill } from './workoutClock';

export function SetEditor({
  place: { block, index, set },
  workout: { previous, weightOf, edit, setTyping },
  tint,
  unit,
  small,
}: {
  place: Place;
  workout: TodayWorkout;
  tint: Tint;
  unit: WeightUnit;
  small: boolean;
}) {
  const { weight, reps } = set.done ? set : prefill(matchPrevious(block, previous), index, weightOf);
  const typing = (on: boolean) => setTyping(on ? set.key : null);
  const fill = { backgroundColor: mix(tint.stage, tint.tone, 0.13) };
  return (
    <View style={styles.editor}>
      <Stepper
        name="weight"
        label={`Weight in ${unit}`}
        under={block.equipment === 'bodyweight' ? `${unit} added` : unit}
        value={weight}
        clean={typedWeight}
        tint={tint}
        small={small}
        style={[styles.first, fill]}
        onStep={(way) => edit(set.key, { weight: stepWeight(weight, way, unit) })}
        onType={(typed) => edit(set.key, { weight: typed })}
        onTyping={typing}
      />
      <Stepper
        name="reps"
        label="Reps"
        under="reps"
        value={reps}
        clean={typedReps}
        whole
        tint={tint}
        small={small}
        style={fill}
        onStep={(way) => edit(set.key, { reps: stepReps(reps, way) })}
        onType={(typed) => edit(set.key, { reps: typed })}
        onTyping={typing}
      />
      <Efforts value={set.rpe} tint={tint} small={small} onPick={(rpe) => edit(set.key, { rpe })} />
    </View>
  );
}

const SIGN = { less: 'M5 12h14', more: 'M5 12h14M12 5v14' } as const;
const figureSize = (text: string, small: boolean) => Math.round((text.length <= 4 ? 64 : text.length <= 5 ? 54 : text.length <= 6 ? 46 : 38) * (small ? 0.8 : 1));

function Stepper({
  name,
  label,
  under,
  value,
  clean,
  whole = false,
  tint,
  small,
  style,
  onStep,
  onType,
  onTyping,
}: {
  name: string;
  /** Of the number itself, read out. */
  label: string;
  under: string;
  /** Empty when nothing is known yet. */
  value: string;
  clean: (text: string) => string;
  whole?: boolean;
  tint: Tint;
  small: boolean;
  style: object;
  onStep: (way: 1 | -1) => void;
  onType: (text: string) => void;
  onTyping: (on: boolean) => void;
}) {
  const { colors, mode } = useTheme();
  /** As typed while the field has the keyboard, so an emptied field stays empty. */
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? value;
  const size = figureSize(shown, small);
  const button = (way: 1 | -1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${way < 0 ? 'Less' : 'More'} ${name}`}
      onPress={() => {
        haptics.select();
        // A step while typing counts from what is typed, and the field shows it.
        setTyped(null);
        onStep(way);
      }}
      android_ripple={{ color: tint.soft }}
      style={styles.sign}
    >
      <Svg width={34} height={34} viewBox="0 0 24 24">
        <Path d={way < 0 ? SIGN.less : SIGN.more} fill="none" stroke={tint.tone} strokeWidth={2.6} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
  return (
    <View style={[styles.stepper, small ? styles.smallStepper : styles.tallStepper, style]}>
      {button(-1)}
      <View style={styles.number}>
        <TextInput
          accessibilityLabel={label}
          value={shown}
          placeholder="0"
          placeholderTextColor={tint.onSoft}
          keyboardType={whole ? 'number-pad' : 'decimal-pad'}
          keyboardAppearance={mode}
          returnKeyType="done"
          allowFontScaling={false}
          selectTextOnFocus
          selectionColor={tint.soft}
          cursorColor={tint.tone}
          onFocus={() => {
            setTyped(value);
            onTyping(true);
          }}
          onChangeText={(text) => {
            const kept = clean(text);
            setTyped(kept);
            onType(kept);
          }}
          onBlur={() => {
            setTyped(null);
            onTyping(false);
          }}
          style={[styles.input, { color: colors.ink, fontSize: size, height: small ? 54 : 68 }]}
        />
        <T maxFontSizeMultiplier={1.1} color={tint.tone} style={styles.under}>
          {under}
        </T>
      </View>
      {button(1)}
    </View>
  );
}

function Efforts({ value, tint, small, onPick }: { value: string; tint: Tint; small: boolean; onPick: (rpe: string) => void }) {
  const { width } = useWindowDimensions();
  const cell = Math.min(50, Math.floor((width - 2 * SPACE.lg - 28 - 44) / EFFORTS.length));
  const held = parseDecimal(value);
  const shown = held === null ? null : Math.floor(held);
  /** An effort below the ones to tap, from a workout that was edited in the list. */
  const other = shown !== null && !EFFORTS.some((effort) => effort === shown);
  const pick = (effort: number, half: boolean) => {
    haptics.select();
    onPick(pickEffort(value, effort, half));
  };
  return (
    <View
      accessibilityLabel="Rate of perceived exertion"
      style={[styles.efforts, { height: small ? 56 : 62, backgroundColor: mix(tint.stage, tint.tone, 0.13) }]}
    >
      <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={tint.tone} style={styles.rpe}>
        {other ? `RPE ${value}` : 'RPE'}
      </T>
      {EFFORTS.map((effort) => (
        <Effort
          key={effort}
          label={shown === effort ? value : String(effort)}
          effort={effort}
          on={shown === effort}
          width={cell}
          tint={tint}
          onPick={pick}
        />
      ))}
    </View>
  );
}

function Effort({ label, effort, on, width, tint, onPick }: { label: string; effort: number; on: boolean; width: number; tint: Tint; onPick: (effort: number, half: boolean) => void }) {
  const { colors } = useTheme();
  const [chosen] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => glide(chosen, on ? 1 : 0), [chosen, on]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`RPE ${label}`}
      accessibilityHint={effort < 10 ? 'Hold for a half more' : undefined}
      accessibilityState={{ selected: on }}
      onPress={() => onPick(effort, false)}
      onLongPress={() => onPick(effort, true)}
      style={[styles.effort, { width }]}
    >
      <Animated.View
        style={[
          styles.effortShape,
          {
            left: (width - 46) / 2,
            opacity: chosen,
            transform: [
              { scale: chosen.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
              { rotate: chosen.interpolate({ inputRange: [0, 1], outputRange: ['-60deg', '0deg'] }) },
            ],
          },
        ]}
      >
        <Badge shape="clover" size={46} fill={tint.tone} ink={tint.onTone} />
      </Animated.View>
      <T allowFontScaling={false} color={on ? tint.onTone : colors.ink} style={[styles.effortLabel, label.length > 2 && styles.half]}>
        {label}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  editor: { flexGrow: 1, gap: SPACE.xs },
  stepper: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.sm, overflow: 'hidden' },
  tallStepper: { minHeight: 96, maxHeight: 128 },
  smallStepper: { minHeight: 76, maxHeight: 100 },
  first: { borderTopLeftRadius: RADIUS.ribbon, borderTopRightRadius: RADIUS.ribbon },
  sign: { width: 84, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  number: { flex: 1, alignItems: 'center' },
  input: { alignSelf: 'stretch', padding: 0, textAlign: 'center', fontWeight: '700', letterSpacing: -1.5, includeFontPadding: false, fontVariant: ['tabular-nums'] },
  under: { fontSize: 16, lineHeight: 20, fontWeight: '500' },
  efforts: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACE.xl,
    paddingRight: SPACE.sm,
    borderRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  rpe: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  effort: { height: 56, alignItems: 'center', justifyContent: 'center' },
  effortShape: { position: 'absolute', top: 5 },
  effortLabel: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  half: { fontSize: 15, lineHeight: 20 },
});
