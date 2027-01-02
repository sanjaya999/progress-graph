/** The one line above the map: what is wrong, or good to know, and what to do about it. */
import { X } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../../components/ui';
import { useTheme } from '../../../lib/theme';
import { RADIUS, SPACE } from '../../../lib/tokens';
import type { Notice } from '../../../lib/walk/notices';

export const Strip = memo(function Strip({ notice, onPress }: { notice: Notice; onPress: (notice: Notice) => void }) {
  const { colors, surfaces } = useTheme();
  const { text, more, label, act } = notice;
  return (
    <View style={[styles.strip, { backgroundColor: surfaces.card }]}>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${text}. ${more}`} style={styles.words}>
        <T maxFontSizeMultiplier={1.3} style={styles.text}>
          {text}
        </T>
        <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.more}>
          {more}
        </T>
      </View>
      {act ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label ?? `Close, ${text}`}
          onPress={() => onPress(notice)}
          style={({ pressed }) => [styles.button, { opacity: pressed ? 0.6 : 1 }]}
        >
          {label ? (
            <T maxFontSizeMultiplier={1.2} color={colors.primary} style={styles.label}>
              {label}
            </T>
          ) : (
            <X size={20} color={colors.ink2} strokeWidth={2.2} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  strip: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingLeft: SPACE.xl, paddingRight: SPACE.sm, paddingVertical: 10, borderRadius: RADIUS.group },
  words: { flex: 1 },
  text: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  more: { fontSize: 14, lineHeight: 19 },
  button: { minWidth: 48, height: 48, paddingHorizontal: SPACE.md, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
});
