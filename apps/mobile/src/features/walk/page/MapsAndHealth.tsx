/** Offline maps, and what goes to and comes from Health Connect. */
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, HeartPulse, Map as MapIcon } from 'lucide-react-native';
import { memo, useCallback } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { WalkTracker } from '../../../../modules/walk-tracker';
import type { WalkPermissionsStatus } from '../../../../modules/walk-tracker';
import { Badge } from '../../../components/Badge';
import { TonalGroup } from '../../../components/TonalGroup';
import { T, Toggle } from '../../../components/ui';
import { useTheme, useTint } from '../../../lib/theme';
import { openLook } from '../../../lib/tint';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { refreshOfflineAreas, useOfflineMapsStore } from '../../../lib/walk/offlineMaps';
import { formatBytesShort } from '../../../lib/walk/offlineMath';

export const MapsAndHealth = memo(function MapsAndHealth({ permissions, isSaving, onConnect, onSave }: {
  permissions: WalkPermissionsStatus;
  /** Walks are saved there too. */
  isSaving: boolean;
  onConnect: () => void;
  onSave: (on: boolean) => void;
}) {
  const { colors } = useTheme();
  const { areas } = useOfflineMapsStore();
  useFocusEffect(useCallback(() => void refreshOfflineAreas().catch(() => {}), []));
  const saved = areas.length ? `${areas.length} ${areas.length === 1 ? 'area' : 'areas'}, ${formatBytesShort(areas.reduce((sum, area) => sum + area.sizeBytes, 0))}` : 'None saved yet';
  const isThere = permissions.healthConnectStatus === 'available';
  const isConnected = permissions.healthConnectReadGranted;
  return (
    <TonalGroup>
      <Item
        name="Offline maps"
        text={saved}
        icon={(ink) => <MapIcon size={22} color={ink} strokeWidth={1.9} />}
        onPress={() => router.push('/walk/offline-maps')}
        right={<ChevronRight size={22} color={colors.ink2} strokeWidth={2.2} />}
      />
      <Item
        name="Health Connect"
        text={!isThere ? 'Not on this phone. It counts your steps itself.' : isConnected ? 'Connected, last 30 days' : 'Steps and walks from other apps'}
        icon={(ink) => <HeartPulse size={22} color={ink} strokeWidth={1.9} />}
        onPress={!isThere ? undefined : isConnected ? WalkTracker.openHealthConnectSettings : onConnect}
        right={
          isThere ? (
            <T maxFontSizeMultiplier={1.2} color={colors.primary} style={styles.act}>
              {isConnected ? 'Manage' : 'Connect'}
            </T>
          ) : null
        }
      />
      {isThere ? (
        <View style={styles.save}>
          <T maxFontSizeMultiplier={1.3} importantForAccessibility="no" style={[styles.name, styles.fill]}>
            Save my walks there too
          </T>
          <Toggle label="Save my walks to Health Connect" value={isSaving} onChange={onSave} />
        </View>
      ) : null}
    </TonalGroup>
  );
});

function Item({ name, text, icon, right, onPress }: { name: string; text: string; icon: (ink: string) => ReactNode; right: ReactNode; onPress?: () => void }) {
  const { colors } = useTheme();
  const look = openLook(useTint(), colors);
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${name}, ${text}`} disabled={!onPress} android_ripple={{ color: colors.hairline }} onPress={onPress} style={styles.item}>
      <Badge shape="clover" size={52} fill={look.fill} ink={look.ink} icon={icon} />
      <View style={styles.fill}>
        <T maxFontSizeMultiplier={1.3} style={styles.name}>
          {name}
        </T>
        <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.text}>
          {text}
        </T>
      </View>
      {right}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  item: { minHeight: 74, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, paddingLeft: SPACE.md, paddingRight: SPACE.lg },
  name: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  text: { fontSize: 14, lineHeight: 19 },
  act: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  save: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingLeft: GUTTER, paddingRight: SPACE.lg, paddingVertical: SPACE.sm },
});
