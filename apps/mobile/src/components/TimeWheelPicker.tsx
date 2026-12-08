/** Samsung Clock style time picker: snapping hour, minute and AM/PM wheels. */
import { useEffect, useMemo, useRef } from 'react';
import { Animated, PixelRatio, Pressable, Text, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView, TextStyle } from 'react-native';

import { haptics } from '../lib/haptics';
import { parseTime } from '../lib/reminderPlan';
import { useTheme } from '../lib/theme';
import { RADIUS } from '../lib/tokens';
import { PillRow } from './ui';

// A whole number of device pixels, so rows never drift from their snap points.
const ITEM = PixelRatio.roundToNearestPixel(44);
const VISIBLE = 5;
const SIDE = (VISIBLE - 1) / 2;
/** Quiet time after the last scroll event before a wheel counts as stopped. */
const SETTLE_MS = 140;

const pad = (n: number) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 12 }, (_, i) => pad(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));
const PERIODS = ['AM', 'PM'];

const PRESETS = [
  { value: '07:00', label: '7:00 AM' },
  { value: '09:00', label: '9:00 AM' },
  { value: '13:00', label: '1:00 PM' },
  { value: '21:00', label: '9:00 PM' },
];

const DIGITS: TextStyle = { fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'] };

/** One snapping column. `index` is the selected row; `onSelect` reports a new one. */
function Wheel({
  label,
  items,
  index,
  onSelect,
}: {
  label: string;
  items: string[];
  index: number;
  onSelect: (index: number) => void;
}) {
  const { ink } = useTheme().colors;
  const scroller = useRef<ScrollView>(null);
  const scrollY = useRef(new Animated.Value(index * ITEM)).current;
  const initialOffset = useRef({ x: 0, y: index * ITEM }).current;
  const offset = useRef(index * ITEM);
  const selected = useRef(index);
  const emit = useRef(onSelect);
  emit.current = onSelect;
  const dragging = useRef(false);
  const positioned = useRef(false);
  /** Where a programmatic scroll is heading; rows passed on the way are not selections. */
  const target = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const scrollToIndex = (next: number, animated = true) => {
    const y = next * ITEM;
    if (Math.abs(offset.current - y) < 1) {
      target.current = null;
      return;
    }
    target.current = animated ? y : null;
    if (!animated) offset.current = y;
    scroller.current?.scrollTo({ y, animated });
  };

  const select = (next: number) => {
    if (next === selected.current) return;
    selected.current = next;
    haptics.select();
    emit.current(next);
  };

  const settle = () => {
    clearTimeout(timer.current);
    if (dragging.current) return;
    const heading = target.current;
    if (heading !== null) {
      target.current = null;
      // An interrupted animation still has to land on the chosen row.
      if (Math.abs(offset.current - heading) > 1) {
        offset.current = heading;
        scroller.current?.scrollTo({ y: heading, animated: false });
      }
      return;
    }
    const nearest = Math.max(0, Math.min(items.length - 1, Math.round(offset.current / ITEM)));
    if (Math.abs(offset.current - nearest * ITEM) > 1) scrollToIndex(nearest);
    select(nearest);
  };

  const settleSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(settle, SETTLE_MS);
  };

  useEffect(() => {
    selected.current = index;
    if (!dragging.current) scrollToIndex(index);
  }, [index]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const step = (by: number) => {
    const next = Math.max(0, Math.min(items.length - 1, selected.current + by));
    scrollToIndex(next);
    select(next);
  };

  const pick = useRef((_: number) => {});
  pick.current = (next) => {
    scrollToIndex(next);
    select(next);
  };

  // RN 0.76 rebuilds and re-attaches an Animated component's native node whenever its props change,
  // so the rows are built once: a keystroke or wheel stop elsewhere in the sheet no longer rewires 60 rows.
  const snapOffsets = useMemo(() => items.map((_, i) => i * ITEM), [items]);
  const rows = useMemo(
    () =>
      items.map((item, i) => {
        // Fade and shrink by distance from the center row.
        const inputRange = [-2, -1, 0, 1, 2].map((d) => (i + d) * ITEM);
        const opacity = scrollY.interpolate({
          inputRange,
          outputRange: [0.16, 0.38, 1, 0.38, 0.16],
          extrapolate: 'clamp',
        });
        const scale = scrollY.interpolate({
          inputRange,
          outputRange: [0.72, 0.84, 1, 0.84, 0.72],
          extrapolate: 'clamp',
        });
        return (
          <Pressable
            key={item}
            onPress={() => pick.current(i)}
            style={{ height: ITEM, alignItems: 'center', justifyContent: 'center' }}
          >
            <Animated.Text
              maxFontSizeMultiplier={1.2}
              style={[DIGITS, { color: ink, opacity, transform: [{ scale }] }]}
            >
              {item}
            </Animated.Text>
          </Pressable>
        );
      }),
    [items, scrollY, ink],
  );

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: items[index] }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => step(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ width: 72, height: ITEM * VISIBLE }}
    >
      <Animated.ScrollView
        ref={scroller}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        overScrollMode="never"
        decelerationRate="fast"
        // Explicit offsets: Android truncates `snapToInterval` to whole pixels, which adds up over 60 rows.
        snapToOffsets={snapOffsets}
        contentOffset={initialOffset}
        contentContainerStyle={{ paddingVertical: ITEM * SIDE }}
        onContentSizeChange={() => {
          if (positioned.current) return;
          positioned.current = true;
          scroller.current?.scrollTo({ y: selected.current * ITEM, animated: false });
        }}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
          listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
            offset.current = event.nativeEvent.contentOffset.y;
            if (!dragging.current) settleSoon();
          },
        })}
        onScrollBeginDrag={() => {
          dragging.current = true;
          target.current = null;
          clearTimeout(timer.current);
        }}
        onScrollEndDrag={() => {
          dragging.current = false;
          settleSoon();
        }}
        onMomentumScrollEnd={() => {
          dragging.current = false;
          settle();
        }}
      >
        {rows}
      </Animated.ScrollView>
    </View>
  );
}

/** Reads and reports 24-hour "HH:MM", shown as a 12-hour clock. */
export function TimeWheelPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { colors, surfaces } = useTheme();
  const { hour, minute } = parseTime(value) ?? { hour: 8, minute: 0 };
  const hourIndex = (hour + 11) % 12;
  const periodIndex = hour < 12 ? 0 : 1;

  // Two wheels can stop before the parent re-renders; each builds on the other's result.
  const parts = useRef({ hourIndex, minute, periodIndex });
  parts.current = { hourIndex, minute, periodIndex };
  const change = (patch: Partial<typeof parts.current>) => {
    const next = { ...parts.current, ...patch };
    parts.current = next;
    // Row 0 is "01" and row 11 is "12", which counts as zero hours past AM or PM.
    onChange(`${pad(((next.hourIndex + 1) % 12) + next.periodIndex * 12)}:${pad(next.minute)}`);
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: ITEM * SIDE,
            height: ITEM,
            borderRadius: RADIUS.md,
            backgroundColor: surfaces.sunken,
          }}
        />
        <Wheel label="Hour" items={HOURS} index={hourIndex} onSelect={(i) => change({ hourIndex: i })} />
        <Text
          importantForAccessibility="no"
          accessibilityElementsHidden
          maxFontSizeMultiplier={1.2}
          style={[DIGITS, { color: colors.ink, width: 16, textAlign: 'center' }]}
        >
          :
        </Text>
        <Wheel label="Minute" items={MINUTES} index={minute} onSelect={(i) => change({ minute: i })} />
        <View style={{ width: 16 }} />
        <Wheel label="AM or PM" items={PERIODS} index={periodIndex} onSelect={(i) => change({ periodIndex: i })} />
      </View>
      <PillRow options={PRESETS} value={value} onChange={onChange} inset={0} />
    </View>
  );
}
