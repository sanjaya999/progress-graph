import type { SocialPerson } from '@progress-graph/core';
import { memo, useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { useTheme } from '../../../lib/theme';
import { RADIUS, SPACE } from '../../../lib/tokens';
import { FacePile, firstName } from '../Face';
import { useBubble } from './bubble';

/** The faces of whoever is typing, with three moving dots. */
export const TypingRow = memo(function TypingRow({ people }: { people: SocialPerson[] }) {
  const bubble = useBubble(false);
  return (
    <View accessible accessibilityLabel={`${people.map((person) => firstName(person.name)).join(', ')} typing`} style={styles.row}>
      <FacePile people={people} size={26} max={3} />
      <View style={[styles.bubble, { backgroundColor: bubble.fill }]}>
        <Dots />
      </View>
    </View>
  );
});

const COUNT = 3;
const STAGGER_MS = 130;
const HOP = { stiffness: 260, damping: 2 * Math.sqrt(260), mass: 1, restDisplacementThreshold: 0.04, restSpeedThreshold: 0.2, useNativeDriver: true } as const;

const Dots = memo(function Dots() {
  const { colors } = useTheme();
  const [dots] = useState(() => Array.from({ length: COUNT }, () => new Animated.Value(0)));
  const [hops] = useState(() => dots.map((dot) => dot.interpolate({ inputRange: [0, 1], outputRange: [0, -4] })));
  useEffect(() => {
    const loops = dots.map((dot, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * STAGGER_MS),
          Animated.spring(dot, { ...HOP, toValue: 1 }),
          Animated.spring(dot, { ...HOP, toValue: 0 }),
          Animated.delay((COUNT - index) * STAGGER_MS),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [dots]);
  return (
    <View style={styles.dots}>
      {hops.map((translateY, index) => (
        <Animated.View key={index} style={[styles.dot, { backgroundColor: colors.ink2, transform: [{ translateY }] }]} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingTop: SPACE.sm },
  bubble: { height: 38, paddingHorizontal: 15, justifyContent: 'center', borderRadius: RADIUS.lg + 2, borderBottomLeftRadius: RADIUS.sm - 2 },
  dots: { flexDirection: 'row', gap: 5, paddingTop: 2 },
  dot: { width: 7, height: 7, borderRadius: RADIUS.pill },
});
