/** A new recovery code, shown until the person says they saved it. */
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { Copy, Share2 } from 'lucide-react-native';
import { useCallback } from 'react';
import { Share, View } from 'react-native';

import { Button, Row, T } from '../../../components/ui';
import { haptics, toast } from '../../../lib/haptics';
import { social } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { useAction } from '../kit';

/** The copy leaves the clipboard after this long, if nothing else was copied since. */
const CLEAR_MS = 60_000;

async function copy(code: string) {
  await Clipboard.setStringAsync(code);
  toast('Copied');
  setTimeout(() => {
    Clipboard.getStringAsync()
      .then((current) => (current === code ? Clipboard.setStringAsync('') : false))
      .catch(() => {});
  }, CLEAR_MS);
}

/** Draw it on a screen, not in a `Sheet`: a sheet is a window of its own, which can still be captured. */
export function RecoveryCode({ code }: { code: string }) {
  const { colors, surfaces } = useTheme();
  const { busy, run } = useAction();
  useFocusEffect(
    useCallback(() => {
      void ScreenCapture.preventScreenCaptureAsync('recovery').catch(() => {});
      return () => void ScreenCapture.allowScreenCaptureAsync('recovery').catch(() => {});
    }, []),
  );
  const groups = code.split('-');
  return (
    <View style={{ gap: SPACE.lg }}>
      <View style={{ gap: SPACE.xs }}>
        <T variant="heading">Recovery code</T>
        <T muted>Opens your messages on a new phone. Shown until you save it.</T>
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
            void copy(code);
          }}
        />
        <Button variant="secondary" icon={Share2} label="Share" style={{ flex: 1 }} onPress={() => void Share.share({ message: code }).catch(() => {})} />
      </Row>
      <Button
        label="I saved it"
        loading={busy === 'saved'}
        onPress={() => void run('saved', () => social.confirmRecoveryCode()).then((worked) => worked && haptics.success())}
      />
    </View>
  );
}
