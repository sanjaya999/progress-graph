/** A face to tap and change. */
import { Camera } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { Avatar } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { haptics, toast } from '../../../lib/haptics';
import type { Attachment } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { RADIUS } from '../../../lib/tokens';
import { pickFace } from './picture';

export function PhotoField({ name, uri, busy = false, onPick }: { name: string; uri: string | null; busy?: boolean; onPick: (picture: Attachment) => void }) {
  const { colors, surfaces } = useTheme();
  const pick = async () => {
    haptics.tap();
    try {
      const picture = await pickFace();
      if (picture) onPick(picture);
    } catch (error) {
      toast(errorMessage(error), { alert: true });
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Change photo"
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={() => void pick()}
      style={({ pressed }) => ({ alignSelf: 'center', opacity: busy ? 0.5 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}
    >
      <Avatar name={name} uri={uri} size={104} />
      <View
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: 36,
          height: 36,
          borderRadius: RADIUS.pill,
          borderWidth: 3,
          borderColor: surfaces.sheet,
          backgroundColor: surfaces.primary,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Camera size={16} color={colors.onPrimary} strokeWidth={2.4} />
      </View>
    </Pressable>
  );
}
