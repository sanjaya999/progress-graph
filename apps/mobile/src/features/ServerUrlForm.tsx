import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Field, Row, T } from '../components/ui';
import { DEFAULT_API_URL, errorMessage, getApiUrl, normalizeApiUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { toast } from '../lib/haptics';

export function ServerUrlForm() {
  const { status, changeServer } = useAuth();
  const [current, setCurrent] = useState(DEFAULT_API_URL);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getApiUrl().then((url) => {
      setCurrent(url);
      setInput(url);
    });
  }, []);

  const apply = async (value: string) => {
    setBusy(true);
    try {
      const next = await changeServer(value);
      setCurrent(next);
      setInput(next);
      toast('Server saved');
    } catch (error) {
      Alert.alert('Server URL', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const save = (value: string) => {
    let next: string;
    try {
      next = normalizeApiUrl(value);
    } catch (error) {
      return Alert.alert('Server URL', errorMessage(error));
    }
    // Switching servers ends the session, so a token is never sent elsewhere.
    if (status === 'signedIn' && next !== current) {
      Alert.alert('Switch server?', `You’ll be signed out and will sign in to ${next}.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', onPress: () => apply(next) },
      ]);
    } else {
      apply(next);
    }
  };

  return (
    <View style={{ gap: 10 }}>
      <Field
        label="Server URL"
        value={input}
        onChangeText={setInput}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder={DEFAULT_API_URL}
      />
      <Row style={{ gap: 10 }}>
        <Button small label="Save server" onPress={() => save(input)} loading={busy} />
        {current !== DEFAULT_API_URL ? (
          <Button small variant="secondary" label="Use default" onPress={() => save(DEFAULT_API_URL)} />
        ) : null}
      </Row>
      <T variant="caption">{`Connected to ${current}`}</T>
    </View>
  );
}
