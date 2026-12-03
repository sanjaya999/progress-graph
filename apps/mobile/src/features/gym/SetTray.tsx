/** The one-handed editor under a set: a native slider, nudge buttons and an exact input for weight and reps. */
import type { WeightUnit } from '@progress-graph/core';
import Slider from '@react-native-community/slider';
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { T } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { parseDecimal } from './draft';

interface Range {
  min: number;
  step: number;
  /** The slider's usual end; it stretches past this for heavier entries. */
  max: number;
  /** The most that can be saved, so nudges and the slider stop here. */
  limit: number;
}

const WEIGHT: Record<WeightUnit, Range> = {
  kg: { min: 0, step: 2.5, max: 250, limit: 2000 },
  lb: { min: 0, step: 5, max: 550, limit: 4400 },
};
const REPS: Range = { min: 1, step: 1, max: 30, limit: 1000 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const asText = (value: number) => String(Math.round(value * 100) / 100);

function sliderEnd(value: number, { max, step, limit }: Range): number {
  if (value <= max) return max;
  const block = step * 20;
  return Math.min(limit, Math.ceil((value + step) / block) * block);
}

function Nudge({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.nudge,
        { borderColor: colors.strong, transform: [{ scale: pressed ? 0.94 : 1 }] },
        pressed && { backgroundColor: colors.sunken },
      ]}
    >
      <T variant="strong" style={styles.digits}>
        {label}
      </T>
    </Pressable>
  );
}

function StepSlider({
  label,
  suffix,
  range,
  value,
  suggestion,
  keyboardType,
  onChange,
}: {
  label: string;
  suffix: string;
  range: Range;
  /** The text stored on the set. */
  value: string;
  /** What ticking an empty set would adopt. */
  suggestion: string;
  keyboardType: 'decimal-pad' | 'number-pad';
  onChange: (value: string) => void;
}) {
  const { colors, mode } = useTheme();
  const ink = mode === 'light' ? '#111111' : '#FFFFFF';
  // Only this control re-renders while dragging; the draft is written on release.
  const [live, setLive] = useState<number | null>(null);
  const sliding = useRef(false);
  const moved = useRef(false);

  const base = parseDecimal(value) ?? parseDecimal(suggestion);
  const position = clamp(base ?? range.min, range.min, range.limit);
  const end = sliderEnd(position, range);

  const nudge = (delta: number) => {
    haptics.tap();
    onChange(asText(clamp((base ?? 0) + delta, range.min, range.limit)));
  };

  return (
    <View style={{ gap: 4 }}>
      <View style={styles.readout}>
        <T variant="label" style={{ flex: 1 }}>
          {label}
        </T>
        <TextInput
          accessibilityLabel={`${label}, type an exact number`}
          keyboardType={keyboardType}
          keyboardAppearance={mode}
          selectionColor={ink}
          cursorColor={ink}
          selectTextOnFocus
          maxLength={7}
          value={live === null ? value : asText(live)}
          placeholder={suggestion || '—'}
          placeholderTextColor={colors.ink3}
          onChangeText={onChange}
          style={[styles.input, { color: ink, borderColor: colors.hairline }]}
        />
        <T variant="caption" style={styles.suffix}>
          {suffix}
        </T>
      </View>
      <View style={styles.controls}>
        <Nudge
          label={`−${range.step}`}
          accessibilityLabel={`${label} down ${range.step}`}
          onPress={() => nudge(-range.step)}
        />
        <Slider
          accessibilityLabel={`${label} slider`}
          style={styles.slider}
          minimumValue={range.min}
          maximumValue={end}
          step={range.step}
          value={position}
          tapToSeek
          thumbTintColor={ink}
          minimumTrackTintColor={ink}
          // Android draws this track translucent, so a darker tint lands near the hairline grey.
          maximumTrackTintColor={Platform.OS === 'android' ? colors.ink2 : colors.hairline}
          onSlidingStart={() => {
            sliding.current = true;
            moved.current = false;
          }}
          onValueChange={(next) => {
            // Screen readers adjust the value without a drag, so there is no release to wait for.
            if (!sliding.current) return onChange(asText(next));
            moved.current = true;
            setLive(next);
          }}
          onSlidingComplete={(next) => {
            sliding.current = false;
            setLive(null);
            // A touch that never moved must not snap an exact typed value to a step.
            if (moved.current) onChange(asText(next));
          }}
        />
        <Nudge
          label={`+${range.step}`}
          accessibilityLabel={`${label} up ${range.step}`}
          onPress={() => nudge(range.step)}
        />
      </View>
    </View>
  );
}

export function SetTray({
  unit,
  weight,
  reps,
  suggestedWeight,
  suggestedReps,
  onWeight,
  onReps,
}: {
  unit: WeightUnit;
  weight: string;
  reps: string;
  suggestedWeight: string;
  suggestedReps: string;
  onWeight: (weight: string) => void;
  onReps: (reps: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.tray, { borderColor: colors.hairline }]}>
      <StepSlider
        label="Weight"
        suffix={unit}
        range={WEIGHT[unit]}
        value={weight}
        suggestion={suggestedWeight}
        keyboardType="decimal-pad"
        onChange={onWeight}
      />
      <StepSlider
        label="Reps"
        suffix="reps"
        range={REPS}
        value={reps}
        suggestion={suggestedReps}
        keyboardType="number-pad"
        onChange={onReps}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tray: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, gap: 10 },
  readout: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  digits: { fontVariant: ['tabular-nums'] },
  input: {
    minWidth: 96,
    height: 40,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 0,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  suffix: { width: 30 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  slider: { flex: 1, height: 44 },
  nudge: { width: 52, height: 44, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
