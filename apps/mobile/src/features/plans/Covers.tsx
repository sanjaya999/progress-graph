/** Collections as covers to slide through: all goals first, a new one at the end. The one in front chooses what the page shows. */
import type { RecordedCheckInStatus, Repeat } from '@progress-graph/core';
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Badge } from '../../components/Badge';
import { MaterialSymbol } from '../../components/MaterialSymbol';
import { T } from '../../components/ui';
import type { ServerGoal } from '../../lib/api';
import { haptics } from '../../lib/haptics';
import { motionOff } from '../../lib/motion';
import { PERIOD_WORD, coverAt, goalCount, goingGoals, progressOf } from '../../lib/plansView';
import { levelOf } from '../../lib/shapes';
import { useTheme, useTint } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';

const WIDTH = 272;
const HEIGHT = 200;
const STEP = WIDTH + SPACE.sm;
const NEW_WIDTH = 78;
const BADGE = 112;

export interface Cover {
  /** Undefined for all goals. */
  id: string | undefined;
  name: string;
  /** Null for the theme's own color. */
  color: string | null;
  /** Its time frame, such as "Day 35 of 95". */
  time: string | null;
}

export interface CoversHandle {
  show: (id: string | undefined) => void;
}

export const Covers = memo(forwardRef<CoversHandle, {
  covers: readonly Cover[];
  goals: readonly ServerGoal[];
  statuses: ReadonlyMap<string, RecordedCheckInStatus>;
  today: string;
  repeat: Repeat;
  front: number;
  onFront: (index: number) => void;
  /** A tap on the collection that is already in front. */
  onOpen: (id: string) => void;
  onNew: () => void;
}>(function Covers({ covers, goals, statuses, today, repeat, front, onFront, onOpen, onNew }, ref) {
  const { colors, surfaces } = useTheme();
  const { width } = useWindowDimensions();
  const row = useRef<ScrollView>(null);
  const slide = useCallback((index: number) => row.current?.scrollTo({ x: index * STEP, animated: !motionOff() }), []);
  useImperativeHandle(ref, () => ({ show: (id) => slide(Math.max(0, covers.findIndex((cover) => cover.id === id))) }), [covers, slide]);

  const count = covers.length;
  const latest = useRef({ front, count, onFront });
  latest.current = { front, count, onFront };
  // One deleted here or on another device: the cover that took its place is in front.
  useEffect(() => {
    if (front >= count) onFront(count - 1);
  }, [front, count, onFront]);

  const places = useMemo(() => Array.from({ length: count }, (_, index) => index * STEP), [count]);
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToOffsets={places}
      decelerationRate="fast"
      disableIntervalMomentum
      overScrollMode="never"
      scrollEventThrottle={16}
      onScroll={({ nativeEvent }) => {
        const now = latest.current;
        const next = coverAt(nativeEvent.contentOffset.x, STEP, now.count);
        if (next !== now.front) now.onFront(next);
      }}
      // The last collection can come to the front, and the new one is then beside it.
      contentContainerStyle={[styles.row, { paddingRight: Math.max(SPACE.lg, width - SPACE.lg - STEP - NEW_WIDTH) }]}
    >
      {covers.map((cover, index) => (
        <CoverCard
          key={cover.id ?? 'all'}
          cover={cover}
          goals={goals}
          statuses={statuses}
          today={today}
          repeat={repeat}
          front={index === front}
          onPress={() => {
            if (index !== front) {
              haptics.select();
              slide(index);
            } else if (cover.id) onOpen(cover.id);
          }}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New collection"
        onPress={onNew}
        style={({ pressed }) => [styles.fresh, { backgroundColor: surfaces.card, opacity: pressed ? 0.6 : 1 }]}
      >
        <MaterialSymbol name="add" color={colors.ink} size={32} />
        <T maxFontSizeMultiplier={1.2} style={styles.new}>
          New
        </T>
      </Pressable>
    </ScrollView>
  );
}));

function CoverCard({
  cover: { id, name, color, time },
  goals,
  statuses,
  today,
  repeat,
  front,
  onPress,
}: {
  cover: Cover;
  goals: readonly ServerGoal[];
  statuses: ReadonlyMap<string, RecordedCheckInStatus>;
  today: string;
  repeat: Repeat;
  front: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const tint = useTint(color);
  const going = useMemo(() => goingGoals(goals, today, id), [goals, today, id]);
  const { done, total } = progressOf(going, statuses, repeat);
  const word = PERIOD_WORD[repeat];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: front }}
      accessibilityLabel={[name, goalCount(going.length), time, total > 0 && `${done} of ${total} ${repeat === 'once' ? 'done' : `done ${word}`}`].filter(Boolean).join(', ')}
      accessibilityHint={!front ? 'Shows its goals' : id ? 'Opens the collection' : undefined}
      onPress={onPress}
      style={({ pressed }) => [styles.cover, { backgroundColor: tint.stage, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      {/* Nothing of this kind here: no score to show. */}
      {total > 0 ? (
        <View style={styles.badge}>
          <Badge
            shape={total > 0 && done === total ? 'sun' : 'clover'}
            size={BADGE}
            fill={tint.tone}
            ink={tint.onTone}
            empty={{ fill: tint.soft, ink: tint.onSoft }}
            level={levelOf(done, total)}
            label={`${done}/${total}`}
            sub={word}
          />
        </View>
      ) : null}
      <View style={styles.words}>
        <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={colors.ink} style={styles.name}>
          {name}
        </T>
        <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.sub}>
          {[goalCount(going.length), time].filter(Boolean).join(' · ')}
        </T>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: SPACE.sm, paddingLeft: SPACE.lg, paddingTop: SPACE.xs },
  cover: { width: WIDTH, height: HEIGHT, borderRadius: RADIUS.ribbon, overflow: 'hidden' },
  badge: { position: 'absolute', right: 14, top: 12 },
  words: { position: 'absolute', left: 20, right: 16, bottom: 18 },
  name: { fontSize: 25, lineHeight: 31, fontWeight: '700', letterSpacing: -0.25 },
  sub: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  fresh: { width: NEW_WIDTH, height: HEIGHT, borderRadius: RADIUS.ribbon, alignItems: 'center', justifyContent: 'center', gap: 6 },
  new: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
});
