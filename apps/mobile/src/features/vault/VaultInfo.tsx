/** The (i) button: how the vault keeps things safe, and its limits. */
import type { LucideIcon } from 'lucide-react-native';
import { Clipboard, EyeOff, FileText, Fingerprint, Info, Lock } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { IconButton, Row, Sheet, T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { SPACE } from '../../lib/tokens';

const KEYSTORE = Platform.OS === 'ios' ? 'iOS Keychain' : 'Android Keystore';

const POINTS: Array<{ icon: LucideIcon; title: string; detail: string }> = [
  { icon: Lock, title: 'Encrypted on this phone', detail: `XChaCha20-Poly1305, 256-bit key in the ${KEYSTORE}. Nothing is uploaded.` },
  { icon: Fingerprint, title: 'Opens with your phone lock', detail: 'Fingerprint, face or PIN. Locks 1 minute after you leave.' },
  ...(Platform.OS === 'android'
    ? [{ icon: EyeOff, title: 'No screenshots', detail: 'Blocked on Vault screens, and hidden in recent apps.' }]
    : []),
  { icon: Clipboard, title: 'Copies clear in 1 minute', detail: 'Your keyboard’s clipboard history may keep them longer.' },
  ...(Platform.OS === 'android'
    ? [{ icon: FileText, title: 'Local scanning', detail: 'Standard Scan uses ML Kit. Google receives usage and performance metrics, not the photo or text. Optional Gemma runs locally.' }]
    : []),
  { icon: FileText, title: 'Sharing photos', detail: 'One photo per A4 page. Turn off the watermark before sharing if needed.' },
];

const LIMITS = ['Anyone with your phone PIN can open it.', 'Uninstalling or resetting the phone erases it. No backup yet.'];

export function VaultInfoButton() {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton icon={Info} label="How Vault keeps things safe" onPress={() => setOpen(true)} />
      <Sheet visible={open} title="How Vault works" onClose={() => setOpen(false)}>
        {POINTS.map(({ icon: Icon, title, detail }) => (
          <Row key={title} style={{ gap: SPACE.md, alignItems: 'flex-start' }}>
            <Icon size={22} color={colors.ink} strokeWidth={1.8} style={{ marginTop: 1 }} />
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="strong">{title}</T>
              <T variant="label">{detail}</T>
            </View>
          </Row>
        ))}
        <View style={{ gap: SPACE.xs, paddingTop: SPACE.sm }}>
          <T variant="label" color={colors.ink}>
            Keep in mind
          </T>
          {LIMITS.map((line) => (
            <T key={line} variant="label">
              {line}
            </T>
          ))}
        </View>
      </Sheet>
    </>
  );
}
