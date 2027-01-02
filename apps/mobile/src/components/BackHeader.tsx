/** The top of a page that was opened from another: the way back, its name, and what else it offers. */
import { ChevronLeft } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '../lib/theme';
import { SPACE } from '../lib/tokens';
import { closeModal } from './ModalScreen';
import { T } from './ui';

export function BackHeader({ title, detail, children }: { title: string; /** A quiet line under the title, which is then a little smaller. */ detail?: string; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      <HeaderIcon label="Back" onPress={closeModal}>
        <ChevronLeft size={27} color={colors.ink} strokeWidth={2.1} />
      </HeaderIcon>
      <View accessible accessibilityRole="header" accessibilityLabel={detail ? `${title}, ${detail}` : title} style={styles.words}>
        <T numberOfLines={1} maxFontSizeMultiplier={1.3} style={detail ? styles.small : styles.title}>
          {title}
        </T>
        {detail ? (
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.detail}>
            {detail}
          </T>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** One of its buttons, 48 by 48. */
export function HeaderIcon({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.icon, { opacity: pressed ? 0.6 : 1 }]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xs },
  words: { flex: 1 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.24 },
  small: { fontSize: 21, lineHeight: 27, fontWeight: '700', letterSpacing: -0.2 },
  detail: { fontSize: 14, lineHeight: 19 },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
