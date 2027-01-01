/** What stands around a graph: the card with its big number, the ranges, and the Ghost switch. */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';
import { T } from '../ui';

/** The width of a card, 16 from both edges of the screen: what `cardBox` needs. */
export function useCardWidth(): number {
  const insets = useSafeAreaInsets();
  return useWindowDimensions().width - insets.left - insets.right - 2 * SPACE.lg;
}

const figureSize = (text: string) => (text.length <= 4 ? 64 : text.length <= 5 ? 60 : text.length <= 6 ? 52 : 42);

/**
 * The card of one graph. `children` is a `LineGraph` or `BarGraph` in its coordinates; a `height` of
 * 436 goes with `cardBox(width)`, 372 without ranges with `{ top: 124, bottom: 328 }`. The corners
 * under it stay small, for the tiles that follow 3 below.
 */
export function GraphCard({
  label,
  stage,
  tone,
  figure,
  unit,
  beside,
  height = 436,
  ranges,
  action,
  children,
}: {
  /** What the card is, read out, such as "Strength graph". */
  label: string;
  stage: string;
  tone: string;
  /** The big number, its unit, and what changed. */
  figure: string;
  unit: string;
  beside: string;
  height?: number;
  /** A `RangeRow`. */
  ranges?: ReactNode;
  /** At the right of the ranges, such as a `GhostButton`. */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityLabel={label} style={[styles.card, { height, backgroundColor: stage }]}>
      {children}
      <View pointerEvents="none" style={styles.headline}>
        <Figure size={figureSize(figure)}>{figure}</Figure>
        <View style={styles.words}>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} color={colors.ink} style={styles.unit}>
            {unit}
          </T>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} color={tone} style={styles.beside}>
            {beside}
          </T>
        </View>
      </View>
      {ranges || action ? (
        <View style={styles.controls}>
          {ranges ?? <View />}
          {action}
        </View>
      ) : null}
    </View>
  );
}

/** A big number, set tight. It does not grow with the phone's text. */
export function Figure({ size, children }: { size: number; children: string }) {
  const { colors } = useTheme();
  const face: TextStyle = { fontSize: size, lineHeight: Math.round(size * 1.1), letterSpacing: -0.045 * size, color: colors.ink };
  return (
    <Text allowFontScaling={false} style={[styles.figure, face]}>
      {children}
    </Text>
  );
}

/** Ranges as words, with a short line under the chosen one. */
export function RangeRow<Value extends string>({
  options,
  value,
  onChange,
  color,
  quiet,
}: {
  options: ReadonlyArray<{ value: Value; label: string; spoken: string }>;
  value: Value;
  onChange: (value: Value) => void;
  /** The short line. */
  color: string;
  /** The words not chosen, where the theme's gray is too pale: `quietOn(stage, colors)`. */
  quiet?: string;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={styles.ranges}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.spoken}
            accessibilityState={{ checked: on }}
            onPress={() => {
              haptics.select();
              onChange(option.value);
            }}
            style={styles.range}
          >
            <T maxFontSizeMultiplier={1.2} color={on ? colors.ink : (quiet ?? colors.ink2)} style={[styles.small14, { fontWeight: on ? '700' : '500' }]}>
              {option.label}
            </T>
            <View style={[styles.mark, { backgroundColor: on ? color : 'transparent' }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** Turns the ghost on and off. `ready` is false while there is no period before to compare with. */
export function GhostButton({ on, ready, onPress }: { on: boolean; ready: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const ink = on ? colors.canvas : colors.ink;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Ghost"
      accessibilityHint="Compares you with the days before"
      accessibilityState={{ checked: on, disabled: !ready }}
      disabled={!ready}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      hitSlop={6}
      style={[
        styles.ghost,
        { borderColor: on ? colors.ink : colors.ink3, backgroundColor: on ? colors.ink : 'transparent', opacity: ready ? 1 : 0.45 },
      ]}
    >
      <Svg width={18} height={6}>
        <Path d="M2 3H16" stroke={ink} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="0.5 4.5" />
      </Svg>
      <T maxFontSizeMultiplier={1.2} color={ink} style={[styles.small14, styles.medium]}>
        Ghost
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: SPACE.lg,
    overflow: 'hidden',
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
  },
  headline: { position: 'absolute', left: GUTTER, right: SPACE.md, top: 16, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  figure: { fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false },
  words: { flexShrink: 1 },
  unit: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  beside: { fontSize: 17, lineHeight: 24, fontWeight: '500' },
  controls: { position: 'absolute', left: SPACE.sm, right: SPACE.lg, bottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  small14: { fontSize: 14, lineHeight: 20 },
  medium: { fontWeight: '500' },
  ranges: { flexDirection: 'row' },
  range: { minWidth: 48, height: 48, paddingHorizontal: SPACE.md, alignItems: 'center', justifyContent: 'center', gap: SPACE.xs },
  mark: { width: 16, height: 3, borderRadius: RADIUS.mark },
  ghost: { height: 36, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingLeft: SPACE.md, paddingRight: 14, borderRadius: RADIUS.pill, borderWidth: HAIRLINE },
});
