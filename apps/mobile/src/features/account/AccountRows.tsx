/** Profile's last rows: the privacy policy, and deleting the account. */
import * as WebBrowser from 'expo-web-browser';
import { ShieldCheck, Trash2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';

import { Button, Divider, Field, ListRow, Loading, Sheet, T } from '../../components/ui';
import { api, errorMessage, getApiUrl } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { GUTTER } from '../../lib/tokens';

const WORD = 'DELETE';

const openPolicy = async () => {
  try {
    await WebBrowser.openBrowserAsync(`${await getApiUrl()}/privacy`);
  } catch {
    toast('Couldn’t open the privacy policy', { alert: true });
  }
};

export function PrivacyRow() {
  return <ListRow icon={ShieldCheck} title="Privacy policy" onPress={() => void openPolicy()} />;
}

export function DeleteAccountRow() {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Divider inset={GUTTER} />
      <ListRow icon={Trash2} title="Delete account" color={colors.miss} onPress={() => setOpen(true)} />
      {open ? <DeleteAccountSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const { deleteAccount } = useAuth();
  const [visible, setVisible] = useState(true);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [word, setWord] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const look = async () => {
    setError(null);
    try {
      setHasPassword((await api.auth.me()).hasPassword === true);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };
  // Only the server knows whether this account has a password.
  useEffect(() => void look(), []);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      // Signs out, which takes this sheet away with the page.
      await deleteAccount(password || undefined);
      haptics.success();
      toast('Account deleted');
    } catch (failure) {
      haptics.error();
      setError(errorMessage(failure));
      setBusy(false);
    }
  };

  const ready = word.trim().toUpperCase() === WORD && (!hasPassword || password !== '');
  return (
    <Sheet
      visible={visible}
      title="Delete account"
      onClose={onClose}
      footer={
        hasPassword === null ? (
          error ? <Button variant="secondary" label="Retry" onPress={() => void look()} /> : null
        ) : (
          <>
            <Button variant="danger" label="Delete my account" disabled={!ready} loading={busy} onPress={() => void confirm()} />
            <Button variant="secondary" label="Keep it" disabled={busy} onPress={() => setVisible(false)} />
          </>
        )
      }
    >
      <T>Deletes everything in your account, at once and for good: goals, notes, gym, nutrition, documents, walks, friends and chats.</T>
      <T variant="label">Your vault stays on this phone. Messages you sent stay with the people who got them.</T>
      {hasPassword === null && !error ? <Loading /> : null}
      {hasPassword ? <Field label="Password" secureTextEntry autoComplete="current-password" autoCapitalize="none" value={password} onChangeText={setPassword} /> : null}
      {hasPassword === null ? null : (
        <Field label={`Type ${WORD} to confirm`} autoCapitalize="characters" autoCorrect={false} autoComplete="off" value={word} onChangeText={setWord} />
      )}
      {error ? (
        <T variant="strong" color={colors.miss} accessibilityRole="alert">
          {error}
        </T>
      ) : null}
    </Sheet>
  );
}
