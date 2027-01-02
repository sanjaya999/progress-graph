/** The one thing to press next, in the split's color. */
import type { StyleProp, ViewStyle } from 'react-native';
import { Pressable, StyleSheet } from 'react-native';

import { T } from '../../components/ui';
import type { Tint } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';

export function BigButton({
  label,
  onPress,
  tint,
  quiet = false,
  disabled = false,
  height = 72,
  style,
}: {
  label: string;
  onPress: () => void;
  tint: Tint;
  /** On the quiet color, for what should not be pressed by mistake. */
  quiet?: boolean;
  disabled?: boolean;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          height,
          backgroundColor: quiet ? tint.stage : tint.tone,
          opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
        quiet && styles.quiet,
        style,
      ]}
    >
      <T
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        color={quiet ? tint.tone : tint.onTone}
        style={[styles.label, quiet ? styles.small : height > 72 && styles.large]}
      >
        {label}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { borderRadius: RADIUS.sheet, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.lg },
  quiet: { borderRadius: RADIUS.group },
  label: { fontSize: 21, lineHeight: 28, fontWeight: '700' },
  small: { fontSize: 17, lineHeight: 23 },
  large: { fontSize: 24, lineHeight: 32 },
});
