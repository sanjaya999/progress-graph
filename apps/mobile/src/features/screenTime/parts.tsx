/** The pieces the Screen time views share: bars, app rows, the category strip and stat rows. */
import { ArrowDown, ArrowUp } from 'lucide-react-native';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { ProgressBar, Row, T } from '../../components/ui';
import type { NativeAppInfo } from '../../../modules/screen-time';
import { haptics } from '../../lib/haptics';
import { categoryName, formatDuration } from '../../lib/screenTime';
import type { AppTotal, CategoryTotal } from '../../lib/screenTime';
import { useTheme } from '../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';

/**
 * A row of bars, one per slot, scaled to the largest. Tapping a bar selects it
 * and `describe` names it above the chart; tapping it again clears.
 */
export function UsageBars({
  values,
  ticks,
  describe,
  rest,
  height = 112,
  gap = 3,
  dim,
  target,
  over,
}: {
  values: number[];
  /** Axis labels under chosen slots, e.g. `{ 0: '00', 6: '06' }`. */
  ticks: Record<number, string>;
  describe: (index: number) => string;
  /** Shown while nothing is selected. */
  rest: string;
  height?: number;
  gap?: number;
  /** Slots drawn muted, such as days with no record. */
  dim?: (index: number) => boolean;
  /** A line across the chart at the daily limit, in the values' unit. */
  target?: number | null;
  /** Slots past the limit, drawn in the miss color. */
  over?: (index: number) => boolean;
}) {
  const { colors, surfaces } = useTheme();
  const [selected, setSelected] = useState<number | null>(null);
  const max = Math.max(...values, target ?? 0, 1);
  return (
    <View style={{ paddingHorizontal: GUTTER }}>
      <T variant="label" numberOfLines={1} style={{ marginBottom: SPACE.sm }}>
        {selected === null ? rest : describe(selected)}
      </T>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={rest}
        style={[styles.plot, { height, gap, borderBottomColor: colors.hairline }]}
      >
        {target ? (
          <View
            pointerEvents="none"
            style={[styles.target, { bottom: (target / max) * height, backgroundColor: colors.ink2 }]}
          />
        ) : null}
        {values.map((value, index) => {
          const active = selected === null || selected === index;
          return (
            <Pressable
              key={index}
              accessibilityLabel={describe(index)}
              onPress={() => {
                haptics.select();
                setSelected((current) => (current === index ? null : index));
              }}
              style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}
            >
              <View
                style={{
                  height: value > 0 ? Math.max(3, (value / max) * height) : 3,
                  borderTopLeftRadius: RADIUS.mark,
                  borderTopRightRadius: RADIUS.mark,
                  backgroundColor:
                    value <= 0 || dim?.(index) ? surfaces.sunken : over?.(index) ? colors.miss : surfaces.primary,
                  opacity: active ? 1 : 0.35,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap, marginTop: SPACE.xs }}>
        {values.map((_, index) => (
          <View key={index} style={{ flex: 1, alignItems: 'center', overflow: 'visible' }}>
            {ticks[index] !== undefined ? (
              <T variant="caption" numberOfLines={1} style={{ width: 48, textAlign: 'center', color: colors.ink3 }}>
                {ticks[index]}
              </T>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/** The app's own launcher icon, or its initial while Android has none to give. */
export function AppIcon({ info, label, size = 36 }: { info: NativeAppInfo | undefined; label: string; size?: number }) {
  const { colors, surfaces } = useTheme();
  if (info?.icon) {
    return <Image source={{ uri: info.icon }} fadeDuration={0} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[styles.center, { width: size, height: size, borderRadius: RADIUS.pill, backgroundColor: surfaces.sunken }]}>
      <T style={{ fontSize: size * 0.42, fontWeight: '700' }} color={colors.ink}>
        {(label.trim()[0] ?? '·').toUpperCase()}
      </T>
    </View>
  );
}

/** An app with its time, opens and a bar measured against the top app. */
export function AppRow({
  total,
  info,
  label,
  topMs,
  detail,
  onPress,
}: {
  total: AppTotal;
  info: NativeAppInfo | undefined;
  label: string;
  topMs: number;
  detail?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${formatDuration(total.ms)}`}
      onPress={onPress}
      android_ripple={{ color: colors.hairline }}
      style={styles.appRow}
    >
      <AppIcon info={info} label={label} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
          <T numberOfLines={1} style={{ flexShrink: 1, fontSize: 16 }}>
            {label}
          </T>
          <T variant="strong">{formatDuration(total.ms)}</T>
        </Row>
        <T variant="caption" numberOfLines={1}>
          {detail ?? `${categoryName(info?.category)} · ${total.opens} ${total.opens === 1 ? 'open' : 'opens'}`}
        </T>
        <View style={{ marginTop: SPACE.xs }}>
          <ProgressBar percent={topMs > 0 ? (total.ms / topMs) * 100 : 0} height={4} color={colors.primary} />
        </View>
      </View>
    </Pressable>
  );
}

/** Steps of the primary color, strongest first, so categories read without new hues. */
const STEPS = [1, 0.7, 0.48, 0.32, 0.2];

export function CategoryStrip({ categories }: { categories: CategoryTotal[] }) {
  const { surfaces } = useTheme();
  const shown = categories.filter((category) => category.ms > 0);
  if (!shown.length) return null;
  const opacity = (index: number) => STEPS[Math.min(index, STEPS.length - 1)];
  return (
    <View style={{ paddingHorizontal: GUTTER, gap: SPACE.md }}>
      <View style={[styles.strip]}>
        {shown.map((category, index) => (
          <View key={category.name} style={{ flex: category.ms, backgroundColor: surfaces.primary, opacity: opacity(index) }} />
        ))}
      </View>
      <View style={styles.legend}>
        {shown.map((category, index) => (
          <Row key={category.name} style={{ width: '50%', gap: SPACE.sm, paddingRight: SPACE.md }}>
            <View style={[styles.swatch, { backgroundColor: surfaces.primary, opacity: opacity(index) }]} />
            <T variant="label" muted={false} numberOfLines={1} style={{ flex: 1 }}>
              {category.name}
            </T>
            <T variant="label">{formatDuration(category.ms)}</T>
          </Row>
        ))}
      </View>
    </View>
  );
}

/** Up to three figures side by side, split by hairlines. */
export function Stats({ items }: { items: Array<{ label: string; value: string }> }) {
  const { colors } = useTheme();
  return (
    <Row style={{ paddingHorizontal: GUTTER }}>
      {items.map((item, index) => (
        <View
          key={item.label}
          style={[
            { flex: 1, gap: 2 },
            index > 0 && { borderLeftWidth: HAIRLINE, borderLeftColor: colors.hairline, paddingLeft: SPACE.lg },
          ]}
        >
          <T variant="heading" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {item.value}
          </T>
          <T variant="caption">{item.label}</T>
        </View>
      ))}
    </Row>
  );
}

/** More time on the phone is the declining direction, so it takes the miss color. */
export function DeltaPill({ deltaMs, against }: { deltaMs: number; against: string }) {
  const { colors } = useTheme();
  const steady = Math.abs(deltaMs) < 60_000;
  const color = steady ? colors.ink2 : deltaMs > 0 ? colors.miss : colors.done;
  const Arrow = deltaMs > 0 ? ArrowUp : ArrowDown;
  return (
    <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
      <Row style={[styles.pill, { borderColor: colors.hairline }]}>
        {steady ? null : <Arrow size={14} color={color} strokeWidth={2.4} />}
        <T variant="label" color={color} style={{ fontWeight: '700' }}>
          {steady ? 'Same' : formatDuration(Math.abs(deltaMs))}
        </T>
      </Row>
      <T variant="label">{against}</T>
    </Row>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  // Solid: Android draws a one-sided dashed border solid anyway.
  target: { position: 'absolute', left: 0, right: 0, height: 1.5, zIndex: 1 },
  plot: { flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: HAIRLINE },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.lg, paddingHorizontal: GUTTER, paddingVertical: SPACE.md },
  strip: { flexDirection: 'row', height: 12, gap: 2, borderRadius: RADIUS.pill, overflow: 'hidden' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', rowGap: SPACE.sm },
  swatch: { width: 10, height: 10, borderRadius: RADIUS.mark },
  pill: { gap: SPACE.xs, borderWidth: HAIRLINE, borderRadius: RADIUS.pill, paddingHorizontal: SPACE.md, paddingVertical: SPACE.xs },
});
