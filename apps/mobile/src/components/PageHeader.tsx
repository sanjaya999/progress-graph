/** The top of a tab: its name, what still waits to be sent, and the way to chats and the profile. */
import { router } from 'expo-router';
import { ArrowLeft, MessageCircle } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { useSyncLine } from '../features/SyncStatusStrip';
import { useAuth } from '../lib/auth';
import { useSocialBadge, useSocialStatus } from '../lib/social';
import { useTheme } from '../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../lib/tokens';
import { useTabBack } from '../lib/useBarTabs';
import { Avatar, T } from './ui';

/** A page that is not in the bar begins with an arrow, back to where it was opened. */
export function PageHeader({ title }: { title: string }) {
  const { colors } = useTheme();
  const back = useTabBack();
  return (
    <View style={[styles.header, back && styles.withBack]}>
      {back ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={({ pressed }) => [styles.button, { opacity: pressed ? 0.6 : 1 }]}>
          <ArrowLeft size={24} color={colors.ink} strokeWidth={2} />
        </Pressable>
      ) : null}
      <View style={styles.words}>
        <T accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.title}>
          {title}
        </T>
        <SyncLine />
      </View>
      <HeaderButtons />
    </View>
  );
}

/** What waits to be sent, as a few words on the header's line. Nothing when all is saved. */
export function SyncLine({ otherwise }: { otherwise?: string }) {
  const { colors } = useTheme();
  const sync = useSyncLine();
  const text = sync?.text ?? otherwise;
  if (!text) return null;
  return (
    <T
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
      maxFontSizeMultiplier={1.2}
      accessibilityLiveRegion={sync ? 'polite' : undefined}
      accessibilityRole={sync?.onPress ? 'button' : undefined}
      onPress={sync?.onPress}
      color={sync?.failed ? colors.miss : colors.ink2}
      style={styles.line}
    >
      {text}
    </T>
  );
}

/** Chats, once messages are set up, with a dot for new ones; and the profile. */
export function HeaderButtons({ accent }: { accent?: string }) {
  const { colors } = useTheme();
  const { account } = useAuth();
  const social = useSocialStatus();
  const badge = useSocialBadge();
  return (
    <>
      {social.state === 'off' ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={badge ? `All chats, ${badge} new` : 'All chats'}
          onPress={() => router.push('/chats')}
          style={({ pressed }) => [styles.button, { opacity: pressed ? 0.6 : 1 }]}
        >
          <MessageCircle size={23} color={colors.ink} strokeWidth={1.9} />
          {badge ? <View style={[styles.badge, { backgroundColor: accent ?? colors.primary }]} /> : null}
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Profile and settings"
        onPress={() => router.push('/profile')}
        style={({ pressed }) => [styles.button, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Avatar name={account?.name} uri={account?.avatarUrl} size={30} strong />
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: GUTTER, paddingRight: SPACE.sm },
  /** The arrow's own room takes the place of the gutter. */
  withBack: { paddingLeft: SPACE.xs },
  words: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700', letterSpacing: -0.3 },
  line: { flexShrink: 1, fontSize: 14, lineHeight: 20 },
  button: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 11, right: 10, width: 9, height: 9, borderRadius: RADIUS.pill },
});
