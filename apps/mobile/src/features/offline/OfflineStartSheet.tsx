/** Asks for a name, then enters offline mode. Makes no network request. */
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { Button, Field, Sheet, T } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics } from '../../lib/haptics';
import type { OfflineProfile } from '../../lib/local';
import { readOfflineProfile } from '../../lib/local/profile';

export function OfflineStartSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { startOffline } = useAuth();
  // `undefined` while the phone is checked for an earlier offline profile.
  const [existing, setExisting] = useState<OfflineProfile | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    readOfflineProfile()
      .catch(() => null)
      .then((profile) => {
        if (!active) return;
        setExisting(profile);
        if (profile) setName(profile.name);
      });
    return () => {
      active = false;
    };
  }, [visible]);

  const start = async () => {
    if (busy || existing === undefined) return;
    haptics.tap();
    setBusy(true);
    try {
      await startOffline(name);
      haptics.success();
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t start offline mode', errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title="Use offline"
      onClose={onClose}
      footer={
        <Button
          label={existing ? `Continue as ${name.trim() || existing.name}` : 'Continue offline'}
          onPress={start}
          loading={busy}
          disabled={existing === undefined}
        />
      }
    >
      <T muted>
        Everything you log stays on this phone and is never sent to a server. You can export a backup, or move it all
        into an account later from Profile.
      </T>
      {existing ? (
        <T variant="label">Your earlier offline data is still on this phone and opens again.</T>
      ) : null}
      <Field
        label="Your name (optional)"
        placeholder="Me"
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        autoComplete="name"
        maxLength={120}
        returnKeyType="go"
        onSubmitEditing={start}
      />
    </Sheet>
  );
}
