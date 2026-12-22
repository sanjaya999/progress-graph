/** Connect the assistant to any OpenAI-compatible endpoint with the person's own key. */
import { ASSISTANT_PROVIDER_PRESETS, cacheRateLabel } from '@progress-graph/core';
import type { AssistantConnectionTest, AssistantSettings } from '@progress-graph/core';
import { Redirect, router } from 'expo-router';
import { MessageCircle, Unplug } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { closeModal, ModalScreen } from '../src/components/ModalScreen';
import { Button, Divider, ErrorBanner, Field, ListRow, Loading, Pill, PillRow, Row, Section, T } from '../src/components/ui';
import { ModelSettings } from '../src/features/assistant/ModelSettings';
import { api, errorMessage } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { haptics, toast } from '../src/lib/haptics';
import { useResource } from '../src/lib/hooks';
import { useTheme } from '../src/lib/theme';
import { GUTTER, SPACE } from '../src/lib/tokens';

const PRESETS = [
  ...ASSISTANT_PROVIDER_PRESETS.map(({ id, label }) => ({ value: id, label })),
  { value: 'custom', label: 'Custom' },
];

function presetFor(baseUrl: string) {
  return ASSISTANT_PROVIDER_PRESETS.find((preset) => preset.baseUrl === baseUrl.trim().replace(/\/+$/, ''))?.id ?? 'custom';
}

function formatTokens(count: number) {
  return count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : count >= 1_000 ? `${(count / 1_000).toFixed(1)}k` : String(count);
}

export default function AssistantSettingsScreen() {
  const { status } = useAuth();
  if (status !== 'signedIn' && status !== 'offline') return <Redirect href="/login" />;
  return (
    <ModalScreen title="AI assistant">
      <ModelSettings />
      {status === 'signedIn' ? <ApiSettings /> : null}
    </ModalScreen>
  );
}

function ApiSettings() {
  const resource = useResource('assistant-settings', () => api.assistant.settings());
  const settings = resource.data?.settings;
  if (settings) return <SettingsForm settings={settings} onSaved={() => void resource.reload()} />;
  return resource.error ? <ErrorBanner message={resource.error} onRetry={resource.reload} /> : <Loading />;
}

function SettingsForm({ settings, onSaved }: { settings: AssistantSettings; onSaved: () => void }) {
  const { colors } = useTheme();
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl ?? ASSISTANT_PROVIDER_PRESETS[0].baseUrl);
  const [model, setModel] = useState(settings.model ?? ASSISTANT_PROVIDER_PRESETS[0].model);
  const [apiKey, setApiKey] = useState('');
  const [test, setTest] = useState<AssistantConnectionTest | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preset = presetFor(baseUrl);

  // A different endpoint or key makes the last test result stale.
  useEffect(() => setTest(null), [baseUrl, apiKey]);

  const choosePreset = (id: string) => {
    const match = ASSISTANT_PROVIDER_PRESETS.find((entry) => entry.id === id);
    if (!match) {
      setBaseUrl('');
      return;
    }
    setBaseUrl(match.baseUrl);
    setModel(match.model);
  };

  const runTest = async () => {
    setTesting(true);
    setError(null);
    try {
      const result = await api.assistant.test({ baseUrl, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) });
      setTest(result);
      if (result.ok) haptics.success();
      else haptics.error();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.assistant.saveSettings({ baseUrl, model, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) });
      haptics.success();
      toast('Assistant connected');
      onSaved();
      // Straight into the chat, so the next step is obvious.
      router.replace('/assistant');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  };

  const disconnect = () =>
    Alert.alert('Disconnect the assistant?', 'Your saved key is deleted. Chats stay until you delete them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: () =>
          api.assistant.removeSettings().then(
            () => {
              onSaved();
              closeModal();
            },
            (failure: unknown) => toast(errorMessage(failure), { alert: true }),
          ),
      },
    ]);

  const models = test?.ok
    ? test.models.filter((id) => id.toLowerCase().includes(model.trim().toLowerCase()) && id !== model).slice(0, 24)
    : [];
  const { usage } = settings;

  return (
    <View>
      {settings.configured ? (
        <>
          <ListRow icon={MessageCircle} title="Open chat" detail={settings.model ?? undefined} onPress={() => router.replace('/assistant')} />
          <Divider />
        </>
      ) : null}
      <T muted style={{ paddingHorizontal: GUTTER, paddingTop: GUTTER }}>
        Use any OpenAI-compatible provider with your own key. The key is encrypted on the server and never shown again.
      </T>
      <Section title="Provider">
        <PillRow options={PRESETS} value={preset} onChange={choosePreset} />
        <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.md, gap: SPACE.lg }}>
          <Field
            label="Base URL"
            value={baseUrl}
            onChangeText={setBaseUrl}
            placeholder="https://api.example.com/v1"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Field
            label="API key"
            value={apiKey}
            onChangeText={setApiKey}
            placeholder={settings.hasKey ? `Saved key ${settings.keyHint ?? ''}`.trim() : 'Paste your key'}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          <Field label="Model" value={model} onChangeText={setModel} placeholder="gpt-4.1-mini" autoCapitalize="none" autoCorrect={false} />
          {models.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: SPACE.sm }}>
              {models.map((id) => (
                <Pill key={id} label={id} selected={false} onPress={() => setModel(id)} />
              ))}
            </ScrollView>
          ) : null}
          {test ? (
            <T variant="label" color={test.ok ? colors.done : colors.miss}>
              {test.ok ? `Connected · ${test.models.length} models available` : test.error ?? 'Could not connect'}
            </T>
          ) : null}
        </View>
      </Section>
      <ErrorBanner message={error} />
      <Row style={{ gap: SPACE.sm, paddingHorizontal: GUTTER, paddingVertical: SPACE.lg }}>
        <Button variant="secondary" label="Test connection" loading={testing} disabled={!baseUrl.trim()} onPress={runTest} style={{ flex: 1 }} />
        <Button label="Save" loading={saving} disabled={!baseUrl.trim() || !model.trim()} onPress={save} style={{ flex: 1 }} />
      </Row>

      {settings.configured ? (
        <>
          <Divider />
          <Section title="Prompt cache">
            <View style={{ paddingHorizontal: GUTTER, gap: SPACE.xs }}>
              <T variant="heading">{usage.cacheHitRate === null ? '—' : `${Math.round(usage.cacheHitRate * 100)}%`}</T>
              <T variant="label">
                {cacheRateLabel(usage.cacheHitRate)} · {formatTokens(usage.cachedTokens)} of {formatTokens(usage.promptTokens)} prompt
                tokens, {formatTokens(usage.completionTokens)} generated
              </T>
            </View>
          </Section>
          <View style={{ height: SPACE.lg }} />
          <Divider />
          <ListRow icon={Unplug} title="Disconnect" color={colors.miss} onPress={disconnect} />
        </>
      ) : null}
    </View>
  );
}
