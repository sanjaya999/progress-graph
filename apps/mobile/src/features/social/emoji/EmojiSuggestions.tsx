import { searchEmoji, shortcodeAt, withSkinTone } from '@progress-graph/core';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { T } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { useTheme } from '../../../lib/theme';
import { CONTROL, GUTTER, RADIUS, SPACE } from '../../../lib/tokens';
import { rememberEmoji, useSkinTone } from './prefs';
import { isDrawable } from './support';

const LIMIT = 12;

/**
 * A bar over the composer while a shortcode such as `:fir` is being typed; nothing otherwise.
 * On a pick, `insertEmoji(text, caret, emoji)` gives the new text and caret.
 */
export function EmojiSuggestions({
  text,
  caret,
  onPick,
}: {
  text: string;
  caret: number;
  onPick: (emoji: string) => void;
}) {
  const { colors, surfaces } = useTheme();
  const tone = useSkinTone();
  const query = shortcodeAt(text, caret)?.query ?? '';
  const found = useMemo(() => searchEmoji(query, 2 * LIMIT).filter(isDrawable).slice(0, LIMIT), [query]);
  if (found.length === 0) return null;
  return (
    <ScrollView
      // A new query starts at its best match.
      key={query}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      style={styles.bar}
      contentContainerStyle={styles.content}
    >
      {found.map((entry) => {
        const emoji = withSkinTone(entry.char, tone);
        return (
          <Pressable
            key={entry.name}
            accessibilityRole="button"
            accessibilityLabel={entry.name.replace(/_/g, ' ')}
            hitSlop={{ top: SPACE.xs, bottom: SPACE.xs }}
            onPress={() => {
              haptics.tap();
              void rememberEmoji(emoji);
              onPick(emoji);
            }}
            style={({ pressed }) => [styles.chip, { backgroundColor: surfaces.sunken, opacity: pressed ? 0.6 : 1 }]}
          >
            <Text allowFontScaling={false} style={[styles.emoji, { color: colors.ink }]}>
              {emoji}
            </Text>
            <T variant="label" color={colors.ink}>{`:${entry.name}:`}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bar: { flexGrow: 0 },
  content: { gap: SPACE.sm, paddingHorizontal: GUTTER, paddingVertical: SPACE.sm },
  chip: {
    height: CONTROL.buttonSmall,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.pill,
  },
  emoji: { fontSize: 20, lineHeight: 26, includeFontPadding: false },
});
