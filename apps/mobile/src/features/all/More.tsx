/** What has a page but no tile: a line each, at the end of All. */
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { ChevronRight, LayoutGrid, MonitorSmartphone, TrendingUp, UsersRound } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { memo } from 'react';
import { Platform, Pressable, StyleSheet } from 'react-native';

import { TonalGroup } from '../../components/TonalGroup';
import { T } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useSocialStatus } from '../../lib/social';
import { useTheme, useTint } from '../../lib/theme';
import { SPACE } from '../../lib/tokens';

interface Line {
  name: string;
  icon: LucideIcon;
  href: Href;
}

/** Nothing on a phone that has none of them. */
export function useMore(): Line[] {
  const online = useAuth().status === 'signedIn';
  const friends = useSocialStatus().state === 'ready';
  return [
    ...(friends ? ([{ name: 'Compare with friends', icon: TrendingUp, href: '/compare' }, { name: 'People', icon: UsersRound, href: '/people' }] as const) : []),
    ...(Platform.OS === 'android' ? ([{ name: 'Home screen widgets', icon: LayoutGrid, href: '/widgets' }] as const) : []),
    ...(online ? ([{ name: 'Sign in on a computer', icon: MonitorSmartphone, href: '/signin' }] as const) : []),
  ];
}

export const More = memo(function More({ disabled }: { disabled: boolean }) {
  const { colors } = useTheme();
  const { tone } = useTint();
  return (
    <TonalGroup>
      {useMore().map(({ name, icon: Icon, href }) => (
        <Pressable
          key={name}
          accessibilityRole="button"
          accessibilityLabel={name}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => router.push(href)}
          android_ripple={{ color: colors.hairline }}
          style={styles.line}
        >
          <Icon size={22} color={tone} strokeWidth={2.1} />
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3} style={styles.name}>
            {name}
          </T>
          <ChevronRight size={20} color={colors.ink2} strokeWidth={2} />
        </Pressable>
      ))}
    </TonalGroup>
  );
});

const styles = StyleSheet.create({
  line: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingLeft: SPACE.lg, paddingRight: SPACE.md },
  name: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '700' },
});
