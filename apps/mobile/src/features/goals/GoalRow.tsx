/** The line every goal has, on Today and in Plans: its badge, its name with a small second line, and room at the right. */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { SPACE } from '../../lib/tokens';

export function GoalRow({
  badge,
  title,
  sub,
  muted = false,
  label,
  hint,
  expanded,
  onPress,
  right,
}: {
  badge: ReactNode;
  title: string;
  /** Empty for none. */
  sub: string;
  muted?: boolean;
  /** What a press on the line does, read out. */
  label: string;
  hint?: string;
  /** Whether what the line opens is open; left out when it opens nothing. */
  expanded?: boolean;
  onPress: () => void;
  right?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={expanded === undefined ? undefined : { expanded }}
        onPress={onPress}
        android_ripple={{ color: colors.hairline }}
        style={styles.press}
      >
        {badge}
        <View style={styles.words}>
          <T numberOfLines={2} color={muted ? colors.ink2 : colors.ink} style={styles.title}>
            {title}
          </T>
          {sub ? (
            <T numberOfLines={1} color={colors.ink2} style={styles.sub}>
              {sub}
            </T>
          ) : null}
        </View>
      </Pressable>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  press: { flex: 1, minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: SPACE.md, paddingRight: SPACE.sm, paddingVertical: 9 },
  words: { flex: 1 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  sub: { fontSize: 14, lineHeight: 19 },
});
