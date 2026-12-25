import { QUICK_REACTIONS, withSkinTone } from '@progress-graph/core';
import { SmilePlus } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { IconButton } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { useTheme } from '../../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { rememberEmoji, useSkinTone } from './prefs';

const CELL = 44;

/** The six common reactions, and a button for the full picker. */
export function QuickReactions({
  onPick,
  onMore,
  selected = [],
}: {
  onPick: (emoji: string) => void;
  onMore: () => void;
  /** This account's reactions on the message, in any skin tone. */
  selected?: readonly string[];
}) {
  const { colors, surfaces } = useTheme();
  const tone = useSkinTone();
  const mine = selected.map((emoji) => withSkinTone(emoji, 0));
  return (
    <View style={[styles.bar, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}>
      {QUICK_REACTIONS.map((plain) => {
        const on = mine.includes(plain);
        // Send back exactly what was sent before, so pressing it again takes it off.
        const emoji = on ? selected[mine.indexOf(plain)] : withSkinTone(plain, tone);
        return (
          <Pressable
            key={plain}
            accessibilityRole="button"
            accessibilityLabel={emoji}
            accessibilityState={{ selected: on }}
            onPress={() => {
              haptics.tap();
              if (!on) void rememberEmoji(emoji);
              onPick(emoji);
            }}
            style={({ pressed }) => [
              styles.cell,
              on && { backgroundColor: surfaces.sunken },
              { transform: [{ scale: pressed ? 0.9 : 1 }] },
            ]}
          >
            <Text allowFontScaling={false} style={[styles.emoji, { color: colors.ink }]}>
              {emoji}
            </Text>
          </Pressable>
        );
      })}
      <IconButton icon={SmilePlus} label="More reactions" size={CELL} plain color={colors.ink2} onPress={onMore} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    padding: SPACE.xs,
    borderRadius: RADIUS.pill,
    borderWidth: HAIRLINE,
  },
  cell: { width: CELL, height: CELL, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 26, lineHeight: 34, textAlign: 'center', includeFontPadding: false },
});
