import type { LucideIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { T } from '../../components/ui';
import { RADIUS, SPACE } from '../../lib/tokens';
import { CALL } from './look';

/** One round button of a call. `on` fills it, as mute and speaker do. */
export function CallKey({
  icon: Icon,
  label,
  caption,
  onPress,
  size = 60,
  on = false,
  fill,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  /** Shown under the button. */
  caption?: string;
  onPress: () => void;
  size?: number;
  on?: boolean;
  fill?: string;
  disabled?: boolean;
}) {
  return (
    <View style={{ alignItems: 'center', gap: SPACE.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: on, disabled }}
        disabled={disabled}
        onPress={onPress}
        hitSlop={6}
        style={({ pressed }) => ({
          width: size,
          height: size,
          borderRadius: RADIUS.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: fill ?? (on ? CALL.keyOn : CALL.key),
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        })}
      >
        <Icon size={Math.round(size * 0.42)} color={on && !fill ? CALL.inkOn : CALL.ink} strokeWidth={2} />
      </Pressable>
      {caption ? (
        <T variant="caption" color={CALL.ink2} maxFontSizeMultiplier={1.3} importantForAccessibility="no" accessibilityElementsHidden>
          {caption}
        </T>
      ) : null}
    </View>
  );
}
