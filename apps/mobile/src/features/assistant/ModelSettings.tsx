import { useFocusEffect } from 'expo-router';
import { TriangleAlert } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { vaultOcr } from '../../../modules/vault-ocr';
import { Button, ErrorBanner, Row, Section, T, Toggle } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { GUTTER, SPACE } from '../../lib/tokens';
import { localFailure, readModel } from './localModel';

const WARNING = 'Local AI can drain your battery and heat up your phone. Slower processors or limited free RAM can cause severe slowdowns or freeze your phone. Use with caution.';

export function ModelSettings() {
  const { colors } = useTheme();
  const [model, setModel] = useState(readModel);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(false);
  useFocusEffect(useCallback(() => {
    setModel(readModel());
    return () => { if (active.current) vaultOcr?.cancel(); };
  }, []));
  if (!vaultOcr || !model) return null;
  const native = vaultOcr;

  async function download() {
    if (active.current) return;
    active.current = true;
    setDownloading(true);
    setError('');
    const timer = setInterval(() => setModel(readModel()), 750);
    try {
      await native.download();
    } catch (failure) {
      const { code } = failure as { code?: string };
      if (code !== 'stopped') setError(code === 'failed' ? 'Download interrupted. Check your connection and retry.' : localFailure(failure));
    } finally {
      clearInterval(timer);
      active.current = false;
      setModel(readModel());
      setDownloading(false);
    }
  }

  const confirm = (title: string, action: string, run: () => void) =>
    Alert.alert(title, WARNING, [{ text: 'Cancel', style: 'cancel' }, { text: action, onPress: run }]);
  const select = (local: boolean, smart: boolean, enable: boolean) => {
    const save = () => {
      try {
        native.select(local, smart);
        setModel(readModel());
        setError('');
      } catch { setError('Check that the model is still installed.'); }
    };
    if (enable) confirm('Enable on-device AI?', 'Enable', save);
    else save();
  };
  const remove = () => Alert.alert('Remove Gemma?', 'Deletes the download and turns off both local AI options.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => {
      try { native.remove(); setModel(readModel()); setError(''); }
      catch { setError('Stop active tasks before removing the model.'); }
    } },
  ]);
  const progress = Math.floor(100 * model.bytes / model.size);
  return (
    <Section title="Gemma 4 E2B · On device">
      <View style={{ paddingHorizontal: GUTTER, gap: SPACE.md }}>
        <Row style={{ gap: SPACE.sm }}>
          <TriangleAlert color={colors.ink} size={22} />
          <T variant="strong">Warning · Battery and memory</T>
        </Row>
        <T>{WARNING}</T>
        <T variant="caption" muted>One request at a time, up to 60 seconds. Stops at 25% battery or below, in Battery Saver, or when the phone gets warm.</T>
        {!model.compatible ? <T muted>Local AI requires a 64-bit ARM Android installation.</T> : model.installed ? (
          <>
            <Row style={{ justifyContent: 'space-between' }}>
              <T variant="strong">Use Gemma for chat</T>
              <Toggle label="Use Gemma for chat" value={model.local} onChange={(v) => select(v, model.smart, v)} />
            </Row>
            <T muted>Local chats stay in memory. Switch off for API history and tools. No automatic fallback.</T>
            <Row style={{ justifyContent: 'space-between' }}>
              <T variant="strong">Vault Smart Scan</T>
              <Toggle label="Vault Smart Scan" value={model.smart} onChange={(v) => select(model.local, v, v)} />
            </Row>
            <T muted>Reads photos only when you tap Scan. Check every suggestion. Vault never uses your chat API.</T>
          </>
        ) : (
          <>
            <T muted>Optional 2.59 GB download from Hugging Face. Use Wi-Fi and keep this screen open. Leaving pauses the download.</T>
            {model.bytes > 0 && <T>{progress === 100 && downloading ? 'Verifying download…' : progress + '% downloaded'}</T>}
            <Button
              label={downloading ? 'Pause' : model.bytes ? 'Resume download' : 'Download Gemma · 2.59 GB'}
              onPress={() => downloading ? native.cancel() : confirm('Download on-device AI?', 'Download', () => void download())}
            />
          </>
        )}
        {!downloading && model.bytes > 0 ? <Button variant="secondary" label="Remove download" onPress={remove} /> : null}
        {error ? <ErrorBanner message={error} /> : null}
      </View>
    </Section>
  );
}
