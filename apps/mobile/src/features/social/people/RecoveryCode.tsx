/** The recovery code, shown once. */
import * as Clipboard from 'expo-clipboard';
import { Copy, Share2 } from 'lucide-react-native';
import { Share, View } from 'react-native';

import { Button, Row, T } from '../../../components/ui';
import { haptics, toast } from '../../../lib/haptics';
import { useTheme } from '../../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';

export function RecoveryCode({ code, onSaved }: { code: string; onSaved: () => void }) {
  const { colors, surfaces } = useTheme();
  const groups = code.split('-');
  return (
    <View style={{ gap: SPACE.lg }}>
      <View style={{ gap: SPACE.xs }}>
        <T variant="heading">Recovery code</T>
        <T muted>Opens your messages on a new phone. We can’t show it again or reset it.</T>
      </View>
      <View
        accessible
        accessibilityLabel={`Recovery code, ${groups.map((group) => group.split('').join(' ')).join(', ')}`}
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          columnGap: SPACE.lg,
          rowGap: SPACE.sm,
          padding: SPACE.xl,
          borderRadius: RADIUS.lg,
          borderWidth: HAIRLINE,
          borderColor: colors.hairline,
          backgroundColor: surfaces.raised,
        }}
      >
        {groups.map((group, index) => (
          <T key={index} variant="heading" maxFontSizeMultiplier={1.3} style={{ letterSpacing: 2 }}>
            {group}
          </T>
        ))}
      </View>
      <Row style={{ gap: SPACE.sm }}>
        <Button
          variant="secondary"
          icon={Copy}
          label="Copy"
          style={{ flex: 1 }}
          onPress={() => {
            haptics.tap();
            void Clipboard.setStringAsync(code).then(() => toast('Copied'));
          }}
        />
        <Button variant="secondary" icon={Share2} label="Share" style={{ flex: 1 }} onPress={() => void Share.share({ message: code }).catch(() => {})} />
      </Row>
      <Button
        label="I saved it"
        onPress={() => {
          haptics.success();
          onSaved();
        }}
      />
    </View>
  );
}
